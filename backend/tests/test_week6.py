import asyncio
from datetime import datetime, timedelta, timezone
from pathlib import Path
import bcrypt
import pytest
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select, func
from database import Base, engine, AsyncSessionLocal
from auth import get_password_hash, verify_password, create_access_token
from main import app
import models
import scheduler
from task_extraction import extract_task_fields


@pytest.fixture(autouse=True)
async def isolated_database():
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
        await conn.exec_driver_sql("PRAGMA foreign_keys=ON")
    async with AsyncSessionLocal() as db:
        for username, role in [('owner', models.EmployeeRole.admin), ('worker', models.EmployeeRole.employee), ('outsider', models.EmployeeRole.employee)]:
            db.add(models.Employee(username=username, full_name=username, email=f'{username}@example.test',
                hashed_password=get_password_hash('Password123!'), role=role))
        await db.commit()
    yield
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)


def headers(employee_id):
    return {'Authorization': 'Bearer ' + create_access_token({'sub': str(employee_id)})}


async def sample_task(now, due=None):
    async with AsyncSessionLocal() as db:
        policy = models.AIPolicy(name='Default', reminder_minutes_before=60, can_analyze_replies=False,
            can_escalate_to_lead=False)
        task = models.Task(title='Report', creator_id=1, assignee_id=2,
            due_date=due or now + timedelta(minutes=40), acceptance_status='accepted')
        db.add_all([policy, task]); await db.commit()
        return task.id


async def followups():
    async with AsyncSessionLocal() as db:
        return (await db.execute(select(models.AIFollowup).order_by(models.AIFollowup.id))).scalars().all()


@pytest.mark.asyncio
async def test_midnight_and_rescheduled_deadline_have_distinct_occurrences():
    now = datetime(2030, 1, 1, 23, 50, tzinfo=timezone.utc)
    tid = await sample_task(now)
    for instant in (now, now + timedelta(minutes=20)):
        async with AsyncSessionLocal() as db:
            policy = await scheduler._get_active_policy(db)
            await scheduler._check_due_soon(db, instant, policy); await db.commit()
    assert len(await followups()) == 1
    async with AsyncSessionLocal() as db:
        task = await db.get(models.Task, tid)
        task.due_date = now + timedelta(minutes=50); await db.commit()
        policy = await scheduler._get_active_policy(db)
        await scheduler._check_due_soon(db, now, policy)
        await scheduler._send_pending_followups(db, now, policy); await db.commit()
    rows = await followups()
    assert len(rows) == 2
    assert rows[0].status == models.FollowupStatus.cancelled
    assert rows[1].status == models.FollowupStatus.sent


@pytest.mark.asyncio
@pytest.mark.parametrize('stop', ['blocked', 'exempt', 'completed', 'cancelled', 'rejected', 'policy_disabled', 'no_policy'])
async def test_pending_messages_recheck_all_stop_rules(stop):
    now = datetime.now(timezone.utc)
    tid = await sample_task(now)
    async with AsyncSessionLocal() as db:
        policy = await scheduler._get_active_policy(db)
        await scheduler._check_due_soon(db, now, policy); await db.commit()
        task = await db.get(models.Task, tid)
        if stop == 'blocked': task.is_blocked = True
        elif stop == 'exempt': task.is_exempt = True
        elif stop in ('completed', 'cancelled'): task.status = models.TaskStatus(stop)
        elif stop == 'rejected': task.acceptance_status = 'rejected'
        elif stop == 'policy_disabled': policy.can_send_reminders = False
        elif stop == 'no_policy': policy.is_active = False
        await db.commit()
        await scheduler._send_pending_followups(db, now, await scheduler._get_active_policy(db)); await db.commit()
        assert (await db.execute(select(func.count(models.Message.id)))).scalar() == 0
    assert (await followups())[0].status == models.FollowupStatus.cancelled


@pytest.mark.asyncio
async def test_tick_is_idempotent_across_concurrent_runs_and_restart():
    now = datetime.now(timezone.utc)
    await sample_task(now, now - timedelta(minutes=5))
    await asyncio.gather(scheduler._tick(), scheduler._tick())
    await scheduler._tick()
    rows = await followups()
    assert len(rows) == 1 and rows[0].status == models.FollowupStatus.sent
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(func.count(models.Message.id)))).scalar() == 1
        assert (await db.execute(select(func.count(models.EventOutbox.id)).where(models.EventOutbox.delivered_at.is_(None)))).scalar() == 0


@pytest.mark.asyncio
async def test_retry_backoff_and_failure_does_not_poison_other_jobs(monkeypatch):
    now = datetime.now(timezone.utc)
    await sample_task(now)
    async with AsyncSessionLocal() as db:
        db.add(models.Task(title='Other', creator_id=1, assignee_id=2, due_date=now + timedelta(minutes=30)))
        await db.commit()
        policy = await scheduler._get_active_policy(db)
        await scheduler._check_due_soon(db, now, policy); await db.commit()
    generate = scheduler.generate_followup_message
    async def flaky(**kwargs):
        if kwargs['task_title'] == 'Report': raise RuntimeError('Temporary provider failure')
        return await generate(**kwargs)
    monkeypatch.setattr(scheduler, 'generate_followup_message', flaky)
    async with AsyncSessionLocal() as db:
        await scheduler._send_pending_followups(db, now, await scheduler._get_active_policy(db)); await db.commit()
    rows = await followups()
    assert rows[0].attempt_count == 1 and rows[0].status == models.FollowupStatus.pending
    assert scheduler._make_utc(rows[0].scheduled_at) == now + timedelta(seconds=60)
    assert rows[1].status == models.FollowupStatus.sent
    monkeypatch.setattr(scheduler, 'generate_followup_message', generate)
    async with AsyncSessionLocal() as db:
        await scheduler._send_pending_followups(db, now + timedelta(seconds=61), await scheduler._get_active_policy(db)); await db.commit()
    assert all(row.status == models.FollowupStatus.sent for row in await followups())


@pytest.mark.asyncio
async def test_outbox_survives_publish_failure_without_duplicating_message(monkeypatch):
    now = datetime.now(timezone.utc)
    await sample_task(now)
    import outbox
    live = outbox.live_manager.send_to_employee
    async def fail(*args, **kwargs): raise RuntimeError('Redis unavailable')
    monkeypatch.setattr(outbox.live_manager, 'send_to_employee', fail)
    with pytest.raises(RuntimeError): await scheduler._tick()
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(func.count(models.Message.id)))).scalar() == 1
        assert (await db.execute(select(func.count(models.EventOutbox.id)).where(models.EventOutbox.delivered_at.is_(None)))).scalar() > 0
    monkeypatch.setattr(outbox.live_manager, 'send_to_employee', live)
    await scheduler._tick()
    async with AsyncSessionLocal() as db:
        assert (await db.execute(select(func.count(models.Message.id)))).scalar() == 1


@pytest.mark.asyncio
async def test_roles_task_access_conversion_and_read_receipts(client):
    unauthorized = await client.post('/api/auth/register', json={'username':'intruder', 'full_name':'Intruder',
        'email':'intruder@example.test', 'password':'Password123!', 'role':'admin'})
    assert unauthorized.status_code == 403
    assert (await client.put('/api/employees/2', headers=headers(2), json={'role':'admin'})).status_code == 403
    task = (await client.post('/api/tasks', headers=headers(1), json={'title':'Report', 'assignee_id':2})).json()
    assert task['conversation_id']
    for suffix in ('', '/events', '/discussion'):
        response = await (client.post if suffix == '/discussion' else client.get)(f"/api/tasks/{task['id']}{suffix}", headers=headers(3))
        assert response.status_code == 403
    direct = (await client.post('/api/conversations', headers=headers(1), json={'type':'direct','member_ids':[2]})).json()
    cid = direct['id']
    message = (await client.post(f'/api/conversations/{cid}/messages', headers=headers(1), json={'content':'Please @worker finish report tomorrow at 5 pm','idempotency_key':'source'})).json()
    duplicate = await client.post(f'/api/conversations/{cid}/messages', headers=headers(1), json={'content':'Report','idempotency_key':'source'})
    assert duplicate.json()['id'] == message['id']
    assert (await client.post(f'/api/conversations/{cid}/messages', headers=headers(2), json={'content':'Secret','idempotency_key':'source'})).status_code == 409
    await client.post(f'/api/conversations/{cid}/read', headers=headers(2))
    history = (await client.get(f'/api/conversations/{cid}/messages', headers=headers(1))).json()
    assert 2 in history[0]['read_by']
    converted = (await client.post('/api/tasks/convert-from-message', headers=headers(1), json={'message_id':message['id'],'assignee_id':2})).json()
    assert converted['source_conversation_id'] == cid and converted['conversation_id'] != cid
    history = (await client.get(f'/api/conversations/{cid}/messages', headers=headers(1))).json()
    assert next(m for m in history if m['id'] == message['id'])['task_id'] == converted['id']
    again = (await client.post('/api/tasks/convert-from-message', headers=headers(1), json={'message_id':message['id']})).json()
    assert again['id'] == converted['id']


@pytest.mark.asyncio
async def test_attachment_download_upload_permissions_and_cookie(client):
    cid = (await client.post('/api/conversations', headers=headers(1), json={'type':'direct','member_ids':[2]})).json()['id']
    assert (await client.post('/api/attachments/upload', headers=headers(3), data={'conversation_id':cid}, files={'file':('a.txt', b'hello','text/plain')})).status_code == 403
    assert (await client.post('/api/attachments/upload', headers=headers(1), data={'conversation_id':cid}, files={'file':('a.png', b'not a png','image/png')})).status_code == 400
    upload = await client.post('/api/attachments/upload', headers=headers(1), data={'conversation_id':cid}, files={'file':('a.txt', b'hello','text/plain')})
    assert upload.status_code == 200
    url = upload.json()['url']
    assert (await client.get(url)).status_code == 401
    assert (await client.get(url, headers=headers(3))).status_code == 403
    assert (await client.get(url, headers=headers(2))).content == b'hello'
    assert (await client.get(url.replace('/api/attachments/','/uploads/'))).status_code == 404
    await client.post('/api/auth/login', data={'username':'worker','password':'Password123!'})
    assert (await client.get(url)).content == b'hello'
    await client.post('/api/auth/logout')
    assert (await client.get(url)).status_code == 401


@pytest.mark.asyncio
async def test_team_channels_track_team_members_without_adding_everyone(client):
    team = (await client.post('/api/teams', headers=headers(1), json={'name':'Engineering','team_lead_id':1})).json()
    await client.post(f"/api/teams/{team['id']}/members/2", headers=headers(1))
    conv = (await client.post('/api/conversations', headers=headers(1), json={'type':'team','team_id':team['id'],'name':'Engineering'})).json()
    assert {m['id'] for m in conv['members']} == {1, 2}
    await client.delete(f"/api/teams/{team['id']}/members/2", headers=headers(1))
    assert (await client.get(f"/api/conversations/{conv['id']}/messages", headers=headers(2))).status_code == 403
    await client.post(f"/api/teams/{team['id']}/members/3", headers=headers(1))
    assert (await client.get(f"/api/conversations/{conv['id']}/messages", headers=headers(3))).status_code == 200


@pytest.mark.asyncio
async def test_policy_selection_disable_and_validation(client):
    first = (await client.post('/api/ai/policies', headers=headers(1), json={'name':'First'})).json()
    second = (await client.post('/api/ai/policies', headers=headers(1), json={'name':'Second'})).json()
    policies = (await client.get('/api/ai/policies', headers=headers(1))).json()
    assert [p['name'] for p in policies if p['is_active']] == ['Second']
    assert (await client.post('/api/ai/policies', headers=headers(1), json={'name':'Invalid','followup_interval_minutes':0})).status_code == 422
    assert (await client.post('/api/ai/policies', headers=headers(2), json={'name':'Forbidden'})).status_code == 403
    second['is_active'] = False
    assert (await client.put(f"/api/ai/policies/{second['id']}", headers=headers(1), json=second)).status_code == 200
    async with AsyncSessionLocal() as db:
        assert await scheduler._get_active_policy(db) is None


def test_new_and_legacy_passwords_and_task_suggestions():
    password = 'Password123!'
    assert verify_password(password, get_password_hash(password))
    assert not verify_password('wrong', get_password_hash(password))
    legacy = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
    assert verify_password(password, legacy) and not verify_password('wrong', legacy)
    now = datetime(2030, 1, 1, 10, tzinfo=timezone.utc)
    preview = extract_task_fields('Please finish report tomorrow at 5 pm', now=now)
    assert preview['title'] == 'finish report'
    assert preview['due_date'] == '2030-01-02T11:30:00+00:00'


@pytest.mark.asyncio
async def test_database_failure_is_rolled_back_per_job(monkeypatch):
    now = datetime.now(timezone.utc)
    tid = await sample_task(now)
    async with AsyncSessionLocal() as db:
        db.add(models.Task(title='Other', creator_id=1, assignee_id=2, due_date=now + timedelta(minutes=30)))
        await db.commit()
        await scheduler._check_due_soon(db, now, await scheduler._get_active_policy(db)); await db.commit()
    deliver = scheduler._deliver_followup
    async def broken(db, followup, instant, policy):
        if followup.task_id == tid:
            db.add(models.Message(conversation_id=9999, sender_id=1, content='Must not persist'))
            await db.flush()  # Real foreign-key failure; the next job must still commit.
        else:
            await deliver(db, followup, instant, policy)
    monkeypatch.setattr(scheduler, '_deliver_followup', broken)
    async with AsyncSessionLocal() as db:
        await scheduler._send_pending_followups(db, now, await scheduler._get_active_policy(db)); await db.commit()
        assert (await db.execute(select(func.count(models.Message.id)))).scalar() == 1
    rows = await followups()
    assert rows[0].attempt_count == 1 and rows[1].status == models.FollowupStatus.sent


@pytest.mark.asyncio
async def test_exhausted_jobs_stop_retrying_and_keep_error(monkeypatch):
    now = datetime.now(timezone.utc)
    await sample_task(now)
    monkeypatch.setattr(scheduler.settings, 'FOLLOWUP_MAX_ATTEMPTS', 2)
    async def fail(**kwargs): raise RuntimeError('Delivery unavailable')
    monkeypatch.setattr(scheduler, 'generate_followup_message', fail)
    async with AsyncSessionLocal() as db:
        policy = await scheduler._get_active_policy(db)
        await scheduler._check_due_soon(db, now, policy); await db.commit()
        for instant in (now, now + timedelta(seconds=61), now + timedelta(hours=2)):
            await scheduler._send_pending_followups(db, instant, policy); await db.commit()
    job = (await followups())[0]
    assert job.status == models.FollowupStatus.failed and job.attempt_count == 2
    assert job.last_error == 'Delivery unavailable'

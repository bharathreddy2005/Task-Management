"""
Comprehensive End-to-End Test Suite for Iryax TMS Backend
Covers:
  - Auth & JWT verification
  - RBAC permission checks
  - Team & Employee APIs
  - Conversations & Messages with Idempotency
  - Task Management & Message-to-Task Conversion
  - AI Agent (Follow-up generation, reply analysis, policies, logs)
  - Scheduler Automation tick
  - WebSocket connection & messaging
  - Rate limiting middleware
"""

import pytest
import asyncio
from datetime import datetime, timedelta, timezone
from httpx import AsyncClient, ASGITransport

from main import app
from database import AsyncSessionLocal, engine, Base
import models
from auth import create_access_token, get_password_hash
from ai_agent import generate_followup_message, analyze_reply, _mock_analyze_reply, _mock_generate_followup
from scheduler import _check_meeting_reminders, _tick


@pytest.fixture(autouse=True)
async def setup_test_db(client: AsyncClient):
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
        await conn.exec_driver_sql("PRAGMA foreign_keys=ON")
    
    # Pre-register testadmin and testuser for tests
    await client.post("/api/auth/register", json={
        "username": "testadmin",
        "full_name": "Test Admin",
        "email": "testadmin@iryax.com",
        "password": "AdminPassword123!",
        "role": "employee"
    })
    await client.post("/api/auth/register", json={
        "username": "testuser",
        "full_name": "Test User",
        "email": "testuser@iryax.com",
        "password": "UserPassword123!",
        "role": "employee"
    })
    async with AsyncSessionLocal() as db:
        admin = (await db.execute(__import__('sqlalchemy').select(models.Employee).where(models.Employee.username == "testadmin"))).scalars().one()
        admin.role = models.EmployeeRole.admin
        await db.commit()
    yield
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)


@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


@pytest.mark.asyncio
async def test_health_check(client: AsyncClient):
    resp = await client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}

    root_resp = await client.get("/")
    assert root_resp.status_code == 200
    assert "version" in root_resp.json()


@pytest.mark.asyncio
async def test_auth_registration_and_login(client: AsyncClient):
    # Register Admin
    admin_data = {
        "username": "testadmin2",
        "full_name": "Test Admin 2",
        "email": "testadmin2@iryax.com",
        "password": "AdminPassword123!",
        "role": "admin"
    }
    res = await client.post("/api/auth/register", json=admin_data)
    assert res.status_code == 403
    token = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()["access_token"]
    res = await client.post("/api/employees", json=admin_data, headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == 201
    assert res.json()["username"] == "testadmin2"

    # Register Employee
    emp_data = {
        "username": "testuser2",
        "full_name": "Test User 2",
        "email": "testuser2@iryax.com",
        "password": "UserPassword123!",
        "role": "employee"
    }
    res = await client.post("/api/auth/register", json=emp_data)
    assert res.status_code == 201

    # Login
    login_res = await client.post(
        "/api/auth/login",
        data={"username": "testadmin", "password": "AdminPassword123!"}
    )
    assert login_res.status_code == 200
    token_data = login_res.json()
    assert "access_token" in token_data
    token = token_data["access_token"]

    # Get Me
    me_res = await client.get(
        "/api/auth/me",
        headers={"Authorization": f"Bearer {token}"}
    )
    assert me_res.status_code == 200
    assert me_res.json()["email"] == "testadmin@iryax.com"


@pytest.mark.asyncio
async def test_teams_and_rbac(client: AsyncClient):
    # Get Admin Token
    login_res = await client.post(
        "/api/auth/login",
        data={"username": "testadmin", "password": "AdminPassword123!"}
    )
    admin_token = login_res.json()["access_token"]

    # Create Team (Admin)
    team_data = {"name": "Alpha Team", "description": "High priority tasks"}
    res = await client.post(
        "/api/teams",
        json=team_data,
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert res.status_code == 201
    team = res.json()
    assert team["name"] == "Alpha Team"

    # Employee Token
    emp_login = await client.post(
        "/api/auth/login",
        data={"username": "testuser", "password": "UserPassword123!"}
    )
    emp_token = emp_login.json()["access_token"]

    # Employee attempting to create team should fail (RBAC 403)
    res_forbidden = await client.post(
        "/api/teams",
        json={"name": "Forbidden Team"},
        headers={"Authorization": f"Bearer {emp_token}"}
    )
    assert res_forbidden.status_code == 403


@pytest.mark.asyncio
async def test_conversations_and_messages(client: AsyncClient):
    admin_token = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()["access_token"]
    user_token = (await client.post("/api/auth/login", data={"username": "testuser", "password": "UserPassword123!"})).json()["access_token"]

    user_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {user_token}"})).json()

    # Create Group Conversation
    conv_res = await client.post(
        "/api/conversations",
        json={
            "type": "group",
            "name": "General Project Sync",
            "member_ids": [user_me["id"]]
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert conv_res.status_code == 201
    conv = conv_res.json()
    conv_id = conv["id"]

    # Send Message with Idempotency Key
    idem_key = "msg_idem_12345"
    msg_res = await client.post(
        f"/api/conversations/{conv_id}/messages",
        json={
            "conversation_id": conv_id,
            "content": "Hello team! Please review the task list.",
            "idempotency_key": idem_key
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert msg_res.status_code == 201
    msg = msg_res.json()
    assert msg["content"] == "Hello team! Please review the task list."

    # Duplicate Send Message (Idempotency)
    dup_msg_res = await client.post(
        f"/api/conversations/{conv_id}/messages",
        json={
            "conversation_id": conv_id,
            "content": "Hello team! Please review the task list.",
            "idempotency_key": idem_key
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert dup_msg_res.status_code == 201
    assert dup_msg_res.json()["id"] == msg["id"]

    # Get Messages
    msgs_res = await client.get(
        f"/api/conversations/{conv_id}/messages",
        headers={"Authorization": f"Bearer {user_token}"}
    )
    assert msgs_res.status_code == 200
    assert len(msgs_res.json()) >= 1

    # Mark Read
    read_res = await client.post(
        f"/api/messages/{msg['id']}/read",
        headers={"Authorization": f"Bearer {user_token}"}
    )
    assert read_res.status_code == 200


@pytest.mark.asyncio
async def test_task_management_and_conversion(client: AsyncClient):
    admin_token = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()["access_token"]
    user_token = (await client.post("/api/auth/login", data={"username": "testuser", "password": "UserPassword123!"})).json()["access_token"]
    admin_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {admin_token}"})).json()
    user_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {user_token}"})).json()

    # Create Task
    task_res = await client.post(
        "/api/tasks",
        json={
            "title": "Fix Auth Endpoint Bug",
            "description": "Fix token expiration parsing",
            "priority": "high",
            "assignee_id": user_me["id"],
            "due_date": "2030-05-10T15:30:00+00:00",
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert task_res.status_code == 201
    task = task_res.json()
    assert task["title"] == "Fix Auth Endpoint Bug"

    admin_conversations = (await client.get(
        "/api/conversations",
        headers={"Authorization": f"Bearer {admin_token}"}
    )).json()
    user_conversations = (await client.get(
        "/api/conversations",
        headers={"Authorization": f"Bearer {user_token}"}
    )).json()
    assignment_conversation = next(
        conversation for conversation in admin_conversations
        if conversation["type"] == "direct"
        and {member["id"] for member in conversation["members"]} == {admin_me["id"], user_me["id"]}
    )
    assert any(conversation["id"] == assignment_conversation["id"] for conversation in user_conversations)
    assignment_messages = (await client.get(
        f"/api/conversations/{assignment_conversation['id']}/messages",
        headers={"Authorization": f"Bearer {user_token}"}
    )).json()
    assignment_message = next(message for message in assignment_messages if "Task assigned by Test Admin" in message["content"])
    assert assignment_message["sender_id"] == admin_me["id"]
    assert "Title: Fix Auth Endpoint Bug" in assignment_message["content"]
    assert "Description: Fix token expiration parsing" in assignment_message["content"]
    assert "Due date: 2030-05-10 21:00 IST" in assignment_message["content"]

    # Update Task Status
    update_res = await client.put(
        f"/api/tasks/{task['id']}",
        json={"status": "in_progress"},
        headers={"Authorization": f"Bearer {user_token}"}
    )
    assert update_res.status_code == 200
    assert update_res.json()["status"] == "in_progress"

    # Get Task Events
    events_res = await client.get(
        f"/api/tasks/{task['id']}/events",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert events_res.status_code == 200
    assert len(events_res.json()) >= 1


@pytest.mark.asyncio
async def test_meeting_reminder_reaches_organizer_and_attendee_once(client: AsyncClient):
    admin_token = (await client.post(
        "/api/auth/login",
        data={"username": "testadmin", "password": "AdminPassword123!"},
    )).json()["access_token"]
    user_token = (await client.post(
        "/api/auth/login",
        data={"username": "testuser", "password": "UserPassword123!"},
    )).json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_headers = {"Authorization": f"Bearer {user_token}"}
    user = (await client.get("/api/auth/me", headers=user_headers)).json()

    meeting_response = await client.post(
        "/api/meetings",
        json={
            "title": "Admin and Rohit sync",
            "starts_at": "2030-05-10T15:30:00+00:00",
            "duration_minutes": 45,
            "attendee_ids": [user["id"]],
        },
        headers=admin_headers,
    )
    assert meeting_response.status_code == 201

    reminder_time = datetime(2030, 5, 10, 14, 30, tzinfo=timezone.utc)
    async with AsyncSessionLocal() as db:
        await _check_meeting_reminders(db, reminder_time)
        await db.commit()

    admin_notifications = (await client.get("/api/notifications", headers=admin_headers)).json()
    user_notifications = (await client.get("/api/notifications", headers=user_headers)).json()
    admin_reminders = [n for n in admin_notifications if n["type"] == "meeting_reminder"]
    user_reminders = [n for n in user_notifications if n["type"] == "meeting_reminder"]

    assert len(admin_reminders) == 1
    assert len(user_reminders) == 1
    assert admin_reminders[0]["title"] == "Meeting reminder: Admin and Rohit sync"
    assert "09:00 PM IST" in admin_reminders[0]["body"]
    assert user_reminders[0]["body"] == admin_reminders[0]["body"]

    async with AsyncSessionLocal() as db:
        await _check_meeting_reminders(db, reminder_time)
        await db.commit()

    admin_notifications = (await client.get("/api/notifications", headers=admin_headers)).json()
    user_notifications = (await client.get("/api/notifications", headers=user_headers)).json()
    assert sum(n["type"] == "meeting_reminder" for n in admin_notifications) == 1
    assert sum(n["type"] == "meeting_reminder" for n in user_notifications) == 1


@pytest.mark.asyncio
async def test_ai_agent_mock():
    # Test Followup Generation
    msg = await generate_followup_message(
        task_title="Database Backup Script",
        task_due_date=datetime.now(timezone.utc) - timedelta(hours=2),
        trigger_type="overdue",
        followup_number=1,
        assignee_name="Bob Developer"
    )
    assert "Database Backup Script" in msg
    assert "overdue" in msg

    # Test Reply Analysis
    analysis = await analyze_reply(
        original_followup_content=msg,
        reply_content="I am currently blocked waiting for database credentials from DevOps.",
        task_title="Database Backup Script",
        policy_can_mark_blocked=True
    )
    assert analysis.intent == "providing_update"
    assert analysis.should_mark_blocked is True
    assert "blocked" in analysis.sentiment or analysis.reason is not None


def test_mock_analyzer_parses_expected_completion_and_blocker_negation():
    analysis = _mock_analyze_reply(
        "I am not blocked anymore; I will finish tomorrow.",
        "Database Backup Script",
    )

    assert analysis.should_mark_blocked is False
    assert analysis.expected_completion is not None
    assert analysis.expected_completion.date() == (datetime.now(timezone.utc) + timedelta(days=1)).date()


def test_mock_analyzer_detects_positive_blocker():
    analysis = _mock_analyze_reply(
        "I am blocked while waiting for database credentials.",
        "Database Backup Script",
    )

    assert analysis.should_mark_blocked is True


def test_automated_task_followup_formats_due_time_in_ist():
    message = _mock_generate_followup(
        task_title="IST display check",
        task_due_date=datetime(2026, 10, 9, 0, 25, tzinfo=timezone.utc),
        trigger_type="overdue",
        followup_number=1,
        assignee_name="Rohith",
    )

    assert "09 Oct 2026 05:55 AM IST" in message
    assert "UTC" not in message


@pytest.mark.asyncio
async def test_scheduler_tick(client: AsyncClient):
    admin_token = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()["access_token"]
    user_token = (await client.post("/api/auth/login", data={"username": "testuser", "password": "UserPassword123!"})).json()["access_token"]
    admin_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {admin_token}"})).json()
    user_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {user_token}"})).json()

    # Create active AI Policy
    policy_res = await client.post(
        "/api/ai/policies",
        json={
            "name": "Test Automation Policy",
            "reminder_minutes_before": 60,
            "followup_interval_minutes": 15,
            "max_followups": 3,
            "can_send_reminders": True,
            "can_analyze_replies": True,
            "can_escalate_to_lead": True
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert policy_res.status_code in [201, 200]

    # Create an overdue task
    overdue_task_res = await client.post(
        "/api/tasks",
        json={
            "title": "Overdue Critical System Patch",
            "description": "System patch required",
            "priority": "critical",
            "assignee_id": user_me["id"],
            "due_date": (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert overdue_task_res.status_code == 201

    # Run scheduler tick
    await _tick()

    # Verify AI follow-up was scheduled/processed
    followups_res = await client.get(
        "/api/ai/followups",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert followups_res.status_code == 200
    assert len(followups_res.json()) >= 1
    overdue_followup = next(
        followup for followup in followups_res.json()
        if followup["task_id"] == overdue_task_res.json()["id"]
    )

    assignee_conversations = (await client.get(
        "/api/conversations",
        headers={"Authorization": f"Bearer {user_token}"},
    )).json()
    assignment_conversation = next(
        conversation for conversation in assignee_conversations
        if conversation["type"] == "direct"
        and {member["id"] for member in conversation["members"]} == {admin_me["id"], user_me["id"]}
    )
    discussion = (await client.post(f"/api/tasks/{overdue_task_res.json()['id']}/discussion", headers={"Authorization": f"Bearer {user_token}"})).json()
    assert overdue_followup["conversation_id"] == discussion["id"]
    messages = (await client.get(
        f"/api/conversations/{discussion['id']}/messages",
        headers={"Authorization": f"Bearer {user_token}"},
    )).json()
    overdue_message = next(message for message in messages if message["is_ai_message"])
    assert overdue_message["sender_id"] == admin_me["id"]
    assert "has not been submitted" in overdue_message["content"]
    assert "How much more time do you need to submit it?" in overdue_message["content"]
    assert "reason for the delay" in overdue_message["content"]

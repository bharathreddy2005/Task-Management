"""Policy enforcement, reply deduplication and staged escalation live outside the model."""
import json
from datetime import datetime, timedelta, timezone
from sqlalchemy import select, and_
from ai_agent import analyze_reply, PROMPT_VERSION
from outbox import TransactionalEvents
from task_links import ensure_task_conversation
import models


def utc(value):
    if value is None: return None
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def stopped(task):
    return task.is_exempt or task.is_blocked or task.acceptance_status == 'rejected' or task.status in (
        models.TaskStatus.completed, models.TaskStatus.cancelled, models.TaskStatus.blocked)


async def notify(db, employee_id, task, title, body, kind='ai_followup', conversation_id=None, message_id=None):
    db.add(models.Notification(employee_id=employee_id, type=models.NotificationType(kind),
        title=title, body=body[:1500], task_id=task.id, conversation_id=conversation_id, message_id=message_id))
    await TransactionalEvents(db).send_to_employee(employee_id, 'notification.new', {
        'type':kind, 'title':title, 'message':body[:300], 'task_id':task.id,
        'conversation_id':conversation_id, 'message_id':message_id})


async def analyze_pending_replies(db, now, policy):
    if not policy or not policy.is_active or not policy.can_analyze_replies: return
    followups = (await db.execute(select(models.AIFollowup).where(
        models.AIFollowup.status.in_([models.FollowupStatus.sent, models.FollowupStatus.responded]),
        models.AIFollowup.conversation_id.isnot(None), models.AIFollowup.sent_at.isnot(None))
        .order_by(models.AIFollowup.sent_at.desc(), models.AIFollowup.id.desc()).limit(100))).scalars().all()
    handled = 0
    for followup in followups:
        if handled >= 20: break
        async with db.begin_nested():
            task = (await db.execute(select(models.Task).where(models.Task.id==followup.task_id).with_for_update())).scalars().first()
            if not task or task.is_exempt or task.status in (models.TaskStatus.completed, models.TaskStatus.cancelled): continue
            if not task.assignee_id or utc(followup.deadline_at) != utc(task.due_date): continue
            consumed = select(models.AIReplyAnalysis.message_id).where(models.AIReplyAnalysis.task_id == task.id)
            reply = (await db.execute(select(models.Message).where(
                models.Message.conversation_id == followup.conversation_id,
                models.Message.sender_id == task.assignee_id, models.Message.is_ai_message == False,
                models.Message.is_deleted == False, models.Message.created_at > followup.sent_at,
                ~models.Message.id.in_(consumed)).order_by(models.Message.created_at, models.Message.id).limit(1))).scalars().first()
            if not reply: continue
            from redis_client import redis_service
            from config import settings
            if not await redis_service.check_rate_limit('ai:operations',settings.RATE_LIMIT_AI_PER_MINUTE): break
            original = await db.get(models.Message, followup.message_id) if followup.message_id else None
            analysis = await analyze_reply(original.content if original else '', reply.content or '', task.title,
                policy_can_mark_blocked=policy.can_mark_blocked, now=now)
            payload = analysis.model_dump(mode='json')
            record = models.AIReplyAnalysis(task_id=task.id, message_id=reply.id, followup_id=followup.id,
                payload=json.dumps(payload), backend=analysis.backend, needs_review=analysis.needs_review)
            db.add(record); await db.flush()
            # A single response resolves earlier follow-ups for this same deadline occurrence.
            siblings = (await db.execute(select(models.AIFollowup).where(
                models.AIFollowup.task_id == task.id, models.AIFollowup.deadline_at == task.due_date,
                models.AIFollowup.trigger_type.in_(['reminder','overdue']),
                models.AIFollowup.sent_at <= reply.created_at))).scalars().all()
            for item in siblings:
                item.status = models.FollowupStatus.responded
                item.responded_at = now
            followup.response_message_id = reply.id
            followup.extracted_reason = analysis.reason
            followup.extracted_expected_completion = analysis.expected_completion
            followup.response_sentiment = analysis.sentiment
            changed = False
            if analysis.should_mark_blocked and policy.can_mark_blocked and analysis.confidence >= .85 and not analysis.needs_review:
                task.is_blocked = True; task.blocked_reason = analysis.reason; changed = True
                db.add(models.TaskEvent(task_id=task.id, event_type='task_marked_blocked_by_ai',
                    payload=json.dumps({'analysis_id':record.id,'reason':analysis.reason,'policy_id':policy.id})))
                pending = (await db.execute(select(models.AIFollowup).where(models.AIFollowup.task_id == task.id,
                    models.AIFollowup.status == models.FollowupStatus.pending))).scalars().all()
                for item in pending: item.status = models.FollowupStatus.cancelled
            if analysis.expected_completion and not analysis.needs_review:
                task.expected_completion = analysis.expected_completion; changed = True
            db.add(models.AIActivityLog(action='reply_analyzed', task_id=task.id, employee_id=task.assignee_id,
                followup_id=followup.id, details=json.dumps({**payload,'analysis_id':record.id,'response_message_id':reply.id,
                    'policy_id':policy.id,'prompt_version':PROMPT_VERSION,'blocked_applied':bool(changed and task.is_blocked)}),
                rule_applied=policy.name, agent_model=analysis.backend))
            events = TransactionalEvents(db)
            if changed:
                await events.broadcast_to_conversation(followup.conversation_id, 'task.updated', {'task_id':task.id,
                    'is_blocked':task.is_blocked,'expected_completion':utc(task.expected_completion).isoformat() if task.expected_completion else None})
                await events.send_to_employee(task.assignee_id,'task.updated',{'task_id':task.id})
            # Lead notification itself is a policy-controlled automated action.
            team = await db.get(models.Team, task.team_id) if task.team_id else None
            lead = await db.get(models.Employee, team.team_lead_id) if team and team.team_lead_id else None
            if policy.can_send_reminders and policy.can_escalate_to_lead and lead and lead.is_active:
                await notify(db, lead.id, task, 'Task reply needs review' if analysis.needs_review else 'Task reply update',
                    analysis.summary, conversation_id=followup.conversation_id)
            if analysis.should_escalate and policy.can_send_reminders and not stopped(task):
                await escalate_to_lead(db, task, policy, followup.followup_number, now)
            handled += 1


async def response_wait_until(db, task, policy):
    records = (await db.execute(select(models.AIFollowup).where(models.AIFollowup.task_id == task.id,
        models.AIFollowup.deadline_at == task.due_date, models.AIFollowup.responded_at.isnot(None))
        .order_by(models.AIFollowup.responded_at.desc()).limit(1))).scalars().first()
    if not records: return None
    grace = utc(records.responded_at) + timedelta(minutes=policy.response_grace_minutes)
    return max(grace, utc(task.expected_completion)) if task.expected_completion else grace


async def escalate_to_lead(db, task, policy, sent_count, now):
    if not policy or not policy.is_active or not policy.can_send_reminders or not policy.can_escalate_to_lead or stopped(task): return
    if not task.team_id or not task.due_date: return
    team = await db.get(models.Team, task.team_id)
    lead = await db.get(models.Employee, team.team_lead_id) if team and team.team_lead_id else None
    if not lead or not lead.is_active: return
    key = f'escalation:{task.id}:{utc(task.due_date).isoformat()}:lead'
    if (await db.execute(select(models.AIFollowup.id).where(models.AIFollowup.idempotency_key == key))).first(): return
    conv = await ensure_task_conversation(db, task)
    followup = models.AIFollowup(task_id=task.id, conversation_id=conv.id, trigger_type='escalation',
        followup_number=sent_count+1, status=models.FollowupStatus.escalated, idempotency_key=key,
        scheduled_at=now, sent_at=now, deadline_at=task.due_date)
    db.add(followup); await db.flush()
    task.is_escalated = True; task.escalation_tier = 'lead'
    body = f'Automated Task Assistant: "{task.title}" is overdue after {sent_count} follow-up(s). Please review the task and employee response.'
    db.add(models.TaskEvent(task_id=task.id,event_type='task_escalated',payload=json.dumps({'tier':'lead','recipient_id':lead.id,'policy_id':policy.id})))
    db.add(models.AIActivityLog(action='escalated_to_lead',task_id=task.id,employee_id=lead.id,followup_id=followup.id,
        details=json.dumps({'recipient_id':lead.id,'followup_count':sent_count,'policy_id':policy.id,'prompt_version':PROMPT_VERSION}),
        rule_applied=policy.name,agent_model='policy-engine'))
    await notify(db, lead.id, task, 'Team Lead escalation', body, kind='escalation', conversation_id=conv.id)
    await TransactionalEvents(db).broadcast_to_conversation(conv.id,'task.updated',{'task_id':task.id,'escalation_tier':'lead'})


async def check_admin_escalations(db, now, policy):
    if not policy or not policy.is_active or not policy.can_send_reminders or not policy.can_escalate_to_admin or not policy.can_escalate_to_lead: return
    leads = (await db.execute(select(models.AIFollowup).where(models.AIFollowup.trigger_type == 'escalation',
        models.AIFollowup.status == models.FollowupStatus.escalated))).scalars().all()
    for lead in leads:
        task = await db.get(models.Task, lead.task_id)
        if not task or stopped(task) or utc(lead.deadline_at) != utc(task.due_date): continue
        if now < utc(lead.sent_at) + timedelta(minutes=policy.admin_escalation_delay_minutes): continue
        conv = await ensure_task_conversation(db, task)
        # A reply after lead escalation cancels the no-response path, including when analysis is disabled.
        replied = (await db.execute(select(models.Message.id).where(models.Message.conversation_id == conv.id,
            models.Message.sender_id == task.assignee_id, models.Message.is_ai_message == False,
            models.Message.is_deleted == False, models.Message.created_at > lead.sent_at).limit(1))).first()
        if replied: continue
        key = f'escalation:{task.id}:{utc(task.due_date).isoformat()}:admin'
        if (await db.execute(select(models.AIFollowup.id).where(models.AIFollowup.idempotency_key == key))).first(): continue
        admins = (await db.execute(select(models.Employee).where(models.Employee.role == models.EmployeeRole.admin,
            models.Employee.is_active == True))).scalars().all()
        if not admins: continue
        followup = models.AIFollowup(task_id=task.id,conversation_id=conv.id,trigger_type='admin_escalation',
            followup_number=lead.followup_number+1,status=models.FollowupStatus.escalated,idempotency_key=key,
            scheduled_at=now,sent_at=now,deadline_at=task.due_date)
        db.add(followup); await db.flush()
        task.is_escalated=True; task.escalation_tier='admin'
        body = f'Automated Task Assistant: "{task.title}" has no employee response after Team Lead escalation. Please review.'
        db.add(models.TaskEvent(task_id=task.id,event_type='task_escalated',payload=json.dumps({'tier':'admin','policy_id':policy.id})))
        db.add(models.AIActivityLog(action='escalated_to_admin',task_id=task.id,followup_id=followup.id,
            details=json.dumps({'recipient_ids':[a.id for a in admins],'policy_id':policy.id,'prompt_version':PROMPT_VERSION}),
            rule_applied=policy.name,agent_model='policy-engine'))
        for admin in admins: await notify(db,admin.id,task,'Admin escalation',body,kind='escalation',conversation_id=conv.id)
        await TransactionalEvents(db).broadcast_to_conversation(conv.id,'task.updated',{'task_id':task.id,'escalation_tier':'admin'})

"""
Iryax TMS - Background Scheduler (Weeks 6-7)

Automation engine that runs every SCHEDULER_INTERVAL_SECONDS:
  1. TASK_DUE_SOON  - detect and schedule reminder follow-ups
  2. TASK_OVERDUE   - detect and schedule overdue follow-ups
  3. SEND_FOLLOWUPS - deliver pending AI follow-up messages
  4. ANALYZE_REPLIES - analyze employee replies via AI agent
  5. ESCALATION     - escalate to team lead / admin

All actions use idempotency keys to prevent duplicate messages on restart.
All AI actions are logged in ai_activity_logs for auditing.
"""

import asyncio
import json
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.future import select
from sqlalchemy import and_, func
from sqlalchemy.orm import selectinload

from config import settings
from database import AsyncSessionLocal
import models
from outbox import TransactionalEvents, lock_scheduler, dispatch_outbox
from task_links import ensure_task_conversation
from ai_agent import generate_followup_message, analyze_reply, PROMPT_VERSION
from ai_workflow import analyze_pending_replies, escalate_to_lead, check_admin_escalations, response_wait_until

logger = logging.getLogger("scheduler")


def _make_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


async def run_scheduler():
    logger.info("Iryax TMS scheduler started (interval=%ds)", settings.SCHEDULER_INTERVAL_SECONDS)
    while True:
        try:
            await _tick()
        except Exception:
            logger.exception("Scheduler tick error")
        await asyncio.sleep(settings.SCHEDULER_INTERVAL_SECONDS)


async def _tick():
    now = datetime.now(timezone.utc)
    async with AsyncSessionLocal() as db:
        if not await lock_scheduler(db):
            return
        policy = await _get_active_policy(db)
        await _analyze_pending_replies(db, now, policy)
        await _check_due_soon(db, now, policy)
        await _check_overdue(db, now, policy)
        await _send_pending_followups(db, now, policy)
        await check_admin_escalations(db, now, policy)
        await _check_meeting_reminders(db, now)
        await db.commit()
    await dispatch_outbox()


async def _check_meeting_reminders(db, now: datetime):
    reminder_window_end = now + timedelta(hours=1)
    result = await db.execute(
        select(models.Meeting)
        .options(selectinload(models.Meeting.attendees))
        .where(
            and_(
                models.Meeting.starts_at > now,
                models.Meeting.starts_at <= reminder_window_end,
                models.Meeting.reminder_sent_at.is_(None),
            )
        )
    )

    for meeting in result.scalars().unique().all():
        attendee_ids = {meeting.organizer_id}
        attendee_ids.update(attendee.employee_id for attendee in meeting.attendees)
        starts_at = _make_utc(meeting.starts_at)
        starts_at_ist = starts_at.astimezone(timezone(timedelta(hours=5, minutes=30)))
        body = f"{meeting.title} starts at {starts_at_ist:%Y-%m-%d %I:%M %p} IST (in about one hour)."

        for employee_id in attendee_ids:
            db.add(models.Notification(
                employee_id=employee_id,
                type=models.NotificationType.meeting_reminder,
                title=f"Meeting reminder: {meeting.title}",
                body=body,
            ))
            await TransactionalEvents(db).send_to_employee(employee_id, "notification.new", {
                "type": "info",
                "title": f"Meeting reminder: {meeting.title}",
                "message": body,
            })

        meeting.reminder_sent_at = now


# ─────────────────────────── POLICY ──────────────────────────

async def _get_active_policy(db) -> Optional[models.AIPolicy]:
    result = await db.execute(
        select(models.AIPolicy).where(models.AIPolicy.is_active == True).order_by(models.AIPolicy.updated_at.desc(), models.AIPolicy.id.desc()).limit(1)
    )
    return result.scalars().first()


# ─────────────────────────── DUE SOON ────────────────────────

async def _check_due_soon(db, now: datetime, policy: Optional[models.AIPolicy]):
    if not policy or not policy.can_send_reminders:
        return

    window_end = now + timedelta(minutes=policy.reminder_minutes_before)

    tasks_result = await db.execute(
        select(models.Task).where(
            and_(
                models.Task.status.in_([models.TaskStatus.pending, models.TaskStatus.in_progress]),
                models.Task.due_date.isnot(None),
                models.Task.due_date > now,
                models.Task.due_date <= window_end,
            )
        )
    )
    for task in tasks_result.scalars().all():
        if task.is_exempt or task.is_blocked or task.acceptance_status == "rejected" or task.status in [models.TaskStatus.completed, models.TaskStatus.cancelled, models.TaskStatus.blocked]:
            continue

        idem_key = f"due_soon:{task.id}:{_make_utc(task.due_date).isoformat()}"
        if await _followup_exists(db, idem_key):
            continue

        db.add(models.TaskEvent(
            task_id=task.id,
            event_type="task_due_soon",
            payload=json.dumps({"due_date": task.due_date.isoformat()}),
        ))
        db.add(models.AIFollowup(
            task_id=task.id,
            trigger_type="reminder",
            followup_number=1,
            status=models.FollowupStatus.pending,
            idempotency_key=idem_key,
            scheduled_at=now,
            deadline_at=task.due_date,
        ))
        logger.info("Scheduled DUE_SOON reminder for task %d", task.id)


# ─────────────────────────── OVERDUE ─────────────────────────

async def _check_overdue(db, now: datetime, policy: Optional[models.AIPolicy]):
    if not policy or not policy.can_send_reminders:
        return

    tasks_result = await db.execute(
        select(models.Task).where(
            and_(
                models.Task.status.in_([models.TaskStatus.pending, models.TaskStatus.in_progress]),
                models.Task.due_date.isnot(None),
                models.Task.due_date < now,
            )
        )
    )

    for task in tasks_result.scalars().all():
        # Do not badger on blocked or finished tasks
        if task.is_exempt or task.is_blocked or task.acceptance_status == "rejected" or task.status in [models.TaskStatus.completed, models.TaskStatus.cancelled, models.TaskStatus.blocked]:
            continue

        followups_result = await db.execute(
            select(models.AIFollowup).where(models.AIFollowup.task_id == task.id, models.AIFollowup.deadline_at == task.due_date)
        )
        followups = followups_result.scalars().all()

        # If already escalated to lead or admin, do not schedule more reminders or repeat escalations
        if any(f.trigger_type in ["escalation", "admin_escalation"] for f in followups):
            continue

        sent_count = sum(
            1 for f in followups
            if f.trigger_type == "overdue" and f.status in [
                models.FollowupStatus.sent,
                models.FollowupStatus.responded,
                models.FollowupStatus.escalated,
            ]
        )
        unanswered_count=sum(1 for f in followups if f.trigger_type=='overdue' and f.status==models.FollowupStatus.sent)


        # Throttle: check time since last sent followup
        sent_followups = [f for f in followups if f.sent_at]
        if sent_followups:
            last = max(sent_followups, key=lambda f: _make_utc(f.sent_at))
            next_time = _make_utc(last.sent_at) + timedelta(minutes=policy.followup_interval_minutes)
            if now < next_time:
                continue

        waiting_until = await response_wait_until(db, task, policy)
        if waiting_until and now < waiting_until:
            continue
        if policy.can_escalate_to_lead and unanswered_count >= policy.escalate_after_followups:
            await _handle_escalation(db, task, policy, sent_count, now)
            continue
        if sent_count >= policy.max_followups:
            continue
        idem_key = f"overdue:{task.id}:{_make_utc(task.due_date).isoformat()}:{sent_count + 1}"
        if await _followup_exists(db, idem_key):
            continue

        db.add(models.TaskEvent(
            task_id=task.id,
            event_type="task_overdue",
            payload=json.dumps({"followup_number": sent_count + 1}),
        ))
        db.add(models.AIFollowup(
            task_id=task.id,
            trigger_type="overdue",
            followup_number=sent_count + 1,
            status=models.FollowupStatus.pending,
            idempotency_key=idem_key,
            scheduled_at=now,
            deadline_at=task.due_date,
        ))
        logger.info("Scheduled OVERDUE followup #%d for task %d", sent_count + 1, task.id)


# ─────────────────────────── SEND FOLLOWUPS ──────────────────

async def _send_pending_followups(db, now: datetime, policy: Optional[models.AIPolicy]):
    result = await db.execute(
        select(models.AIFollowup).where(
            and_(
                models.AIFollowup.status == models.FollowupStatus.pending,
                models.AIFollowup.scheduled_at <= now,
            )
        ).limit(50)
    )
    for followup in result.scalars().all():
        followup_id = followup.id
        from redis_client import redis_service
        if not await redis_service.check_rate_limit('ai:operations',settings.RATE_LIMIT_AI_PER_MINUTE):
            followup.scheduled_at=now+timedelta(minutes=1)
            continue
        try:
            async with db.begin_nested():
                await _deliver_followup(db, followup, now, policy)
                await db.flush()
        except Exception as exc:
            logger.exception("Error delivering followup %d", followup_id)
            followup = await db.get(models.AIFollowup, followup_id)
            followup.attempt_count += 1
            followup.last_error = str(exc)[:1000]
            if followup.attempt_count >= settings.FOLLOWUP_MAX_ATTEMPTS:
                followup.status = models.FollowupStatus.failed
            else:
                followup.scheduled_at = now + timedelta(seconds=min(3600, 60 * 2 ** (followup.attempt_count - 1)))
            await db.flush()


async def _deliver_followup(db, followup: models.AIFollowup, now: datetime, policy=None):
    task_result = await db.execute(select(models.Task).where(models.Task.id == followup.task_id).with_for_update())
    task = task_result.scalars().first()
    if not task:
        followup.status = models.FollowupStatus.cancelled
        return

    if policy is None:
        policy = await _get_active_policy(db)
    # Authorization and stop rules are evaluated again at delivery time.
    deadline_changed = followup.deadline_at is not None and _make_utc(followup.deadline_at) != _make_utc(task.due_date)
    if (not policy or not policy.can_send_reminders or task.is_exempt or task.is_blocked
            or task.acceptance_status == "rejected" or deadline_changed
            or task.status in [models.TaskStatus.completed, models.TaskStatus.cancelled, models.TaskStatus.blocked]):
        followup.status = models.FollowupStatus.cancelled
        followup.sent_at = now
        logger.info("Cancelled followup %d: task %d is %s", followup.id, task.id, task.status)
        return

    # Resolve or create the task conversation
    conv = await _get_or_create_task_conversation(db, task)
    if not conv:
        logger.warning("No conversation for task %d, skipping followup", task.id)
        return
    followup.conversation_id = conv.id

    # Resolve assignee name
    assignee_name = "Team"
    if task.assignee_id:
        emp_result = await db.execute(
            select(models.Employee).where(models.Employee.id == task.assignee_id)
        )
        emp = emp_result.scalars().first()
        if emp:
            assignee_name = emp.full_name

    # Generate message content via AI agent
    content = await generate_followup_message(
        task_title=task.title,
        task_due_date=task.due_date,
        trigger_type=followup.trigger_type,
        followup_number=followup.followup_number,
        assignee_name=assignee_name,
    )

    # Idempotent message creation
    msg_idem_key = f"ai_msg:{followup.idempotency_key}"
    existing_msg_result = await db.execute(
        select(models.Message).where(models.Message.idempotency_key == msg_idem_key)
    )
    if existing_msg_result.scalars().first():
        followup.status = models.FollowupStatus.sent
        followup.sent_at = now
        return

    sender_id = task.creator_id or task.assignee_id
    message = models.Message(
        conversation_id=conv.id,
        sender_id=sender_id,
        content=content,
        is_ai_message=True,
        task_id=task.id,
        idempotency_key=msg_idem_key,
    )
    db.add(message)
    await db.flush()

    followup.message_id = message.id
    followup.status = models.FollowupStatus.sent
    followup.sent_at = now
    followup.last_error = None

    # Audit log
    db.add(models.AIActivityLog(
        action="followup_sent",
        task_id=task.id,
        followup_id=followup.id,
        details=json.dumps({
            "trigger_type": followup.trigger_type,
            "followup_number": followup.followup_number,
            "content_preview": content[:100],
            "prompt_version": PROMPT_VERSION,
            "provider_backend": getattr(content, "backend", settings.AI_MODEL),
            "fallback_reason": getattr(content, "fallback_reason", None),
            "policy_id": policy.id,
        }),
        rule_applied=policy.name,
        agent_model=getattr(content, "backend", settings.AI_MODEL),
    ))

    # Notify assignee
    if task.assignee_id:
        db.add(models.Notification(
            employee_id=task.assignee_id,
            type=models.NotificationType.ai_followup,
            title="AI Follow-up: Task Reminder",
            body=content[:200],
            conversation_id=conv.id,
            task_id=task.id,
            message_id=message.id,
        ))
        await TransactionalEvents(db).send_to_employee(task.assignee_id, "notification.new", {
            "type": "ai_followup",
            "task_id": task.id,
            "conversation_id": conv.id,
            "message_id": message.id,
            "sender_id": sender_id,
            "title": "Task Assistant reminder",
            "message": content[:100],
        })

    # Broadcast message to conversation
    await TransactionalEvents(db).broadcast_to_conversation(conv.id, "message.new", {
        "id": message.id,
        "conversation_id": conv.id,
        "sender_id": sender_id,
        "content": content,
        "is_ai_message": True,
        "task_id": task.id,
        "created_at": now.isoformat(),
        "is_deleted": False,
    })

    logger.info("Delivered AI followup %d for task %d", followup.id, task.id)


# ─────────────────────────── ANALYZE REPLIES ─────────────────

async def _analyze_pending_replies(db, now, policy):
    await analyze_pending_replies(db, now, policy)


async def _handle_escalation(db, task, policy, sent_count, now):
    await escalate_to_lead(db, task, policy, sent_count, now)


async def _followup_exists(db, idempotency_key: str) -> bool:
    result = await db.execute(
        select(models.AIFollowup).where(models.AIFollowup.idempotency_key == idempotency_key)
    )
    existing = result.scalars().first()
    if existing and existing.status == models.FollowupStatus.cancelled and existing.trigger_type in ("reminder", "overdue"):
        # Pausing and resuming rules reuses the occurrence's unique row, never creates another message.
        existing.status = models.FollowupStatus.pending
        existing.scheduled_at = models.utcnow()
        existing.attempt_count = 0
        existing.last_error = None
    return existing is not None


async def _get_or_create_task_conversation(db, task):
    return await ensure_task_conversation(db, task)

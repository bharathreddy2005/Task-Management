"""
Iryax TMS - Tasks Router
POST /api/tasks
GET  /api/tasks
GET  /api/tasks/{id}
PUT  /api/tasks/{id}
DELETE /api/tasks/{id}
GET  /api/tasks/{id}/events
POST /api/messages/{id}/convert-to-task
"""

import json
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from sqlalchemy import and_, func, or_, update
from datetime import datetime, timedelta, timezone
from typing import Optional

from database import get_db
import models
import schemas
from auth import get_current_active_employee
from ws_manager import manager
from permissions import require_task_access
from task_links import ensure_task_conversation

router = APIRouter(prefix="/api/tasks", tags=["tasks"])
INDIA_STANDARD_TIME = timezone(timedelta(hours=5, minutes=30), name="IST")


@router.post("", response_model=schemas.TaskOut, status_code=201)
async def create_task(
    task_in: schemas.TaskCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    if current.role != models.EmployeeRole.admin:
        raise HTTPException(status_code=403, detail="Only administrators have full access to create and assign tasks.")

    task_data = task_in.model_dump(exclude={'tags'})
    assignee_id = task_data.get("assignee_id")
    acceptance_status = "pending" if (assignee_id and assignee_id != current.id) else "accepted"
    task = models.Task(
        creator_id=current.id,
        acceptance_status=acceptance_status,
        **task_data
    )
    db.add(task)
    await db.flush()

    discussion = await ensure_task_conversation(db, task)

    # Record creation event
    event = models.TaskEvent(
        task_id=task.id,
        event_type="task_created",
        payload=json.dumps({"title": task.title}),
        actor_id=current.id
    )
    db.add(event)

    # If assignee is specified, create a notification for them
    if task.assignee_id:
        notif = models.Notification(
            employee_id=task.assignee_id,
            type=models.NotificationType.task_assigned,
            title="New Task Assigned",
            body=f"{current.full_name or current.username} assigned you: {task.title}",
            task_id=task.id
        )
        db.add(notif)

    assignment_conversation = None
    assignment_message = None
    if task.assignee_id and task.assignee_id != current.id:
        member_ids = {current.id, task.assignee_id}
        direct_conversation_ids = (
            select(models.ConversationMember.conversation_id)
            .where(models.ConversationMember.employee_id.in_(member_ids))
            .group_by(models.ConversationMember.conversation_id)
            .having(func.count(models.ConversationMember.employee_id) == len(member_ids))
            .subquery()
        )
        conversation_result = await db.execute(
            select(models.Conversation)
            .join(direct_conversation_ids, models.Conversation.id == direct_conversation_ids.c.conversation_id)
            .where(models.Conversation.type == models.ConversationType.direct)
        )
        assignment_conversation = conversation_result.scalars().first()

        if not assignment_conversation:
            assignment_conversation = models.Conversation(
                type=models.ConversationType.direct,
                created_by_id=current.id,
            )
            db.add(assignment_conversation)
            await db.flush()
            for employee_id in member_ids:
                db.add(models.ConversationMember(
                    conversation_id=assignment_conversation.id,
                    employee_id=employee_id,
                ))

        due_date = task.due_date
        if due_date and due_date.tzinfo is None:
            due_date = due_date.replace(tzinfo=timezone.utc)
        due_date_text = due_date.astimezone(INDIA_STANDARD_TIME).strftime("%Y-%m-%d %H:%M %Z") if due_date else "Not set"
        sender_name = current.full_name or current.username
        assignment_message = models.Message(
            conversation_id=assignment_conversation.id,
            sender_id=current.id,
            content=(
                f"Task assigned by {sender_name}\n"
                f"Title: {task.title}\n"
                f"Description: {task.description or 'No description'}\n"
                f"Status: {task.status.value.replace('_', ' ').title()}\n"
                f"Priority: {task.priority.value.title()}\n"
                f"Due date: {due_date_text}"
            ),
        )
        assignment_message.task_id = task.id
        db.add(assignment_message)
        assignment_conversation.updated_at = datetime.now(timezone.utc)
        await db.flush()
        db.add(models.Notification(
            employee_id=task.assignee_id,
            type=models.NotificationType.message,
            title=f"New message from {sender_name}",
            body=assignment_message.content[:150],
            conversation_id=assignment_conversation.id,
            message_id=assignment_message.id,
        ))

    await db.commit()

    assignment_message_out = None
    if assignment_message:
        message_result = await db.execute(
            select(models.Message)
            .options(selectinload(models.Message.sender))
            .where(models.Message.id == assignment_message.id)
        )
        assignment_message_out = message_result.scalars().first()

    result = await db.execute(
        select(models.Task)
        .options(
            selectinload(models.Task.assignee),
            selectinload(models.Task.creator), selectinload(models.Task.conversation)
        )
        .where(models.Task.id == task.id)
    )
    saved_task = result.scalars().first()

    # Broadcast real-time WebSocket events to assignee
    if saved_task and saved_task.assignee_id:
        ws_payload = {
            "id": saved_task.id,
            "title": saved_task.title,
            "description": saved_task.description,
            "status": saved_task.status.value,
            "priority": saved_task.priority.value,
            "assignee_id": saved_task.assignee_id,
            "creator_id": saved_task.creator_id,
            "due_date": saved_task.due_date.isoformat() if saved_task.due_date else None,
            "created_at": saved_task.created_at.isoformat() if saved_task.created_at else None,
            "assignee": {
                "id": saved_task.assignee.id,
                "username": saved_task.assignee.username,
                "full_name": saved_task.assignee.full_name,
            } if saved_task.assignee else None,
            "creator": {
                "id": saved_task.creator.id,
                "username": saved_task.creator.username,
                "full_name": saved_task.creator.full_name,
            } if saved_task.creator else None,
        }
        await manager.send_to_employee(saved_task.assignee_id, "task.created", ws_payload)
        await manager.send_to_employee(saved_task.assignee_id, "notification.new", {
            "title": "New Task Assigned",
            "message": f"{current.full_name or current.username} assigned you: {saved_task.title}",
            "type": "task",
            "task_id": saved_task.id
        })

    if assignment_conversation and assignment_message_out and saved_task and saved_task.assignee_id:
        message_payload = schemas.MessageOut.model_validate(assignment_message_out).model_dump(mode="json")
        await manager.broadcast_to_conversation(assignment_conversation.id, "message.new", message_payload)
        await manager.send_to_employee(saved_task.assignee_id, "notification.new", {
            "type": "chat",
            "title": f"New message from {current.full_name or current.username}",
            "message": assignment_message_out.content[:100],
            "conversation_id": assignment_conversation.id,
            "message_id": assignment_message_out.id,
            "sender_id": current.id,
            "from": current.full_name or current.username,
        })

    return saved_task


@router.get("", response_model=list[schemas.TaskOut])
async def list_tasks(
    status: Optional[models.TaskStatus] = None,
    assignee_id: Optional[int] = None,
    team_id: Optional[int] = None,
    priority: Optional[models.TaskPriority] = None,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    query = (
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
    )
    # Only Admin has full access to all tasks. Non-admins only see tasks assigned to them.
    if current.role != models.EmployeeRole.admin:
        query = query.where(or_(models.Task.assignee_id == current.id, models.Task.creator_id == current.id,
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id == current.id))))
    if status:
        query = query.where(models.Task.status == status)
    if assignee_id:
        query = query.where(models.Task.assignee_id == assignee_id)
    if team_id:
        query = query.where(models.Task.team_id == team_id)
    if priority:
        query = query.where(models.Task.priority == priority)

    query = query.order_by(models.Task.created_at.desc())
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/{task_id}", response_model=schemas.TaskOut)
async def get_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task_id)
    )
    task = result.scalars().first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    await require_task_access(db, task_id, current)
    return task


@router.put("/{task_id}", response_model=schemas.TaskOut)
@router.patch("/{task_id}", response_model=schemas.TaskOut)
async def update_task(
    task_id: int,
    update_data: schemas.TaskUpdate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task_id)
    )
    task = result.scalars().first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    if current.role != models.EmployeeRole.admin:
        if task.assignee_id != current.id and task.creator_id != current.id:
            raise HTTPException(status_code=403, detail="Only administrators or the assigned employee can update this task.")
        incoming = update_data.model_dump(exclude_unset=True)
        if "assignee_id" in incoming and incoming["assignee_id"] != task.assignee_id:
            raise HTTPException(status_code=403, detail="Only administrators have full access to reassign tasks.")
        if "priority" in incoming and incoming["priority"] != task.priority.value:
            raise HTTPException(status_code=403, detail="Only administrators have full access to modify task priority.")

    old_status = task.status
    changes = {}

    for field, value in update_data.model_dump(exclude_unset=True).items():
        old_val = getattr(task, field)
        if old_val != value:
            changes[field] = {"from": str(old_val), "to": str(value)}
        setattr(task, field, value)

    # If assignee changed to another user, require new acceptance
    if "due_date" in changes:
        task.expected_completion=None
        task.is_escalated=False
        task.escalation_tier=None
        await db.execute(update(models.AIFollowup).where(models.AIFollowup.task_id==task.id,
            models.AIFollowup.status==models.FollowupStatus.pending).values(status=models.FollowupStatus.cancelled))
    if "assignee_id" in changes:
        if task.assignee_id and task.assignee_id != current.id:
            task.acceptance_status = "pending"
            task.rejection_reason = None
            task.accepted_at = None

    # Mark completed_at when status changes to completed
    if update_data.status == models.TaskStatus.completed and old_status != models.TaskStatus.completed:
        task.completed_at = datetime.now(timezone.utc)

    task.updated_at = datetime.now(timezone.utc)

    # Record event and create notifications for relevant parties
    notif_title = f"Task Updated: {task.title}"
    notif_msg = "Task details were updated"
    if changes:
        event = models.TaskEvent(
            task_id=task.id,
            event_type="task_updated",
            payload=json.dumps(changes),
            actor_id=current.id
        )
        db.add(event)

        change_desc = []
        if "status" in changes:
            from_st = changes["status"]["from"].replace("_", " ").title()
            to_st = changes["status"]["to"].replace("_", " ").title()
            change_desc.append(f"Status changed from {from_st} to {to_st}")
        if "priority" in changes:
            from_pr = changes["priority"]["from"].title()
            to_pr = changes["priority"]["to"].title()
            change_desc.append(f"Priority changed to {to_pr}")
        if "assignee_id" in changes:
            change_desc.append("Assignee updated")

        notif_msg = "; ".join(change_desc) if change_desc else "Task updated"

        # Create DB notification for assignee if someone else made the update
        if task.assignee_id and task.assignee_id != current.id:
            db.add(models.Notification(
                employee_id=task.assignee_id,
                type=models.NotificationType.task_assigned,
                title=notif_title,
                body=f"{current.full_name or current.username}: {notif_msg}",
                task_id=task.id
            ))
        # Create DB notification for creator if creator is different from actor and assignee
        if task.creator_id and task.creator_id != current.id and task.creator_id != task.assignee_id:
            db.add(models.Notification(
                employee_id=task.creator_id,
                type=models.NotificationType.task_assigned,
                title=notif_title,
                body=f"{current.full_name or current.username}: {notif_msg}",
                task_id=task.id
            ))

    if "assignee_id" in changes:
        await ensure_task_conversation(db, task, sync_members=True)
    if task.is_exempt or task.is_blocked or task.status in (models.TaskStatus.completed, models.TaskStatus.cancelled, models.TaskStatus.blocked):
        await db.execute(update(models.AIFollowup).where(models.AIFollowup.task_id == task.id,
            models.AIFollowup.status == models.FollowupStatus.pending).values(status=models.FollowupStatus.cancelled))
    await db.commit()

    # Broadcast task update via WebSocket
    update_payload = {
        "task_id": task_id,
        "changes": changes,
        "status": task.status.value,
    }
    notif_payload = {
        "title": notif_title,
        "message": f"{current.full_name or current.username}: {notif_msg}",
        "type": "task",
        "task_id": task.id
    }

    if task.assignee_id:
        await manager.send_to_employee(task.assignee_id, "task.updated", update_payload)
        if task.assignee_id != current.id and changes:
            await manager.send_to_employee(task.assignee_id, "notification.new", notif_payload)
    if task.creator_id and task.creator_id != task.assignee_id:
        await manager.send_to_employee(task.creator_id, "task.updated", update_payload)
        if task.creator_id != current.id and changes:
            await manager.send_to_employee(task.creator_id, "notification.new", notif_payload)

    conv_result = await db.execute(
        select(models.Conversation).where(models.Conversation.task_id == task_id)
    )
    conv = conv_result.scalars().first()
    if conv:
        await manager.broadcast_to_conversation(conv.id, "task.updated", update_payload)

    result = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task_id)
    )
    return result.scalars().first()


@router.delete("/{task_id}", status_code=204)
async def delete_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(select(models.Task).where(models.Task.id == task_id))
    task = result.scalars().first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    if task.creator_id != current.id and current.role != models.EmployeeRole.admin:
        raise HTTPException(status_code=403, detail="Not authorized")
    await db.execute(update(models.Message).where(models.Message.task_id == task_id).values(task_id=None))
    conv = (await db.execute(select(models.Conversation).where(models.Conversation.task_id == task_id))).scalars().first()
    if conv:
        conv.task_id = None
    await db.delete(task)
    await db.commit()
    await manager.broadcast_to_all("task.deleted", {"task_id": task_id})


@router.get("/{task_id}/events", response_model=list[schemas.TaskEventOut])
async def get_task_events(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    await require_task_access(db, task_id, current)
    result = await db.execute(
        select(models.TaskEvent)
        .where(models.TaskEvent.task_id == task_id)
        .order_by(models.TaskEvent.occurred_at)
    )
    return result.scalars().all()


# ─────────────────────────── CONVERT MESSAGE TO TASK ─────────

@router.post("/preview-from-message")
async def preview_message_task(payload: schemas.ConvertToTask, db: AsyncSession = Depends(get_db),
                               current: models.Employee = Depends(get_current_active_employee)):
    from routers.conversations import _assert_member
    from task_extraction import extract_task_fields
    message = await db.get(models.Message, payload.message_id)
    if not message or message.is_deleted:
        raise HTTPException(status_code=404, detail="Message not found")
    await _assert_member(db, message.conversation_id, current.id)
    employees = (await db.execute(select(models.Employee).where(models.Employee.is_active == True))).scalars().all()
    return extract_task_fields(message.content, employees)

@router.post("/convert-from-message", response_model=schemas.TaskOut, status_code=201)
async def convert_message_to_task(
    payload: schemas.ConvertToTask,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Convert a chat message into a task."""
    if current.role != models.EmployeeRole.admin:
        raise HTTPException(status_code=403, detail="Only administrators have full access to convert messages into tasks.")

    from outbox import lock_scheduler
    if db.bind.dialect.name == "sqlite":
        await lock_scheduler(db)

    msg_result = await db.execute(
        select(models.Message).where(models.Message.id == payload.message_id).with_for_update()
    )
    message = msg_result.scalars().first()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    conv_result = await db.execute(
        select(models.Conversation).where(models.Conversation.id == message.conversation_id)
    )
    conv = conv_result.scalars().first()
    from routers.conversations import _assert_member
    await _assert_member(db, message.conversation_id, current.id)
    if message.task_id:
        return await get_task(message.task_id, db, current)
    team_id = conv.team_id if conv else None

    task_title = payload.title or (message.content[:80] if message.content else f"Task from message #{message.id}")
    acceptance_status = "pending" if (payload.assignee_id and payload.assignee_id != current.id) else "accepted"

    task = models.Task(
        title=task_title,
        description=f"Created from chat message #{message.id}:\n{message.content}",
        source_conversation_id=message.conversation_id,
        creator_id=current.id,
        assignee_id=payload.assignee_id,
        due_date=payload.due_date,
        priority=payload.priority,
        team_id=team_id,
        acceptance_status=acceptance_status,
    )
    db.add(task)
    await db.flush()

    await ensure_task_conversation(db, task)
    message.task_id = task.id
    event = models.TaskEvent(
        task_id=task.id,
        event_type="task_created_from_chat",
        payload=json.dumps({"message_id": message.id, "conversation_id": message.conversation_id}),
        actor_id=current.id
    )
    db.add(event)
    if task.assignee_id:
        notif = models.Notification(
            employee_id=task.assignee_id,
            type=models.NotificationType.task_assigned,
            title="New Task Assigned",
            body=f"{current.full_name or current.username} assigned you: {task.title}",
            task_id=task.id
        )
        db.add(notif)

    await db.commit()

    task_payload = {
        "id": task.id,
        "title": task.title,
        "status": task.status.value,
        "priority": task.priority.value,
        "assignee_id": task.assignee_id,
        "creator_id": task.creator_id,
        "due_date": task.due_date.isoformat() if task.due_date else None,
        "team_id": task.team_id,
        "conversation_id": message.conversation_id,
    }

    await manager.broadcast_to_conversation(message.conversation_id, "message.updated", {
        "id": message.id, "task_id": task.id, "conversation_id": message.conversation_id,
    })
    # Broadcast task creation to conversation members
    await manager.broadcast_to_conversation(
        message.conversation_id,
        "task.created",
        task_payload
    )

    if task.assignee_id:
        await manager.send_to_employee(task.assignee_id, "task.created", task_payload)
        await manager.send_to_employee(task.assignee_id, "notification.new", {
            "title": "New Task Assigned",
            "message": f"{current.full_name or current.username} assigned you: {task.title}",
            "type": "task",
            "task_id": task.id
        })

    result = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task.id)
    )
    return result.scalars().first()


# ─────────────────────────── ACCEPT / REJECT TASK ─────────────

@router.post("/{task_id}/accept", response_model=schemas.TaskOut)
async def accept_task(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Employee accepts an assigned task."""
    result = await db.execute(
        select(models.Task).where(models.Task.id == task_id)
    )
    task = result.scalars().first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    if task.assignee_id and task.assignee_id != current.id and current.role != models.EmployeeRole.admin and task.creator_id != current.id:
        raise HTTPException(status_code=403, detail="Only the assigned employee can accept this task")

    task.acceptance_status = "accepted"
    task.accepted_at = datetime.now(timezone.utc)
    task.rejection_reason = None
    task.updated_at = datetime.now(timezone.utc)

    # Record event
    event = models.TaskEvent(
        task_id=task.id,
        event_type="task_accepted",
        payload=json.dumps({"accepted_by": current.id}),
        actor_id=current.id
    )
    db.add(event)

    # Notify creator
    if task.creator_id and task.creator_id != current.id:
        db.add(models.Notification(
            employee_id=task.creator_id,
            type=models.NotificationType.task_accepted,
            title="Task Accepted",
            body=f"{current.full_name or current.username} accepted task: {task.title}",
            task_id=task.id
        ))

    await db.commit()

    # WebSocket broadcast
    task_payload = {
        "id": task.id,
        "title": task.title,
        "status": task.status.value,
        "priority": task.priority.value,
        "assignee_id": task.assignee_id,
        "creator_id": task.creator_id,
        "acceptance_status": "accepted",
        "accepted_at": task.accepted_at.isoformat(),
        "rejection_reason": None,
    }
    if task.creator_id:
        await manager.send_to_employee(task.creator_id, "task.updated", task_payload)
        await manager.send_to_employee(task.creator_id, "notification.new", {
            "title": "Task Accepted",
            "message": f"{current.full_name or current.username} accepted: {task.title}",
            "type": "task",
            "task_id": task.id
        })

    res = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task.id)
    )
    return res.scalars().first()


@router.post("/{task_id}/reject", response_model=schemas.TaskOut)
async def reject_task(
    task_id: int,
    payload: schemas.TaskRejectRequest,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Employee declines an assigned task with a mandatory reason."""
    reason = payload.reason.strip() if payload.reason else ""
    if not reason:
        raise HTTPException(status_code=400, detail="A reason is required to decline a task")

    result = await db.execute(
        select(models.Task).where(models.Task.id == task_id)
    )
    task = result.scalars().first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    if task.assignee_id and task.assignee_id != current.id and current.role != models.EmployeeRole.admin and task.creator_id != current.id:
        raise HTTPException(status_code=403, detail="Only the assigned employee can decline this task")

    task.acceptance_status = "rejected"
    task.rejection_reason = reason
    task.updated_at = datetime.now(timezone.utc)

    # Record event
    event = models.TaskEvent(
        task_id=task.id,
        event_type="task_rejected",
        payload=json.dumps({"reason": reason, "rejected_by": current.id}),
        actor_id=current.id
    )
    db.add(event)

    # Notify creator immediately
    if task.creator_id:
        db.add(models.Notification(
            employee_id=task.creator_id,
            type=models.NotificationType.task_rejected,
            title="Task Declined by Assignee",
            body=f"{current.full_name or current.username} declined task '{task.title}'. Reason: {reason}",
            task_id=task.id
        ))

    await db.commit()

    # WebSocket broadcast
    task_payload = {
        "id": task.id,
        "title": task.title,
        "status": task.status.value,
        "priority": task.priority.value,
        "assignee_id": task.assignee_id,
        "creator_id": task.creator_id,
        "acceptance_status": "rejected",
        "rejection_reason": reason,
    }
    if task.creator_id:
        await manager.send_to_employee(task.creator_id, "task.updated", task_payload)
        await manager.send_to_employee(task.creator_id, "notification.new", {
            "title": f"Task Declined by {current.full_name or current.username}",
            "message": f"Reason: {reason}",
            "type": "warning",
            "task_id": task.id
        })

    res = await db.execute(
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator), selectinload(models.Task.conversation))
        .where(models.Task.id == task.id)
    )
    return res.scalars().first()


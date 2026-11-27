"""
Iryax TMS - Conversations Router
POST /api/conversations
GET  /api/conversations
GET  /api/conversations/{id}
GET  /api/conversations/{id}/messages
POST /api/conversations/{id}/messages
POST /api/messages/{id}/read
POST /api/tasks/{id}/discussion
"""

import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from sqlalchemy import and_, func, update, delete
from datetime import datetime, timezone
from typing import Optional

from database import get_db
import models
import schemas
from auth import get_current_active_employee
from ws_manager import manager
from permissions import require_task_access, require_team_management
from task_links import ensure_task_conversation

logger = logging.getLogger("conversations")
router = APIRouter(tags=["conversations"])


# ─────────────────────────── CONVERSATIONS ───────────────────

@router.post("/api/conversations", response_model=schemas.ConversationOut, status_code=201)
async def create_conversation(
    conv_in: schemas.ConversationCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    # Only administrators can create team channels / group channels
    if conv_in.type in (models.ConversationType.team, models.ConversationType.group):
        if current.role != models.EmployeeRole.admin:
            raise HTTPException(
                status_code=403,
                detail="Only administrators can create team channels."
            )
        if conv_in.type == models.ConversationType.team:
            if not conv_in.team_id:
                raise HTTPException(status_code=400, detail="Team channels require a team")
            team = await require_team_management(db, conv_in.team_id, current)
            members = set((await db.execute(select(models.Employee.id).where(
                models.Employee.team_id == team.id, models.Employee.is_active == True))).scalars())
            if team.team_lead_id:
                members.add(team.team_lead_id)
            conv_in.member_ids = list(members)
        elif not conv_in.member_ids:
            conv_in.member_ids = [current.id]

    if conv_in.task_id is not None:
        task = await require_task_access(db, conv_in.task_id, current)
        conv = await ensure_task_conversation(db, task)
        await db.commit()
        return await get_or_create_task_discussion(task.id, db, current)
    # For direct 1-to-1 chats, find existing conversation
    if conv_in.type == models.ConversationType.direct:
        member_ids = list(set(conv_in.member_ids + [current.id]))
        if len(member_ids) != 2:
            raise HTTPException(status_code=400, detail="Direct conversations require exactly 2 members")
        
        # Check for existing direct conversation between these two employees
        subq = (
            select(models.ConversationMember.conversation_id)
            .where(models.ConversationMember.employee_id.in_(member_ids))
            .group_by(models.ConversationMember.conversation_id)
            .having(func.count(models.ConversationMember.conversation_id) == 2)
        ).subquery()
        
        result = await db.execute(
            select(models.Conversation)
            .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
            .join(subq, models.Conversation.id == subq.c.conversation_id)
            .where(models.Conversation.type == models.ConversationType.direct)
        )
        existing = result.scalars().first()
        if existing:
            return existing

    # Create new conversation
    conversation = models.Conversation(
        type=conv_in.type,
        name=conv_in.name,
        description=conv_in.description,
        team_id=conv_in.team_id,
        task_id=conv_in.task_id,
        created_by_id=current.id,
    )
    db.add(conversation)
    await db.flush()  # get conversation.id

    # Add members (always include creator)
    member_ids = list(set(conv_in.member_ids + ([] if conv_in.type == models.ConversationType.team else [current.id])))
    for emp_id in member_ids:
        member = models.ConversationMember(conversation_id=conversation.id, employee_id=emp_id)
        db.add(member)

    await db.commit()
    
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
        .where(models.Conversation.id == conversation.id)
    )
    return result.scalars().first()


@router.put("/api/conversations/{conversation_id}", response_model=schemas.ConversationOut)
async def update_conversation(
    conversation_id: int,
    conv_update: schemas.ConversationUpdate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Edit conversation / team channel details (name, description, member list)."""
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
        .where(models.Conversation.id == conversation_id)
    )
    conversation = result.scalars().first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if current.role == models.EmployeeRole.team_lead:
        if conversation.type != models.ConversationType.team or not conversation.team_id:
            raise HTTPException(status_code=403, detail="Not authorized to manage this channel")
        await require_team_management(db, conversation.team_id, current)
    # Permission check: Admin, Team Lead, or Creator
    if current.role not in (models.EmployeeRole.admin, models.EmployeeRole.team_lead) and conversation.created_by_id != current.id:
        raise HTTPException(status_code=403, detail="You do not have permission to edit this channel.")

    if conv_update.name is not None and conv_update.name.strip():
        conversation.name = conv_update.name.strip()
    if conv_update.description is not None:
        conversation.description = conv_update.description.strip() or None

    if conv_update.member_ids is not None and conversation.type == models.ConversationType.team:
        raise HTTPException(status_code=400, detail="Manage team membership from Teams")
    if conv_update.member_ids is not None:
        target_ids = set(conv_update.member_ids)
        if conversation.created_by_id:
            target_ids.add(conversation.created_by_id)
        
        current_members = {m.employee_id: m for m in conversation.members}
        
        # Remove members not in target_ids
        for emp_id, member_obj in current_members.items():
            if emp_id not in target_ids:
                await db.delete(member_obj)
        
        # Add new members
        for emp_id in target_ids:
            if emp_id not in current_members:
                new_m = models.ConversationMember(conversation_id=conversation.id, employee_id=emp_id)
                db.add(new_m)

    conversation.updated_at = models.utcnow()
    await db.commit()

    # Re-fetch with loaded members
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
        .where(models.Conversation.id == conversation_id)
    )
    updated = result.scalars().first()

    # Broadcast websocket update
    try:
        await manager.broadcast_to_conversation(
            conversation_id=conversation.id,
            event="conversation.updated",
            data={
                "id": updated.id,
                "name": updated.name,
                "description": updated.description,
                "type": updated.type.value if hasattr(updated.type, "value") else str(updated.type),
            }
        )
    except Exception as e:
        logger.warning(f"Failed to broadcast conversation.updated: {e}")

    return updated


@router.delete("/api/conversations/{conversation_id}", status_code=204)
async def delete_conversation(
    conversation_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Delete conversation / team channel permanently."""
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members))
        .where(models.Conversation.id == conversation_id)
    )
    conversation = result.scalars().first()
    if not conversation:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if current.role == models.EmployeeRole.team_lead:
        if conversation.type != models.ConversationType.team or not conversation.team_id:
            raise HTTPException(status_code=403, detail="Not authorized to manage this channel")
        await require_team_management(db, conversation.team_id, current)
    # Permission check: Admin, Team Lead, or Creator
    if current.role not in (models.EmployeeRole.admin, models.EmployeeRole.team_lead) and conversation.created_by_id != current.id:
        raise HTTPException(status_code=403, detail="You do not have permission to delete this channel.")

    # Broadcast websocket delete event BEFORE deletion so members receive it
    try:
        await manager.broadcast_to_conversation(
            conversation_id=conversation_id,
            event="conversation.deleted",
            data={"conversation_id": conversation_id}
        )
    except Exception as e:
        logger.warning(f"Failed to broadcast conversation.deleted: {e}")

    # 1. Clear foreign key references in notifications and ai_followups
    await db.execute(
        update(models.Notification)
        .where(models.Notification.conversation_id == conversation_id)
        .values(conversation_id=None)
    )
    await db.execute(
        update(models.AIFollowup)
        .where(models.AIFollowup.conversation_id == conversation_id)
        .values(conversation_id=None)
    )

    # 2. Delete the conversation (cascades to members, messages, message_reads, message_deletions)
    await db.delete(conversation)
    await db.commit()



@router.get("/api/conversations", response_model=list[schemas.ConversationOut])
async def list_conversations(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Return all conversations the current employee is a member of."""
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
        .join(models.ConversationMember)
        .where(models.ConversationMember.employee_id == current.id)
        .order_by(models.Conversation.updated_at.desc())
    )
    return result.scalars().unique().all()


@router.get("/api/conversations/unread-counts")
async def get_unread_counts(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Return unread message counts grouped by conversation_id and direct user."""
    already_read = select(models.MessageRead.message_id).where(models.MessageRead.employee_id == current.id)
    hidden = select(models.MessageDeletion.message_id).where(models.MessageDeletion.employee_id == current.id)
    query = (select(models.Message.conversation_id, func.count(models.Message.id))
        .join(models.ConversationMember, models.ConversationMember.conversation_id == models.Message.conversation_id)
        .where(models.ConversationMember.employee_id == current.id, models.Message.sender_id != current.id,
            models.Message.is_deleted == False, ~models.Message.id.in_(already_read), ~models.Message.id.in_(hidden))
        .group_by(models.Message.conversation_id))
    result = await db.execute(query)
    by_conv = {int(row[0]): int(row[1]) for row in result.all() if row[0] is not None}

    # Also resolve unread direct messages by other employee_id
    by_user = {}
    if by_conv:
        conv_ids = list(by_conv.keys())
        direct_convs = await db.execute(
            select(models.Conversation)
            .options(selectinload(models.Conversation.members))
            .where(
                and_(
                    models.Conversation.id.in_(conv_ids),
                    models.Conversation.type == models.ConversationType.direct
                )
            )
        )
        for c in direct_convs.scalars().all():
            cnt = by_conv.get(c.id, 0)
            other_m = next((m.employee_id for m in c.members if m.employee_id != current.id), None)
            if other_m is not None:
                by_user[int(other_m)] = cnt

    return {"by_conversation": by_conv, "by_user": by_user}


@router.post("/api/conversations/{conversation_id}/read")
async def mark_conversation_read(
    conversation_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    await _assert_member(db, conversation_id, current.id)
    await db.execute(
        update(models.Notification)
        .where(
            and_(
                models.Notification.employee_id == current.id,
                models.Notification.conversation_id == conversation_id,
                models.Notification.is_read == False
            )
        )
        .values(is_read=True, read_at=datetime.now(timezone.utc))
    )
    unread = (await db.execute(select(models.Message.id).where(
        models.Message.conversation_id == conversation_id, models.Message.sender_id != current.id,
        models.Message.is_deleted == False, ~models.Message.id.in_(select(models.MessageRead.message_id).where(
            models.MessageRead.employee_id == current.id))))).scalars().all()
    for message_id in unread:
        from sqlalchemy.dialects.sqlite import insert as sqlite_insert
        from sqlalchemy.dialects.postgresql import insert as postgres_insert
        insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
        await db.execute(insert(models.MessageRead).values(message_id=message_id, employee_id=current.id,
            read_at=datetime.now(timezone.utc)).on_conflict_do_nothing(index_elements=["message_id", "employee_id"]))
    await db.commit()
    if unread:
        await manager.broadcast_to_conversation(conversation_id, "message.read", {
            "message_ids": unread, "employee_id": current.id, "read_at": datetime.now(timezone.utc).isoformat()})
    return {"status": "ok", "conversation_id": conversation_id}


@router.get("/api/conversations/{conversation_id}", response_model=schemas.ConversationOut)
async def get_conversation(
    conversation_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    await _assert_member(db, conversation_id, current.id)
    result = await db.execute(
        select(models.Conversation)
        .options(selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee))
        .where(models.Conversation.id == conversation_id)
    )
    conv = result.scalars().first()
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


# ─────────────────────────── MESSAGES ────────────────────────

@router.get("/api/conversations/{conversation_id}/messages", response_model=list[schemas.MessageOut])
async def get_messages(
    conversation_id: int,
    before_id: Optional[int] = Query(None, description="Cursor: messages before this ID"),
    limit: int = Query(50, le=100),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    await _assert_member(db, conversation_id, current.id)

    my_deletions = select(models.MessageDeletion.message_id).where(models.MessageDeletion.employee_id == current.id)

    query = (
        select(models.Message)
        .options(selectinload(models.Message.sender), selectinload(models.Message.reads))
        .where(
            and_(
                models.Message.conversation_id == conversation_id,
                models.Message.is_deleted == False,
                ~models.Message.id.in_(my_deletions)
            )
        )
    )
    if before_id:
        query = query.where(models.Message.id < before_id)

    query = query.order_by(models.Message.created_at.desc()).limit(limit)
    result = await db.execute(query)
    messages = result.scalars().all()
    return list(reversed(messages))  # return in chronological order


@router.post("/api/conversations/{conversation_id}/messages", response_model=schemas.MessageOut, status_code=201)
async def send_message(
    conversation_id: int,
    msg_in: schemas.MessageCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    from sqlalchemy.exc import IntegrityError
    from outbox import TransactionalEvents, dispatch_outbox
    await _assert_member(db, conversation_id, current.id)
    if not (msg_in.content and msg_in.content.strip()) and not msg_in.attachment_url:
        raise HTTPException(status_code=400, detail="Message must have content or attachment")
    if msg_in.attachment_url:
        filename = msg_in.attachment_url.removeprefix("/api/attachments/")
        attachment = await db.get(models.Attachment, filename)
        if not attachment or attachment.conversation_id != conversation_id or attachment.owner_id != current.id:
            raise HTTPException(status_code=403, detail="Attachment does not belong to you and this conversation")
        msg_in.attachment_name, msg_in.attachment_type = attachment.original_name, attachment.content_type

    async def existing_message():
        if not msg_in.idempotency_key:
            return None
        existing = (await db.execute(select(models.Message).options(selectinload(models.Message.sender),
            selectinload(models.Message.reads)).where(models.Message.idempotency_key == msg_in.idempotency_key))).scalars().first()
        if existing and (existing.sender_id != current.id or existing.conversation_id != conversation_id):
            raise HTTPException(status_code=409, detail="Idempotency key belongs to a different message")
        return existing

    existing = await existing_message()
    if existing:
        return existing
    sender_id, sender_name = current.id, current.full_name or current.username
    message = models.Message(conversation_id=conversation_id, sender_id=sender_id, content=msg_in.content,
        attachment_url=msg_in.attachment_url, attachment_name=msg_in.attachment_name,
        attachment_type=msg_in.attachment_type, idempotency_key=msg_in.idempotency_key)
    try:
        async with db.begin_nested():
            db.add(message)
            await db.flush()
    except IntegrityError:
        existing = await existing_message()
        if existing:
            return existing
        raise
    conv = await db.get(models.Conversation, conversation_id)
    conv.updated_at = datetime.now(timezone.utc)
    message_out = (await db.execute(select(models.Message).options(selectinload(models.Message.sender),
        selectinload(models.Message.reads)).where(models.Message.id == message.id))).scalars().one()
    msg_data = schemas.MessageOut.model_validate(message_out).model_dump(mode="json")
    events = TransactionalEvents(db)
    await events.broadcast_to_conversation(conversation_id, "message.new", msg_data)
    recipients = (await db.execute(select(models.ConversationMember.employee_id).where(
        models.ConversationMember.conversation_id == conversation_id,
        models.ConversationMember.employee_id != sender_id))).scalars().all()
    preview = (msg_in.content or "Sent an attachment")[:150]
    title = f"#{conv.name}: {sender_name}" if conv.type != models.ConversationType.direct and conv.name else f"New message from {sender_name}"
    for employee_id in recipients:
        db.add(models.Notification(employee_id=employee_id, type=models.NotificationType.message,
            title=title, body=preview, conversation_id=conversation_id, message_id=message.id))
        await events.send_to_employee(employee_id, "notification.new", {
            "type": "chat", "title": title, "message": preview, "conversation_id": conversation_id,
            "message_id": message.id, "sender_id": sender_id, "from": sender_name})
    await db.commit()
    try:
        await dispatch_outbox()
    except Exception:
        logger.exception("Message saved; pending real-time events will retry in the scheduler")
    return message_out


@router.delete("/api/messages/{message_id}", status_code=204)
async def delete_message(
    message_id: int,
    mode: str = Query("for_everyone", pattern="^(for_me|for_everyone)$"),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(select(models.Message).where(models.Message.id == message_id))
    message = result.scalars().first()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    await _assert_member(db, message.conversation_id, current.id)

    if mode == "for_everyone":
        if message.sender_id != current.id and current.role != models.EmployeeRole.admin:
            raise HTTPException(status_code=403, detail="Not authorized to delete this message for everyone")

        message.is_deleted = True
        await db.commit()

        # Broadcast message deletion to entire conversation
        await manager.broadcast_to_conversation(
            message.conversation_id,
            "message.deleted",
            {"message_id": message.id, "conversation_id": message.conversation_id, "mode": "for_everyone"}
        )
    else:  # mode == "for_me"
        # Check if already deleted for me
        existing = await db.execute(
            select(models.MessageDeletion).where(
                and_(
                    models.MessageDeletion.message_id == message_id,
                    models.MessageDeletion.employee_id == current.id
                )
            )
        )
        if not existing.scalars().first():
            db.add(models.MessageDeletion(message_id=message.id, employee_id=current.id))
            await db.commit()

        # Send deletion event only to the current employee
        await manager.send_to_employee(
            current.id,
            "message.deleted",
            {"message_id": message.id, "conversation_id": message.conversation_id, "mode": "for_me"}
        )


# ─────────────────────────── READ RECEIPTS ───────────────────

@router.post("/api/messages/{message_id}/read", response_model=schemas.MessageReadOut)
async def mark_read(
    message_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    # Verify message exists
    result = await db.execute(select(models.Message).where(models.Message.id == message_id))
    message = result.scalars().first()
    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    await _assert_member(db, message.conversation_id, current.id)

    # Idempotent read
    existing = await db.execute(
        select(models.MessageRead).where(
            and_(
                models.MessageRead.message_id == message_id,
                models.MessageRead.employee_id == current.id
            )
        )
    )
    read = existing.scalars().first()
    if read:
        return read

    read = models.MessageRead(message_id=message_id, employee_id=current.id)
    db.add(read)
    await db.commit()
    await db.refresh(read)

    # Broadcast read receipt
    await manager.broadcast_to_conversation(message.conversation_id, "message.read", {
        "message_id": message_id,
        "employee_id": current.id,
        "read_at": read.read_at.isoformat()
    })

    return read


# ─────────────────────────── TASK DISCUSSION ─────────────────

@router.post("/api/tasks/{task_id}/discussion", response_model=schemas.ConversationOut, status_code=201)
async def get_or_create_task_discussion(
    task_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Get or create a task-linked conversation."""
    task = await require_task_access(db, task_id, current)
    conv = await ensure_task_conversation(db, task)
    # Joining is permitted only after task authorization; team/creator/assignee scope is checked above.
    existing = (await db.execute(select(models.ConversationMember.id).where(
        models.ConversationMember.conversation_id == conv.id,
        models.ConversationMember.employee_id == current.id))).first()
    if not existing:
        db.add(models.ConversationMember(conversation_id=conv.id, employee_id=current.id))
    await db.commit()
    return (await db.execute(select(models.Conversation).options(
        selectinload(models.Conversation.members).selectinload(models.ConversationMember.employee)
    ).where(models.Conversation.id == conv.id).execution_options(populate_existing=True))).scalars().first()


# ─────────────────────────── HELPERS ─────────────────────────

async def _assert_member(db: AsyncSession, conversation_id: int, employee_id: int):
    # First check if conversation exists
    conv_check = await db.execute(select(models.Conversation.id).where(models.Conversation.id == conversation_id))
    if not conv_check.scalars().first():
        raise HTTPException(status_code=404, detail="Conversation not found")

    result = await db.execute(
        select(models.ConversationMember).where(
            and_(
                models.ConversationMember.conversation_id == conversation_id,
                models.ConversationMember.employee_id == employee_id
            )
        )
    )
    if not result.scalars().first():
        raise HTTPException(status_code=403, detail="Not a member of this conversation")

"""
Iryax TMS - Conversation Extra Endpoints
POST /api/conversations/{id}/members              - add member
DELETE /api/conversations/{id}/members/{emp_id}   - remove member
PUT  /api/conversations/{id}/mute                 - mute/unmute
GET  /api/conversations/{id}/unread               - unread count
GET  /api/conversations/unread-summary            - all unread counts
"""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_, func
from sqlalchemy.orm import selectinload

from database import get_db
import models
import schemas
from auth import get_current_active_employee

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


# ─── Add member ──────────────────────────────────────────────

@router.post("/{conversation_id}/members/{employee_id}", status_code=204)
async def add_member(
    conversation_id: int,
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    await _assert_member(db, conversation_id, current.id)
    # Check target employee exists
    emp_result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
    if not emp_result.scalars().first():
        raise HTTPException(status_code=404, detail="Employee not found")
    # Check if already a member
    existing = await db.execute(
        select(models.ConversationMember).where(
            and_(
                models.ConversationMember.conversation_id == conversation_id,
                models.ConversationMember.employee_id == employee_id,
            )
        )
    )
    if existing.scalars().first():
        return  # idempotent
    db.add(models.ConversationMember(conversation_id=conversation_id, employee_id=employee_id))
    await db.commit()


# ─── Remove member ───────────────────────────────────────────

@router.delete("/{conversation_id}/members/{employee_id}", status_code=204)
async def remove_member(
    conversation_id: int,
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    # Only self-leave or admin/lead can remove others
    if current.id != employee_id and current.role == models.EmployeeRole.employee:
        raise HTTPException(status_code=403, detail="Not authorized to remove other members")
    result = await db.execute(
        select(models.ConversationMember).where(
            and_(
                models.ConversationMember.conversation_id == conversation_id,
                models.ConversationMember.employee_id == employee_id,
            )
        )
    )
    member = result.scalars().first()
    if not member:
        raise HTTPException(status_code=404, detail="Member not found in conversation")
    await db.delete(member)
    await db.commit()


# ─── Mute / Unmute ───────────────────────────────────────────

@router.put("/{conversation_id}/mute")
async def mute_conversation(
    conversation_id: int,
    is_muted: bool,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    result = await db.execute(
        select(models.ConversationMember).where(
            and_(
                models.ConversationMember.conversation_id == conversation_id,
                models.ConversationMember.employee_id == current.id,
            )
        )
    )
    member = result.scalars().first()
    if not member:
        raise HTTPException(status_code=403, detail="Not a member of this conversation")
    member.is_muted = is_muted
    await db.commit()
    return {"conversation_id": conversation_id, "is_muted": is_muted}


# ─── Unread count for one conversation ───────────────────────

@router.get("/{conversation_id}/unread")
async def get_unread_count(
    conversation_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    await _assert_member(db, conversation_id, current.id)

    # Total messages in this conversation not sent by current user
    total_q = await db.execute(
        select(func.count(models.Message.id)).where(
            and_(
                models.Message.conversation_id == conversation_id,
                models.Message.is_deleted == False,
                models.Message.sender_id != current.id,
            )
        )
    )
    total = total_q.scalar() or 0

    # Messages already read by current user
    read_q = await db.execute(
        select(func.count(models.MessageRead.id))
        .join(models.Message, models.MessageRead.message_id == models.Message.id)
        .where(
            and_(
                models.Message.conversation_id == conversation_id,
                models.MessageRead.employee_id == current.id,
            )
        )
    )
    read = read_q.scalar() or 0

    return {"conversation_id": conversation_id, "unread_count": max(0, total - read)}


# ─── Unread summary for all conversations ────────────────────

@router.get("/unread-summary")
async def get_unread_summary(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    # All conversation IDs the user is in
    conv_result = await db.execute(
        select(models.ConversationMember.conversation_id)
        .where(models.ConversationMember.employee_id == current.id)
    )
    conv_ids = [r[0] for r in conv_result.all()]
    if not conv_ids:
        return []

    summary = []
    for cid in conv_ids:
        total_q = await db.execute(
            select(func.count(models.Message.id)).where(
                and_(
                    models.Message.conversation_id == cid,
                    models.Message.is_deleted == False,
                    models.Message.sender_id != current.id,
                )
            )
        )
        total = total_q.scalar() or 0

        read_q = await db.execute(
            select(func.count(models.MessageRead.id))
            .join(models.Message, models.MessageRead.message_id == models.Message.id)
            .where(
                and_(
                    models.Message.conversation_id == cid,
                    models.MessageRead.employee_id == current.id,
                )
            )
        )
        read = read_q.scalar() or 0
        summary.append({"conversation_id": cid, "unread_count": max(0, total - read)})

    return summary


# ─── Helper ──────────────────────────────────────────────────

async def _assert_member(db: AsyncSession, conversation_id: int, employee_id: int):
    conv_check = await db.execute(select(models.Conversation.id).where(models.Conversation.id == conversation_id))
    if not conv_check.scalars().first():
        raise HTTPException(status_code=404, detail="Conversation not found")

    result = await db.execute(
        select(models.ConversationMember).where(
            and_(
                models.ConversationMember.conversation_id == conversation_id,
                models.ConversationMember.employee_id == employee_id,
            )
        )
    )
    if not result.scalars().first():
        raise HTTPException(status_code=403, detail="Not a member of this conversation")

"""
Iryax TMS - Mentions Router
GET /api/mentions  - messages that mention the current user
"""
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_
from sqlalchemy.orm import selectinload

from database import get_db
import models
import schemas
from auth import get_current_active_employee

router = APIRouter(prefix="/api/mentions", tags=["mentions"])


@router.get("", response_model=list[schemas.MessageOut])
async def get_mentions(
    unread_only: bool = False,
    limit: int = Query(50, le=200),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Return messages that mention @{username} for the current user."""
    pattern = f"%@{current.username}%"

    # Messages in conversations the user is a member of
    member_conv_ids = (
        select(models.ConversationMember.conversation_id)
        .where(models.ConversationMember.employee_id == current.id)
    ).subquery()

    query = (
        select(models.Message)
        .options(selectinload(models.Message.sender))
        .where(
            and_(
                models.Message.is_deleted == False,
                models.Message.content.ilike(pattern),
                models.Message.conversation_id.in_(member_conv_ids),
                models.Message.sender_id != current.id,  # don't return your own mentions
            )
        )
        .order_by(models.Message.created_at.desc())
        .limit(limit)
    )
    result = await db.execute(query)
    return result.scalars().all()

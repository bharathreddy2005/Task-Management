"""
Iryax TMS - Notifications Router
GET  /api/notifications
POST /api/notifications/{id}/read
POST /api/notifications/read-all
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_
from datetime import datetime, timezone

from database import get_db
import models
import schemas
from auth import get_current_active_employee

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", response_model=list[schemas.NotificationOut])
async def list_notifications(
    unread_only: bool = False,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    query = select(models.Notification).where(models.Notification.employee_id == current.id)
    if unread_only:
        query = query.where(models.Notification.is_read == False)
    query = query.order_by(models.Notification.created_at.desc()).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.post("/{notification_id}/read", response_model=schemas.NotificationOut)
async def mark_notification_read(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Notification).where(
            and_(
                models.Notification.id == notification_id,
                models.Notification.employee_id == current.id
            )
        )
    )
    notif = result.scalars().first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")

    notif.is_read = True
    notif.read_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(notif)
    return notif


@router.post("/read-all")
async def mark_all_read(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Notification).where(
            and_(
                models.Notification.employee_id == current.id,
                models.Notification.is_read == False
            )
        )
    )
    now = datetime.now(timezone.utc)
    for notif in result.scalars().all():
        notif.is_read = True
        notif.read_at = now
    await db.commit()
    return {"status": "ok"}


@router.delete("", status_code=200)
@router.post("/clear", status_code=200)
async def clear_notifications(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Permanently delete all notifications for current user."""
    from sqlalchemy import delete
    await db.execute(
        delete(models.Notification).where(models.Notification.employee_id == current.id)
    )
    await db.commit()
    return {"status": "cleared"}


@router.delete("/{notification_id}", status_code=200)
async def delete_notification(
    notification_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    """Delete a single notification."""
    result = await db.execute(
        select(models.Notification).where(
            and_(
                models.Notification.id == notification_id,
                models.Notification.employee_id == current.id
            )
        )
    )
    notif = result.scalars().first()
    if not notif:
        raise HTTPException(status_code=404, detail="Notification not found")
    await db.delete(notif)
    await db.commit()
    return {"status": "deleted"}


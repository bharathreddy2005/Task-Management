from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

import models
import schemas
from auth import get_current_active_employee
from database import get_db

from ws_manager import manager

router = APIRouter(prefix="/api/meetings", tags=["meetings"])


@router.get("", response_model=list[schemas.MeetingOut])
async def list_meetings(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    attendee_meetings = select(models.MeetingAttendee.meeting_id).where(
        models.MeetingAttendee.employee_id == current.id
    )
    result = await db.execute(
        select(models.Meeting)
        .options(
            selectinload(models.Meeting.attendees).selectinload(models.MeetingAttendee.employee),
        )
        .where(or_(
            models.Meeting.organizer_id == current.id,
            models.Meeting.id.in_(attendee_meetings),
        ))
        .order_by(models.Meeting.starts_at)
    )
    return result.scalars().unique().all()


@router.post("", response_model=schemas.MeetingOut, status_code=201)
async def create_meeting(
    payload: schemas.MeetingCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    starts_at = payload.starts_at
    if starts_at.tzinfo is None:
        starts_at = starts_at.replace(tzinfo=timezone.utc)

    attendee_ids = set(payload.attendee_ids) - {current.id}
    if attendee_ids:
        active_result = await db.execute(
            select(models.Employee.id).where(
                models.Employee.id.in_(attendee_ids),
                models.Employee.is_active.is_(True),
            )
        )
        active_ids = set(active_result.scalars().all())
        if active_ids != attendee_ids:
            raise HTTPException(status_code=422, detail="One or more attendees are invalid or inactive")

    meeting = models.Meeting(
        title=payload.title.strip(),
        organizer_id=current.id,
        starts_at=starts_at.astimezone(timezone.utc),
        duration_minutes=payload.duration_minutes,
    )
    db.add(meeting)
    await db.flush()

    db.add_all(
        models.MeetingAttendee(meeting_id=meeting.id, employee_id=employee_id)
        for employee_id in attendee_ids
    )
    for employee_id in attendee_ids:
        db.add(
            models.Notification(
                employee_id=employee_id,
                type=models.NotificationType.meeting_created,
                title=f"New Meeting: {meeting.title}",
                body=f"{current.full_name or current.username} scheduled '{meeting.title}'",
            )
        )
    await db.commit()

    result = await db.execute(
        select(models.Meeting)
        .options(
            selectinload(models.Meeting.attendees).selectinload(models.MeetingAttendee.employee),
        )
        .where(models.Meeting.id == meeting.id)
    )
    created_meeting = result.scalars().first()
    meeting_out = schemas.MeetingOut.model_validate(created_meeting)

    # Real-time WebSocket notifications to all attendees
    for emp_id in attendee_ids:
        await manager.send_to_employee(emp_id, "notification.new", {
            "title": f"New Meeting: {meeting.title}",
            "message": f"{current.full_name or current.username} scheduled '{meeting.title}'",
            "type": "meeting",
            "meeting_id": meeting.id,
        })

    # Broadcast to all connected clients to instantly update calendars
    await manager.broadcast_to_all("meeting.created", meeting_out.model_dump(mode="json"))

    return meeting_out


@router.delete("/{meeting_id}", status_code=204)
async def delete_meeting(
    meeting_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    result = await db.execute(
        select(models.Meeting)
        .options(selectinload(models.Meeting.attendees))
        .where(models.Meeting.id == meeting_id)
    )
    meeting = result.scalars().first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")

    attendee_ids = {a.employee_id for a in meeting.attendees}
    is_organizer = meeting.organizer_id == current.id
    is_admin = current.role in ("admin", models.EmployeeRole.admin)
    is_team_lead = current.role in ("team_lead", models.EmployeeRole.team_lead)
    is_attendee = current.id in attendee_ids

    if not (is_organizer or is_admin or is_team_lead or is_attendee):
        raise HTTPException(status_code=403, detail="You do not have permission to cancel this meeting")

    # Clean up attendee associations explicitly before deleting the meeting
    await db.execute(
        delete(models.MeetingAttendee).where(models.MeetingAttendee.meeting_id == meeting_id)
    )
    await db.delete(meeting)
    await db.commit()

    # Broadcast meeting removal to all connected clients
    await manager.broadcast_to_all("meeting.deleted", {"meeting_id": meeting_id})
    return None

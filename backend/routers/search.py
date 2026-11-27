"""
Iryax TMS - Search Router
GET /api/search/messages?q=&conversation_id=
GET /api/search/tasks?q=
GET /api/search/employees?q=
"""
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, and_
from sqlalchemy.orm import selectinload

from database import get_db
import models
import schemas
from auth import get_current_active_employee

router = APIRouter(prefix="/api/search", tags=["search"])


@router.get("/messages", response_model=list[schemas.MessageOut])
async def search_messages(
    q: str = Query(..., min_length=2),
    conversation_id: Optional[int] = None,
    limit: int = Query(30, le=100),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Full-text search across messages the user has access to."""
    # Subquery: conversations the user is a member of
    member_conv_stmt = (
        select(models.ConversationMember.conversation_id)
        .where(models.ConversationMember.employee_id == current.id)
    )

    query = (
        select(models.Message)
        .options(selectinload(models.Message.sender))
        .where(
            and_(
                models.Message.is_deleted == False,
                models.Message.content.ilike(f"%{q}%"),
                models.Message.conversation_id.in_(member_conv_stmt),
            )
        )
    )
    if conversation_id:
        query = query.where(models.Message.conversation_id == conversation_id)

    query = query.order_by(models.Message.created_at.desc()).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/tasks", response_model=list[schemas.TaskOut])
async def search_tasks(
    q: str = Query(..., min_length=2),
    limit: int = Query(30, le=100),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    query = (
        select(models.Task)
        .options(selectinload(models.Task.assignee), selectinload(models.Task.creator))
        .where(
            or_(
                models.Task.title.ilike(f"%{q}%"),
                models.Task.description.ilike(f"%{q}%"),
            )
        )
    )
    if current.role != models.EmployeeRole.admin:
        query = query.where(
            or_(
                models.Task.assignee_id == current.id,
                models.Task.creator_id == current.id,
                models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id == current.id)),
            )
        )
    query = query.order_by(models.Task.created_at.desc()).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/employees", response_model=list[schemas.EmployeeShort])
async def search_employees(
    q: str = Query(..., min_length=1),
    limit: int = Query(20, le=50),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    result = await db.execute(
        select(models.Employee)
        .where(models.Employee.is_active == True)
        .where(
            or_(
                models.Employee.username.ilike(f"%{q}%"),
                models.Employee.full_name.ilike(f"%{q}%"),
                models.Employee.email.ilike(f"%{q}%"),
            )
        )
        .limit(limit)
    )
    return result.scalars().all()


@router.get("/all")
async def search_all(
    q: str = Query(..., min_length=2),
    limit: int = Query(10, le=50),
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Combined search across messages, tasks, and employees."""
    msgs = await search_messages(q=q, limit=limit, db=db, current=current)
    tasks = await search_tasks(q=q, limit=limit, db=db, current=current)
    employees = await search_employees(q=q, limit=limit, db=db, current=current)
    return {
        "messages": msgs,
        "tasks": tasks,
        "employees": employees,
    }


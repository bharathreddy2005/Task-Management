"""
Iryax TMS - Admin Router
Admin-only endpoints for:
  - Dashboard stats
  - Employee management (activate/deactivate, role change)
  - AI policy management
  - Audit log review
  - Escalation rules
"""
import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, and_
from datetime import datetime, timedelta, timezone
from typing import Optional

from database import get_db
import models
import schemas
from auth import get_current_active_employee, require_role

router = APIRouter(prefix="/api/admin", tags=["admin"])

_admin_only = require_role(models.EmployeeRole.admin)
_lead_or_admin = require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead)


# ─── Dashboard Stats ─────────────────────────────────────────

@router.get("/stats")
async def get_stats(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_lead_or_admin),
):
    now = datetime.now(timezone.utc)
    day_ago = now - timedelta(days=1)

    total_employees = (await db.execute(func.count(models.Employee.id))).scalar()
    online_employees = (await db.execute(
        select(func.count(models.Employee.id)).where(models.Employee.is_online == True)
    )).scalar()
    total_tasks = (await db.execute(func.count(models.Task.id))).scalar()
    overdue_tasks = (await db.execute(
        select(func.count(models.Task.id)).where(
            and_(
                models.Task.due_date < now,
                models.Task.status.in_([models.TaskStatus.pending, models.TaskStatus.in_progress]),
            )
        )
    )).scalar()
    messages_today = (await db.execute(
        select(func.count(models.Message.id)).where(models.Message.created_at >= day_ago)
    )).scalar()
    ai_actions_today = (await db.execute(
        select(func.count(models.AIActivityLog.id)).where(models.AIActivityLog.created_at >= day_ago)
    )).scalar()
    pending_followups = (await db.execute(
        select(func.count(models.AIFollowup.id)).where(
            models.AIFollowup.status == models.FollowupStatus.pending
        )
    )).scalar()

    return {
        "total_employees": total_employees,
        "online_employees": online_employees,
        "total_tasks": total_tasks,
        "overdue_tasks": overdue_tasks,
        "messages_today": messages_today,
        "ai_actions_today": ai_actions_today,
        "pending_followups": pending_followups,
        "generated_at": now.isoformat(),
    }


# ─── Employee Management ─────────────────────────────────────

@router.put("/employees/{employee_id}/activate", response_model=schemas.EmployeeOut)
async def activate_employee(
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_admin_only),
):
    emp = await _get_employee_or_404(db, employee_id)
    emp.is_active = True
    await db.commit()
    await db.refresh(emp)
    return emp


@router.put("/employees/{employee_id}/deactivate", response_model=schemas.EmployeeOut)
async def deactivate_employee(
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_admin_only),
):
    emp = await _get_employee_or_404(db, employee_id)
    if emp.id == current.id:
        raise HTTPException(status_code=400, detail="Cannot deactivate yourself")
    emp.is_active = False
    await db.commit()
    await db.refresh(emp)
    return emp


@router.put("/employees/{employee_id}/role")
async def change_role(
    employee_id: int,
    role: models.EmployeeRole,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_admin_only),
):
    emp = await _get_employee_or_404(db, employee_id)
    old_role = emp.role
    emp.role = role
    await db.commit()
    return {"employee_id": employee_id, "old_role": old_role, "new_role": role}


# ─── AI Audit Logs ───────────────────────────────────────────

@router.get("/ai/audit", response_model=list[schemas.AIActivityLogOut])
async def get_ai_audit(
    task_id: Optional[int] = None,
    employee_id: Optional[int] = None,
    limit: int = 200,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_lead_or_admin),
):
    query = (
        select(models.AIActivityLog)
        .order_by(models.AIActivityLog.created_at.desc())
        .limit(limit)
    )
    if current.role != models.EmployeeRole.admin:
        query=query.join(models.Task,models.Task.id==models.AIActivityLog.task_id).where(
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id==current.id)))
    if task_id:
        query = query.where(models.AIActivityLog.task_id == task_id)
    if employee_id:
        query = query.where(models.AIActivityLog.employee_id == employee_id)
    result = await db.execute(query)
    return result.scalars().all()


# ─── Escalation Overview ─────────────────────────────────────

@router.get("/escalations")
async def get_escalations(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(_lead_or_admin),
):
    query = select(models.AIFollowup)
    if current.role != models.EmployeeRole.admin:
        query=query.join(models.Task,models.Task.id==models.AIFollowup.task_id).where(
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id==current.id)))
    result = await db.execute(
        query
        .where(models.AIFollowup.status == models.FollowupStatus.escalated)
        .order_by(models.AIFollowup.created_at.desc())
        .limit(100)
    )
    followups = result.scalars().all()
    return [schemas.AIFollowupOut.model_validate(f) for f in followups]


# ─── System Settings ─────────────────────────────────────────

@router.get("/settings")
async def get_system_settings(current: models.Employee = Depends(_admin_only)):
    from config import settings as cfg
    return {
        "ai_model": cfg.AI_MODEL,
        "scheduler_interval_seconds": cfg.SCHEDULER_INTERVAL_SECONDS,
        "max_upload_size_mb": cfg.MAX_UPLOAD_SIZE_MB,
        "rate_limit_messages_per_minute": cfg.RATE_LIMIT_MESSAGES_PER_MINUTE,
    }


# ─── Helper ──────────────────────────────────────────────────

async def _get_employee_or_404(db: AsyncSession, employee_id: int) -> models.Employee:
    result = await db.execute(
        select(models.Employee).where(models.Employee.id == employee_id)
    )
    emp = result.scalars().first()
    if not emp:
        raise HTTPException(status_code=404, detail="Employee not found")
    return emp

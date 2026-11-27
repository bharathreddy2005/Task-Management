"""
Iryax TMS - AI Agent Router
GET  /api/ai/activity          - Audit trail of AI actions
GET  /api/ai/followups         - AI follow-ups for a task
GET  /api/ai/policies          - List AI policies
POST /api/ai/policies          - Create AI policy
PUT  /api/ai/policies/{id}     - Update AI policy
"""

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import and_, update
from typing import Optional

from database import get_db
import models
import schemas
from auth import get_current_active_employee, require_role
from outbox import lock_scheduler
from datetime import datetime, timezone
import json
from pydantic import BaseModel, Field
from permissions import require_task_access

router = APIRouter(prefix="/api/ai", tags=["ai"])


@router.get("/analyses")
async def list_analyses(limit: int = Query(50, ge=1, le=200), db: AsyncSession = Depends(get_db),
                        current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))):
    query = select(models.AIReplyAnalysis).join(models.Task, models.Task.id == models.AIReplyAnalysis.task_id)
    if current.role != models.EmployeeRole.admin:
        query = query.where(models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id == current.id)))
    rows = (await db.execute(query.order_by(models.AIReplyAnalysis.created_at.desc()).limit(limit))).scalars().all()
    from ai_workflow import utc
    return [{'id':r.id,'task_id':r.task_id,'message_id':r.message_id,'analysis':json.loads(r.payload),
        'needs_review':r.needs_review,'reviewed_at':utc(r.reviewed_at),'backend':r.backend,'created_at':utc(r.created_at)} for r in rows]


@router.post("/analyses/{analysis_id}/review")
async def review_analysis(analysis_id: int, db: AsyncSession = Depends(get_db),
                          current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))):
    record = await db.get(models.AIReplyAnalysis, analysis_id)
    if not record: raise HTTPException(status_code=404, detail="Analysis not found")
    await require_task_access(db, record.task_id, current)
    if record.reviewed_at is None:
        record.reviewed_by=current.id; record.reviewed_at=datetime.now(timezone.utc)
        db.add(models.AIActivityLog(action='analysis_reviewed',task_id=record.task_id,employee_id=current.id,
            details=json.dumps({'analysis_id':record.id,'action':'acknowledge_only','task_changed':False}),
            rule_applied='human_review',agent_model='human'))
        await db.commit()
    return {'id':record.id,'reviewed_at':record.reviewed_at,'task_changed':False}


class CopilotQuery(BaseModel):
    prompt: str = Field(min_length=1,max_length=2000)


@router.post("/query")
async def query_summary(payload: CopilotQuery, db: AsyncSession = Depends(get_db),
                         current: models.Employee = Depends(get_current_active_employee)):
    from sqlalchemy import or_
    query=select(models.Task)
    if current.role != models.EmployeeRole.admin:
        query=query.where(or_(models.Task.assignee_id==current.id,models.Task.creator_id==current.id,
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id==current.id))))
    tasks=(await db.execute(query)).scalars().all()
    now=datetime.now(timezone.utc)
    from ai_workflow import utc
    active=[t for t in tasks if t.status not in (models.TaskStatus.completed,models.TaskStatus.cancelled)]
    overdue=sum(bool(t.due_date and utc(t.due_date)<now) for t in active)
    blocked=sum(bool(t.is_blocked or t.status==models.TaskStatus.blocked) for t in active)
    return {'response':f'Workspace summary from your permitted tasks: {len(tasks)} total, {len(active)} active, '
        f'{overdue} overdue, {blocked} blocked. Open Tasks / Planner to review progress. '
        'This assistant does not change deadlines, assignments or completion status.'}


# ─────────────────────────── ACTIVITY LOG ────────────────────

@router.get("/activity", response_model=list[schemas.AIActivityLogOut])
async def get_ai_activity(
    task_id: Optional[int] = None,
    limit: int = 100,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))
):
    query = select(models.AIActivityLog).order_by(models.AIActivityLog.created_at.desc()).limit(min(limit, 500))
    if current.role != models.EmployeeRole.admin:
        query = query.join(models.Task, models.Task.id == models.AIActivityLog.task_id).where(
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id == current.id)))
    if task_id:
        query = query.where(models.AIActivityLog.task_id == task_id)
    result = await db.execute(query)
    return result.scalars().all()


# ─────────────────────────── FOLLOWUPS ───────────────────────

@router.get("/followups", response_model=list[schemas.AIFollowupOut])
async def get_followups(
    task_id: Optional[int] = None,
    status: Optional[models.FollowupStatus] = None,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))
):
    query = select(models.AIFollowup).order_by(models.AIFollowup.scheduled_at.desc())
    if current.role != models.EmployeeRole.admin:
        query = query.join(models.Task, models.Task.id == models.AIFollowup.task_id).where(
            models.Task.team_id.in_(select(models.Team.id).where(models.Team.team_lead_id == current.id)))
    if task_id:
        query = query.where(models.AIFollowup.task_id == task_id)
    if status:
        query = query.where(models.AIFollowup.status == status)
    result = await db.execute(query)
    return result.scalars().all()


# ─────────────────────────── POLICIES ────────────────────────

@router.get("/policies", response_model=list[schemas.AIPolicyOut])
async def list_policies(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(select(models.AIPolicy))
    return result.scalars().all()


@router.post("/policies", response_model=schemas.AIPolicyOut, status_code=201)
async def create_policy(
    policy_in: schemas.AIPolicyCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin))
):
    if not await lock_scheduler(db):
        raise HTTPException(status_code=409, detail="Scheduler is busy; retry the policy update")
    if policy_in.is_active:
        await db.execute(update(models.AIPolicy).values(is_active=False))
    policy = models.AIPolicy(**policy_in.model_dump())
    db.add(policy)
    await db.flush()
    if policy.is_active and not policy.can_send_reminders:
        await db.execute(update(models.AIFollowup).where(
            models.AIFollowup.status == models.FollowupStatus.pending).values(status=models.FollowupStatus.cancelled))
    await db.commit()
    await db.refresh(policy)
    return policy


@router.put("/policies/{policy_id}", response_model=schemas.AIPolicyOut)
async def update_policy(
    policy_id: int,
    policy_in: schemas.AIPolicyCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin))
):
    if not await lock_scheduler(db):
        raise HTTPException(status_code=409, detail="Scheduler is busy; retry the policy update")
    result = await db.execute(select(models.AIPolicy).where(models.AIPolicy.id == policy_id))
    policy = result.scalars().first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")

    if policy_in.is_active:
        await db.execute(update(models.AIPolicy).where(models.AIPolicy.id != policy_id).values(is_active=False))
    for field, value in policy_in.model_dump().items():
        setattr(policy, field, value)

    active_sending = (await db.execute(select(models.AIPolicy.id).where(
        models.AIPolicy.is_active == True, models.AIPolicy.can_send_reminders == True))).first()
    if not active_sending:
        await db.execute(update(models.AIFollowup).where(
            models.AIFollowup.status == models.FollowupStatus.pending).values(status=models.FollowupStatus.cancelled))

    await db.commit()
    await db.refresh(policy)
    return policy

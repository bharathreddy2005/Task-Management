"""
Iryax TMS - Teams Router
POST /api/teams
GET  /api/teams
GET  /api/teams/{id}
PUT  /api/teams/{id}
POST /api/teams/{id}/members
DELETE /api/teams/{id}/members/{employee_id}
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from database import get_db
import models
import schemas
from auth import get_current_active_employee, require_role
from permissions import require_team_management, sync_team_conversations

router = APIRouter(prefix="/api/teams", tags=["teams"])


@router.post("", response_model=schemas.TeamOut, status_code=201)
async def create_team(
    team_in: schemas.TeamCreate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin))
):
    team = models.Team(**team_in.model_dump())
    db.add(team)
    await db.commit()
    await db.refresh(team)
    result = await db.execute(
        select(models.Team).options(selectinload(models.Team.members)).where(models.Team.id == team.id)
    )
    return result.scalars().first()


@router.get("", response_model=list[schemas.TeamOut])
async def list_teams(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Team).options(selectinload(models.Team.members))
    )
    return result.scalars().all()


@router.get("/{team_id}", response_model=schemas.TeamOut)
async def get_team(
    team_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Team).options(selectinload(models.Team.members)).where(models.Team.id == team_id)
    )
    team = result.scalars().first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")
    return team


@router.put("/{team_id}", response_model=schemas.TeamOut)
async def update_team(
    team_id: int,
    update_data: schemas.TeamUpdate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))
):
    await require_team_management(db, team_id, current)
    result = await db.execute(select(models.Team).where(models.Team.id == team_id))
    team = result.scalars().first()
    if not team:
        raise HTTPException(status_code=404, detail="Team not found")

    if current.role != models.EmployeeRole.admin and "team_lead_id" in update_data.model_fields_set:
        raise HTTPException(status_code=403, detail="Only administrators can appoint team leads")
    for field, value in update_data.model_dump(exclude_unset=True).items():
        setattr(team, field, value)
    await sync_team_conversations(db, team_id)
    await db.commit()

    result = await db.execute(
        select(models.Team).options(selectinload(models.Team.members)).where(models.Team.id == team_id)
    )
    return result.scalars().first()


@router.post("/{team_id}/members/{employee_id}", status_code=204)
async def add_member(
    team_id: int,
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))
):
    await require_team_management(db, team_id, current)
    result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
    employee = result.scalars().first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    old_team = employee.team_id
    employee.team_id = team_id
    await sync_team_conversations(db, old_team)
    await sync_team_conversations(db, team_id)
    await db.commit()


@router.delete("/{team_id}/members/{employee_id}", status_code=204)
async def remove_member(
    team_id: int,
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(require_role(models.EmployeeRole.admin, models.EmployeeRole.team_lead))
):
    await require_team_management(db, team_id, current)
    result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
    employee = result.scalars().first()
    if not employee or employee.team_id != team_id:
        raise HTTPException(status_code=404, detail="Employee not in this team")
    employee.team_id = None
    await sync_team_conversations(db, team_id)
    await db.commit()

"""
Iryax TMS - Employees Router
GET  /api/employees
GET  /api/employees/{id}
PUT  /api/employees/{id}
GET  /api/employees/search?q=...
"""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_

from database import get_db
import models
import schemas
from auth import get_current_active_employee, require_role

router = APIRouter(prefix="/api/employees", tags=["employees"])


@router.post("", response_model=schemas.EmployeeOut, status_code=201)
async def create_employee(employee_in: schemas.EmployeeCreate, db: AsyncSession = Depends(get_db),
                          current: models.Employee = Depends(require_role(models.EmployeeRole.admin))):
    from auth import get_password_hash
    exists = await db.execute(select(models.Employee.id).where(
        or_(models.Employee.username == employee_in.username, models.Employee.email == employee_in.email)))
    if exists.first():
        raise HTTPException(status_code=409, detail="Username or email already registered")
    employee = models.Employee(**employee_in.model_dump(exclude={"password"}),
                               hashed_password=get_password_hash(employee_in.password))
    db.add(employee)
    await db.commit()
    await db.refresh(employee)
    from permissions import sync_team_conversations
    await sync_team_conversations(db, employee.team_id)
    await db.commit()
    return employee


@router.get("", response_model=list[schemas.EmployeeOut])
async def list_employees(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(select(models.Employee).where(models.Employee.is_active == True))
    from redis_client import redis_service
    employees = result.scalars().all()
    online = await redis_service.get_online_employees()
    return [schemas.EmployeeOut.model_validate(employee).model_copy(update={"is_online": employee.id in online}) for employee in employees]


@router.get("/search", response_model=list[schemas.EmployeeShort])
async def search_employees(
    q: str,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(
        select(models.Employee).where(
            models.Employee.is_active == True
        ).where(
            or_(
                models.Employee.username.ilike(f"%{q}%"),
                models.Employee.full_name.ilike(f"%{q}%"),
                models.Employee.email.ilike(f"%{q}%"),
            )
        ).limit(20)
    )
    return result.scalars().all()


@router.get("/{employee_id}", response_model=schemas.EmployeeOut)
async def get_employee(
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
    employee = result.scalars().first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")
    return employee


@router.put("/{employee_id}", response_model=schemas.EmployeeOut)
async def update_employee(
    employee_id: int,
    update_data: schemas.EmployeeUpdate,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    # Only self-update or admin
    if current.role != models.EmployeeRole.admin and ({"role", "team_id"} & update_data.model_fields_set):
        raise HTTPException(status_code=403, detail="Only administrators can change roles or teams")
    if current.id != employee_id and current.role != models.EmployeeRole.admin:
        raise HTTPException(status_code=403, detail="Not authorized")

    result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
    employee = result.scalars().first()
    if not employee:
        raise HTTPException(status_code=404, detail="Employee not found")

    old_team_id = employee.team_id
    for field, value in update_data.model_dump(exclude_unset=True).items():
        setattr(employee, field, value)

    from permissions import sync_team_conversations
    await sync_team_conversations(db, old_team_id)
    await sync_team_conversations(db, employee.team_id)
    await db.commit()
    await db.refresh(employee)
    return employee

"""
Iryax TMS - Auth Router
POST /api/auth/register
POST /api/auth/login
GET  /api/auth/me
PUT  /api/auth/me/presence
"""

from fastapi import APIRouter, Depends, HTTPException, status, Response
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from datetime import datetime, timezone

from database import get_db
import models
import schemas
from auth import (
    get_password_hash, verify_password,
    create_access_token, get_current_active_employee
)
from ws_manager import manager
from config import settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=schemas.EmployeeOut, status_code=201)
async def register(employee_in: schemas.EmployeeCreate, db: AsyncSession = Depends(get_db)):
    if employee_in.role != models.EmployeeRole.employee or employee_in.team_id is not None:
        raise HTTPException(status_code=403, detail="Public registration cannot assign roles or teams")
    # Check uniqueness
    result = await db.execute(
        select(models.Employee).where(
            (models.Employee.username == employee_in.username) |
            (models.Employee.email == employee_in.email)
        )
    )
    existing = result.scalars().first()
    if existing:
        raise HTTPException(status_code=400, detail="Username or email already registered")

    employee = models.Employee(
        username=employee_in.username,
        full_name=employee_in.full_name,
        email=employee_in.email,
        hashed_password=get_password_hash(employee_in.password),
        role=employee_in.role,
        avatar_url=employee_in.avatar_url,
        team_id=employee_in.team_id,
    )
    db.add(employee)
    await db.commit()
    await db.refresh(employee)
    return employee


@router.post("/login", response_model=schemas.Token)
async def login(response: Response, form_data: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(models.Employee).where(models.Employee.username == form_data.username)
    )
    employee = result.scalars().first()
    if not employee or not employee.is_active or not verify_password(form_data.password, employee.hashed_password):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Incorrect username or password")

    # Mark online
    employee.is_online = True
    employee.last_seen = datetime.now(timezone.utc)
    await db.commit()
    await manager.broadcast_presence(employee.id, True)

    token = create_access_token({"sub": str(employee.id)})
    response.set_cookie("attachment_session", token, httponly=True, secure=settings.SECURE_COOKIES,
                        samesite="strict", path="/api/attachments", max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60)
    return {"access_token": token, "token_type": "bearer"}


@router.post("/logout", status_code=204)
async def logout(response: Response):
    response.delete_cookie("attachment_session", path="/api/attachments")


@router.get("/me", response_model=schemas.EmployeeOut)
async def get_me(current: models.Employee = Depends(get_current_active_employee)):
    return current


@router.put("/me/presence")
async def update_presence(
    is_online: bool,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee)
):
    current.is_online = is_online
    current.last_seen = datetime.now(timezone.utc)
    await db.commit()
    await manager.broadcast_presence(current.id, is_online)
    return {"status": "ok", "is_online": is_online}

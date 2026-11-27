"""
Iryax TMS - JWT Authentication
"""
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
import bcrypt
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from config import settings
from database import get_db
import models

pwd_context = CryptContext(schemes=["pbkdf2_sha256"], pbkdf2_sha256__default_rounds=600000)
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


def verify_password(plain: str, hashed: str) -> bool:
    try:
        if hashed.startswith(("$2a$", "$2b$", "$2y$")):
            # Legacy bcrypt hashes remain usable without Passlib's incompatible self-test.
            return bcrypt.checkpw(plain.encode("utf-8")[:72], hashed.encode("ascii"))
        return pwd_context.verify(plain, hashed)
    except (ValueError, TypeError):
        return False


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


async def get_current_employee(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> models.Employee:
    exc = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        sub = payload.get("sub")
        emp_id = payload.get("id")
        if sub is None and emp_id is None:
            raise exc
    except JWTError:
        raise exc

    employee = None
    # 1. Try by numeric ID
    try:
        target_id = int(emp_id if emp_id is not None else sub)
        result = await db.execute(
            select(models.Employee).where(models.Employee.id == target_id)
        )
        employee = result.scalars().first()
    except (ValueError, TypeError):
        pass

    # 2. Try by username if sub is a string username
    if employee is None and isinstance(sub, str):
        result = await db.execute(
            select(models.Employee).where(models.Employee.username == sub)
        )
        employee = result.scalars().first()

    if employee is None or not employee.is_active:
        raise exc
    return employee


async def get_current_active_employee(
    current: models.Employee = Depends(get_current_employee),
) -> models.Employee:
    if not current.is_active:
        raise HTTPException(status_code=400, detail="Inactive employee")
    return current


def require_role(*roles: models.EmployeeRole):
    """Dependency factory: restrict endpoint to specific roles."""
    async def checker(
        employee: models.Employee = Depends(get_current_active_employee),
    ) -> models.Employee:
        if employee.role not in roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions")
        return employee
    return checker

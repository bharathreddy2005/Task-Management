"""
Iryax TMS - Presence Router
GET /api/presence            - online employee IDs
GET /api/presence/{emp_id}   - single employee presence
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from database import get_db
import models
import schemas
from auth import get_current_active_employee
from ws_manager import manager
from redis_client import redis_service

router = APIRouter(prefix="/api/presence", tags=["presence"])


@router.get("")
async def get_presence(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Return list of currently online employee IDs from in-memory WS manager."""
    online_ids = list(await redis_service.get_online_employees())
    return {"online_employee_ids": online_ids}


@router.get("/{employee_id}")
async def get_employee_presence(
    employee_id: int,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    result = await db.execute(
        select(models.Employee).where(models.Employee.id == employee_id)
    )
    emp = result.scalars().first()
    if not emp:
        from fastapi import HTTPException
        raise HTTPException(status_code=404, detail="Employee not found")

    # WS manager is source of truth for real-time presence
    is_online = await redis_service.is_online(employee_id)
    return {
        "employee_id": employee_id,
        "is_online": is_online,
        "last_seen": emp.last_seen.isoformat() if emp.last_seen else None,
        "status_text": emp.status_text,
        "status_emoji": emp.status_emoji,
    }


@router.post("/heartbeat")
async def send_heartbeat(
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Keep-alive heartbeat updating last_seen and online status."""
    current.last_seen = models.utcnow()
    current.is_online = True
    await db.commit()
    return {"status": "ok", "last_seen": current.last_seen.isoformat()}


@router.put("/status")
async def update_status(
    status_data: dict,
    db: AsyncSession = Depends(get_db),
    current: models.Employee = Depends(get_current_active_employee),
):
    """Update custom status text and emoji."""
    current.status_text = status_data.get("status_text")
    current.status_emoji = status_data.get("status_emoji")
    await db.commit()
    return {
        "status": "ok",
        "status_text": current.status_text,
        "status_emoji": current.status_emoji,
    }


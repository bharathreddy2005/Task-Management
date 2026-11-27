"""Durable scheduler events, persisted in the same transaction as messages."""
import json
from sqlalchemy import select, text
from database import AsyncSessionLocal
import models
from ws_manager import manager as live_manager


async def lock_scheduler(db):
    if db.bind.dialect.name == "sqlite":
        # Serialize SQLite writers. PostgreSQL uses a transaction-scoped advisory lock instead.
        await db.execute(text("BEGIN IMMEDIATE"))
        return True
    if db.bind.dialect.name == "postgresql":
        return bool((await db.execute(text("SELECT pg_try_advisory_xact_lock(7300626)"))).scalar())
    raise RuntimeError("Scheduler requires SQLite or PostgreSQL")


class TransactionalEvents:
    def __init__(self, db):
        self.db = db

    async def send_to_employee(self, employee_id, event, data):
        if event == "notification.new":
            await self.db.flush()
            query = select(models.Notification).where(models.Notification.employee_id == employee_id)
            if data.get("message_id"):
                query = query.where(models.Notification.message_id == data["message_id"])
            elif data.get("task_id"):
                query = query.where(models.Notification.task_id == data["task_id"])
            elif data.get("title"):
                query = query.where(models.Notification.title == data["title"])
            notification = (await self.db.execute(query.order_by(models.Notification.id.desc()).limit(1))).scalars().first()
            if notification:
                data = {**data, "id": notification.id, "created_at": notification.created_at.isoformat()}
        self.db.add(models.EventOutbox(target_type="employee", target_id=employee_id,
            event=event, payload=json.dumps(data)))

    async def broadcast_to_conversation(self, conversation_id, event, data):
        self.db.add(models.EventOutbox(target_type="conversation", target_id=conversation_id,
            event=event, payload=json.dumps(data)))


async def dispatch_outbox():
    # One publisher at a time, including across backend workers.
    async with AsyncSessionLocal() as db:
        if not await lock_scheduler(db):
            return
        records = (await db.execute(select(models.EventOutbox).where(
            models.EventOutbox.delivered_at.is_(None)).order_by(models.EventOutbox.id).limit(200))).scalars().all()
        for row in records:
            data = json.loads(row.payload)
            data["event_id"] = row.id
            if row.target_type == "employee":
                await live_manager.send_to_employee(row.target_id, row.event, data)
            else:
                await live_manager.broadcast_to_conversation(row.target_id, row.event, data)
            row.delivered_at = models.utcnow()
        await db.commit()

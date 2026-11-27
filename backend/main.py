"""
Iryax TMS - Main Application Entry Point
"""

import asyncio
import logging
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pathlib import Path

from config import settings
from database import engine, Base
import models  # noqa: F401 - register all ORM models before create_all

# Routers
from routers.auth import router as auth_router
from routers.employees import router as employees_router
from routers.teams import router as teams_router
from routers.conversations import router as conversations_router
from routers.conversations_extra import router as conversations_extra_router
from routers.tasks import router as tasks_router
from routers.meetings import router as meetings_router
from routers.notifications import router as notifications_router
from routers.ai import router as ai_router
from routers.admin import router as admin_router
from routers.attachments import router as attachments_router
from routers.search import router as search_router
from routers.mentions import router as mentions_router
from routers.presence import router as presence_router
from routers.websocket import router as ws_router

# Middleware
from middleware.rate_limiter import RateLimitMiddleware

# Scheduler
from scheduler import run_scheduler
from seed import seed

logging.basicConfig(
    level=logging.DEBUG if settings.DEBUG else logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(name)s: %(message)s",
)
logger = logging.getLogger("main")


from redis_client import redis_service


async def ensure_database_ready():
    from sqlalchemy import inspect
    from sqlalchemy.future import select
    from database import AsyncSessionLocal

    if settings.AUTO_MIGRATE:
        def upgrade_schema():
            from alembic.config import Config
            from alembic import command
            config = Config(str(Path(__file__).parent / "alembic.ini"))
            config.set_main_option("script_location", str(Path(__file__).parent / "alembic"))
            command.upgrade(config, "head")
        await asyncio.to_thread(upgrade_schema)

    async with engine.begin() as conn:
        table_names = set(await conn.run_sync(lambda sync_conn: inspect(sync_conn).get_table_names()))

    required_tables = {
        "employees",
        "teams",
        "conversations",
        "tasks",
        "ai_policies",
        "meetings",
        "meeting_attendees",
    }
    missing_tables = required_tables - table_names
    if missing_tables:
        raise RuntimeError(f"Missing database tables {sorted(missing_tables)}; run alembic upgrade head")

    async with AsyncSessionLocal() as db:
        has_employees = (await db.execute(select(models.Employee.id).limit(1))).scalar_one_or_none() is not None
        has_policy = (await db.execute(select(models.AIPolicy.id).limit(1))).scalar_one_or_none() is not None

        if settings.SEED_DEMO_DATA and (not has_employees or not has_policy):
            logger.warning("Demo data missing; seeding required records.")
            await seed()



@asynccontextmanager
async def lifespan(app: FastAPI):
    # ─── Startup ───────────────────────────────────────────────
    logger.info("Initializing database...")
    await ensure_database_ready()
    logger.info("Database ready.")

    # Initialize Redis service
    await redis_service.init_redis()
    from ws_manager import manager
    redis_service.start_listener(manager.receive_redis_event)

    # Ensure upload directory exists
    Path(settings.UPLOAD_DIR).mkdir(parents=True, exist_ok=True)

    # Start background scheduler
    scheduler_task = asyncio.create_task(run_scheduler()) if settings.SCHEDULER_ENABLED else None
    logger.info("Background scheduler started.")

    yield  # ─── App is running ────────────────────────────────

    # ─── Shutdown ──────────────────────────────────────────────
    if scheduler_task:
        scheduler_task.cancel()
        try:
            await scheduler_task
        except asyncio.CancelledError:
            pass
    await redis_service.close()
    logger.info("Scheduler and Redis stopped. Shutting down.")



app = FastAPI(
    title=settings.APP_NAME,
    description=(
        "Chat + Real-Time Communication + AI Task Follow-up Agent\n\n"
        "**WebSocket**: Connect to `WS /ws/chat/{conversation_id}?token=<jwt>`\n\n"
        "**Events emitted**: `message.new`, `message.read`, `typing.start`, "
        "`typing.stop`, `presence.update`, `task.updated`, `notification.new`, `connection.ready`"
    ),
    version=settings.APP_VERSION,
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# ─── Middleware ────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "https://localhost:5173",
        "http://localhost:5174",
        "https://localhost:5174",
        "http://127.0.0.1:5173",
        "https://127.0.0.1:5173",
        "http://192.168.1.12:5173",
        "https://192.168.1.12:5173",
        "http://192.168.1.27:5173",
        "https://192.168.1.27:5173",
    ],
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(RateLimitMiddleware)

# ─── Static file serving for uploads ──────────────────────────
uploads_dir = Path(settings.UPLOAD_DIR)
uploads_dir.mkdir(parents=True, exist_ok=True)
# Files are served only by the authenticated attachments router.

# ─── Register Routers ─────────────────────────────────────────
app.include_router(ws_router)              # WebSocket  /ws/...
app.include_router(auth_router)            # /api/auth/...
app.include_router(employees_router)       # /api/employees/...
app.include_router(teams_router)           # /api/teams/...
app.include_router(conversations_router)   # /api/conversations/... (core)
app.include_router(conversations_extra_router)  # /api/conversations/... (extra)
app.include_router(tasks_router)           # /api/tasks/...
app.include_router(meetings_router)         # /api/meetings/...
app.include_router(notifications_router)   # /api/notifications/...
app.include_router(ai_router)              # /api/ai/...
app.include_router(admin_router)           # /api/admin/...
app.include_router(attachments_router)     # /api/attachments/...
app.include_router(search_router)          # /api/search/...
app.include_router(mentions_router)        # /api/mentions/...
app.include_router(presence_router)        # /api/presence/...


# ─── Health endpoints ─────────────────────────────────────────
@app.get("/", tags=["health"])
def read_root():
    return {
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "status": "running",
        "docs": "/docs",
    }


@app.get("/health", tags=["health"])
def health_check():
    return {"status": "ok"}


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=settings.DEBUG,
        log_level="debug" if settings.DEBUG else "info",
    )

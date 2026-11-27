import os
import tempfile
from pathlib import Path

import pytest
from httpx import AsyncClient, ASGITransport

# The test fixtures drop and recreate all tables, so never point them at the dev database.
test_database_path = Path(tempfile.gettempdir()) / f"taskmanagement-tests-{os.getpid()}.db"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{test_database_path.as_posix()}"

from main import app

@pytest.fixture(autouse=True)
def reset_rate_limits():
    from redis_client import redis_service
    redis_service._mem_rate_limit.clear()

@pytest.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c

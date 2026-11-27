"""Optional standalone scheduler worker. Set SCHEDULER_ENABLED=false on API instances."""
import asyncio
from scheduler import run_scheduler
from redis_client import redis_service
from database import engine


async def main():
    await redis_service.init_redis()
    try:
        await run_scheduler()
    finally:
        await redis_service.close()
        await engine.dispose()


if __name__ == '__main__':
    asyncio.run(main())

"""
Iryax TMS - Redis Integration & Cache Manager
Provides Redis functionality with in-memory fallback for:
  1. Distributed Rate Limiting (Sliding Window)
  2. Presence Tracking (Online / Offline status & TTL)
  3. Pub/Sub Message & Notification Broadcasting across backend instances
  4. Response & Session Caching
"""

import json
import logging
import time
import asyncio
import uuid
from typing import Any, Dict, Optional, Set
import redis.asyncio as aioredis

from config import settings

logger = logging.getLogger("redis_client")


class RedisService:
    def __init__(self):
        self._redis: Optional[aioredis.Redis] = None
        self._is_available: bool = False
        self._pubsub = None
        self.instance_id = uuid.uuid4().hex
        self._listener_task = None

        # Fallback memory stores when Redis is unavailable
        self._mem_rate_limit: Dict[str, list] = {}
        self._mem_presence: Dict[int, float] = {}  # employee_id -> last active timestamp

    async def init_redis(self):
        """Initialize Redis connection and test ping."""
        if not settings.REDIS_ENABLED:
            logger.info("Redis disabled via configuration.")
            return

        try:
            # Note: protocol=2 specified for compatibility with standard Redis servers
            self._redis = aioredis.from_url(
                settings.REDIS_URL,
                protocol=2,
                decode_responses=True,
                socket_timeout=3.0,
            )
            await self._redis.ping()
            self._is_available = True
            logger.info("Successfully connected to Redis at %s", settings.REDIS_URL)
        except Exception as e:
            logger.warning("Redis connection unavailable (%s). Falling back to in-memory implementation.", e)
            self._is_available = False

    async def close(self):
        """Close Redis connection."""
        if self._listener_task:
            self._listener_task.cancel()
            try:
                await self._listener_task
            except asyncio.CancelledError:
                pass
        if self._redis:
            await self._redis.aclose()
            logger.info("Redis connection closed.")

    @property
    def is_available(self) -> bool:
        return self._is_available and self._redis is not None

    # ────────────────────────── RATE LIMITING ──────────────────────────

    async def check_rate_limit(self, key: str, max_requests: int, window_seconds: int = 60) -> bool:
        """
        Sliding-window rate limiter. Returns True if request is allowed, False if exceeded.
        """
        now = time.time()
        redis_key = f"ratelimit:{key}"

        if self.is_available:
            try:
                pipe = self._redis.pipeline()
                cutoff = now - window_seconds
                pipe.zremrangebyscore(redis_key, 0, cutoff)
                pipe.zadd(redis_key, {str(now): now})
                pipe.zcard(redis_key)
                pipe.expire(redis_key, window_seconds + 5)
                results = await pipe.execute()
                current_count = results[2]
                return current_count <= max_requests
            except Exception as e:
                logger.warning("Redis rate limit error (%s), using in-memory fallback", e)

        # In-memory fallback
        timestamps = self._mem_rate_limit.get(key, [])
        cutoff = now - window_seconds
        valid_timestamps = [t for t in timestamps if t > cutoff]
        if len(valid_timestamps) >= max_requests:
            self._mem_rate_limit[key] = valid_timestamps
            return False

        valid_timestamps.append(now)
        self._mem_rate_limit[key] = valid_timestamps
        return True

    # ────────────────────────── PRESENCE ──────────────────────────────

    async def set_presence(self, employee_id: int, is_online: bool, ttl_seconds: int = 300):
        """Set employee online/offline presence in Redis."""
        key = f"presence:emp:{employee_id}:{self.instance_id}"
        if self.is_available:
            try:
                if is_online:
                    await self._redis.set(key, "online", ex=ttl_seconds)
                    await self._redis.sadd("presence:online_users", str(employee_id))
                else:
                    await self._redis.delete(key)
                    if not await self.is_online(employee_id):
                        await self._redis.srem("presence:online_users", str(employee_id))
                return
            except Exception as e:
                logger.warning("Redis presence set error (%s)", e)

        # Fallback
        if is_online:
            self._mem_presence[employee_id] = time.time()
        else:
            self._mem_presence.pop(employee_id, None)

    async def is_online(self, employee_id: int) -> bool:
        """Check if an employee is online."""
        if self.is_available:
            try:
                async for key in self._redis.scan_iter(match=f"presence:emp:{employee_id}:*"):
                    if await self._redis.exists(key):
                        return True
                return False
            except Exception as e:
                logger.warning("Redis presence get error (%s)", e)

        return time.time() - self._mem_presence.get(employee_id, 0) < 300

    async def get_online_employees(self) -> Set[int]:
        """Get set of all online employee IDs."""
        if self.is_available:
            try:
                members = await self._redis.smembers("presence:online_users")
                online = {int(m) for m in members if await self.is_online(int(m))}
                expired = members - {str(m) for m in online}
                if expired:
                    await self._redis.srem("presence:online_users", *expired)
                return online
            except Exception as e:
                logger.warning("Redis presence get all error (%s)", e)

        return {eid for eid, seen in self._mem_presence.items() if time.time() - seen < 300}

    # ────────────────────────── PUB / SUB ──────────────────────────────

    async def publish_event(self, channel: str, event_name: str, payload: dict):
        """Publish a real-time event via Redis Pub/Sub."""
        message = json.dumps({"event": event_name, "data": payload, "origin": self.instance_id})
        if self.is_available:
            try:
                await self._redis.publish(channel, message)
            except Exception as e:
                logger.warning("Redis publish error on channel %s: %s", channel, e)
                raise

    def start_listener(self, callback):
        if settings.REDIS_ENABLED:
            self._listener_task = asyncio.create_task(self._listen(callback))

    async def _listen(self, callback):
        while True:
            try:
                if not self.is_available:
                    await self.init_redis()
                    if not self.is_available:
                        await asyncio.sleep(5)
                        continue
                async with self._redis.pubsub() as pubsub:
                    await pubsub.psubscribe("chat:*", "meeting:*")
                    await callback("chat:all", "connection.resync", {})
                    while True:
                        message = await pubsub.get_message(ignore_subscribe_messages=True, timeout=1)
                        if message and message["type"] == "pmessage":
                            payload = json.loads(message["data"])
                            if payload.get("origin") != self.instance_id:
                                await callback(message["channel"], payload["event"], payload["data"])
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Redis subscription interrupted; reconnecting")
                self._is_available = False
                await asyncio.sleep(2)

    # ────────────────────────── CACHING ────────────────────────────────

    async def cache_set(self, key: str, value: Any, expire_seconds: int = 300):
        """Set cached value in Redis as JSON string."""
        if self.is_available:
            try:
                data = json.dumps(value)
                await self._redis.set(f"cache:{key}", data, ex=expire_seconds)
            except Exception as e:
                logger.warning("Redis cache set error (%s)", e)

    async def cache_get(self, key: str) -> Optional[Any]:
        """Get cached value from Redis."""
        if self.is_available:
            try:
                raw = await self._redis.get(f"cache:{key}")
                if raw:
                    return json.loads(raw)
            except Exception as e:
                logger.warning("Redis cache get error (%s)", e)
        return None

    async def cache_delete(self, key: str):
        """Delete key from cache."""
        if self.is_available:
            try:
                await self._redis.delete(f"cache:{key}")
            except Exception as e:
                logger.warning("Redis cache delete error (%s)", e)


# Global singleton instance
redis_service = RedisService()

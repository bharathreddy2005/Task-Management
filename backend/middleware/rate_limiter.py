"""
Simple in-memory rate limiter middleware for Iryax TMS.
Uses a sliding-window counter per (IP + route_prefix).
For production, replace with Redis-backed implementation.
"""
import time
from collections import defaultdict
from typing import Dict, Tuple

from fastapi import Request, HTTPException, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from config import settings


class InMemoryRateLimiter:
    """Sliding-window rate limiter backed by in-process memory."""

    def __init__(self):
        # key -> list of timestamps (seconds)
        self._store: Dict[str, list] = defaultdict(list)

    def is_allowed(self, key: str, max_requests: int, window_seconds: int = 60) -> bool:
        now = time.monotonic()
        timestamps = self._store[key]
        # Remove expired entries
        cutoff = now - window_seconds
        self._store[key] = [t for t in timestamps if t > cutoff]
        if len(self._store[key]) >= max_requests:
            return False
        self._store[key].append(now)
        return True


from redis_client import redis_service

# Route-prefix -> (max_requests, window_seconds)
_LIMITS: Dict[str, Tuple[int, int]] = {
    "/api/conversations": (settings.RATE_LIMIT_MESSAGES_PER_MINUTE, 60),
    "/api/tasks/convert": (settings.RATE_LIMIT_AI_PER_MINUTE, 60),
    "/api/attachments": (settings.RATE_LIMIT_UPLOADS_PER_MINUTE, 60),
    "/api/ai": (settings.RATE_LIMIT_AI_PER_MINUTE, 60),
}


class RateLimitMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        client_ip = request.client.host if request.client else "unknown"
        path = request.url.path

        for prefix, (max_req, window) in _LIMITS.items():
            if path.startswith(prefix):
                key = f"{client_ip}:{prefix}"
                allowed = await redis_service.check_rate_limit(key, max_req, window)
                if not allowed:
                    return JSONResponse(
                        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                        content={"detail": "Rate limit exceeded. Please slow down."},
                        headers={"Retry-After": str(window)},
                    )
                break

        return await call_next(request)


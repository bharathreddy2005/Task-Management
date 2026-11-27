"""
Shared utilities for Iryax TMS backend.
"""
import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def generate_idempotency_key(prefix: str = "") -> str:
    return f"{prefix}{uuid.uuid4().hex}"


def extract_mentions(content: str) -> List[str]:
    """Extract @username mentions from a message string."""
    return re.findall(r"@(\w+)", content)


def slugify(text: str, max_len: int = 100) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[\s_-]+", "-", text)
    return text[:max_len]


def safe_json_loads(value: Optional[str]) -> Optional[dict]:
    if not value:
        return None
    import json
    try:
        return json.loads(value)
    except Exception:
        return None

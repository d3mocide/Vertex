"""Database-backed operator gate for the two AI generation workers."""
import json
from db import get_pool

KEY = "ai_generation"


async def is_paused():
    # Fail closed if the database cannot be read. An absent setting keeps existing installs enabled.
    raw = await get_pool().fetchval("SELECT value FROM app_settings WHERE key = $1", KEY)
    value = json.loads(raw) if isinstance(raw, str) else raw
    return value is not None and (not isinstance(value, dict) or value.get("paused") is not False)

"""Admin control persists the desired gate state."""
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from routers.admin import AIGenerationConfig, get_ai_generation, set_ai_generation
from auth_middleware import _admin_only


class ControlTests(unittest.IsolatedAsyncioTestCase):
    async def test_read_default_and_paused(self):
        db = AsyncMock()
        db.get.return_value = None
        self.assertEqual(await get_ai_generation(db), {"paused": False})
        db.get.return_value = SimpleNamespace(value={"paused": True})
        self.assertEqual(await get_ai_generation(db), {"paused": True})

    async def test_write_commits_and_is_admin_only(self):
        db = AsyncMock()
        self.assertEqual(await set_ai_generation(AIGenerationConfig(paused=True), db), {"paused": True})
        db.execute.assert_awaited_once()
        db.commit.assert_awaited_once()
        self.assertTrue(_admin_only('/api/v1/admin/ai-generation'))

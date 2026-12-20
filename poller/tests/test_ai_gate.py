"""The operator gate must stop both workers before they contact a model."""
import unittest
from unittest.mock import AsyncMock, patch

import ai_gate
from pollers.incident_writeup_poller import IncidentWriteupPoller
from pollers.summary import AISummaryPoller


class GateTests(unittest.IsolatedAsyncioTestCase):
    async def test_database_setting(self):
        pool = AsyncMock()
        with patch.object(ai_gate, "get_pool", return_value=pool):
            for stored, expected in [(None, False), ('{"paused": true}', True),
                                     ('{"paused": false}', False), ('{}', True)]:
                pool.fetchval.return_value = stored
                self.assertEqual(await ai_gate.is_paused(), expected)
            pool.fetchval.side_effect = RuntimeError("database unavailable")
            with self.assertRaises(RuntimeError):
                await ai_gate.is_paused()

    async def test_paused_workers_do_not_access_work_or_model(self):
        with patch("pollers.summary.settings.summary_llm_model", "test"), \
             patch("pollers.summary.is_paused", AsyncMock(return_value=True)), \
             patch("pollers.summary.get_bus", AsyncMock()) as summary_bus:
            await AISummaryPoller().poll()
            summary_bus.assert_not_awaited()
        with patch("pollers.incident_writeup_poller.is_paused", AsyncMock(return_value=True)), \
             patch("pollers.incident_writeup_poller.get_bus", AsyncMock()) as incident_bus:
            await IncidentWriteupPoller().poll()
            incident_bus.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()

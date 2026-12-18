"""An observer must never issue scanner control commands."""
import unittest
from unittest.mock import AsyncMock, patch

from pollers.p25 import P25Poller, settings


class ScannerControlTest(unittest.IsolatedAsyncioTestCase):
    async def test_skip_respects_control_setting(self):
        poller = P25Poller()
        poller._op25_url = 'http://example.invalid'
        for enabled, expected in ((False, 0), (True, 1)):
            with self.subTest(enabled=enabled):
                client = AsyncMock()
                with patch.object(settings, 'p25_scanner_control_enabled', enabled), patch('pollers.p25.httpx.AsyncClient') as factory:
                    factory.return_value.__aenter__.return_value = client
                    await poller._send_skip()
                self.assertEqual(client.post.await_count, expected)
                if enabled:
                    self.assertEqual(client.post.await_args.kwargs['json'][0]['command'], 'skip')

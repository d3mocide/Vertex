"""An observer must never issue scanner control commands."""
import unittest
from unittest.mock import AsyncMock, patch

from pollers.p25 import P25Poller, _extract_state_payload, _normalize_state, settings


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


class MultiChannelExtractTest(unittest.TestCase):
    def test_picks_active_secondary_receiver_when_primary_is_idle(self):
        payload = [
            {
                'json_type': 'channel_update',
                'channels': ['0', '1'],
                '0': {'tgid': None, 'tag': 'Idle', 'freq': 855962500, 'encrypted': 0},
                '1': {'tgid': 3250, 'tag': 'CCOM FD Disp', 'freq': 856487500, 'encrypted': 0},
            },
        ]
        extracted = _extract_state_payload(payload)
        state = _normalize_state(extracted)
        self.assertEqual(state['state'], 'call')
        self.assertEqual(state['tgid'], 3250)
        self.assertEqual(state['tag'], 'CCOM FD Disp')
        self.assertEqual(len(state['active_channels']), 1)

    def test_prefers_unencrypted_call_and_lists_all_active_receivers(self):
        payload = [
            {
                'json_type': 'channel_update',
                'channels': ['0', '1'],
                '0': {'tgid': 34046, 'tag': 'PD Encrypted', 'freq': 855962500, 'encrypted': 1},
                '1': {'tgid': 34250, 'tag': 'WC Fire Disp', 'freq': 856487500, 'encrypted': 0},
            },
        ]
        state = _normalize_state(_extract_state_payload(payload))
        self.assertEqual(state['state'], 'call')
        self.assertEqual(state['tgid'], 34250)
        self.assertEqual([c['tgid'] for c in state['active_channels']], [34250, 34046])

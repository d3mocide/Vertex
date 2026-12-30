"""Open Waters events, and what the AIS poller reports about its own health. All ships are made up."""
import asyncio
import json
import time
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from normalizers import vessel
from pollers import ais


def _event(msg_type="PositionReport", mmsi=367000001, age_s=0, **message):
    if msg_type == "PositionReport":
        message = {"Latitude": 45.5, "Longitude": -122.7, "Sog": 4.0, "Cog": 90.0, "TrueHeading": 511,
                   "NavigationalStatus": 0, **message}
    stamp = datetime.fromtimestamp(time.time() - age_s, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f") + "123Z"
    return {"type": "event", "time": stamp, "mmsi": mmsi, "msg_type": msg_type, "lat": 45.5, "lon": -122.7,
            "attribution": "Open Waters AIS (https://openwaters.io/ais/)", "message": {"Valid": True, **message}}


@pytest.fixture(autouse=True)
def fresh(monkeypatch):
    vessel._static_cache.clear()


@pytest.fixture
def poller(monkeypatch):
    p = ais.AisPoller()
    p.published, p.beats = [], []

    async def publish(entity, **kwargs):
        p.published.append((entity, kwargs))

    async def beat(status="ok", last_error=None):
        p.beats.append((status, last_error))
    monkeypatch.setattr(ais, "publish_entity", publish)
    monkeypatch.setattr(p, "_heartbeat", beat)
    return p


def test_position_takes_its_name_and_type_from_static_messages():
    assert vessel.normalize_openwaters(_event("ShipStaticData", Name="TEST SHIP  ", Type=70, ImoNumber=0)) is None
    e = vessel.normalize_openwaters(_event())
    assert e["entity_id"] == "vessel:367000001" and e["source"] == "openwaters"
    assert e["display_name"] == "TEST SHIP" and e["identity"]["ship_type_code"] == 70
    assert e["identity"]["attribution"].startswith("Open Waters AIS")
    assert e["identity"]["true_heading"] is None and not e["position_stale"]


def test_class_b_name_and_unstated_type_keeps_the_known_one():
    vessel.normalize_openwaters(_event("StaticDataReport", ReportA={"Valid": True, "Name": "SMALL BOAT"},
                                       ReportB={"Valid": False, "ShipType": 0, "CallSign": "", "Dimension": {}}))
    vessel._static_cache["367000001"]["ship_type_code"] = 37
    vessel.normalize_openwaters(_event("ShipStaticData", Name="", Type=0))
    e = vessel.normalize_openwaters(_event())
    assert e["display_name"] == "SMALL BOAT" and e["identity"]["ship_type_code"] == 37


@pytest.mark.parametrize("event", [
    _event("AidsToNavigationReport", Name="7"), _event("BaseStationReport"), _event(Valid=False), _event(mmsi=0),
    {"type": "event"}])
def test_everything_else_is_ignored(event):
    assert vessel.normalize_openwaters(event) is None


def test_event_without_a_time_is_not_shown_as_current():
    event = _event()
    del event["time"]
    assert vessel.normalize_openwaters(event)["position_stale"]


def test_older_position_never_replaces_a_newer_one(poller):
    for age in (0, 300):
        asyncio.run(poller._publish(vessel.normalize_openwaters(_event(age_s=age))))
    assert len(poller.published) == 1


def test_replayed_position_is_shown_but_not_recorded_or_counted_as_live(poller):
    poller._last_vessel = before = time.monotonic() - 5000
    asyncio.run(poller._publish(vessel.normalize_openwaters(_event(age_s=1500))))
    assert poller.published[0][1] == {"record_observation": False} and poller._last_vessel == before
    asyncio.run(poller._publish(vessel.normalize_openwaters(_event(age_s=400))))  # a late shared feed still counts
    assert poller.published[1][1] == {"record_observation": True} and poller._last_vessel > before


def test_silence_behind_an_open_connection_is_an_error(poller):
    assert poller._health() == ("ok", None)
    poller._last_vessel = time.monotonic() - 20 * 60
    status, why = poller._health()
    assert status == "error" and "20 min" in why


class _Socket:
    def __init__(self, frames):
        self.frames, self.sent = frames, []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def send(self, text):
        self.sent.append(json.loads(text))

    async def __aiter__(self):
        for frame in self.frames:
            yield json.dumps(frame)


def _run_openwaters(monkeypatch, poller, frames, token=""):
    socket, calls = _Socket(frames), []

    def connect(url, additional_headers=None):
        calls.append((url, additional_headers))
        return socket

    async def stop(_):
        raise asyncio.CancelledError
    monkeypatch.setattr(ais.websockets, "connect", connect)
    monkeypatch.setattr(ais.asyncio, "sleep", stop)
    monkeypatch.setattr(ais.settings, "openwaters_ais_token", token)
    monkeypatch.setattr(ais, "load_regions", lambda: [SimpleNamespace(
        bbox=SimpleNamespace(min_lat=40, min_lon=-125, max_lat=52, max_lon=-115))])
    with pytest.raises(asyncio.CancelledError):
        asyncio.run(poller._run_openwaters())
    return socket, calls


def test_stream_subscribes_anonymously_and_publishes(monkeypatch, poller):
    socket, calls = _run_openwaters(monkeypatch, poller, [{"type": "welcome"}, _event(), {"type": "heartbeat"}])
    assert calls[0][1] is None
    assert socket.sent == [{"type": "subscribe", "bbox": [[40, -125, 52, -115]], "snapshot": True}]
    assert len(poller.published) == 1
    assert poller.beats[-1] == ("error", "Open Waters: connection closed")


def test_a_name_that_follows_the_position_is_shown_at_once(monkeypatch, poller):
    static = _event("ShipStaticData", Name="TEST SHIP", Type=70)
    _run_openwaters(monkeypatch, poller, [{"type": "welcome"}, _event(age_s=1500), static, static])
    assert [e["display_name"] for e, _ in poller.published] == ["367000001", "TEST SHIP"]
    assert poller.published[1][0]["identity"]["ship_type_code"] == 70
    assert poller.published[1][1] == {"record_observation": False}


def test_refused_area_is_explained_and_the_token_stays_out_of_it(monkeypatch, poller):
    _, calls = _run_openwaters(monkeypatch, poller, [
        {"type": "welcome"}, {"type": "error", "error": "bbox not allowed for this key s3cret"}], token="s3cret")
    assert calls[0][1] == {"Authorization": "Bearer s3cret"}
    status, why = poller.beats[-1]
    assert status == "error" and "120 square degrees" in why and "s3cret" not in why


@pytest.mark.parametrize("local,openwaters,key,expected", [
    ([], True, "k", ["openwaters"]), (["ws://a"], True, "", ["local", "openwaters"]),
    (["ws://a"], False, "k", ["local"]), ([], False, "k", ["aisstream"]), ([], False, "", [])])
def test_which_sources_run(monkeypatch, poller, local, openwaters, key, expected):
    ran = []

    def record(name):
        async def stream(*_):
            ran.append(name)
        return stream

    async def setup():
        poller._local_urls = local
    monkeypatch.setattr(poller, "setup", setup)
    monkeypatch.setattr(ais.settings, "openwaters_ais_enabled", openwaters)
    monkeypatch.setattr(ais.settings, "aisstream_api_key", key)
    monkeypatch.setattr(poller, "_run_ais_catcher", record("local"))
    monkeypatch.setattr(poller, "_run_openwaters", record("openwaters"))
    monkeypatch.setattr(poller, "_run_aisstream", record("aisstream"))
    monkeypatch.setattr(poller, "_report_health", record("health"))
    asyncio.run(poller.run())
    assert [r for r in ran if r != "health"] == expected

import asyncio
import json
import logging
import time
import websockets
from config import settings, load_regions
from bus import publish_entity
from normalizers.vessel import normalize_aisstream, normalize_ais_catcher, normalize_openwaters, seed_static_cache, static_data
from .base import BasePoller, _STREAM_HEARTBEAT_S
from redaction import redact_text, redact_url
from security import validate_safe_url

logger = logging.getLogger(__name__)

_RETRY_DELAY = 10
# Longest wait between Open Waters attempts: it is a free service that allows few connections per minute.
_MAX_RETRY_DELAY = 300
_OPENWATERS_URL = "wss://ais.openwaters.io/v1/stream"
# Connected but silent for this long is reported as a problem; matches the vessel window in backend/admin_health.py.
_QUIET_AFTER_S = 15 * 60
# How long the newest position time of a vessel is remembered, longer than Open Waters replays (30 min).
_REMEMBER_S = 3600


def _bboxes() -> list[list[float]]:
    """Monitoring areas as [min_lat, min_lon, max_lat, max_lon]."""
    return [[r.bbox.min_lat, r.bbox.min_lon, r.bbox.max_lat, r.bbox.max_lon] for r in load_regions()]


def _as_dict(value):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError:
            return {}
    return value if isinstance(value, dict) else {}


class AisPoller(BasePoller):
    name = "ais"
    interval = 10

    def __init__(self):
        self._local_urls: list[str] = []
        self._failing: dict[str, str] = {}   # source -> why it is not connected
        self._last_vessel = time.monotonic()
        self._newest: dict[str, tuple[float, dict]] = {}  # entity id -> newest position published, and its time

    def _health(self) -> tuple[str, str | None]:
        """A connection alone is not health: an antenna or a feed can be dead behind an open socket."""
        if self._failing:
            return "error", "; ".join(f"{name}: {why}" for name, why in self._failing.items())[:256]
        quiet = time.monotonic() - self._last_vessel
        if quiet >= _QUIET_AFTER_S:
            return "error", f"Connected, but no ship positions for {int(quiet // 60)} min"
        return "ok", None

    async def _report_health(self):
        while True:
            await self._heartbeat(*self._health())
            await asyncio.sleep(_STREAM_HEARTBEAT_S)

    async def _failed(self, source: str, why: str):
        self._failing[source] = why
        await self._heartbeat(*self._health())

    async def _publish(self, entity: dict | None):
        if not entity:
            return
        ts = entity.get("position_ts")
        if ts is not None:
            # Two sources can carry the same ship, and Open Waters replays positions after every connect:
            # never move a ship back to an older position.
            known = self._newest.get(entity["entity_id"])
            if known and ts < known[0]:
                return
            self._newest[entity["entity_id"]] = (ts, entity)
            if len(self._newest) > 5000:
                cutoff = time.time() - _REMEMBER_S
                self._newest = {k: v for k, v in self._newest.items() if v[0] >= cutoff}
        # Shared feeds can run some minutes late, which still counts. Older than that is a replay: no sign of a live
        # feed, and not for the history, whose rows are stamped with the current time.
        replayed = ts is not None and time.time() - ts > _QUIET_AFTER_S
        if not replayed:
            self._last_vessel = time.monotonic()
        await publish_entity(entity, record_observation=not replayed)

    async def _publish_name(self, mmsi):
        """Open Waters replays a ship's position before its name. Show the name now: a moored ship may take minutes
        to report again."""
        known = self._newest.get(f"vessel:{mmsi}")
        static = static_data(mmsi)
        if known and static.get("ship_name") and not known[1]["identity"].get("ship_name"):
            entity = {**known[1], "display_name": static["ship_name"], "identity": {**known[1]["identity"], **static}}
            self._newest[entity["entity_id"]] = (known[0], entity)
            await publish_entity(entity, record_observation=False)

    async def poll(self):
        pass  # streaming pollers override run()

    async def setup(self):
        from db import get_pool
        rows = await get_pool().fetch(
            "SELECT url FROM poller_sources WHERE type = 'ais' AND enabled = TRUE"
        )
        self._local_urls = []
        for row in rows:
            try:
                await validate_safe_url(row["url"], allowed_schemes={"ws", "wss"})
                self._local_urls.append(row["url"])
            except ValueError as exc:
                logger.warning("[ais] blocked unsafe source %s: %s", redact_url(row["url"]), exc)
        if self._local_urls:
            logger.info("[ais] %d local source(s) configured", len(self._local_urls))
        if settings.openwaters_ais_enabled:
            logger.info("[ais] Open Waters AIS enabled")
        if self._local_urls or settings.openwaters_ais_enabled:
            pass
        elif settings.aisstream_api_key:
            logger.info("[ais] no local sources — will use AISstream.io fallback")
        else:
            logger.warning("[ais] no AIS source configured — poller inactive")
        try:
            vessels = await get_pool().fetch(
                "SELECT entity_id, identity FROM entities WHERE entity_type = 'vessel' AND last_seen > NOW() - INTERVAL '30 days'"
                " AND identity::jsonb ? 'ship_type_code'"
            )
            seeded = seed_static_cache((r["entity_id"].split(":", 1)[-1], _as_dict(r["identity"])) for r in vessels)
            logger.info("[ais] restored static data for %d vessel(s) from the database", seeded)
        except Exception as exc:  # the stream still fills the cache; this only saves the wait
            logger.warning("[ais] could not restore vessel static data: %s", exc)

    async def run(self):
        await self.setup()
        streams = [self._run_ais_catcher(url) for url in self._local_urls]
        if settings.openwaters_ais_enabled:
            streams.append(self._run_openwaters())
        if not streams and settings.aisstream_api_key:
            streams.append(self._run_aisstream())
        if not streams:
            return  # setup() has logged it
        self._last_vessel = time.monotonic()
        await asyncio.gather(self._report_health(), *streams)

    async def _run_ais_catcher(self, url: str):
        source = f"AIS-catcher {redact_url(url)}"
        logger.info("[ais] connecting to local AIS-catcher at %s", redact_url(url))
        while True:
            try:
                async with websockets.connect(url) as ws:
                    self._failing.pop(source, None)
                    async for raw in ws:
                        await self._publish(normalize_ais_catcher(json.loads(raw)))
                raise ConnectionError("connection closed")
            except Exception as exc:
                logger.error("[ais] ais-catcher error (%s): %s — retrying in %ds", redact_url(url), redact_text(exc), _RETRY_DELAY)
                await self._failed(source, redact_text(exc))
                await asyncio.sleep(_RETRY_DELAY)

    async def _run_aisstream(self):
        bboxes = [[[a, b], [c, d]] for a, b, c, d in _bboxes()]
        sub = json.dumps({
            "APIKey": settings.aisstream_api_key,
            "BoundingBoxes": bboxes,
            "FilterMessageTypes": ["PositionReport", "ShipStaticData", "StaticDataReport", "StandardClassBPositionReport"],
        })
        logger.warning("[ais] connecting to AISstream.io, which shuts down on 2026-12-31; "
                       "set OPENWATERS_AIS_ENABLED=true to replace it")
        while True:
            try:
                async with websockets.connect("wss://stream.aisstream.io/v0/stream") as ws:
                    await ws.send(sub)
                    async for raw in ws:
                        message = json.loads(raw)
                        if message.get("error"):
                            raise ConnectionError(message["error"])
                        self._failing.pop("AISstream", None)
                        await self._publish(normalize_aisstream(message))
                raise ConnectionError("connection closed")
            except Exception as exc:
                exc_msg = str(exc)
                if settings.aisstream_api_key and settings.aisstream_api_key in exc_msg:
                    exc_msg = exc_msg.replace(settings.aisstream_api_key, "***")
                logger.error("[ais] aisstream error: %s — retrying in %ds", exc_msg, _RETRY_DELAY)
                await self._failed("AISstream", exc_msg)
                await asyncio.sleep(_RETRY_DELAY)

    async def _run_openwaters(self):
        token = settings.openwaters_ais_token.strip()
        headers = {"Authorization": f"Bearer {token}"} if token else None
        # snapshot: start with every ship already known, instead of waiting for each to report.
        subscribe = json.dumps({"type": "subscribe", "bbox": _bboxes(), "snapshot": True})
        delay = _RETRY_DELAY
        while True:
            try:
                logger.info("[ais] connecting to Open Waters AIS")
                async with websockets.connect(_OPENWATERS_URL, additional_headers=headers) as ws:
                    await ws.send(subscribe)
                    async for raw in ws:
                        frame = json.loads(raw)
                        kind = frame.get("type")
                        if kind == "error":
                            raise ConnectionError(self._openwaters_error(frame))
                        if kind == "welcome":  # sent before the subscription is judged
                            continue
                        self._failing.pop("Open Waters", None)
                        if kind != "event":
                            continue
                        delay = _RETRY_DELAY
                        entity = normalize_openwaters(frame)
                        if entity:
                            await self._publish(entity)
                        else:
                            await self._publish_name(frame.get("mmsi"))
                raise ConnectionError("connection closed")
            except Exception as exc:
                why = redact_text(exc)
                if token:
                    why = why.replace(token, "***")
                logger.error("[ais] Open Waters error: %s — retrying in %ds", why, delay)
                await self._failed("Open Waters", why)
                await asyncio.sleep(delay)
                delay = min(delay * 2, _MAX_RETRY_DELAY)

    @staticmethod
    def _openwaters_error(frame: dict) -> str:
        why = str(frame.get("error") or frame.get("message") or "refused the subscription")
        if "bbox" in why:
            area = sum((c - a) * (d - b) for a, b, c, d in _bboxes())
            why += f" (monitoring area is {area:.0f} square degrees; the limit is 100, or 400 with a personal token)"
        return why

"""
Radio incident feed — structured incidents extracted from P25 dispatch transcripts.

Every minute, re-extract incidents from the last N hours of transcribed
calls (see radio_incidents.py), tag any located ones with geofences, and
publish `feed:radio:incidents` for the UI and the AI briefing. The feed is
only republished when its content changes.
"""
import asyncio
import hashlib
import json
import logging
from collections import Counter
from datetime import datetime, timedelta, timezone

from bus import get_bus, set_feed, touch_feed
from config import settings
from db import get_pool
from geocoder import Geocoder
from geo_tags import geofences_for_points
from advisories import distance_km
from child_process import run_in_child
from incident_baseline import compute_baseline
import incident_writeups
import radio_review
import street_corrections
from radio_incidents import cluster, merge_nearby_located, parse_rows, rank
from .base import BasePoller

logger = logging.getLogger(__name__)

# Most significant incidents published, plus every located one (the map's
# pins: capping by severity alone hid ~85% of them); the rest are only counted.
_MAX_PUBLISHED = 150
# New (uncached) addresses geocoded per minute — keeps the geocoder load
# gentle; the first backlog fills in over a few cycles.
_LIVE_LOOKUPS_PER_CYCLE = 25

# Transcripts checked for misheard street names per minute, newest first, within a time budget.
_STREET_CHECKS_PER_CYCLE = 120
_STREET_CHECK_BUDGET_S = 20

_BASELINE_DAYS = 14
_BASELINE_EVERY = timedelta(minutes=55)


async def correct_street_names(pool, geocoder, window_hours: int) -> int:
    """Check unchecked transcripts for misheard street names; returns how many were corrected.

    A transcript is marked checked whether or not anything changed. If the geocoder fails, the rest are left
    unchecked for the next cycle.
    """
    if not geocoder.enabled or not await pool.fetchval("SELECT EXISTS (SELECT 1 FROM street_names)"):
        return 0
    rows = await pool.fetch(
        "SELECT id, transcription, transcription_words FROM p25_recordings "
        "WHERE streets_checked_at IS NULL AND transcription IS NOT NULL AND started_at >= $1 "
        "ORDER BY started_at DESC LIMIT $2",
        datetime.now(timezone.utc) - timedelta(hours=window_hours), _STREET_CHECKS_PER_CYCLE,
    )
    loop = asyncio.get_running_loop()
    deadline = loop.time() + _STREET_CHECK_BUDGET_S
    corrected = 0
    for row in rows:
        if loop.time() > deadline:
            break
        try:
            words = row["transcription_words"]
            if isinstance(words, str):
                words = json.loads(words)
            doubtful = street_corrections.doubtful_spans(row["transcription"], words) if words else ()
            text = await street_corrections.correct(row["transcription"], pool, geocoder, doubtful)
        except Exception as exc:
            logger.warning("[radio_incidents] street-name check paused: %s", exc)
            break
        await pool.execute(
            "UPDATE p25_recordings SET transcription_corrected = $2, streets_checked_at = now() WHERE id = $1",
            row["id"], text,
        )
        corrected += text is not None
    return corrected


async def load_incidents(pool, since: datetime, geocoder=None, live_lookups: int = 0):
    """Extract ranked incidents from transcripts recorded since `since`.

    With a geocoder, locate incidents from its cache; up to `live_lookups`
    uncached locations are resolved against the geocoding service (most
    significant incidents first, since the list is ranked).
    """
    rows = await pool.fetch(
        "SELECT started_at, tgid, tag, coalesce(transcription_corrected, transcription) FROM p25_recordings "
        "WHERE started_at >= $1 AND length(coalesce(transcription, '')) >= 20 "
        "ORDER BY started_at",
        since,
    )
    hospital_tags = tuple(t.strip() for t in settings.radio_hospital_tags.split(",") if t.strip())
    calls = parse_rows([tuple(r) for r in rows], hospital_tags)
    if settings.radio_review_model:
        try:
            calls = await radio_review.review(await get_bus(), calls)
        except Exception as exc:
            logger.warning("[radio_incidents] AI verdicts unavailable, using the rules only: %s", exc)
    incidents = rank(cluster(calls))
    if geocoder is not None and geocoder.enabled:
        for inc in incidents:
            entry = await geocoder.lookup(inc.location, cache_only=geocoder.lookups >= live_lookups)
            if not entry and inc.cross_streets and inc.location and " & " not in inc.location:
                # The address is not in the map data, but its cross streets usually are.
                entry = await geocoder.lookup(inc.cross_streets, cache_only=geocoder.lookups >= live_lookups, approx=True)
            if entry:
                inc.approx = bool(entry.get("approx"))
                inc.lat, inc.lon = entry["lat"], entry["lon"]
                inc.location_corrected = entry.get("corrected")
                inc.city = entry.get("city")
        incidents = merge_nearby_located(incidents)
    tags = await geofences_for_points(pool, [(i.lat, i.lon) for i in incidents])
    for inc, names in zip(incidents, tags):
        inc.geofences = names
    return incidents, len(rows)


class RadioIncidentPoller(BasePoller):
    name = "radio_incidents"
    interval = 60

    def __init__(self):
        self._last_hash = ""
        self._columns_ready = False
        self._gazetteer_task: asyncio.Task | None = None
        self._gazetteer_checked: datetime | None = None
        self._baseline: dict | None = None
        # The first baseline waits a minute and a half, so it does not compete with the pollers' start-up.
        self._baseline_at: datetime | None = datetime.now(timezone.utc) - _BASELINE_EVERY + timedelta(seconds=90)

    async def setup(self):
        self._start_gazetteer_refresh()

    def _start_gazetteer_refresh(self):
        """Street gazetteer for fuzzy geocoding and the address points; each reloads only when older than a month, so the
        daily check from poll() is one cheap query. They load in the background so a slow server never delays the poll
        loop, and a poller that stays up for months still renews them."""
        if not settings.geocoder_url or (self._gazetteer_task is not None and not self._gazetteer_task.done()):
            return
        self._gazetteer_checked = datetime.now(timezone.utc)
        self._gazetteer_task = asyncio.create_task(self._refresh_streets())

    async def _refresh_streets(self):
        from street_names import refresh_if_stale
        try:
            await refresh_if_stale(get_pool())
        except Exception as exc:
            logger.warning("[radio_incidents] street-name gazetteer refresh failed: %s", exc)
        import address_points
        try:
            await address_points.refresh_if_stale(get_pool())
        except Exception as exc:
            logger.warning("[radio_incidents] address point refresh failed: %s", exc)

    def _maybe_refresh_baseline(self, now: datetime) -> None:
        if self._baseline_at is None or now - self._baseline_at >= _BASELINE_EVERY:
            self._baseline_at = now      # also covers failures: do not retry every minute
            asyncio.create_task(self._refresh_baseline(now))

    async def _refresh_baseline(self, now: datetime) -> None:
        """Dispatch volume vs. the same hours on earlier days. Extracting two weeks of calls takes ~10 s of CPU, so it
        runs hourly in a thread rather than on every poll."""
        try:
            pool = get_pool()
            earliest = await pool.fetchval(
                "SELECT min(started_at) FROM p25_recordings WHERE length(coalesce(transcription, '')) >= 20")
            rows = await pool.fetch(
                "SELECT started_at, tgid, tag, transcription FROM p25_recordings "
                "WHERE started_at >= $1 AND length(coalesce(transcription, '')) >= 20 ORDER BY started_at",
                now - timedelta(days=_BASELINE_DAYS + 2))
            hospital = tuple(t.strip() for t in settings.radio_hospital_tags.split(",") if t.strip())

            self._baseline = await run_in_child(compute_baseline, [tuple(r) for r in rows], hospital, now, earliest,
                                                _BASELINE_DAYS)
        except Exception as exc:
            logger.warning("[radio_incidents] dispatch baseline failed: %s", exc)

    async def poll(self):
        now = datetime.now(timezone.utc)
        self._maybe_refresh_baseline(now)
        if self._gazetteer_checked is None or now - self._gazetteer_checked >= timedelta(days=1):
            self._start_gazetteer_refresh()
        window = settings.radio_incidents_window_hours
        geocoder = Geocoder(await get_bus(), get_pool())
        try:
            if not self._columns_ready:
                # The backend migrates these too; whichever service starts first creates them.
                await get_pool().execute(
                    "ALTER TABLE p25_recordings ADD COLUMN IF NOT EXISTS transcription_corrected TEXT, "
                    "ADD COLUMN IF NOT EXISTS streets_checked_at TIMESTAMPTZ, "
                    "ADD COLUMN IF NOT EXISTS transcription_words JSONB")
                self._columns_ready = True
        except Exception as exc:
            logger.debug("[radio_incidents] p25_recordings not available: %s", exc)
            return
        try:
            fixed = await correct_street_names(get_pool(), geocoder, window)
            if fixed:
                logger.info("[radio_incidents] corrected street names in %d transcripts", fixed)
        except Exception as exc:
            logger.warning("[radio_incidents] street-name correction failed: %s", exc)
        try:
            incidents, n_calls = await load_incidents(get_pool(), now - timedelta(hours=window),
                                                      geocoder, live_lookups=_LIVE_LOOKUPS_PER_CYCLE)
        except Exception as exc:
            # p25_recordings is created by the backend; absent on radio-less installs.
            logger.debug("[radio_incidents] transcript query failed: %s", exc)
            return

        published = [i.to_dict() for n, i in enumerate(incidents) if n < _MAX_PUBLISHED or i.lat is not None]
        # Distance from home, so every view shares one notion of "nearby".
        for d in published:
            d["dist_km"] = (round(distance_km(settings.region_lat, settings.region_lon, d["lat"], d["lon"]), 1)
                            if d["lat"] is not None else None)
        if settings.incident_writeup_model:
            try:
                await incident_writeups.attach(await get_bus(), incidents, published)
            except Exception as exc:
                logger.warning("[radio_incidents] incident write-ups unavailable: %s", exc)
        body = {
            "window_hours": window,
            "nearby_km": settings.advisory_radius_km,
            "transcribed_calls": n_calls,
            "incident_count": len(incidents),
            "located_count": sum(1 for i in incidents if i.lat is not None),
            "by_category": dict(Counter(i.category for i in incidents).most_common()),
            "incidents": published,
            "baseline": self._baseline,
        }
        digest = hashlib.sha1(json.dumps(body, sort_keys=True, default=str).encode()).hexdigest()
        if digest == self._last_hash:
            await touch_feed("radio:incidents")
            return
        self._last_hash = digest
        await set_feed("radio:incidents", {"ts": now.isoformat(), **body})
        located = sum(1 for i in incidents if i.lat is not None)
        logger.info("[radio_incidents] %d incidents from %d calls, %d located (%d new lookups) — %s",
                    len(incidents), n_calls, located, geocoder.lookups,
                    ", ".join(f"{k} {v}" for k, v in list(body["by_category"].items())[:5]))

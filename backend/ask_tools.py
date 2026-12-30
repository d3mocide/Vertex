"""Read-only lookups the Ask Vertex model may run over Vertex's own data.

Each tool returns a small JSON-able dict: a total, then a short list of rows. Times are already local and carry their
age, and distances are already worked out, because small models are poor at both sums. Nothing here writes, and nothing
returns data a viewer could not already open in the app. Mesh messages are left out: they are people's private chats.
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import text

from config import settings

MAX_ROWS = 20
MAX_RESULT_CHARS = 9000      # one result; several must fit in the model's context together
MAX_HOURS = 168
DEFAULT_MILES = 5
_KM_PER_MILE = 1.609344
_QUERY_TIMEOUT_MS = 8000
KINDS = ("aircraft", "vessel", "train", "bus")


class ToolError(ValueError):
    """The lookup could not be done; the message is for the model."""


@dataclass
class Context:
    """What the tools read from. `now` is fixed for one question, so all ages agree."""
    feed: object                  # async (key) -> parsed feed or None
    entities: object              # async (entity_type) -> list of live entities
    session: object               # () -> async database session
    region: dict
    now: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def tz(self):
        try:
            return ZoneInfo(self.region.get("timezone") or "UTC")
        except Exception:
            return timezone.utc


# ── formatting ───────────────────────────────────────────────────────────────

def parse_time(value) -> datetime | None:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        try:
            return datetime.fromtimestamp(value / 1000 if value > 1e11 else value, timezone.utc)
        except (ValueError, OverflowError, OSError):
            return None
    try:
        parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def when(ctx: Context, value) -> str | None:
    """"Wed Dec 23 14:05 (12 min ago)" in the operator's time zone."""
    ts = parse_time(value)
    if ts is None:
        return None
    seconds = (ctx.now - ts).total_seconds()
    span = abs(seconds)
    if span < 90:
        age = "now"
    else:
        amount = (f"{round(span / 60)} min" if span < 5400 else f"{span / 3600:.1f} h" if span < 172800
                  else f"{round(span / 86400)} days")
        age = f"{amount} ago" if seconds > 0 else f"in {amount}"
    return f"{ts.astimezone(ctx.tz).strftime('%a %b %-d %H:%M')} ({age})"


def miles(lat1, lon1, lat2, lon2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = (math.sin((p2 - p1) / 2) ** 2
         + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2)
    return 2 * 6371 * math.asin(min(1, math.sqrt(a))) / _KM_PER_MILE


def clean(row: dict) -> dict:
    return {k: v for k, v in row.items() if v not in (None, "", [], {})}


def clip(value, length: int) -> str:
    value = " ".join(str(value or "").split())
    return value if len(value) <= length else value[:length - 1].rstrip() + "…"


def matches(search: str, *fields) -> bool:
    """Every word of the search appears somewhere in the fields."""
    haystack = " ".join(str(f) for f in fields if f).lower()
    return all(word in haystack for word in search.lower().split())


_FIRES = {"structure_fire", "outside_fire", "vehicle_fire", "fire"}
# Models often search for the word instead of setting the category, and "fire" is said in many calls that are not one.
_WORD_CATEGORY = {"fire": "any_fire", "fires": "any_fire", "crash": "crash", "crashes": "crash", "accident": "crash",
                  "accidents": "crash", "gas leak": "gas_leak", "gas leaks": "gas_leak"}
_PATIENT = re.compile(r"\b\d{1,3}[- ]years?[- ]old\b", re.I)


def number(value, default, low, high):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return default
    return min(max(value, low), high) if math.isfinite(value) else default


def window(ctx: Context, from_time, to_time, max_hours: float) -> tuple[datetime, datetime, dict]:
    """The asked-for period, given in local time, cut to what is kept; says so when it had to cut."""
    def local(value):
        if not value:
            return None
        try:
            ts = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
        except ValueError:
            raise ToolError("Times must look like '2026-05-31 18:00', in local time.") from None
        return ts if ts.tzinfo else ts.replace(tzinfo=ctx.tz)

    until = min(local(to_time) or ctx.now, ctx.now)
    since = local(from_time) or until - timedelta(hours=24)
    oldest = ctx.now - timedelta(hours=max_hours)
    if since >= until:
        raise ToolError("from_time must be before to_time, and not in the future.")
    if until <= oldest:
        raise ToolError(f"This lookup only goes back to {when(ctx, oldest)}.")
    info = {}
    if since < oldest - timedelta(minutes=1):
        info["incomplete"] = (f"Only goes back to {when(ctx, oldest)}; nothing before that was checked. Tell the user, "
                              "or use another tool for the earlier part.")
    since = max(since, oldest)
    return since, until, {"period": f"{when(ctx, since)} to {when(ctx, until)}", **info}


def items(value) -> list[dict]:
    return [v for v in value if isinstance(v, dict)] if isinstance(value, list) else []


# ── places ───────────────────────────────────────────────────────────────────

_HOME_WORDS = {"home", "here", "me", "my house", "my location", "my area", "nearby", "near me", "house"}


async def locate(ctx: Context, name: str) -> tuple[str, float, float]:
    """A place the user named: home, one of their zones, or anything the self-hosted geocoder knows."""
    name = clip(name, 100)
    if name.lower() in _HOME_WORDS:
        return ("home", *ctx.region["center"])
    async with ctx.session() as db:
        row = (await db.execute(text(
            "SELECT name, COALESCE(center_lat, ST_Y(ST_Centroid(geom))) AS lat,"
            " COALESCE(center_lon, ST_X(ST_Centroid(geom))) AS lon"
            " FROM geofences WHERE active AND name ILIKE :q ESCAPE '\\' ORDER BY length(name) LIMIT 1"),
            {"q": f"%{_like(name)}%"})).first()
    if row and row.lat is not None:
        return row.name, row.lat, row.lon
    if settings.geocoder_url:
        box = ctx.region["bbox"]
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                resp = await client.get(f"{settings.geocoder_url.rstrip('/')}/search", params={
                    "q": name, "format": "jsonv2", "limit": 1, "bounded": 1,
                    "viewbox": f"{box['min_lon']},{box['max_lat']},{box['max_lon']},{box['min_lat']}"})
            resp.raise_for_status()
            hit = resp.json()[0]
            return clip(hit.get("display_name") or name, 80), float(hit["lat"]), float(hit["lon"])
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
            pass
    raise ToolError(f"Could not find a place called {name!r} on the map. Try `search` with the name instead of `near`.")


def _like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _nothing(radius: float, place: str, closest: str | None, closest_miles: float | None) -> dict:
    """Spelled out because small models otherwise answer "none" and leave out how far they looked."""
    return {"closest_miles": closest_miles, "tell_the_user": (
            f"This lookup found nothing within {radius:g} miles of {place}. "
            + (f"The closest it found is {closest}. Unless another lookup found one nearer, tell the user both the "
               f"{radius:g} miles and this closest one." if closest else "It found nothing further away either."))}


async def nearby(ctx: Context, rows: list[dict], near: str, within, describe) -> tuple[list[dict], dict]:
    """Rows within some miles of a place, nearest first, each with its distance. When there are few, also the closest
    one outside, so "nothing nearby" is not said of something just past the radius."""
    radius = number(within, DEFAULT_MILES, 0.1, 200)
    try:
        place, lat, lon = await locate(ctx, near)
    except ToolError:
        # Many rows carry a street or city name although the place itself cannot be put on the map.
        named = [row for row in rows if matches(near, describe(row))]
        if named:
            return named, {"place": f"{near!r} is not a place on the map; these mention it by name"}
        raise
    measured = sorted(({**row, "_mi": round(miles(lat, lon, row["lat"], row["lon"]), 1)} for row in rows
                       if row.get("lat") is not None and row.get("lon") is not None), key=lambda r: r["_mi"])
    found = [row for row in measured if row["_mi"] <= radius]
    info = {"measured_from": place, "within_miles": radius}
    if len(found) < 3 and len(measured) > len(found):
        info["closest_outside_that_distance"] = [
            {"what": clip(describe(row), 160), "miles_away": row["_mi"]} for row in measured[len(found):len(found) + 2]]
    if not found:
        info |= (_nothing(radius, place, f"{info['closest_outside_that_distance'][0]['what']}, {measured[0]['_mi']} miles away",
                          measured[0]["_mi"]) if measured else _nothing(radius, place, None, None))
    return found, info


def from_home(ctx: Context, row: dict) -> float | None:
    if row.get("lat") is None or row.get("lon") is None:
        return None
    return round(miles(*ctx.region["center"], row["lat"], row["lon"]), 1)


def distance(ctx: Context, row: dict) -> dict:
    return {"miles_away": row["_mi"]} if "_mi" in row else {"miles_from_home": from_home(ctx, row)}


# ── tools ────────────────────────────────────────────────────────────────────

# Hospital channels carry medics' reports about patients. As in poller/radio_incidents.py they are recognised by channel
# name; reports on other channels are recognised by the patient's age.
_PATIENT_SQL = ("tag !~* '\\mhosp(ital)?\\M|\\mhos\\M|\\mhsp\\M|medical (center|ctr)|\\mmed ctr\\M|emergency room'"
                " AND {body} !~* '\\m[0-9]{{1,3}}[- ]years?[- ]old\\M'")


def _total(rows: list, listed: int, total: int | None = None) -> dict:
    """The full count, and a plain warning when the list below it is only part of it."""
    total = len(rows) if total is None else total
    return {"total": total, **({"listed_below": f"only {listed} of {total}: do not count or describe the list as all of them"}
                               if total > listed else {})}


def _usual(baseline) -> dict | str:
    """How many incidents the last 24 hours had, against the usual number for a day here."""
    known = {k: {"count": v.get("count"), "usual": v.get("usual")}
             for k, v in ((baseline if isinstance(baseline, dict) else {}).get("categories") or {}).items()
             if isinstance(v, dict) and v.get("usual") is not None}
    if not known or baseline.get("building"):
        return "Not known: too few days of history to say what is normal."
    return {**known, "every other category": "usual level not known"}


def _status(ctx: Context, incident: dict) -> str | None:
    """Most incidents never get a "clear" on the air, so "active" only means something while there is traffic."""
    last = parse_time(incident.get("last_seen"))
    if incident.get("status") != "cleared" and last and ctx.now - last > timedelta(hours=1):
        return "probably over: no radio traffic for more than an hour"
    return incident.get("status")


async def dispatch_incidents(ctx, category="", search="", near="", within_miles=DEFAULT_MILES, from_time="",
                             to_time="", min_severity=1):
    feed = await ctx.feed("radio:incidents")
    if not isinstance(feed, dict):
        raise ToolError("No dispatch radio incidents are available on this system.")
    earlier = {}
    try:
        since, until, period = window(ctx, from_time, to_time, 24)
    except ToolError as exc:
        raise ToolError(f"{exc} radio_transcripts goes back 7 days.") from None
    if "incomplete" in period:
        period["incomplete"] = f"Incidents are only kept from {when(ctx, since)}. "
        if search:   # small models rarely take the hint to look further, so do it for them
            calls = await radio_transcripts(ctx, search=search, from_time=from_time, to_time=since.isoformat())
            earlier = {"radio_calls_before_that": {k: calls[k] for k in ("period", "total")} | {"calls": calls["calls"][:8]}}
            period["incomplete"] += "Before that, only radio calls containing the search words were checked."
        else:
            period["incomplete"] += "The days before that were not checked; radio_transcripts goes back 7 days."
    kind = _WORD_CATEGORY.get(search.lower().strip()) if not category else None
    rows = []
    for i in items(feed.get("incidents")):
        first, last = parse_time(i.get("first_seen")), parse_time(i.get("last_seen"))
        if (last is None or last < since or (first or last) > until or (i.get("severity") or 0) < number(min_severity, 1, 1, 5)
                or (category and i.get("category") not in (_FIRES if category == "any_fire" else {category}))):
            continue
        if kind and i.get("category") != "other":   # an unsorted call still counts when it has the word in it
            if i.get("category") not in (_FIRES if kind == "any_fire" else {kind}):
                continue
        elif search and not matches(search, i.get("category", "").replace("_", " "), i.get("location"), i.get("city"),
                                  i.get("cross_streets"), i.get("quote"), i.get("nature"), " ".join(i.get("units") or []),
                                  " ".join(i.get("geofences") or [])):
            continue
        rows.append(i)
    extra = {}
    if near:
        rows, extra = await nearby(ctx, rows, near, within_miles, lambda i: " ".join(str(v) for v in (
            i.get("category", "").replace("_", " "), "at", i.get("location"), i.get("city"), when(ctx, i.get("last_seen"))) if v))
    by_category = Counter(i.get("category") for i in rows)
    if not near:
        rows.sort(key=lambda i: (i.get("severity") or 0, i.get("last_seen") or ""), reverse=True)
    return {
        "note": "Heard on dispatch radio and transcribed by machine, so unconfirmed.",
        **period, **extra, **_total(rows, MAX_ROWS), "by_category": dict(by_category.most_common()),
        **earlier, "whole_area_last_24h_against_usual": _usual(feed.get("baseline")),
        "incidents": [clean({
            "category": i.get("category"), "severity_1_to_5": i.get("severity"),
            "location": ", ".join(p for p in (i.get("location"), i.get("city")) if p) or "location not stated",
            "cross_streets": i.get("cross_streets"), **distance(ctx, i),
            "first_heard": when(ctx, i.get("first_seen")), "last_heard": when(ctx, i.get("last_seen")),
            "status": _status(ctx, i), "units": (i.get("units") or [])[:8], "zones": i.get("geofences"),
            "transcript": None if _PATIENT.search(i.get("quote") or "") else clip(i.get("quote"), 220)}) for i in rows[:MAX_ROWS]],
    }


async def radio_transcripts(ctx, search="", talkgroup="", from_time="", to_time=""):
    since, until, period = window(ctx, from_time, to_time, MAX_HOURS)
    body = "COALESCE(transcription_corrected, transcription)"
    clauses, params = ["started_at > :since", "started_at <= :now", f"{body} <> ''",
                       _PATIENT_SQL.format(body=body)], {"since": since, "now": until, "n": MAX_ROWS}
    for n, word in enumerate(clip(search, 120).split()[:8]):
        clauses.append(f"{body} ILIKE :w{n} ESCAPE '\\'")
        params[f"w{n}"] = f"%{_like(word)}%"
    if talkgroup:
        clauses.append("tag ILIKE :tag ESCAPE '\\'")
        params["tag"] = f"%{_like(clip(talkgroup, 60))}%"
    where = " AND ".join(clauses)
    rows = await _query(ctx, f"SELECT started_at, tag, {body} AS body, count(*) OVER () AS total FROM p25_recordings"
                             f" WHERE {where} ORDER BY started_at DESC LIMIT :n", params)
    return {
        "note": "Machine transcripts of radio calls: words can be wrong. Hospital channels are left out.",
        **period, **_total(rows, MAX_ROWS, rows[0].total if rows else 0),
        "calls": [{"time": when(ctx, r.started_at), "channel": r.tag, "text": clip(r.body, 320)} for r in rows],
    }


def _alert_area(alert: dict) -> str:
    """Where an official alert applies; often mountains or coast far from home."""
    found = re.search(r"\*\s*WHERE\.*\s*(.+?)(?=\s*\*\s*[A-Z]|$)", alert.get("description") or "", re.S)
    return clip(found.group(1) if found else alert.get("area_desc"), 240)


async def weather(ctx):
    current, forecast, alerts, rivers = [await ctx.feed(k) for k in (
        "weather:current", "weather:forecast", "weather:alerts", "hydro:status")]
    current, forecast, rivers = (v if isinstance(v, dict) else {} for v in (current, forecast, rivers))
    out = {
        "now": clean({"observed": when(ctx, current.get("timestamp")),
                      **{k: current.get(k) for k in ("condition", "temp_f", "humidity", "wind_mph", "wind_dir",
                                                     "wind_gust_mph", "aqi", "aqi_label")}}),
        "alerts_in_force": [clean({"event": a.get("event"), "headline": clip(a.get("headline"), 200), "where": _alert_area(a),
                                   "details": clip(a.get("description"), 700)}) for a in items(alerts)[:8]],
        "forecast_issued": when(ctx, forecast.get("updated")),
        "next_hours": [clean({"time": when(ctx, h.get("ts")), "temp_f": h.get("temp_f"), "rain_chance_pct": h.get("pop"),
                              "wind_mph": h.get("wind_mph"), "sky": h.get("short")})
                       for h in items(forecast.get("hourly"))
                       if (parse_time(h.get("ts")) or ctx.now) > ctx.now - timedelta(hours=1)][:12],
        "forecast": [clean({"period": p.get("name"), "temp_f": p.get("temp_f"), "detail": clip(p.get("detail"), 260)})
                     for p in items(forecast.get("periods"))[:6]],
        "rivers_high_now": [clean({"river": g.get("name"), "stage": g.get("stage"), "height_ft": g.get("height_ft")})
                            for g in items(rivers.get("observed_flooding"))[:6]],
        "rivers_forecast_high": [clean({"river": g.get("name"), "stage": g.get("stage"), "height_ft": g.get("height_ft"),
                                        "when": when(ctx, g.get("time"))})
                                 for g in items(rivers.get("forecast_flooding"))[:6]],
    }
    return out


async def roads(ctx, search="", near="", within_miles=DEFAULT_MILES, include_planned=False):
    rows = [r for r in items(await ctx.feed("traffic:incidents")) if include_planned or r.get("unplanned")]
    slow = [c for c in items(await ctx.feed("traffic:corridors")) if c.get("status") in ("slow", "heavy")]
    if search:
        def road_words(value):   # "I-5", "I5", "OR 217" and "OR-217" are the same road
            return " ".join((str(value or ""), str(value or "").replace("-", ""), str(value or "").replace("-", " ")))
        rows = [r for r in rows if matches(search, *(road_words(r.get(k)) for k in ("title", "description", "location")))]
        slow = [c for c in slow if matches(search, road_words(c.get("label")), road_words(c.get("road")))]
    extra = {}
    if near:
        rows, extra = await nearby(ctx, rows, near, within_miles, lambda r: f"{r.get('title')} {r.get('location')}")
    else:
        rows.sort(key=lambda r: r.get("dist_km") if r.get("dist_km") is not None else 1e9)
    return {
        "note": "From the state road agency. Planned roadworks are left out unless include_planned is true.",
        **extra, **_total(rows, 12),
        "road_events": [clean({"what": clip(r.get("title"), 200), "details": clip(r.get("description"), 200),
                               "location": clip(r.get("location"), 140), "delay": r.get("severity"),
                               "kind": r.get("kind"), "started": when(ctx, r.get("start")), "updated": when(ctx, r.get("pubDate")),
                               "planned": not r.get("unplanned"), **distance(ctx, r)}) for r in rows[:12]],
        "slow_freeways_now": [clean({"road": c.get("label"), "status": c.get("status"), "average_mph": c.get("speed"),
                                     "slowest": clip((c.get("slowest") or {}).get("loc"), 80),
                                     "slowest_mph": (c.get("slowest") or {}).get("speed")}) for c in slow[:12]],
    }


def _vehicle(ctx, e: dict) -> dict:
    i = e.get("identity") or {}
    ground = e.get("status") == "on_ground"
    return clean({
        "name": e.get("display_name"), "type": i.get("ship_type") or i.get("type") or i.get("route_long_name"),
        "class": i.get("aircraft_class"), "role": i.get("role"), "military": i.get("military") or None,
        "operator": i.get("operator") or i.get("feed_label"), "registration": i.get("registration"),
        "destination": i.get("destination"), "squawk": i.get("squawk") if i.get("squawk") in ("7500", "7600", "7700") else None,
        "status": "on the ground" if ground else i.get("nav_status") or i.get("phase"),
        "altitude_ft": None if ground else e.get("altitude"), "speed_knots": e.get("speed"),
        "heading_degrees": e.get("heading"), "length_m": i.get("length_m"),
        **distance(ctx, e), "position_time": when(ctx, e.get("position_ts") or e.get("last_seen")),
    })


async def on_the_map_now(ctx, kind="aircraft", search="", near="", within_miles=DEFAULT_MILES):
    if kind not in KINDS:
        raise ToolError(f"kind must be one of {', '.join(KINDS)}")
    found = {}
    if kind in ("train", "bus"):
        rows = [e for e in items(await ctx.feed("transit:vehicles")) if e.get("entity_type") == kind]
    else:
        rows = []
    if kind == "aircraft":
        snapshot = await ctx.feed("aircraft_snapshot")
        # A snapshot that stopped being refreshed is not "now".
        if isinstance(snapshot, dict) and ctx.now.timestamp() - (snapshot.get("now") or 0) < 300:
            rows = items(snapshot.get("aircraft"))
    for e in [*rows, *items(await ctx.entities(kind))]:
        found.setdefault(e.get("entity_id"), e)
    rows = [e for e in found.values() if e.get("lat") is not None and e.get("lon") is not None]
    if search:
        rows = [e for e in rows if matches(search, e.get("display_name"), *(
            k if v is True else v for k, v in (e.get("identity") or {}).items() if k != "motion_path"))]
    extra = {}
    if near:
        rows, extra = await nearby(ctx, rows, near, within_miles, lambda e: " ".join(str(v) for v in (
            e.get("display_name"), (e.get("identity") or {}).get("type")) if v))
    else:
        rows.sort(key=lambda e: from_home(ctx, e))
    return {"kind": kind, **extra, **_total(rows, MAX_ROWS), "nearest_first": [_vehicle(ctx, e) for e in rows[:MAX_ROWS]]}


async def seen_earlier(ctx, kind="aircraft", search="", near="", within_miles=DEFAULT_MILES, from_time="", to_time=""):
    if kind not in ("aircraft", "vessel"):
        raise ToolError("History is kept for aircraft and vessel only.")
    since, until, period = window(ctx, from_time, to_time, MAX_HOURS)
    place, lat, lon = await locate(ctx, near) if near else ("home", *ctx.region["center"])
    params = {"since": since, "until": until, "kind": kind, "lat": lat,
              "lon": lon, "n": MAX_ROWS}
    # Flat-earth distance: a couple of percent off at most over a metro area, and far cheaper than geography.
    dist = ("sqrt(power((o.lat - CAST(:lat AS float)) * 69.0, 2)"
            " + power((o.lon - CAST(:lon AS float)) * 69.0 * cos(radians(CAST(:lat AS float))), 2))")
    clauses, extra = ["o.ts > :since", "o.ts <= :until", "e.entity_type = :kind", "o.lat IS NOT NULL"], {}
    if near:
        radius = number(within_miles, DEFAULT_MILES, 0.1, 200)
        params["radius"] = radius
        clauses.append(f"{dist} <= :radius")
        extra = {"measured_from": place, "within_miles": radius}
    for n, word in enumerate(clip(search, 80).split()[:6]):
        clauses.append(f"(e.display_name ILIKE :w{n} ESCAPE '\\' OR CAST(e.identity AS text) ILIKE :w{n} ESCAPE '\\')")
        params[f"w{n}"] = f"%{_like(word)}%"
    def sql(where: list[str], order: str) -> str:
        return f"""
        SELECT e.display_name AS name, e.identity, min(o.ts) AS first, max(o.ts) AS last, min({dist}) AS closest,
               (array_agg(o.ts ORDER BY {dist}))[1] AS closest_at,
               (array_agg(o.altitude ORDER BY {dist}))[1] AS closest_altitude, count(*) OVER () AS total
        FROM observations o JOIN entities e USING (entity_id)
        WHERE {' AND '.join(where)}
        GROUP BY e.entity_id ORDER BY {order} LIMIT :n"""

    def shape(r) -> dict:
        identity = r.identity if isinstance(r.identity, dict) else {}
        return clean({
            "name": r.name, "type": identity.get("ship_type") or identity.get("type"), "operator": identity.get("operator"),
            "role": identity.get("role"), "first_seen": when(ctx, r.first), "last_seen": when(ctx, r.last),
            f"closest_miles_to_{'place' if near else 'home'}": round(r.closest, 1), "closest_at": when(ctx, r.closest_at),
            "altitude_ft_when_closest": r.closest_altitude})

    rows = await _query(ctx, sql(clauses, "closest" if near else "last DESC"), params)
    out = [shape(r) for r in rows]
    if near and not rows:   # "nothing nearby" must not be said of something just past the radius
        beyond = await _query(ctx, sql(clauses[:4] + clauses[5:], "closest"),
                              {k: v for k, v in params.items() if k != "radius"} | {"n": 3})
        extra["closest_outside_that_distance"] = [shape(r) for r in beyond]
        extra |= (_nothing(radius, place, f"{beyond[0].name}, {beyond[0].closest:.1f} miles away", round(beyond[0].closest, 1))
                  if beyond else _nothing(radius, place, None, None))
    return {"kind": kind, **period, **extra, **_total(rows, MAX_ROWS, rows[0].total if rows else 0), "seen": out}


async def hazards(ctx, search=""):
    outages, fires, danger, strikes, faa = [await ctx.feed(k) for k in (
        "utility:outages", "fire:nifc_incidents", "fire:danger", "lightning:strikes", "faa:nas_status")]
    outages, danger, faa = (v if isinstance(v, dict) else {} for v in (outages, danger, faa))
    fires = items(fires)
    if search:
        fires = [f for f in fires if matches(search, f.get("name"), f.get("state"))]
    recent = [s for s in items(strikes) if (parse_time(s.get("ts")) or ctx.now) > ctx.now - timedelta(hours=1)]
    quakes = await _query(ctx, "SELECT ts, summary FROM events WHERE event_type = 'seismic' AND ts > :since AND ts <= :now"
                               " ORDER BY ts DESC LIMIT 5", {"since": ctx.now - timedelta(days=7), "now": ctx.now})
    return {
        "power_outages": {
            "updated": when(ctx, outages.get("updated")),
            "utilities": [clean({"name": u.get("name"), "area": u.get("coverage"), "customers_out": u.get("meters_out"),
                                 "customers_out_nearby": u.get("nearby_meters_out"), "counties": (u.get("counties") or [])[:8]})
                          for u in items(outages.get("utilities"))[:10]]},
        "wildfires": {"total": len(fires), "nearest": [clean({
            "name": f.get("name"), "state": str(f.get("state") or "").removeprefix("US-"), "acres": f.get("acres"),
            "contained_pct": f.get("contained_pct"), "miles_from_home": from_home(ctx, f),
            "updated": when(ctx, f.get("updated"))})
            for f in sorted(fires, key=lambda f: f.get("dist_km") if f.get("dist_km") is not None else 1e9)[:8]]},
        "fire_danger": [clean({"zone": z.get("zone"), "level": z.get("label"), "burn_ban": z.get("burn_ban")})
                        for z in items(danger.get("nearby"))[:5]],
        "lightning_last_hour": {"strikes": len(recent), "nearest_miles_from_home": min(
            (d for s in recent if (d := from_home(ctx, s)) is not None), default=None)},
        "airport_delays": {"local_airports": [clip(json.dumps(p), 240) for p in items(faa.get("programs"))[:5]]
                           or "no FAA ground stops or delay programs", "whole_country": faa.get("national")} if faa else "unknown",
        "earthquakes_7_days": [{"time": when(ctx, q.ts), "what": clip(q.summary, 140)} for q in quakes],
    }


async def news(ctx, search="", days=7):
    since = ctx.now - timedelta(days=number(days, 7, 0.1, 30))
    rows = [s for s in items(await ctx.feed("news:local")) if (parse_time(s.get("published")) or since) > since
            and (not search or matches(search, s.get("title"), s.get("summary"), s.get("topic")))]
    notices = [a for a in items(await ctx.feed("alerts:flash"))
               if not search or matches(search, a.get("title"), a.get("summary"))]
    return {
        **_total(rows, 15),
        "stories": [clean({"title": clip(s.get("title"), 160), "summary": clip(s.get("summary"), 260),
                           "source": s.get("source"), "published": when(ctx, s.get("published")), "topic": s.get("topic")})
                    for s in rows[:15]],
        "agency_notices": [clean({"title": clip(a.get("title"), 160), "summary": clip(a.get("summary"), 260),
                                  "published": when(ctx, a.get("published"))}) for a in notices[:8]],
    }


_EVENT_TYPES = {"zone": ("geofence_entry", "geofence_exit"), "aircraft_alert": ("aircraft_alert", "special_aircraft"),
                "weather_radio": ("nwr_alert",), "unusual_activity": ("anomaly",)}


async def event_log(ctx, kind="aircraft_alert", search="", from_time="", to_time=""):
    if kind not in _EVENT_TYPES:
        raise ToolError(f"kind must be one of {', '.join(_EVENT_TYPES)}")
    since, until, period = window(ctx, from_time, to_time, MAX_HOURS)
    clauses = ["event_type = ANY(:types)", "ts > :since", "ts <= :now"]
    params = {"types": list(_EVENT_TYPES[kind]), "since": since, "now": until, "n": MAX_ROWS}
    for n, word in enumerate(clip(search, 120).split()[:6]):
        clauses.append(f"summary ILIKE :w{n} ESCAPE '\\'")
        params[f"w{n}"] = f"%{_like(word)}%"
    rows = await _query(ctx, "SELECT ts, severity, summary, details, count(*) OVER () AS total FROM events WHERE "
                             + " AND ".join(clauses) + " ORDER BY ts DESC LIMIT :n", params)
    return {"kind": kind, **period, **_total(rows, MAX_ROWS, rows[0].total if rows else 0),
            "events": [clean({"time": when(ctx, r.ts), "severity": r.severity, "what": clip(r.summary, 200),
                              "miles_from_home_when_logged": from_home(ctx, r.details if isinstance(r.details, dict) else {})}) for r in rows]}


async def overview(ctx):
    alert_areas = {a.get("headline"): _alert_area(a) for a in items(await ctx.feed("weather:alerts"))}
    advisories, briefing, incidents, ems = [await ctx.feed(k) for k in (
        "advisories", "summary:latest", "radio:incidents", "ems:activity")]
    advisories, briefing, incidents, ems = (v if isinstance(v, dict) else {} for v in (advisories, briefing, incidents, ems))
    return {
        "advisories_now": [clean({"level": a.get("level"), "title": clip(a.get("title"), 160),
                                  "detail": clip(a.get("detail"), 240),
                                  "applies_to": alert_areas.get(a.get("detail")), "why": a.get("why")})
                           for a in items(advisories.get("items"))[:8]],
        "latest_ai_briefing": clean({"written": when(ctx, briefing.get("ts")), "posture": briefing.get("posture"),
                                     "text": clip(briefing.get("summary"), 3500)}),
        "dispatch_last_24h": clean({"incidents": incidents.get("incident_count"), "by_category": incidents.get("by_category"),
                                     "against_usual": _usual(incidents.get("baseline"))}),
        "medical_reports_unusually_high": [s.get("label") for s in items(ems.get("syndromes")) if s.get("flag")],
    }


async def _query(ctx, sql: str, params: dict):
    """One read-only query with a time limit, so a broad question cannot tie up the database."""
    try:
        async with ctx.session() as db:
            await db.execute(text("SET TRANSACTION READ ONLY"))
            await db.execute(text(f"SET LOCAL statement_timeout = {_QUERY_TIMEOUT_MS}"))
            return (await db.execute(text(sql), params)).all()
    except Exception as exc:
        if "statement timeout" in str(exc):
            raise ToolError("That lookup took too long. Ask for fewer hours or a smaller area.") from None
        raise


# ── what the model is told ───────────────────────────────────────────────────

# The categories of poller/radio_incidents.py, plus any_fire.
_CATEGORIES = ["any_fire", "structure_fire", "outside_fire", "vehicle_fire", "fire", "fire_alarm", "gas_leak",
               "carbon_monoxide", "hazmat", "crash", "train_or_ped_struck", "rescue", "water_rescue", "violence", "assault",
               "critical_medical", "medical", "other"]
_SEARCH = {"type": "string", "description": "Only rows containing all these words. One or two key words work best."}
_NEAR = {"type": "string", "description": "Place to measure from: 'home', a city, a street address, an intersection or "
                                          "one of the user's zones."}
_WITHIN = {"type": "number", "description": f"Miles around `near` (default {DEFAULT_MILES}; 2 for 'over' or 'at' a place)."}


_NAME = {"type": "string", "description": "Name, callsign, operator, type or role, e.g. 'helicopter', 'military', 'tanker'. "
                                          "Never a place: places go in `near`."}


def _period(goes_back: str) -> dict:
    return {"from_time": {"type": "string", "description": "Start, local time, like '2026-05-31 18:00'. Default 24 hours "
                                                           f"ago. Goes back at most {goes_back}."},
            "to_time": {"type": "string", "description": "End, local time. Default now."}}


# name -> (function, label shown to the user, description for the model, parameters)
TOOLS = {
    "overview": (overview, "Overall picture", "The big picture: current advisories, the latest AI briefing and activity "
                 "totals. Use for 'what's going on' questions, together with the specific tools.", {}),
    "dispatch_incidents": (dispatch_incidents, "Dispatch incidents", "Fire, medical, crash, rescue and police-type "
                           "incidents heard on dispatch radio in the last 24 hours, grouped into incidents.", {
                               "category": {"type": "string", "enum": _CATEGORIES,
                                            "description": "Leave out for all. any_fire = every real fire, not alarms."},
                               "search": _SEARCH, "near": _NEAR, "within_miles": _WITHIN, **_period("24 hours"),
                               "min_severity": {"type": "integer", "description": "1-5; 4 and up is serious."}}),
    "radio_transcripts": (radio_transcripts, "Radio transcripts", "Search what was said on the radio, word for word, up to "
                          "7 days back. Use for details an incident lacks, or for older calls.", {
                              "search": _SEARCH, "talkgroup": {"type": "string", "description": "Part of a channel name."},
                              **_period("7 days")}),
    "weather": (weather, "Weather", "Current conditions, air quality, official alerts, forecast and high rivers.", {}),
    "roads": (roads, "Roads", "Crashes, closures and hazards on roads now, and slow freeways. For crashes, also "
              "check dispatch_incidents.", {
        "search": {**_SEARCH, "description": "Road or place, e.g. 'I-5' or 'Tigard'."}, "near": _NEAR,
        "within_miles": _WITHIN, "include_planned": {"type": "boolean", "description": "Also list roadworks."}}),
    "on_the_map_now": (on_the_map_now, "Live map", "Aircraft, ships, trains or buses being tracked right now.", {
        "kind": {"type": "string", "enum": list(KINDS)}, "search": _NAME, "near": _NEAR, "within_miles": _WITHIN}),
    "seen_earlier": (seen_earlier, "Position history", "Aircraft or ships seen in a past period, how close they came and "
                     "when. Also for 'how many ... today'.", {
                         "kind": {"type": "string", "enum": ["aircraft", "vessel"]}, "search": _NAME, "near": _NEAR,
                         "within_miles": _WITHIN, **_period("7 days")}),
    "hazards": (hazards, "Hazards and delays", "Power outages, wildfires, fire danger, lightning, earthquakes and airport "
                "delays (FAA).", {
        "search": {**_SEARCH, "description": "Wildfire name or state."}}),
    "news": (news, "News", "Local news stories and agency notices.", {
        "search": _SEARCH, "days": {"type": "number", "description": "Days back, up to 30 (default 7)."}}),
    "event_log": (event_log, "Event log", "Logged events: 'aircraft_alert' (emergency squawks, military, police and medical "
                  "aircraft), 'zone' (things entering or leaving the user's zones), 'weather_radio', 'unusual_activity'.", {
                      "kind": {"type": "string", "enum": list(_EVENT_TYPES)}, "search": _SEARCH,
                      **_period("7 days")}),
}
_REQUIRED = {"on_the_map_now": ["kind"], "seen_earlier": ["kind"], "event_log": ["kind"]}


def definitions() -> list[dict]:
    return [{"type": "function", "function": {"name": name, "description": description, "parameters": {
        "type": "object", "properties": parameters, "required": _REQUIRED.get(name, [])}}}
        for name, (_, _, description, parameters) in TOOLS.items()]


def label(name: str) -> str:
    return TOOLS[name][1] if name in TOOLS else "Unknown lookup"


async def run(ctx: Context, name: str, arguments: dict) -> dict:
    """Run one tool with whatever the model passed: unknown arguments are dropped, bad ones come back as an error."""
    if name not in TOOLS:
        raise ToolError(f"There is no tool called {clip(name, 40)!r}.")
    function, _, _, parameters = TOOLS[name]
    given = {}
    for key, value in arguments.items():
        if key not in parameters or value is None:
            continue
        kind = parameters[key]["type"]
        if kind == "string":
            value = clip(value, 200) if isinstance(value, (str, int, float)) else ""
        elif kind == "boolean":
            value = value is True or str(value).lower() == "true"
        given[key] = value
    return await function(ctx, **given)


def as_text(result: dict) -> str:
    """The result as JSON within the size limit, dropping rows from the longest list rather than cutting mid-row."""
    result = dict(result)
    if "tell_the_user" in result:   # last, where a model is most likely to act on it
        result["tell_the_user"] = result.pop("tell_the_user")
    while len(out := json.dumps(result, ensure_ascii=False, default=str)) > MAX_RESULT_CHARS:
        longest = max((k for k, v in result.items() if isinstance(v, list) and v),
                      key=lambda k: len(json.dumps(result[k], default=str)), default=None)
        if longest is None:
            return out[:MAX_RESULT_CHARS]
        result[longest] = result[longest][:-1]
        result["shortened"] = "Not every row is listed; the totals are complete."
    return out

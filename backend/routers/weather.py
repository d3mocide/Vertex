import json
import struct
import zlib
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from db.models import WeatherObservation, AppSetting
from config import settings
import region_config
from deps import get_db
from redis_bus import get_redis

router = APIRouter(prefix="/weather", tags=["weather"])

SMOKE_WMS_URL = (
    "https://nowcoast.noaa.gov/geoserver/observations/satellite/wms"
)
GOES_WMS_URL = "https://nowcoast.noaa.gov/geoserver/satellite/wms"
GEOSERVER_WMS_URL = "https://nowcoast.noaa.gov/geoserver/wms"

WMS_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
}

def _png_chunk(chunk_type: bytes, data: bytes) -> bytes:
    crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
    return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)


def _make_transparent_png() -> bytes:
    # Valid 1x1 RGBA transparent PNG with correct chunk CRCs.
    signature = b"\x89PNG\r\n\x1a\n"
    ihdr_data = struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)  # RGBA, no interlace
    raw_scanline = b"\x00\x00\x00\x00\x00"  # filter byte + one transparent pixel
    idat_data = zlib.compress(raw_scanline, level=9)
    return (
        signature
        + _png_chunk(b"IHDR", ihdr_data)
        + _png_chunk(b"IDAT", idat_data)
        + _png_chunk(b"IEND", b"")
    )


# 1x1 transparent PNG fallback returned when upstream tiles fail.
TRANSPARENT_PNG = _make_transparent_png()


async def _proxy_wms(url: str, params: dict):
    """Internal helper to proxy WMS requests with proper headers and error handling."""
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            upstream = await client.get(url, params=params, headers=WMS_HEADERS)
    except Exception:
        return Response(content=TRANSPARENT_PNG, media_type="image/png")

    if upstream.status_code != 200:
        return Response(content=TRANSPARENT_PNG, media_type="image/png")

    content_type = upstream.headers.get("content-type", "image/png")
    return Response(content=upstream.content, media_type=content_type)


# The poller refreshes current conditions every few minutes; after this long without one the NWS feed is treated as
# down and NOAA Weather Radio's own hourly observation (computed by the poller, nwr:broadcast.home) takes over.
_CURRENT_STALE_S = 20 * 60


def _loads(raw):
    try:
        return json.loads(raw) if raw else None
    except (json.JSONDecodeError, TypeError):
        return None


async def current_conditions(r, now: datetime | None = None) -> dict:
    """Current conditions: the NWS station observation, or when that feed has gone quiet the Weather Radio reading
    (marked `source: "nwr"`, so the page can say where it came from), or {} when neither exists."""
    now = now or datetime.now(timezone.utc)
    current = _loads(await r.get("feed:weather:current")) or {}
    try:
        updated = datetime.fromisoformat(await r.hget("feed:meta", "weather:current") or "")
        age = (now - updated).total_seconds()
    except (TypeError, ValueError):
        age = None if current else float("inf")
    if current and age is not None and age <= _CURRENT_STALE_S:
        return current
    home = ((_loads(await r.get("feed:nwr:broadcast")) or {}).get("home"))
    if isinstance(home, dict) and home.get("temp_f") is not None:
        return {**home, "stale_feed": True}
    return current


@router.get("")
async def get_weather():
    return await current_conditions(get_redis())


async def _feed_or(key: str, default):
    raw = await get_redis().get(key)
    if not raw:
        return default
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return default


@router.get("/alerts")
async def get_weather_alerts():
    raw = await get_redis().get("feed:weather:alerts")
    if not raw:
        return []
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return []


@router.get("/smoke/wms")
async def proxy_smoke_wms(request: Request):
    # Proxy NOAA smoke WMS tiles through backend to avoid browser CORS failures.
    return await _proxy_wms(SMOKE_WMS_URL, request.query_params)


@router.get("/goes/wms")
async def proxy_goes_wms(request: Request):
    """Proxy NOAA GOES satellite WMS tiles to avoid browser CORS issues."""
    return await _proxy_wms(GOES_WMS_URL, request.query_params)


@router.get("/radar/wms")
async def proxy_radar_wms(request: Request):
    """Proxy NOAA nowCOAST Base Reflectivity mosaic tiles."""
    return await _proxy_wms(GEOSERVER_WMS_URL, request.query_params)


def alerts_clip(bbox):
    """GeoServer EWKT explicitly uses longitude/latitude regardless of tile projection."""
    west, south, east, north = (float(bbox[k]) for k in ("min_lon", "min_lat", "max_lon", "max_lat"))
    return f"SRID=4326;POLYGON(({west} {south},{east} {south},{east} {north},{west} {north},{west} {south}))"


@router.get("/alerts/wms")
async def proxy_alerts_wms(request: Request, db: AsyncSession = Depends(get_db)):
    """Proxy NOAA alerts clipped to the effective monitoring bounds (or full tile extent when scope=wide)."""
    params = {key.lower(): value for key, value in request.query_params.items()}
    wide = params.pop("scope", "") == "wide"
    params.pop("clip", None)
    params.update({
        "service": "WMS", "request": "GetMap",
        "layers": "alerts:watches_warnings_advisories",
        "format": "image/png", "transparent": "true", "styles": "",
    })
    if not wide:
        stored = None
        if not region_config.env_locked_by(settings):
            row = await db.get(AppSetting, region_config.REGION_KEY)
            stored = row.value if row else None
        bbox = region_config.effective(settings, stored)["bbox"]
        params["clip"] = alerts_clip(bbox)
    result = await _proxy_wms(GEOSERVER_WMS_URL, params)
    if result.headers.get("content-type", "").split(";")[0] != "image/png":
        return Response(content=TRANSPARENT_PNG, media_type="image/png")
    return result


@router.get("/lightning/wms")
async def proxy_lightning_wms(request: Request):
    """Proxy NOAA nowCOAST Lightning Strike Density tiles."""
    return await _proxy_wms(GEOSERVER_WMS_URL, request.query_params)


@router.get("/fire/perimeters")
async def get_fire_perimeters():
    """Active fire perimeters from NIFC WFIGS (cached by poller)."""
    raw = await get_redis().get("feed:fire:perimeters")
    if not raw:
        return {"type": "FeatureCollection", "features": []}
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return {"type": "FeatureCollection", "features": []}


@router.get("/fire/hotspots")
async def get_fire_hotspots():
    """NASA FIRMS satellite fire detections near the region (cached by poller)."""
    return await _feed_or("feed:fire:hotspots", [])


@router.get("/fire/danger")
async def get_fire_danger():
    """Regional fire danger and publisher-scoped burn restrictions by protection zone (GeoJSON) plus the zones nearest the region."""
    return await _feed_or("feed:fire:danger", {"type": "FeatureCollection", "features": [], "home": None, "nearby": []})


@router.get("/forecast")
async def get_weather_forecast():
    """NWS hourly (24 h) and 12-hour period forecast for the region."""
    return await _feed_or("feed:weather:forecast", {"hourly": [], "periods": [], "updated": None})


@router.get("/stations")
async def get_weather_stations():
    """Latest readings from the primary NWS station and its neighbours."""
    return await _feed_or("feed:weather:stations", [])


@router.get("/aviation/obs")
async def get_aviation_obs():
    """Latest METAR at the airports nearest the region, nearest first, with the flight category."""
    return await _feed_or("feed:weather:aviation", [])


@router.get("/rwis")
async def get_rwis_stations():
    """ODOT road-weather stations near the region, nearest first."""
    return await _feed_or("feed:weather:rwis", [])


@router.get("/nwws")
async def get_nwws_products():
    """Recent NWS text products (AFD, LSR, CF6) from the local forecast office."""
    raw = await get_redis().get("feed:weather:nwws_products")
    if not raw:
        return []
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, TypeError):
        return []


@router.get("/history")
async def get_weather_history(
    hours: int = Query(24, ge=1, le=24 * 30, description="How far back to look"),
    db: AsyncSession = Depends(get_db),
):
    """Stored primary-station readings (temp, wind, humidity, AQI), oldest first."""
    rows = (await db.execute(
        select(WeatherObservation)
        .where(WeatherObservation.ts >= datetime.now(timezone.utc) - timedelta(hours=hours))
        .order_by(WeatherObservation.ts)
    )).scalars().all()
    return [
        {
            "ts": r.ts.isoformat(), "station": r.station, "temp_f": r.temp_f,
            "humidity": r.humidity, "wind_mph": r.wind_mph, "wind_gust_mph": r.wind_gust_mph,
            "wind_dir": r.wind_dir, "condition": r.condition, "aqi": r.aqi, "aqi_label": r.aqi_label,
        }
        for r in rows
    ]

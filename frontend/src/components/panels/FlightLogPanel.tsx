import { useState, useMemo, useEffect, useCallback, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import { Entity, useCivicPick } from '../../store'
import type { AcarsMessage } from '../../storeTypes'
import { API_BASE, MAP_STYLE, DEFAULT_CENTER } from '../../config'
import { authHeaders } from '../../auth'
import { PageHeader, StatusDot, Chip, ChipRow } from '../common/Page'
import { ALERT_LABEL, ROLE_META, ROLE_ORDER, roleMeta } from '../../aircraftRoles'
import { ensureKnownStyleImages, KNOWN_STYLE_IMAGE_FALLBACKS } from '../Map'
import { flyMapTo } from '../mapViewport'
import { MapErrorBoundary } from '../MapErrorBoundary'
import { getDistanceMeters } from '../../layers/geoUtils'

const CLOSE_RANGE_KM = 15

interface FenceZone {
  id: number
  name: string
  active: boolean
  zone_type: string
  geofence_shape?: 'polygon' | 'circle'
  center_lat?: number | null
  center_lon?: number | null
  radius_m?: number | null
  geojson_polygon?: { type?: string; coordinates?: unknown } | null
}

function pointInRing(lon: number, lat: number, ring: number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1]
    const xj = ring[j][0], yj = ring[j][1]
    const intersect = ((yi > lat) !== (yj > lat)) && (lon < ((xj - xi) * (lat - yi)) / ((yj - yi) || 1e-12) + xi)
    if (intersect) inside = !inside
  }
  return inside
}

function pointInFence(lon: number, lat: number, f: FenceZone): boolean {
  if (!f.active) return false
  if (f.geofence_shape === 'circle' && f.center_lat != null && f.center_lon != null && f.radius_m != null) {
    return getDistanceMeters(f.center_lon, f.center_lat, lon, lat) <= f.radius_m
  }
  const gj = f.geojson_polygon
  if (!gj?.coordinates) return false
  if (gj.type === 'Polygon') {
    const rings = gj.coordinates as number[][][]
    return rings.length > 0 && pointInRing(lon, lat, rings[0])
  }
  if (gj.type === 'MultiPolygon') {
    const polys = gj.coordinates as number[][][][]
    return polys.some((rings) => rings.length > 0 && pointInRing(lon, lat, rings[0]))
  }
  return false
}

/** Detect circling / orbiting aircraft from ordered trail or live track points. */
function detectOrbit(points: { lat: number; lon: number }[]): { orbiting: boolean; turns: number } {
  if (points.length < 6) return { orbiting: false, turns: 0 }
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity
  for (const p of points) {
    if (p.lat < minLat) minLat = p.lat
    if (p.lat > maxLat) maxLat = p.lat
    if (p.lon < minLon) minLon = p.lon
    if (p.lon > maxLon) maxLon = p.lon
  }
  const spanKm = getDistanceMeters(minLon, minLat, maxLon, maxLat) / 1000
  // Compact loiter envelope (0.3 km to 18 km across) avoids stationary ground jitter and long straight flights.
  if (spanKm < 0.3 || spanKm > 18) return { orbiting: false, turns: 0 }

  let prevBearing: number | null = null
  let signedTurn = 0
  let absTurn = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const stepM = getDistanceMeters(a.lon, a.lat, b.lon, b.lat)
    if (stepM < 80) continue
    const dLon = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) * Math.PI) / 360)
    const dLat = b.lat - a.lat
    const brg = (Math.atan2(dLon, dLat) * 180) / Math.PI
    if (prevBearing != null) {
      let delta = brg - prevBearing
      if (delta > 180) delta -= 360
      if (delta < -180) delta += 360
      if (Math.abs(delta) < 120) {
        signedTurn += delta
        absTurn += Math.abs(delta)
      }
    }
    prevBearing = brg
  }
  const net = Math.abs(signedTurn)
  const orbiting = net >= 300 || absTurn >= 420
  return { orbiting, turns: Math.max(1, Math.round(net / 360)) }
}

function entityDistKm(e: Entity | null): number | null {
  if (!e) return null
  if (e.distance_km != null) return e.distance_km
  if (e.lat != null && e.lon != null) {
    return getDistanceMeters(DEFAULT_CENTER[0], DEFAULT_CENTER[1], e.lon, e.lat) / 1000
  }
  return null
}

// ─── Constants ────────────────────────────────────────────────────────────────
const TIME_WINDOWS = [
  { label: '1H',  minutes: 60   },
  { label: '6H',  minutes: 360  },
  { label: '12H', minutes: 720  },
  { label: '24H', minutes: 1440 },
  { label: '72H', minutes: 4320 },
] as const

const UPDATE_INTERVALS = [
  { label: 'Live', ms: 0      },
  { label: '5s',   ms: 5000   },
  { label: '10s',  ms: 10000  },
  { label: '30s',  ms: 30000  },
] as const

// ─── Types ────────────────────────────────────────────────────────────────────
interface ObsPoint {
  ts:       string
  lat:      number
  lon:      number
  altitude: number | null
  heading:  number | null
  speed:    number | null
}

interface ReplayEntity {
  entity_id:    string
  display_name: string
  points:       ObsPoint[]
}

interface FlightStats {
  maxAltFt:    number | null
  minAltFt:    number | null
  maxSpeedKts: number | null
  avgSpeedKts: number | null
  durationMin: number
  firstSeen:   string
  lastSeen:    string
  pointCount:  number
}

interface FlightEntry {
  entityId:    string
  displayName: string
  firstSeen:   string
  lastSeen:    string
  liveEntity:  Entity | null
  role?:       string   // medical / rescue / law_enforcement … (live identity, else the event history)
  alert?:      string   // emergency squawk seen on this aircraft
}

/** Recorded sightings of notable aircraft (poller events), so past flights keep their role. */
interface RoleInfo { role?: string; alert?: string }

// ─── Helpers ──────────────────────────────────────────────────────────────────
function fmtAlt(ft: number | null | undefined): string {
  if (ft == null) return '--'
  return `${Math.round(ft).toLocaleString()} ft`
}

function fmtSpd(kts: number | null | undefined): string {
  if (kts == null) return '--'
  return `${Math.round(kts)} kts`
}

function fmtTime(iso: string): string {
  if (!iso) return '--'
  try { return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }
  catch { return '--' }
}

function fmtDateTime(iso: string): string {
  if (!iso) return '--'
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
    })
  } catch { return '--' }
}

function computeStats(points: ObsPoint[]): FlightStats | null {
  if (!points.length) return null
  const alts  = points.map(p => p.altitude).filter((a): a is number => a != null)
  const spds  = points.map(p => p.speed).filter((s): s is number => s != null)
  const times = points.map(p => Date.parse(p.ts)).filter(t => !isNaN(t)).sort((a, b) => a - b)
  const durationMin = times.length >= 2
    ? Math.round((times[times.length - 1] - times[0]) / 60_000)
    : 0
  return {
    maxAltFt:    alts.length ? Math.max(...alts)                                              : null,
    minAltFt:    alts.length ? Math.min(...alts)                                              : null,
    maxSpeedKts: spds.length ? Math.max(...spds)                                              : null,
    avgSpeedKts: spds.length ? Math.round(spds.reduce((a, b) => a + b, 0) / spds.length)     : null,
    durationMin,
    firstSeen:  points[0]?.ts ?? '',
    lastSeen:   points[points.length - 1]?.ts ?? '',
    pointCount: points.length,
  }
}

function getIdent(entity: Entity | null, field: string): string {
  if (!entity?.identity) return '--'
  const v = entity.identity[field]
  return v != null ? String(v) : '--'
}

function nestedStr(entity: Entity | null, outerKey: string, innerKey: string): string {
  const outer = entity?.identity?.[outerKey]
  if (outer == null || typeof outer !== 'object') return ''
  const inner = (outer as Record<string, unknown>)[innerKey]
  return typeof inner === 'string' ? inner : ''
}

function phaseLabel(phase: string | null | undefined): { text: string; cls: string } {
  switch (phase) {
    case 'climb':    return { text: 'CLB ↑', cls: 'text-green-ais'          }
    case 'descent':  return { text: 'DSC ↓', cls: 'text-amber-gold'         }
    case 'cruise':   return { text: 'CRZ →', cls: 'text-cyan-adsb'          }
    case 'taxi':     return { text: 'GND',   cls: 'text-on-surface-variant'  }
    case 'approach': return { text: 'APP ↓', cls: 'text-amber-p25'          }
    default:         return { text: '---',   cls: 'text-on-surface-variant'  }
  }
}

// ─── Sub-components ───────────────────────────────────────────────────────────
function StatCard({ label, value, unit, colorClass }: {
  label: string; value: string; unit: string; colorClass: string
}) {
  return (
    <div className="px-3 py-2 border border-white/10 bg-white/4 backdrop-blur-md flex items-center justify-between gap-2 min-w-0">
      <div className="min-w-0">
        <div className="font-mono text-[10px] text-on-surface-variant uppercase tracking-widest truncate">{label}</div>
        <div className="font-mono text-[10px] text-on-surface-variant/60 uppercase truncate">{unit}</div>
      </div>
      <div className={`font-mono font-black text-base ${colorClass} leading-none tabular-nums shrink-0`}>{value}</div>
    </div>
  )
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5">
      <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest shrink-0">{label}</span>
      <span className="font-mono text-[11px] text-on-surface truncate text-right">{value}</span>
    </div>
  )
}

function LiveStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-mono text-[11px] text-on-surface-variant/60 uppercase tracking-wider leading-none mb-0.5">{label}</div>
      <div className="font-mono text-[11px] font-bold text-on-surface leading-tight">{value}</div>
    </div>
  )
}

// ACARS label descriptions for the most common label codes
const ACARS_LABELS: Record<string, string> = {
  'H1': 'Position/FMS', 'H2': 'Position/FMS', 'SQ': 'Squitter',
  'Q0': 'ACK', '21': 'ATC', '22': 'ATC', '23': 'ATC',
  '4T': 'ATIS', '4V': 'ATIS', '4W': 'ATIS', '4X': 'ATIS',
  '5U': 'Out/Off/On/In', '5V': 'OOOI', '5Z': 'OOOI',
  '_d': 'Delay', '_e': 'Engine', 'AA': 'Acknowledge',
}

function acarsLabelName(label: string): string {
  return ACARS_LABELS[label] ?? label
}

function AcarsMessageRow({ msg }: { msg: AcarsMessage }) {
  const [expanded, setExpanded] = useState(false)
  const hasText = msg.msg_text && msg.msg_text.trim().length > 0
  const time = msg.ts ? new Date(msg.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '--'

  return (
    <div className="border-b border-white/5 last:border-b-0">
      <button
        type="button"
        className="w-full flex items-start gap-2 px-3 py-2 hover:bg-white/5 transition-colors text-left"
        onClick={() => hasText && setExpanded(e => !e)}
      >
        <div className="flex flex-col items-center shrink-0 mt-0.5">
          <span className="font-mono text-[11px] text-cyan-adsb/70 uppercase bg-cyan-adsb/10 px-1 leading-tight">
            {msg.label || '??'}
          </span>
          <span className="font-mono text-[11px] text-on-surface-variant/50 mt-0.5 leading-none">{msg.freq}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            {msg.flight && (
              <span className="font-mono text-[11px] font-bold text-amber-gold">{msg.flight}</span>
            )}
            <span className="font-mono text-[11px] text-on-surface-variant/60 uppercase">{acarsLabelName(msg.label)}</span>
            {msg.error > 0 && (
              <span className="font-mono text-[11px] text-red-400/70 uppercase">err:{msg.error}</span>
            )}
          </div>
          {hasText && !expanded && (
            <div className="font-mono text-[11px] text-on-surface/60 truncate mt-0.5">{msg.msg_text}</div>
          )}
          {expanded && (
            <pre className="font-mono text-[11px] text-on-surface/80 whitespace-pre-wrap break-all mt-1 bg-white/5 p-1.5">
              {msg.msg_text}
            </pre>
          )}
        </div>
        <div className="flex flex-col items-end shrink-0">
          <span className="font-mono text-[11px] text-on-surface-variant/40">{time}</span>
          {hasText && (
            <span className="ms text-[11px] text-on-surface-variant/30 mt-0.5">
              {expanded ? 'expand_less' : 'expand_more'}
            </span>
          )}
        </div>
      </button>
    </div>
  )
}

function AircraftRow({
  entityId, displayName, liveEntity, isSelected, lastSeen, hasAcars, role, alert, isOrbiting, zoneLabel, onClick,
}: {
  entityId:    string
  displayName: string
  liveEntity:  Entity | null
  isSelected:  boolean
  lastSeen:    string
  hasAcars:    boolean
  role?:       string
  alert?:      string
  isOrbiting?: boolean
  zoneLabel?:  string
  onClick:     () => void
}) {
  const meta = roleMeta(role)
  const callsign = getIdent(liveEntity, 'callsign') !== '--'
    ? getIdent(liveEntity, 'callsign')
    : (displayName || entityId.split(':').pop()?.toUpperCase() || '--')
  const icaoType = getIdent(liveEntity, 'icao_type')
  const rawPhase = getIdent(liveEntity, 'phase')
  const phase    = rawPhase !== '--' ? rawPhase : null
  const badge    = phaseLabel(phase)
  const altFt    = liveEntity?.altitude ?? null
  const spdKts   = liveEntity?.speed    ?? null
  const isLive   = liveEntity != null
  // Derive registration for ACARS lookup from live entity or entity ID
  const reg      = (liveEntity?.identity?.['registration'] as string | undefined)?.toUpperCase()

  return (
    <button
      type="button"
      className={`
        w-full flex items-center justify-between px-3 py-2 border-b border-white/5 transition-colors text-left group
        ${isSelected
          ? 'bg-cyan-adsb/10 border-l-2 border-l-cyan-adsb'
          : 'hover:bg-white/5 border-l-2 border-l-transparent'}
      `}
      onClick={onClick}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`ms text-[13px] transition-colors shrink-0
            ${isSelected ? 'text-cyan-adsb' : isLive ? 'text-cyan-adsb/70 group-hover:text-cyan-adsb' : 'text-on-surface-variant/40 group-hover:text-on-surface-variant/70'}`}
          style={{ fontVariationSettings: "'FILL' 1" }}
        >
          flight
        </span>
        <div className="flex flex-col min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-[12px] font-bold truncate transition-colors ${isSelected ? 'text-cyan-adsb' : 'text-on-surface group-hover:text-amber-gold'}`}>
              {callsign}
            </span>
            {isLive && <span className="w-1 h-1 rounded-full bg-green-ais shrink-0" title="Live" />}
            {alert && (
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-1 py-px border border-red-emergency text-red-emergency bg-red-emergency/10 leading-tight shrink-0 animate-pulse">
                {ALERT_LABEL[alert] ?? alert}
              </span>
            )}
            {meta && (
              <span title={meta.label} className={`font-mono text-[10px] font-bold uppercase tracking-wider px-1 py-px border leading-tight shrink-0 ${meta.text} ${meta.border}`}>
                {meta.short}
              </span>
            )}
            {hasAcars && reg && (
              <span
                title={`ACARS data available for ${reg}`}
                className="font-mono text-[11px] uppercase tracking-widest px-1 py-px bg-cyan-adsb/15 text-cyan-adsb/80 border border-cyan-adsb/20 leading-tight shrink-0"
              >
                ACARS
              </span>
            )}
            {isOrbiting && (
              <span
                title="Circling / orbiting track detected"
                className="font-mono text-[10px] font-bold uppercase tracking-wider px-1 py-px border border-amber-p25 text-amber-p25 bg-amber-p25/10 leading-tight shrink-0"
              >
                ORBIT
              </span>
            )}
            {zoneLabel && (
              <span
                title={`Inside monitored zone: ${zoneLabel}`}
                className="font-mono text-[10px] font-bold uppercase tracking-wider px-1 py-px border border-lime-rf/60 text-lime-rf bg-lime-rf/10 leading-tight shrink-0 truncate max-w-[90px]"
              >
                {zoneLabel}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest truncate">
            {icaoType !== '--' ? icaoType : entityId.split(':').pop()?.toUpperCase()}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-end gap-0.5 shrink-0 ml-2">
        {isLive ? (
          <>
            <span className={`font-mono text-[11px] font-bold ${badge.cls}`}>{badge.text}</span>
            <span className="font-mono text-[11px] text-on-surface-variant">
              {altFt != null ? `${(Math.round(altFt / 100) * 100).toLocaleString()}ft` : '--'}
            </span>
            <span className="font-mono text-[11px] text-on-surface-variant">
              {spdKts != null ? `${Math.round(spdKts)}kts` : '--'}
            </span>
          </>
        ) : (
          <>
            <span className="font-mono text-[11px] text-on-surface-variant/60">{fmtTime(lastSeen)}</span>
            <span className="font-mono text-[11px] text-on-surface-variant/40 uppercase">last seen</span>
          </>
        )}
      </div>
    </button>
  )
}

// ─── Flight Mini Map ──────────────────────────────────────────────────────────
function FlightMiniMap({ trailPoints, entity }: {
  trailPoints: ObsPoint[]
  entity:      Entity | null
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef       = useRef<maplibregl.Map | null>(null)
  const [ready, setReady] = useState(false)

  // Initialise the map once
  useEffect(() => {
    if (!containerRef.current) return
    const m = new maplibregl.Map({
      container:        containerRef.current,
      style:            MAP_STYLE,
      center:           DEFAULT_CENTER,
      zoom:             7,
      interactive:      false,
      attributionControl: false,
    })

    const warnedMissing = new Set<string>()
    let ensureKnownImagesInFlight = false

    const ensureKnownImages = async () => {
      if (ensureKnownImagesInFlight) return
      ensureKnownImagesInFlight = true
      try {
        await ensureKnownStyleImages(m)
      } finally {
        ensureKnownImagesInFlight = false
      }
    }

    m.on('styledata', () => {
      if (m.isStyleLoaded()) void ensureKnownImages()
    })

    m.on('styleimagemissing', (e) => {
      const id = e.id
      if (m.hasImage(id)) return

      const makeFallback = KNOWN_STYLE_IMAGE_FALLBACKS[id]
      if (makeFallback) {
        m.addImage(id, makeFallback())
        return
      }

      if (!warnedMissing.has(id)) {
        warnedMissing.add(id)
        console.warn(`Map style image missing: ${id}. Using transparent fallback.`)
      }
      const data = new Uint8Array(4)
      m.addImage(id, { width: 1, height: 1, data })
    })

    m.on('load', () => {
      m.getCanvas().style.filter = 'brightness(0.75) contrast(1.05)'

      // Trail
      m.addSource('fl-trail', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
      m.addLayer({
        id:     'fl-trail-line',
        type:   'line',
        source: 'fl-trail',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint:  { 'line-color': '#00E5FF', 'line-width': 2.5, 'line-opacity': 0.85 },
      })

      // Current position — outer glow + inner dot
      m.addSource('fl-pos', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
      m.addLayer({
        id: 'fl-pos-glow', type: 'circle', source: 'fl-pos',
        paint: { 'circle-radius': 9, 'circle-color': '#00E5FF', 'circle-opacity': 0.18 },
      })
      m.addLayer({
        id: 'fl-pos-dot', type: 'circle', source: 'fl-pos',
        paint: {
          'circle-radius': 4,
          'circle-color': '#00E5FF',
          'circle-stroke-color': '#FFFFFF',
          'circle-stroke-width': 1.5,
        },
      })

      void ensureKnownImages()
      mapRef.current = m
      setReady(true)
    })

    return () => {
      mapRef.current = null
      setReady(false)
      m.remove()
    }
  }, [])

  // Handle container resize automatically
  useEffect(() => {
    const container = containerRef.current
    if (!container || !ready) return

    const resizeObserver = new ResizeObserver(() => {
      if (mapRef.current) {
        mapRef.current.resize()
      }
    })

    resizeObserver.observe(container)
    return () => {
      resizeObserver.disconnect()
    }
  }, [ready])

  // Update trail whenever points change
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const pts = trailPoints.filter(p => p.lat != null && p.lon != null)
    const coords = pts.map(p => [p.lon, p.lat] as [number, number])

    ;(m.getSource('fl-trail') as maplibregl.GeoJSONSource).setData({
      type: 'Feature', properties: {},
      geometry: { type: 'LineString', coordinates: coords },
    })

    if (coords.length >= 2) {
      const lons = coords.map(c => c[0])
      const lats = coords.map(c => c[1])
      m.fitBounds(
        [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: 36, maxZoom: 11, animate: false },
      )
    }
  }, [ready, trailPoints])

  // Update live position dot
  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const hasPos = entity?.lat != null && entity?.lon != null
    ;(m.getSource('fl-pos') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: hasPos
        ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [entity!.lon!, entity!.lat!] } }]
        : [],
    })
    // If no trail yet, centre on live position
    if (trailPoints.length < 2 && hasPos) {
      m.setCenter([entity!.lon!, entity!.lat!])
      m.setZoom(9)
    }
  }, [ready, entity, trailPoints.length])

  const isEmpty = trailPoints.length === 0 && !entity

  return (
    <div className="relative w-full h-full bg-onyx-deep/60 overflow-hidden border border-white/5 shadow-inner">
      <div ref={containerRef} className="w-full h-full" />

      {/* Bottom vignette */}
      <div className="absolute inset-0 pointer-events-none bg-linear-to-t from-onyx-black/50 to-transparent" />

      {/* Track point counter */}
      {!isEmpty && (
        <div className="absolute bottom-2 left-2 pointer-events-none">
          <span className="font-mono text-[11px] text-on-surface-variant/60 uppercase tracking-widest bg-onyx-black/60 px-1.5 py-0.5 ">
            {trailPoints.length > 0 ? `${trailPoints.length} pts` : 'live position'}
          </span>
        </div>
      )}

      {/* Empty state */}
      {isEmpty && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-on-surface-variant/20 pointer-events-none">
          <span className="ms text-3xl">flight_takeoff</span>
          <span className="text-[11px] font-mono uppercase tracking-widest">Select aircraft for trail</span>
        </div>
      )}
    </div>
  )
}

// ─── Main Panel ───────────────────────────────────────────────────────────────
export function FlightLogPanel() {
  const { entities, selectEntity: selectMapEntity, acarsMessages, setActiveTab } = useCivicPick('entities', 'selectEntity', 'acarsMessages', 'setActiveTab')
  // Keep Flight Log selection local so browsing or auto-selecting here never pops up
  // the global Map/Dashboard EntityDetail drawer when switching tabs.
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null)

  const [timeWindow,     setTimeWindow]     = useState(60)
  const [search,         setSearch]         = useState('')
  const [replayFlights,  setReplayFlights]  = useState<Record<string, ReplayEntity>>({})
  const [loadingReplay,  setLoadingReplay]  = useState(false)
  const [trailPoints,    setTrailPoints]    = useState<ObsPoint[]>([])
  const [loadingTrail,   setLoadingTrail]   = useState(false)
  const [detailEntity,   setDetailEntity]   = useState<Entity | null>(null)
  const [acarsHistory,   setAcarsHistory]   = useState<AcarsMessage[]>([])
  const [loadingAcars,   setLoadingAcars]   = useState(false)
  const [acarsTails,     setAcarsTails]     = useState<Set<string>>(new Set())
  const [roleHistory,    setRoleHistory]    = useState<Record<string, RoleInfo>>({})
  const [roleFilter,     setRoleFilter]     = useState<string>('all')   // 'all' | a role | 'alert'

  const lastFetchedDetailId = useRef<string | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [mobilePage, setMobilePage] = useState(1)
  const MOBILE_PAGE_SIZE = 10

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 1024)
    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  useEffect(() => {
    setMobilePage(1)
  }, [search])


  // ── Fetch historical aircraft list for the time window ─────────────────────
  const fetchReplay = useCallback(async (minutes: number) => {
    setLoadingReplay(true)
    try {
      const end   = new Date().toISOString()
      const start = new Date(Date.now() - minutes * 60_000).toISOString()
      const res   = await fetch(
        `${API_BASE}/observations/replay?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}&entity_type=aircraft`,
        { headers: authHeaders() },
      )
      if (!res.ok) return
      const data = await res.json() as {
        entities: Record<string, { entity_type: string; display_name: string; points: ObsPoint[] }>
      }
      const flights: Record<string, ReplayEntity> = {}
      for (const [id, info] of Object.entries(data.entities ?? {})) {
        flights[id] = {
          entity_id:    id,
          display_name: info.display_name || id,
          points:       info.points,
        }
      }
      setReplayFlights(flights)
    } catch { /* silent */ } finally {
      setLoadingReplay(false)
    }
  }, [])

  useEffect(() => { fetchReplay(timeWindow) }, [timeWindow, fetchReplay])

  // ── Fetch ACARS-active tail set (refresh on mount + when live stream updates) ─
  const fetchAcarsTails = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/acars/tails`, { headers: authHeaders() })
      if (!res.ok) return
      const tails = await res.json() as string[]
      setAcarsTails(new Set(tails))
    } catch { /* silent */ }
  }, [])

  useEffect(() => { fetchAcarsTails() }, [fetchAcarsTails])

  // Refresh the tail set whenever a new live ACARS message comes in
  const acarsMessageCount = acarsMessages.length
  useEffect(() => {
    if (acarsMessageCount > 0) {
      // Add any new tails seen in the live stream immediately
      setAcarsTails(prev => {
        const next = new Set(prev)
        acarsMessages.forEach(m => { if (m.tail) next.add(m.tail.toUpperCase()) })
        return next
      })
    }
  }, [acarsMessageCount, acarsMessages])

  // ── Fetch trail data for the selected aircraft (used for stats) ────────────
  useEffect(() => {
    if (!selectedEntityId) { setTrailPoints([]); return }
    const live   = entities[selectedEntityId]
    const inLog  = replayFlights[selectedEntityId]
    if (!live && !inLog) { setTrailPoints([]); return }

    setLoadingTrail(true)
    fetch(`${API_BASE}/entities/${encodeURIComponent(selectedEntityId)}/trail?minutes=${timeWindow}`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : [])
      .then((data: ObsPoint[]) => setTrailPoints(data))
      .catch(() => setTrailPoints([]))
      .finally(() => setLoadingTrail(false))
  }, [selectedEntityId, timeWindow, entities, replayFlights])

  // ── Keep detailEntity in sync (live updates + API fetch for historical) ────
  useEffect(() => {
    if (!selectedEntityId) { setDetailEntity(null); return }
    const live = entities[selectedEntityId]
    if (live) { setDetailEntity(live); return }

    // Fetch from API for historical entities (guard against duplicate fetches)
    if (lastFetchedDetailId.current !== selectedEntityId) {
      lastFetchedDetailId.current = selectedEntityId
      fetch(`${API_BASE}/entities/${encodeURIComponent(selectedEntityId)}`, { headers: authHeaders() })
        .then(r => r.ok ? r.json() : null)
        .then((d: Entity | null) => setDetailEntity(d))
        .catch(() => {})
    }
  }, [selectedEntityId, entities])

  // ── Fetch ACARS history for the selected aircraft's registration ──────────
  useEffect(() => {
    if (!selectedEntityId) { setAcarsHistory([]); return }
    const reg = detailEntity?.identity?.['registration'] as string | undefined
    if (!reg) { setAcarsHistory([]); return }

    setLoadingAcars(true)
    fetch(`${API_BASE}/acars/messages?tail=${encodeURIComponent(reg.toUpperCase())}&limit=50`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : [])
      .then((data: AcarsMessage[]) => setAcarsHistory(data))
      .catch(() => setAcarsHistory([]))
      .finally(() => setLoadingAcars(false))
  }, [selectedEntityId, detailEntity])

  // ── Merge live ACARS stream into history for the selected registration ─────
  const selectedRegistration = (detailEntity?.identity?.['registration'] as string | undefined)?.toUpperCase()

  const mergedAcars = useMemo((): AcarsMessage[] => {
    if (!selectedRegistration) return []
    const live = acarsMessages.filter(m => m.tail?.toUpperCase() === selectedRegistration)
    const histIds = new Set(acarsHistory.map(m => m.id).filter(Boolean))
    const newLive = live.filter(m => !m.id || !histIds.has(m.id))
    return [...newLive, ...acarsHistory].slice(0, 50)
  }, [acarsMessages, acarsHistory, selectedRegistration])

  // ── Build merged flight list (replay + live store) ─────────────────────────
  // Sightings of notable aircraft recorded by the poller (last 72 h): lets a flight that has
  // already left the live feed keep its role badge and be found with the role filters.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/events?hours=72`, { headers: authHeaders() })
        if (!res.ok) return
        const data = await res.json() as { event_type: string; entity_id: string | null; details?: { role?: string; alert?: string } }[]
        if (cancelled || !Array.isArray(data)) return
        const next: Record<string, RoleInfo> = {}
        for (const ev of data) {
          if ((ev.event_type !== 'special_aircraft' && ev.event_type !== 'aircraft_alert') || !ev.entity_id) continue
          const cur = next[ev.entity_id] ?? {}
          if (ev.details?.role) cur.role = ev.details.role
          if (ev.details?.alert) cur.alert = ev.details.alert
          next[ev.entity_id] = cur
        }
        setRoleHistory(next)
      } catch { /* keep last known */ }
    }
    load()
    const t = setInterval(load, 2 * 60 * 1000)
    return () => { cancelled = true; clearInterval(t) }
  }, [])

  const allFlights = useMemo((): FlightEntry[] => {
    const map = new Map<string, FlightEntry>()
    const cutoffMs = Date.now() - timeWindow * 60_000

    // Seed from replay data (historical observation window)
    for (const [id, flight] of Object.entries(replayFlights)) {
      const times = flight.points
        .map(p => Date.parse(p.ts))
        .filter(t => !isNaN(t))
        .sort((a, b) => a - b)
      map.set(id, {
        entityId:    id,
        displayName: flight.display_name,
        firstSeen:   times.length ? new Date(times[0]).toISOString()                  : '',
        lastSeen:    times.length ? new Date(times[times.length - 1]).toISOString()   : '',
        liveEntity:  entities[id] ?? null,
      })
    }

    // Merge live aircraft not yet flushed to observations DB
    for (const entity of Object.values(entities)) {
      if (entity.entity_type !== 'aircraft') continue
      if (map.has(entity.entity_id)) {
        // Update the liveEntity reference in case it arrived via WebSocket
        const existing = map.get(entity.entity_id)!
        map.set(entity.entity_id, { ...existing, liveEntity: entity })
        continue
      }
      const lastSeenMs = entity.last_seen ? Date.parse(entity.last_seen) : Date.now()
      if (lastSeenMs >= cutoffMs) {
        map.set(entity.entity_id, {
          entityId:    entity.entity_id,
          displayName: entity.display_name || entity.entity_id.split(':').pop()?.toUpperCase() || entity.entity_id,
          firstSeen:   entity.last_seen ?? '',
          lastSeen:    entity.last_seen ?? '',
          liveEntity:  entity,
        })
      }
    }

    // Role: what the live identity says now, else what the poller recorded earlier.
    for (const [id, f] of map) {
      const live = f.liveEntity?.identity
      const role  = (live?.['role']  as string | undefined) ?? roleHistory[id]?.role
      const alert = (live?.['alert'] as string | undefined) ?? roleHistory[id]?.alert
      if (role || alert) map.set(id, { ...f, role, alert })
    }

    return [...map.values()].sort((a, b) => {
      // Live aircraft first, then sorted by lastSeen descending
      const aLive = a.liveEntity != null ? 1 : 0
      const bLive = b.liveEntity != null ? 1 : 0
      if (aLive !== bLive) return bLive - aLive
      return Date.parse(b.lastSeen || '0') - Date.parse(a.lastSeen || '0')
    })
  }, [replayFlights, entities, timeWindow, roleHistory])

  // ── Throttled display list ─────────────────────────────────────────────────
  const allFlightsRef = useRef<FlightEntry[]>([])
  allFlightsRef.current = allFlights

  const [updateHz, setUpdateHz] = useState(5000)
  const [displayFlights, setDisplayFlights] = useState<FlightEntry[]>([])

  // Interval-based snapshot (non-live modes) — fires immediately then on cadence
  useEffect(() => {
    setDisplayFlights([...allFlightsRef.current])
    if (updateHz === 0) return
    const id = setInterval(() => { setDisplayFlights([...allFlightsRef.current]) }, updateHz)
    return () => clearInterval(id)
  }, [updateHz])

  // Live mode, initial hydration, or time-window change: sync immediately so
  // the list never sits empty for 5 s waiting for the throttle interval.
  useEffect(() => {
    if (updateHz === 0 || (displayFlights.length === 0 && allFlights.length > 0)) {
      setDisplayFlights([...allFlights])
    }
  }, [allFlights, updateHz, displayFlights.length])

  useEffect(() => {
    setDisplayFlights([...allFlightsRef.current])
  }, [timeWindow, replayFlights])

  // Accumulate recent live positions per aircraft for real-time circling / orbiting detection (Plane-Fence).
  const liveTrackRef = useRef<Map<string, { lat: number; lon: number }[]>>(new Map())
  const orbitingIds = useMemo(() => {
    const buf = liveTrackRef.current
    const active = new Set<string>()
    for (const f of allFlights) {
      const e = f.liveEntity
      if (!e || e.lat == null || e.lon == null) continue
      const pts = buf.get(f.entityId) ?? []
      const last = pts[pts.length - 1]
      if (!last || getDistanceMeters(last.lon, last.lat, e.lon, e.lat) >= 120) {
        const next = [...pts.slice(-39), { lat: e.lat, lon: e.lon }]
        buf.set(f.entityId, next)
        if (detectOrbit(next).orbiting) active.add(f.entityId)
      } else if (detectOrbit(pts).orbiting) {
        active.add(f.entityId)
      }
    }
    return active
  }, [allFlights])

  // Monitored geofences for Plane-Fence zone awareness
  const [fences, setFences] = useState<FenceZone[]>([])
  useEffect(() => {
    let cancelled = false
    fetch(`${API_BASE}/geofences`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => { if (!cancelled && Array.isArray(rows)) setFences(rows) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  const flightZones = useMemo(() => {
    const map = new Map<string, string>()
    if (fences.length === 0) return map
    for (const f of allFlights) {
      const e = f.liveEntity
      if (!e || e.lat == null || e.lon == null) continue
      const match = fences.find((z) => pointInFence(e.lon!, e.lat!, z))
      if (match) map.set(f.entityId, match.name)
    }
    return map
  }, [allFlights, fences])

  // How many of each notable kind are in the current list (drives the role + Plane-Fence chips).
  const roleCounts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const f of displayFlights) {
      if (f.role) c[f.role] = (c[f.role] ?? 0) + 1
      if (f.alert) c.alert = (c.alert ?? 0) + 1
      const d = entityDistKm(f.liveEntity)
      if (d != null && d <= CLOSE_RANGE_KM) c.close = (c.close ?? 0) + 1
      if (orbitingIds.has(f.entityId)) c.orbiting = (c.orbiting ?? 0) + 1
      if (flightZones.has(f.entityId)) c.zone = (c.zone ?? 0) + 1
    }
    return c
  }, [displayFlights, orbitingIds, flightZones])

  const filteredFlights = useMemo(() => {
    const byRole = roleFilter === 'all' ? displayFlights
      : roleFilter === 'alert' ? displayFlights.filter(f => f.alert)
      : roleFilter === 'close' ? displayFlights.filter(f => { const d = entityDistKm(f.liveEntity); return d != null && d <= CLOSE_RANGE_KM })
      : roleFilter === 'orbiting' ? displayFlights.filter(f => orbitingIds.has(f.entityId))
      : roleFilter === 'zone' ? displayFlights.filter(f => flightZones.has(f.entityId))
      : displayFlights.filter(f => f.role === roleFilter)
    if (!search) return byRole
    const q = search.toLowerCase()
    return byRole.filter(f => {
      const callsign = ((f.liveEntity?.identity?.['callsign'] as string) || f.displayName || '').toLowerCase()
      const reg      = ((f.liveEntity?.identity?.['registration'] as string) || '').toLowerCase()
      const type     = ((f.liveEntity?.identity?.['icao_type'] as string) || '').toLowerCase()
      const operator = ((f.liveEntity?.identity?.['operator'] as string) || '').toLowerCase()
      const icao24   = f.entityId.split(':').pop()?.toLowerCase() || ''
      return callsign.includes(q) || reg.includes(q) || type.includes(q) || operator.includes(q) || icao24.includes(q)
    })
  }, [displayFlights, search, roleFilter, orbitingIds, flightZones])

  // Auto-select the top flight on desktop when nothing is selected so the map & details open populated.
  const autoSelectedRef = useRef(false)
  useEffect(() => {
    if (isMobile || selectedEntityId || autoSelectedRef.current || filteredFlights.length === 0) return
    const best =
      filteredFlights.find((f) => f.alert || orbitingIds.has(f.entityId)) ??
      filteredFlights.find((f) => f.role && f.liveEntity) ??
      filteredFlights.find((f) => f.liveEntity) ??
      filteredFlights[0]
    if (best) {
      autoSelectedRef.current = true
      setSelectedEntityId(best.entityId)
    }
  }, [isMobile, selectedEntityId, filteredFlights, orbitingIds])

  const mobileTotalPages = Math.max(1, Math.ceil(filteredFlights.length / MOBILE_PAGE_SIZE))

  const mobilePageFlights = useMemo(() => {
    const start = (mobilePage - 1) * MOBILE_PAGE_SIZE
    return filteredFlights.slice(start, start + MOBILE_PAGE_SIZE)
  }, [mobilePage, filteredFlights])

  useEffect(() => {
    if (mobilePage > mobileTotalPages) {
      setMobilePage(mobileTotalPages)
    }
  }, [mobilePage, mobileTotalPages])

  // Summary stats across all aircraft in window
  const summaryStats = useMemo(() => {
    const live = allFlights.map(f => f.liveEntity).filter((e): e is Entity => e != null)
    const alts = live.map(e => e.altitude).filter((a): a is number => a != null)
    const spds = live.map(e => e.speed).filter((s): s is number => s != null)
    return {
      total:     allFlights.length,
      liveCount: live.length,
      avgAlt:    alts.length ? Math.round(alts.reduce((a, b) => a + b, 0) / alts.length) : null,
      maxAlt:    alts.length ? Math.max(...alts)                                           : null,
      avgSpd:    spds.length ? Math.round(spds.reduce((a, b) => a + b, 0) / spds.length)  : null,
      withRoute: live.filter(e => e.identity?.['origin'] || e.identity?.['destination']).length,
    }
  }, [allFlights])

  const selectedFlightStats = useMemo(() => computeStats(trailPoints), [trailPoints])
  const selectedOrbit = useMemo(() => detectOrbit(trailPoints), [trailPoints])

  const twLabel = TIME_WINDOWS.find(w => w.minutes === timeWindow)?.label ?? ''

  const mobileScrollRef = useRef<HTMLDivElement>(null)
  const handleSelectFlight = useCallback((entityId: string) => {
    const next = selectedEntityId === entityId ? null : entityId
    setSelectedEntityId(next)
    // On phones the map + details appear above the list; bring them into view.
    if (next && isMobile) {
      mobileScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
      document.getElementById('page-scroll')?.scrollTo({ top: 0, behavior: 'smooth' })
    }
  }, [selectedEntityId, isMobile])

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="relative w-full h-full z-10 flex flex-col overflow-hidden bg-onyx-black/20 backdrop-blur-md">

      <PageHeader
        icon="flight"
        iconClass="text-cyan-adsb"
        title="Flight Log"
        status={<>
          {loadingReplay && (
            <span className="font-mono text-[11px] text-on-surface-variant/60 animate-pulse uppercase whitespace-nowrap">Fetching…</span>
          )}
          <StatusDot label="ADS-B" tone="accent" />
        </>}
        controls={<>
          <span className="font-mono text-[10px] text-on-surface-variant uppercase tracking-widest">Window</span>
          {TIME_WINDOWS.map(w => (
            <Chip key={w.label} active={timeWindow === w.minutes} onClick={() => setTimeWindow(w.minutes)}
              activeClass="bg-cyan-adsb text-onyx-black border-cyan-adsb font-bold">
              {w.label}
            </Chip>
          ))}
          <span className="w-px h-4 bg-white/10" aria-hidden="true" />
          <span className="font-mono text-[10px] text-on-surface-variant uppercase tracking-widest">Refresh</span>
          {UPDATE_INTERVALS.map(u => (
            <Chip key={u.label} active={updateHz === u.ms} onClick={() => setUpdateHz(u.ms)}>
              {u.label}
            </Chip>
          ))}
        </>}
      />

      {/* ── Airspace / Plane-Fence & Notable filter strip ── */}
      {displayFlights.length > 0 && (
        <div className="px-4 py-2 border-b border-white/5 bg-onyx-deep/40">
          <ChipRow>
            <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">Airspace</span>
            <Chip active={roleFilter === 'all'} onClick={() => setRoleFilter('all')}>
              All <span className="opacity-70">{displayFlights.length}</span>
            </Chip>
            <Chip
              active={roleFilter === 'close'}
              onClick={() => setRoleFilter(roleFilter === 'close' ? 'all' : 'close')}
              activeClass="border-cyan-adsb text-cyan-adsb bg-cyan-adsb/10 font-bold"
            >
              Close ≤{CLOSE_RANGE_KM}km <span className="opacity-70">{roleCounts.close ?? 0}</span>
            </Chip>
            <Chip
              active={roleFilter === 'orbiting'}
              onClick={() => setRoleFilter(roleFilter === 'orbiting' ? 'all' : 'orbiting')}
              activeClass="border-amber-p25 text-amber-p25 bg-amber-p25/10 font-bold"
            >
              Orbiting <span className="opacity-70">{roleCounts.orbiting ?? 0}</span>
            </Chip>
            {fences.length > 0 && (
              <Chip
                active={roleFilter === 'zone'}
                onClick={() => setRoleFilter(roleFilter === 'zone' ? 'all' : 'zone')}
                activeClass="border-lime-rf text-lime-rf bg-lime-rf/10 font-bold"
              >
                In Zone <span className="opacity-70">{roleCounts.zone ?? 0}</span>
              </Chip>
            )}
            {roleCounts.alert > 0 && (
              <Chip active={roleFilter === 'alert'} onClick={() => setRoleFilter(roleFilter === 'alert' ? 'all' : 'alert')}
                activeClass="border-red-emergency text-red-emergency bg-red-emergency/10 font-bold">
                Alert squawk <span className="opacity-70">{roleCounts.alert}</span>
              </Chip>
            )}
            {ROLE_ORDER.filter(r => roleCounts[r] > 0).map(r => (
              <Chip key={r} active={roleFilter === r} onClick={() => setRoleFilter(roleFilter === r ? 'all' : r)}
                activeClass={`${ROLE_META[r].border} ${ROLE_META[r].text} bg-white/5 font-bold`}>
                {ROLE_META[r].label} <span className="opacity-70">{roleCounts[r]}</span>
              </Chip>
            ))}
          </ChipRow>
        </div>
      )}

      {/* ── Body: Split pane layout ── */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden bg-onyx-black/5">
        {isMobile ? (
          <div ref={mobileScrollRef} className="flex flex-col gap-6 p-4 pb-6 overflow-y-auto">
            {/* 1. Live Position Map — only once a flight is selected; with
                nothing selected the page opens on the summary and the list. */}
            <section className={`border border-white/10 p-4 bg-white/5 flex-col gap-2 bg-onyx-black/35 backdrop-blur-xs shrink-0 order-1 ${selectedEntityId ? 'flex' : 'hidden'}`}>
              <div className="flex items-center justify-between gap-2 shrink-0">
                <h3 className="section-heading mb-0! flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="ms text-[14px] text-cyan-adsb shrink-0">map</span>
                  <span className="truncate">
                    {selectedEntityId && (detailEntity || replayFlights[selectedEntityId])
                      ? (getIdent(detailEntity, 'callsign') !== '--'
                          ? getIdent(detailEntity, 'callsign')
                          : (replayFlights[selectedEntityId]?.display_name
                            || selectedEntityId.split(':').pop()?.toUpperCase()
                            || 'Selected Aircraft'))
                      : 'Live Position'}
                  </span>
                  {(selectedOrbit.orbiting || (selectedEntityId && orbitingIds.has(selectedEntityId))) && (
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 border border-amber-p25 bg-amber-p25/15 text-amber-p25">
                      ORBITING{selectedOrbit.orbiting ? ` · ${selectedOrbit.turns}×` : ''}
                    </span>
                  )}
                  {selectedEntityId && flightZones.has(selectedEntityId) && (
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 border border-lime-rf/60 bg-lime-rf/10 text-lime-rf">
                      ZONE · {flightZones.get(selectedEntityId)}
                    </span>
                  )}
                </h3>
                <div className="flex items-center gap-1.5 shrink-0">
                  {detailEntity?.lat != null && detailEntity?.lon != null && (
                    <button
                      type="button"
                      onClick={() => {
                        selectMapEntity(detailEntity.entity_id)
                        setActiveTab('safety')
                        requestAnimationFrame(() => flyMapTo(detailEntity.lon!, detailEntity.lat!, 12))
                      }}
                      className="px-2 py-1 border border-white/15 hover:border-cyan-adsb font-mono text-[10px] uppercase tracking-widest text-on-surface-variant hover:text-cyan-adsb transition-colors"
                    >
                      Map →
                    </button>
                  )}
                  {selectedEntityId && (
                    <button
                      type="button"
                      onClick={() => setSelectedEntityId(null)}
                      className="w-8 h-8 flex items-center justify-center text-on-surface-variant hover:text-white transition-colors"
                      aria-label="Deselect aircraft"
                    >
                      <span className="ms text-[18px]">close</span>
                    </button>
                  )}
                </div>
              </div>
              <div className="h-64 sm:h-80 w-full overflow-hidden">
                <MapErrorBoundary>
                  <FlightMiniMap trailPoints={trailPoints} entity={detailEntity} />
                </MapErrorBoundary>
              </div>
            </section>

            {/* 2. Traffic Summary */}
            <section className={`p-4 border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs shrink-0 ${selectedEntityId ? 'order-4' : 'order-1'}`}>
              <h3 className="section-heading mb-3 flex items-center gap-2">
                <span className="ms text-[14px] text-cyan-adsb">analytics</span>
                Traffic Summary
                <span className="ml-auto font-mono text-[11px] text-on-surface-variant">{twLabel} window</span>
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <StatCard label="Total Observed"  value={String(summaryStats.total)}     unit="aircraft" colorClass="text-cyan-adsb"  />
                <StatCard label="Currently Live"  value={String(summaryStats.liveCount)} unit="airborne" colorClass="text-green-ais"  />
                <StatCard label="Avg Altitude"
                  value={summaryStats.avgAlt != null ? summaryStats.avgAlt.toLocaleString() : '--'}
                  unit="ft MSL" colorClass="text-amber-gold"
                />
                <StatCard label="Peak Altitude"
                  value={summaryStats.maxAlt != null ? summaryStats.maxAlt.toLocaleString() : '--'}
                  unit="ft MSL" colorClass="text-amber-gold"
                />
              </div>
            </section>

            {/* 3. Aircraft Log / Air Feed */}
            <div className="flex flex-col bg-onyx-black/35 backdrop-blur-xs border border-white/10 overflow-hidden shrink-0 order-3">
              {/* Search bar */}
              <div className="px-3 py-2 border-b border-white/10 shrink-0 flex items-center gap-2 bg-white/5">
                <span className="ms text-[14px] text-on-surface-variant">search</span>
                <input
                  type="text"
                  placeholder="Search ID, type, etc…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  className="flex-1 bg-transparent text-[12px] text-on-surface placeholder-on-surface-variant/50 focus:outline-hidden"
                />
                {search && (
                  <button type="button" onClick={() => setSearch('')} className="text-on-surface-variant hover:text-white transition-colors">
                    <span className="ms text-[14px]">close</span>
                  </button>
                )}
              </div>

              {/* Column headers */}
              <div className="px-3 py-1.5 bg-white/5 border-b border-white/5 flex items-center justify-between shrink-0">
                <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">Aircraft</span>
                <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">
                  {acarsTails.size > 0 && (
                    <span className="text-cyan-adsb/60 mr-2" title={`${acarsTails.size} aircraft with ACARS data`}>
                      ACARS:{acarsTails.size}
                    </span>
                  )}
                  Phase · Alt · Spd
                </span>
              </div>

              {/* List body: Scrollable list of aircraft */}
              <div className="flex-1 min-h-0 h-96 overflow-y-auto divide-y divide-white/5">
                {loadingReplay && displayFlights.length === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-3 text-on-surface-variant/30 py-16">
                    <span className="ms text-4xl animate-pulse">radar</span>
                    <span className="text-[11px] uppercase tracking-[0.2em] font-mono">Fetching data…</span>
                  </div>
                ) : mobilePageFlights.length > 0 ? (
                  mobilePageFlights.map(f => {
                    const reg = (f.liveEntity?.identity?.['registration'] as string | undefined)?.toUpperCase()
                    const hasAcars = !!reg && acarsTails.has(reg)
                    return (
                      <AircraftRow
                        key={f.entityId}
                        entityId={f.entityId}
                        displayName={f.displayName}
                        liveEntity={f.liveEntity}
                        isSelected={selectedEntityId === f.entityId}
                        lastSeen={f.lastSeen}
                        hasAcars={hasAcars}
                        role={f.role}
                        alert={f.alert}
                        isOrbiting={orbitingIds.has(f.entityId)}
                        zoneLabel={flightZones.get(f.entityId)}
                        onClick={() => handleSelectFlight(f.entityId)}
                      />
                    )
                  })
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 text-on-surface-variant/30 py-16">
                    <span className="ms text-4xl">flight_takeoff</span>
                    <span className="text-[11px] uppercase tracking-[0.2em] font-mono text-center px-4">
                      {search ? 'No matches' : 'No activity'}
                    </span>
                  </div>
                )}
              </div>

              {/* Pagination Controls */}
              {filteredFlights.length > MOBILE_PAGE_SIZE && (
                <div className="px-3 py-2 border-t border-white/5 bg-white/5 flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">
                    Showing {(mobilePage - 1) * MOBILE_PAGE_SIZE + 1}-{Math.min(mobilePage * MOBILE_PAGE_SIZE, filteredFlights.length)} of {filteredFlights.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setMobilePage(p => Math.max(1, p - 1))}
                      disabled={mobilePage === 1}
                      className="px-2.5 py-1 font-mono text-[11px] uppercase tracking-widest border border-white/15 text-on-surface disabled:opacity-30 disabled:cursor-not-allowed hover:border-cyan-adsb transition-colors"
                    >
                      Prev
                    </button>
                    <span className="font-mono text-[11px] text-on-surface-variant px-1.5">
                      {mobilePage}/{mobileTotalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMobilePage(p => Math.min(mobileTotalPages, p + 1))}
                      disabled={mobilePage === mobileTotalPages}
                      className="px-2.5 py-1 font-mono text-[11px] uppercase tracking-widest border border-white/15 text-on-surface disabled:opacity-30 disabled:cursor-not-allowed hover:border-cyan-adsb transition-colors"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}

              {/* Footer */}
              <div className="px-3 py-2 border-t border-white/5 bg-white/5 flex items-center justify-between shrink-0">
                <span className="font-mono text-[11px] text-on-surface-variant uppercase">
                  {filteredFlights.length} found
                </span>
                {updateHz > 0 && (
                  <span className="font-mono text-[11px] text-amber-gold/60 uppercase">
                    {UPDATE_INTERVALS.find(u => u.ms === updateHz)?.label}
                  </span>
                )}
              </div>
            </div>

            {/* 4. Selected Aircraft Details */}
            <div className="shrink-0 order-2">
              {selectedEntityId && (detailEntity || replayFlights[selectedEntityId]) ? (
                <section className="p-4 stack-y-4 pb-8 border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs">
                  <h3 className="section-heading flex items-center gap-2">
                    <span className="ms text-[14px] text-cyan-adsb">manage_search</span>
                    Selected Aircraft
                  </h3>

                  <div className="grid grid-cols-1 gap-4">
                    {/* Identity card */}
                    <div className="p-3 border border-cyan-adsb/30 bg-cyan-adsb/5 stack-y-1.5">
                      <div className="flex items-start justify-between border-b border-cyan-adsb/10 pb-2 mb-2">
                        <div>
                          <div className="font-mono text-[11px] text-cyan-adsb/70 uppercase tracking-widest mb-0.5">Callsign</div>
                          <div className="font-black text-lg text-on-surface uppercase leading-none tracking-tight">
                            {getIdent(detailEntity, 'callsign') !== '--'
                              ? getIdent(detailEntity, 'callsign')
                              : (replayFlights[selectedEntityId]?.display_name
                                || selectedEntityId.split(':').pop()?.toUpperCase()
                                || '------')}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-0.5">ICAO 24</div>
                          <div className="font-mono text-[12px] text-on-surface">{selectedEntityId.split(':').pop()?.toUpperCase()}</div>
                        </div>
                      </div>
                      <InfoRow label="Registration"  value={getIdent(detailEntity, 'registration')} />
                      <InfoRow label="Aircraft Type" value={getIdent(detailEntity, 'type')} />
                      <InfoRow label="ICAO Type"     value={getIdent(detailEntity, 'icao_type')} />
                      <InfoRow label="Operator"      value={getIdent(detailEntity, 'operator')} />
                      <InfoRow label="Country"       value={getIdent(detailEntity, 'operator_country')} />
                    </div>

                    {/* Route */}
                    {detailEntity && !!(detailEntity.identity?.['origin'] || detailEntity.identity?.['destination']) && (
                      <div className="p-3 border border-white/10 bg-white/5 ">
                        <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-3">Route</div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-center flex-1 min-w-0">
                            <div className="font-black text-base text-on-surface">{getIdent(detailEntity, 'origin')}</div>
                            <div className="font-mono text-[11px] text-on-surface-variant truncate">
                              {nestedStr(detailEntity, 'origin_info', 'city') || 'Origin'}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <div className="w-5 h-px bg-white/20" />
                            <span className="ms text-[13px] text-cyan-adsb" style={{ fontVariationSettings: "'FILL' 1" }}>flight</span>
                            <div className="w-5 h-px bg-white/20" />
                          </div>
                          <div className="text-center flex-1 min-w-0">
                            <div className="font-black text-base text-on-surface">{getIdent(detailEntity, 'destination')}</div>
                            <div className="font-mono text-[11px] text-on-surface-variant truncate">
                              {nestedStr(detailEntity, 'dest_info', 'city') || 'Destination'}
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Live position */}
                    {detailEntity && (
                      <div className="p-3 border border-white/10 bg-white/5 ">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">Live Position</div>
                          {entities[selectedEntityId] && (
                            <span className="w-1.5 h-1.5 rounded-full bg-green-ais animate-pulse" />
                          )}
                        </div>
                        <div className="grid grid-cols-3 gap-x-4 gap-y-3">
                          <LiveStat label="Altitude"  value={fmtAlt(detailEntity.altitude)} />
                          <LiveStat label="Speed"     value={fmtSpd(detailEntity.speed)} />
                          <LiveStat label="Heading"   value={detailEntity.heading != null ? `${Math.round(detailEntity.heading)}°` : '--'} />
                          <LiveStat label="Vert Rate"
                            value={detailEntity.vertical_rate != null
                              ? `${detailEntity.vertical_rate > 0 ? '+' : ''}${Math.round(detailEntity.vertical_rate)} fpm`
                              : '--'}
                          />
                          <LiveStat label="Distance"  value={detailEntity.distance_km != null ? `${detailEntity.distance_km.toFixed(1)} km` : '--'} />
                          <LiveStat label="Phase"     value={(getIdent(detailEntity, 'phase')).toUpperCase()} />
                        </div>
                      </div>
                    )}

                    {/* Flight statistics */}
                    <div className="p-3 border border-white/10 bg-white/5 ">
                      <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-2 flex items-center gap-2">
                        Flight Statistics
                        <span className="text-amber-gold/60 text-[11px]">({twLabel})</span>
                        {loadingTrail && <span className="ml-auto animate-pulse text-[11px] text-on-surface-variant/50">loading…</span>}
                      </div>
                      {selectedFlightStats ? (
                        <>
                          <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                            <LiveStat label="Max Altitude"  value={fmtAlt(selectedFlightStats.maxAltFt)}    />
                            <LiveStat label="Min Altitude"  value={fmtAlt(selectedFlightStats.minAltFt)}    />
                            <LiveStat label="Max Speed"     value={fmtSpd(selectedFlightStats.maxSpeedKts)} />
                            <LiveStat label="Avg Speed"     value={fmtSpd(selectedFlightStats.avgSpeedKts)} />
                            <LiveStat label="Duration"      value={`${selectedFlightStats.durationMin} min`} />
                            <LiveStat label="Track Points"  value={String(selectedFlightStats.pointCount)}  />
                          </div>
                          <div className="mt-3 pt-2 border-t border-white/5 grid grid-cols-2 gap-3">
                            <div>
                              <div className="font-mono text-[11px] text-on-surface-variant/60 uppercase">First Seen</div>
                              <div className="font-mono text-[11px] text-on-surface mt-0.5">{fmtDateTime(selectedFlightStats.firstSeen)}</div>
                            </div>
                            <div>
                              <div className="font-mono text-[11px] text-on-surface-variant/60 uppercase">Last Seen</div>
                              <div className="font-mono text-[11px] text-on-surface mt-0.5">{fmtDateTime(selectedFlightStats.lastSeen)}</div>
                            </div>
                          </div>
                        </>
                      ) : (
                        <div className="py-3 text-center text-[11px] font-mono text-on-surface-variant/30 uppercase">
                          {loadingTrail ? 'Fetching trail…' : 'No observations in window'}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ACARS messages */}
                  <div className="p-3 border border-white/10 bg-white/5 ">
                    <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-2 flex items-center gap-2">
                      <span className="ms text-[13px] text-cyan-adsb/70">message</span>
                      ACARS Messages
                      {selectedRegistration && (
                        <span className="text-on-surface-variant/40 normal-case tracking-normal">({selectedRegistration})</span>
                      )}
                      {loadingAcars && (
                        <span className="ml-auto animate-pulse text-[11px] text-on-surface-variant/40">loading…</span>
                      )}
                      {mergedAcars.length > 0 && !loadingAcars && (
                        <span className="ml-auto font-mono text-[11px] text-on-surface-variant/40">{mergedAcars.length}</span>
                      )}
                    </div>
                    {mergedAcars.length > 0 ? (
                      <div className="border border-white/5 overflow-hidden">
                        {mergedAcars.map((m, i) => (
                          <AcarsMessageRow key={m.id ?? `${m.ts}-${i}`} msg={m} />
                        ))}
                      </div>
                    ) : (
                      <div className="py-3 text-center text-[11px] font-mono text-on-surface-variant/30 uppercase">
                        {!selectedRegistration
                          ? 'No registration known'
                          : loadingAcars
                            ? 'Fetching…'
                            : 'No ACARS messages'}
                      </div>
                    )}
                  </div>
                </section>
              ) : selectedEntityId ? (
                <div className="flex flex-col items-center justify-center gap-2 text-on-surface-variant/30 p-8 h-full border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs min-h-[300px]">
                  <span className="ms text-3xl animate-pulse">radar</span>
                  <span className="text-[11px] uppercase tracking-widest font-mono text-center">Loading aircraft data…</span>
                </div>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-col flex-1 min-h-0 w-full overflow-hidden">
            {/* ── Compact Horizontal Traffic Summary Strip (un-crushes the aircraft list below) ── */}
            <div className="grid grid-cols-5 gap-2 px-4 lg:px-6 pt-3 pb-2 shrink-0">
              <StatCard label={`Observed (${twLabel})`} value={String(summaryStats.total)}     unit="aircraft" colorClass="text-cyan-adsb"  />
              <StatCard label="Currently Live"          value={String(summaryStats.liveCount)} unit="airborne" colorClass="text-green-ais"  />
              <StatCard label={`Close ≤${CLOSE_RANGE_KM}km`} value={String(roleCounts.close ?? 0)} unit="nearby" colorClass="text-cyan-adsb" />
              <StatCard label="Avg Altitude"
                value={summaryStats.avgAlt != null ? summaryStats.avgAlt.toLocaleString() : '--'}
                unit="ft MSL" colorClass="text-amber-gold"
              />
              <StatCard label="Peak Altitude"
                value={summaryStats.maxAlt != null ? summaryStats.maxAlt.toLocaleString() : '--'}
                unit="ft MSL" colorClass="text-amber-gold"
              />
            </div>

            <div className="flex flex-1 min-h-0 gap-6 px-4 lg:px-6 pb-4 pt-1 overflow-hidden">
            {/* ── Left Column: Full-Height Aircraft Log ── */}
            <div className="w-[380px] shrink-0 flex flex-col border border-white/10 bg-onyx-black/35 backdrop-blur-xs h-full overflow-hidden">
              {/* ── Aircraft Log ── */}
              <div className="flex-1 min-h-0 flex flex-col">
                {/* Search bar */}
                <div className="px-3 py-2 border-b border-white/10 shrink-0 flex items-center gap-2 bg-white/5">
                  <span className="ms text-[14px] text-on-surface-variant">search</span>
                  <input
                    type="text"
                    placeholder="Search ID, type, etc…"
                    value={search}
                    onChange={e => setSearch(e.target.value)}
                    className="flex-1 bg-transparent text-[12px] text-on-surface placeholder-on-surface-variant/50 focus:outline-hidden"
                  />
                  {search && (
                    <button type="button" onClick={() => setSearch('')} className="text-on-surface-variant hover:text-white transition-colors">
                      <span className="ms text-[14px]">close</span>
                    </button>
                  )}
                </div>

                {/* Column headers */}
                <div className="px-3 py-1.5 bg-white/5 border-b border-white/5 flex items-center justify-between shrink-0">
                  <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">Aircraft</span>
                  <span className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">
                    {acarsTails.size > 0 && (
                      <span className="text-cyan-adsb/60 mr-2" title={`${acarsTails.size} aircraft with ACARS data`}>
                        ACARS:{acarsTails.size}
                      </span>
                    )}
                    Phase · Alt · Spd
                  </span>
                </div>

                {/* List body: Scrollable list of aircraft */}
                <div className="flex-1 min-h-0 h-64 lg:h-auto overflow-y-auto divide-y divide-white/5">
                  {loadingReplay && displayFlights.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-3 text-on-surface-variant/30 py-16">
                      <span className="ms text-4xl animate-pulse">radar</span>
                      <span className="text-[11px] uppercase tracking-[0.2em] font-mono">Fetching data…</span>
                    </div>
                  ) : filteredFlights.length > 0 ? (
                    filteredFlights.map(f => {
                      const reg = (f.liveEntity?.identity?.['registration'] as string | undefined)?.toUpperCase()
                      const hasAcars = !!reg && acarsTails.has(reg)
                      return (
                        <AircraftRow
                          key={f.entityId}
                          entityId={f.entityId}
                          displayName={f.displayName}
                          liveEntity={f.liveEntity}
                          isSelected={selectedEntityId === f.entityId}
                          lastSeen={f.lastSeen}
                          hasAcars={hasAcars}
                          role={f.role}
                          alert={f.alert}
                          isOrbiting={orbitingIds.has(f.entityId)}
                          zoneLabel={flightZones.get(f.entityId)}
                          onClick={() => handleSelectFlight(f.entityId)}
                        />
                      )
                    })
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-3 text-on-surface-variant/30 py-16">
                      <span className="ms text-4xl">flight_takeoff</span>
                      <span className="text-[11px] uppercase tracking-[0.2em] font-mono text-center px-4">
                        {search ? 'No matches' : 'No activity'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="px-3 py-2 border-t border-white/5 bg-white/5 flex items-center justify-between shrink-0">
                  <span className="font-mono text-[11px] text-on-surface-variant uppercase">
                    {filteredFlights.length} found
                  </span>
                  {updateHz > 0 && (
                    <span className="font-mono text-[11px] text-amber-gold/60 uppercase">
                      {UPDATE_INTERVALS.find(u => u.ms === updateHz)?.label}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* ── Right Column: Live Map & Details ── */}
            <div className="flex-1 min-w-0 flex flex-col h-full overflow-y-auto gap-4 pr-1 custom-scrollbar">
              {/* ── Live Position Map ── */}
              <section className="border border-white/10 p-4 bg-white/4 backdrop-blur-md flex flex-col gap-2 shrink-0">
                <div className="flex items-center justify-between shrink-0">
                  <h3 className="section-heading flex items-center gap-2">
                    <span className="ms text-[14px] text-cyan-adsb">map</span>
                    {selectedEntityId && (detailEntity || replayFlights[selectedEntityId])
                      ? (getIdent(detailEntity, 'callsign') !== '--'
                          ? getIdent(detailEntity, 'callsign')
                          : (replayFlights[selectedEntityId]?.display_name
                            || selectedEntityId.split(':').pop()?.toUpperCase()
                            || 'Selected Aircraft'))
                      : 'Live Position'}
                    {(selectedOrbit.orbiting || (selectedEntityId && orbitingIds.has(selectedEntityId))) && (
                      <span className="font-mono text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 border border-amber-p25 bg-amber-p25/15 text-amber-p25">
                        ORBITING{selectedOrbit.orbiting ? ` · ${selectedOrbit.turns}×` : ''}
                      </span>
                    )}
                    {selectedEntityId && flightZones.has(selectedEntityId) && (
                      <span className="font-mono text-[10px] font-bold uppercase tracking-widest px-1.5 py-0.5 border border-lime-rf/60 bg-lime-rf/10 text-lime-rf">
                        ZONE · {flightZones.get(selectedEntityId)}
                      </span>
                    )}
                  </h3>
                  <div className="flex items-center gap-2">
                    {detailEntity?.lat != null && detailEntity?.lon != null && (
                      <button
                        type="button"
                        onClick={() => {
                          selectMapEntity(detailEntity.entity_id)
                          setActiveTab('safety')
                          requestAnimationFrame(() => flyMapTo(detailEntity.lon!, detailEntity.lat!, 12))
                        }}
                        className="px-2 py-0.5 border border-white/15 hover:border-cyan-adsb font-mono text-[10px] uppercase tracking-widest text-on-surface-variant hover:text-cyan-adsb transition-colors"
                      >
                        Track on Map →
                      </button>
                    )}
                    {selectedEntityId && (
                      <button
                        type="button"
                        onClick={() => setSelectedEntityId(null)}
                        className="text-on-surface-variant hover:text-white transition-colors"
                        aria-label="Deselect aircraft"
                      >
                        <span className="ms text-[14px]">close</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="h-60 sm:h-72 lg:h-[290px] w-full overflow-hidden">
                  <MapErrorBoundary>
                    <FlightMiniMap trailPoints={trailPoints} entity={detailEntity} />
                  </MapErrorBoundary>
                </div>
              </section>

              {/* ── Selected Aircraft Details ── */}
              <div className="flex-1">
                {selectedEntityId && (detailEntity || replayFlights[selectedEntityId]) ? (
                  <section className="p-4 stack-y-4 pb-8 border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs">
                    <h3 className="section-heading flex items-center gap-2">
                      <span className="ms text-[14px] text-cyan-adsb">manage_search</span>
                      Selected Aircraft
                    </h3>

                    {/* Grid layout for wide displays, stacks on smaller screens */}
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                      {/* Left Column: Identity & Route */}
                      <div className="stack-y-4">
                        {/* Identity card */}
                        <div className="p-3 border border-cyan-adsb/30 bg-cyan-adsb/5 stack-y-1.5">
                          <div className="flex items-start justify-between border-b border-cyan-adsb/10 pb-2 mb-2">
                            <div>
                              <div className="font-mono text-[11px] text-cyan-adsb/70 uppercase tracking-widest mb-0.5">Callsign</div>
                              <div className="font-black text-lg text-on-surface uppercase leading-none tracking-tight">
                                {getIdent(detailEntity, 'callsign') !== '--'
                                  ? getIdent(detailEntity, 'callsign')
                                  : (replayFlights[selectedEntityId]?.display_name
                                    || selectedEntityId.split(':').pop()?.toUpperCase()
                                    || '------')}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-0.5">ICAO 24</div>
                              <div className="font-mono text-[12px] text-on-surface">{selectedEntityId.split(':').pop()?.toUpperCase()}</div>
                            </div>
                          </div>
                          <InfoRow label="Registration"  value={getIdent(detailEntity, 'registration')} />
                          <InfoRow label="Aircraft Type" value={getIdent(detailEntity, 'type')} />
                          <InfoRow label="ICAO Type"     value={getIdent(detailEntity, 'icao_type')} />
                          <InfoRow label="Operator"      value={getIdent(detailEntity, 'operator')} />
                          <InfoRow label="Country"       value={getIdent(detailEntity, 'operator_country')} />
                        </div>

                        {/* Route */}
                        {detailEntity && !!(detailEntity.identity?.['origin'] || detailEntity.identity?.['destination']) && (
                          <div className="p-3 border border-white/10 bg-white/5 ">
                            <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-3">Route</div>
                            <div className="flex items-center justify-between gap-2">
                              <div className="text-center flex-1 min-w-0">
                                <div className="font-black text-base text-on-surface">{getIdent(detailEntity, 'origin')}</div>
                                <div className="font-mono text-[11px] text-on-surface-variant truncate">
                                  {nestedStr(detailEntity, 'origin_info', 'city') || 'Origin'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <div className="w-5 h-px bg-white/20" />
                                <span className="ms text-[13px] text-cyan-adsb" style={{ fontVariationSettings: "'FILL' 1" }}>flight</span>
                                <div className="w-5 h-px bg-white/20" />
                              </div>
                              <div className="text-center flex-1 min-w-0">
                                <div className="font-black text-base text-on-surface">{getIdent(detailEntity, 'destination')}</div>
                                <div className="font-mono text-[11px] text-on-surface-variant truncate">
                                  {nestedStr(detailEntity, 'dest_info', 'city') || 'Destination'}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Right Column: Live Position & Stats */}
                      <div className="stack-y-4">
                        {/* Live position */}
                        {detailEntity && (
                          <div className="p-3 border border-white/10 bg-white/5 ">
                            <div className="flex items-center gap-2 mb-2">
                              <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">Live Position</div>
                              {entities[selectedEntityId] && (
                                <span className="w-1.5 h-1.5 rounded-full bg-green-ais animate-pulse" />
                              )}
                            </div>
                            <div className="grid grid-cols-3 gap-x-4 gap-y-3">
                              <LiveStat label="Altitude"  value={fmtAlt(detailEntity.altitude)} />
                              <LiveStat label="Speed"     value={fmtSpd(detailEntity.speed)} />
                              <LiveStat label="Heading"   value={detailEntity.heading != null ? `${Math.round(detailEntity.heading)}°` : '--'} />
                              <LiveStat label="Vert Rate"
                                value={detailEntity.vertical_rate != null
                                  ? `${detailEntity.vertical_rate > 0 ? '+' : ''}${Math.round(detailEntity.vertical_rate)} fpm`
                                  : '--'}
                              />
                              <LiveStat label="Distance"  value={detailEntity.distance_km != null ? `${detailEntity.distance_km.toFixed(1)} km` : '--'} />
                              <LiveStat label="Phase"     value={(getIdent(detailEntity, 'phase')).toUpperCase()} />
                            </div>
                          </div>
                        )}

                        {/* Flight statistics */}
                        <div className="p-3 border border-white/10 bg-white/5 ">
                          <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-2 flex items-center gap-2">
                            Flight Statistics
                            <span className="text-amber-gold/60 text-[11px]">({twLabel})</span>
                            {loadingTrail && <span className="ml-auto animate-pulse text-[11px] text-on-surface-variant/50">loading…</span>}
                          </div>
                          {selectedFlightStats ? (
                            <>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                                <LiveStat label="Max Altitude"  value={fmtAlt(selectedFlightStats.maxAltFt)}    />
                                <LiveStat label="Min Altitude"  value={fmtAlt(selectedFlightStats.minAltFt)}    />
                                <LiveStat label="Max Speed"     value={fmtSpd(selectedFlightStats.maxSpeedKts)} />
                                <LiveStat label="Avg Speed"     value={fmtSpd(selectedFlightStats.avgSpeedKts)} />
                                <LiveStat label="Duration"      value={`${selectedFlightStats.durationMin} min`} />
                                <LiveStat label="Track Points"  value={String(selectedFlightStats.pointCount)}  />
                              </div>
                              <div className="mt-3 pt-2 border-t border-white/5 grid grid-cols-2 gap-3">
                                <div>
                                  <div className="font-mono text-[11px] text-on-surface-variant/60 uppercase">First Seen</div>
                                  <div className="font-mono text-[11px] text-on-surface mt-0.5">{fmtDateTime(selectedFlightStats.firstSeen)}</div>
                                </div>
                                <div>
                                  <div className="font-mono text-[11px] text-on-surface-variant/60 uppercase">Last Seen</div>
                                  <div className="font-mono text-[11px] text-on-surface mt-0.5">{fmtDateTime(selectedFlightStats.lastSeen)}</div>
                                </div>
                              </div>
                            </>
                          ) : (
                            <div className="py-3 text-center text-[11px] font-mono text-on-surface-variant/30 uppercase">
                              {loadingTrail ? 'Fetching trail…' : 'No observations in window'}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* ACARS messages (full-width below grid) */}
                    <div className="p-3 border border-white/10 bg-white/5 ">
                      <div className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest mb-2 flex items-center gap-2">
                        <span className="ms text-[13px] text-cyan-adsb/70">message</span>
                        ACARS Messages
                        {selectedRegistration && (
                          <span className="text-on-surface-variant/40 normal-case tracking-normal">({selectedRegistration})</span>
                        )}
                        {loadingAcars && (
                          <span className="ml-auto animate-pulse text-[11px] text-on-surface-variant/40">loading…</span>
                        )}
                        {mergedAcars.length > 0 && !loadingAcars && (
                          <span className="ml-auto font-mono text-[11px] text-on-surface-variant/40">{mergedAcars.length}</span>
                        )}
                      </div>
                      {mergedAcars.length > 0 ? (
                        <div className="border border-white/5 overflow-hidden">
                          {mergedAcars.map((m, i) => (
                            <AcarsMessageRow key={m.id ?? `${m.ts}-${i}`} msg={m} />
                          ))}
                        </div>
                      ) : (
                        <div className="py-3 text-center text-[11px] font-mono text-on-surface-variant/30 uppercase">
                          {!selectedRegistration
                            ? 'No registration known'
                            : loadingAcars
                              ? 'Fetching…'
                              : 'No ACARS messages'}
                        </div>
                      )}
                    </div>
                  </section>
                ) : selectedEntityId ? (
                  <div className="flex flex-col items-center justify-center gap-2 text-on-surface-variant/30 p-8 h-full border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs min-h-[300px]">
                    <span className="ms text-3xl animate-pulse">radar</span>
                    <span className="text-[11px] uppercase tracking-widest font-mono text-center">Loading aircraft data…</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 text-on-surface-variant/30 p-8 h-full border border-white/10 bg-white/5 bg-onyx-black/35 backdrop-blur-xs min-h-[300px]">
                    <span className="ms text-5xl">flight</span>
                    <span className="text-[11px] uppercase tracking-[0.2em] font-mono text-center leading-relaxed">
                      Select an aircraft<br />to view flight details
                    </span>
                  </div>
                )}
              </div>
            </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

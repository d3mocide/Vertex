import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useCivicPick } from '../../store'
import type { RadioIncident, RadioIncidentBaseline, RadioIncidentCategory, TrafficCamera } from '../../storeTypes'
import { MAP_STYLE, DEFAULT_CENTER } from '../../config'
import { ensureKnownStyleImages, KNOWN_STYLE_IMAGE_FALLBACKS } from '../Map'
import { MapErrorBoundary } from '../MapErrorBoundary'
import { flyMapTo } from '../mapViewport'
import { ChipRow, Chip, EmptyState } from '../common/Page'
import { DISPATCH_GLYPH } from '../../layers/buildDispatchLayer'
import { atlasIconImage } from '../../layers/atlasIcons'
import { nearestCamera } from '../../incidentUtils'
import { getDistanceMeters } from '../../layers/geoUtils'

// ─── Classification metadata ─────────────────────────────────────────────────

type Group = 'life' | 'fire' | 'hazard' | 'traffic' | 'medical' | 'other'

export const CATEGORY: Record<RadioIncidentCategory, { label: string; icon: string; group: Group }> = {
  water_rescue:        { label: 'Water / bridge rescue', icon: 'pool',                  group: 'life' },
  rescue:              { label: 'Rescue',                icon: 'support',               group: 'life' },
  violence:            { label: 'Shooting / stabbing',   icon: 'gpp_bad',               group: 'life' },
  train_or_ped_struck: { label: 'Person struck',         icon: 'directions_walk',       group: 'life' },
  structure_fire:      { label: 'Structure fire',        icon: 'local_fire_department', group: 'fire' },
  outside_fire:        { label: 'Outside / brush fire',  icon: 'local_fire_department', group: 'fire' },
  vehicle_fire:        { label: 'Vehicle fire',          icon: 'local_fire_department', group: 'fire' },
  fire:                { label: 'Fire',                  icon: 'local_fire_department', group: 'fire' },
  fire_alarm:          { label: 'Fire alarm',            icon: 'notifications_active',  group: 'fire' },
  gas_leak:            { label: 'Gas leak',              icon: 'gas_meter',             group: 'hazard' },
  carbon_monoxide:     { label: 'Carbon monoxide',       icon: 'air',                   group: 'hazard' },
  hazmat:              { label: 'Hazmat / spill',        icon: 'science',               group: 'hazard' },
  crash:               { label: 'Traffic crash',         icon: 'car_crash',             group: 'traffic' },
  assault:             { label: 'Assault',               icon: 'personal_injury',       group: 'medical' },
  critical_medical:    { label: 'Critical medical',      icon: 'cardiology',            group: 'life' },
  medical:             { label: 'Medical',               icon: 'emergency',             group: 'medical' },
  other:               { label: 'Other',                 icon: 'radio',                 group: 'other' },
}

const FILTERS: { id: Group | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'life', label: 'Life safety' },
  { id: 'fire', label: 'Fire' },
  { id: 'hazard', label: 'Hazards' },
  { id: 'traffic', label: 'Traffic' },
  { id: 'medical', label: 'Medical' },
]

// Radio incidents with no traffic for this long are shown as likely resolved
// (dispatch rarely broadcasts an explicit clear) — matches the AI briefing.
const STALE_MS = 60 * 60 * 1000   // follow-up traffic is normally heard within the hour; silence after that reads as stale
const PAGE_SIZE = 10

type SortKey = 'priority' | 'newest' | 'nearest' | 'units'
const SORTS: Record<SortKey, { label: string; compare: (now: number) => (a: RadioIncident, b: RadioIncident) => number }> = {
  priority: { label: 'Priority', compare: (now) => (a, b) =>
    Number(isActive(b, now)) - Number(isActive(a, now)) || b.severity - a.severity
    || Date.parse(b.last_seen) - Date.parse(a.last_seen) },
  newest:   { label: 'Newest', compare: () => (a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen) },
  nearest:  { label: 'Nearest', compare: () => (a, b) =>
    (a.dist_km ?? Infinity) - (b.dist_km ?? Infinity) || Date.parse(b.last_seen) - Date.parse(a.last_seen) },
  units:    { label: 'Most units', compare: () => (a, b) =>
    b.units.length - a.units.length || b.severity - a.severity },
}

// Map pin colours — brand signal colours: red emergency = life safety, P25
// amber = serious (P25 radio is this data's signal), grey = routine. Pins are
// the atlas dispatch icons (atlasIcons.ts), tinted per tone.
const PIN = { critical: '#C62828', serious: '#FF8F00', routine: '#8C8C8C' }
const TONE = (sev: number) => (sev >= 5 ? 'critical' : sev >= 3 ? 'serious' : 'routine')

const hhmm = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

export function isActive(i: RadioIncident, now: number): boolean {
  return i.status !== 'cleared' && now - Date.parse(i.last_seen) <= STALE_MS
}

function statusText(i: RadioIncident, now: number): string {
  if (i.status === 'cleared') return 'Cleared'
  if (i.status === 'contained') return 'Contained'
  const quietH = Math.floor((now - Date.parse(i.last_seen)) / 3_600_000)
  if (quietH >= 1) return `No update ${quietH}h`
  return i.status === 'on_scene' ? 'On scene' : 'Active'
}

function severityBar(sev: number): string {
  if (sev >= 5) return 'bg-red-emergency'
  if (sev >= 4) return 'bg-amber-p25'
  return 'bg-outline-variant'
}

/** Extractor landmarks ("bridge (landmark)") -> readable text. */
function displayLocation(loc: string | null): string | null {
  if (!loc) return null
  const m = loc.match(/^(.*) \(landmark\)$/)
  if (!m) return loc
  const name = m[1].charAt(0).toUpperCase() + m[1].slice(1)
  return `${name} — exact location not stated`
}

/** "Tualatin (area)" -> "Tualatin"; zone labels come from poller geo_tags. */
const zoneName = (tag: string) => tag.replace(/ \([a-z]+\)$/, '')

// ─── Map ─────────────────────────────────────────────────────────────────────

function IncidentMap({ incidents, selectedId, onSelect }: {
  incidents: RadioIncident[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const [ready, setReady] = useState(false)
  const fitted = useRef(false)
  const onSelectRef = useRef(onSelect)
  onSelectRef.current = onSelect
  const selectedIdRef = useRef(selectedId)
  selectedIdRef.current = selectedId

  useEffect(() => {
    if (!containerRef.current) return
    const m = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: DEFAULT_CENTER,
      zoom: 9,
      attributionControl: false,
    })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    // Same basemap sprite fallbacks as the main map, to avoid missing-image noise.
    m.on('styledata', () => { if (m.isStyleLoaded()) void ensureKnownStyleImages(m) })
    m.on('styleimagemissing', (e) => {
      if (m.hasImage(e.id)) return
      const make = KNOWN_STYLE_IMAGE_FALLBACKS[e.id]
      m.addImage(e.id, make ? make() : { width: 1, height: 1, data: new Uint8Array(4) })
    })
    m.on('load', () => {
      m.getCanvas().style.filter = 'brightness(0.75) contrast(1.05)'
      m.addSource('ri', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
      m.addLayer({
        id: 'ri-selected', type: 'circle', source: 'ri',
        filter: ['==', ['get', 'selected'], true],
        paint: { 'circle-radius': 18, 'circle-color': 'transparent', 'circle-stroke-color': '#F2F2F2', 'circle-stroke-width': 2 },
      })
      m.addLayer({
        id: 'ri-dot', type: 'symbol', source: 'ri',
        layout: {
          'icon-image': ['concat', ['get', 'glyph'], '-', ['get', 'tone']],
          'icon-size': ['case', ['>=', ['get', 'severity'], 5], 1.1, ['>=', ['get', 'severity'], 3], 0.95, 0.8],
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['get', 'severity'],
        },
        paint: { 'icon-opacity': ['case', ['get', 'active'], 1, 0.5] },
      })
      // Tap a pin to select it, tap it again — or empty map — to let go.
      m.on('click', (e) => {
        const id = m.queryRenderedFeatures(e.point, { layers: ['ri-dot'] })[0]?.properties?.id
        onSelectRef.current(typeof id === 'string' && id !== selectedIdRef.current ? id : null)
      })
      m.on('mouseenter', 'ri-dot', () => { m.getCanvas().style.cursor = 'pointer' })
      m.on('mouseleave', 'ri-dot', () => { m.getCanvas().style.cursor = '' })
      // Every glyph in every tone, tinted from the shared icon atlas.
      void Promise.all([...new Set(Object.values(DISPATCH_GLYPH))].flatMap((glyph) =>
        (Object.keys(PIN) as (keyof typeof PIN)[]).map(async (tone) => {
          const img = await atlasIconImage(glyph, PIN[tone]).catch(() => null)
          if (img && !m.hasImage(`${glyph}-${tone}`)) m.addImage(`${glyph}-${tone}`, img, { pixelRatio: 2 })
        }),
      )).then(() => {
        mapRef.current = m
        setReady(true)
      })
    })
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(containerRef.current)
    return () => {
      ro.disconnect()
      mapRef.current = null
      setReady(false)
      m.remove()
    }
  }, [])

  const located = useMemo(() => incidents.filter((i) => i.lat != null && i.lon != null), [incidents])

  useEffect(() => {
    const m = mapRef.current
    if (!m || !ready) return
    const now = Date.now()
    ;(m.getSource('ri') as maplibregl.GeoJSONSource).setData({
      type: 'FeatureCollection',
      features: located.map((i) => ({
        type: 'Feature',
        properties: {
          id: i.id, severity: i.severity, active: isActive(i, now), selected: i.id === selectedId,
          glyph: DISPATCH_GLYPH[i.category] ?? 'dispatch_other', tone: TONE(i.severity),
        },
        geometry: { type: 'Point', coordinates: [i.lon as number, i.lat as number] },
      })),
    })
    if (!fitted.current && located.length > 1) {
      const lons = located.map((i) => i.lon as number)
      const lats = located.map((i) => i.lat as number)
      m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
        { padding: 40, maxZoom: 12, animate: false })
      fitted.current = true
    }
  }, [ready, located, selectedId])

  useEffect(() => {
    const m = mapRef.current
    const sel = located.find((i) => i.id === selectedId)
    if (m && ready && sel) m.flyTo({ center: [sel.lon as number, sel.lat as number], zoom: Math.max(m.getZoom(), 12), duration: 700 })
  }, [ready, selectedId, located])

  return (
    <div className="relative border border-white/10 bg-onyx-deep h-[260px] lg:h-[calc(100vh-13.5rem)] lg:min-h-[480px]">
      <div ref={containerRef} className="w-full h-full" aria-label="Incident map" role="region" />
      <div className="absolute top-2 left-2 bg-onyx-black/80 border border-white/10 px-2 py-1 flex gap-3 text-[11px] uppercase tracking-widest text-on-surface-variant pointer-events-none">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-emergency" />Life safety</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-amber-p25" />Serious</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-on-surface-variant" />Other</span>
      </div>
      <div className="absolute bottom-2 left-2 font-mono text-[11px] text-on-surface-variant bg-onyx-black/80 px-2 py-0.5 pointer-events-none">
        {located.length} of {incidents.length} on map
      </div>
    </div>
  )
}

// ─── Card ────────────────────────────────────────────────────────────────────

function IncidentCard({ incident: i, now, selected, onSelect, expanded = false, cam, onOpenCamera, onViewOnMap }: {
  incident: RadioIncident
  now: number
  selected: boolean
  onSelect: () => void
  expanded?: boolean
  cam?: TrafficCamera | null
  onOpenCamera?: (id: string) => void
  onViewOnMap?: () => void
}) {
  const meta = CATEGORY[i.category] ?? CATEGORY.other
  const active = isActive(i, now)
  const camDistKm = cam && i.lat != null && i.lon != null && cam.lat != null && cam.lon != null
    ? (getDistanceMeters(i.lon, i.lat, cam.lon, cam.lat) / 1000).toFixed(1)
    : null
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [selected])

  return (
    <li ref={ref} className={`relative flex border bg-surface-container transition-colors ${selected ? 'border-amber-gold' : 'border-white/5 hover:border-white/15'} ${active ? '' : 'opacity-70'}`}>
      <span className={`w-1 shrink-0 ${severityBar(i.severity)}`} aria-hidden="true" />
      <div className="flex-1 min-w-0 p-3 stack-y-2">
        <div className="flex items-start gap-3">
        <button onClick={onSelect} className="flex-1 min-w-0 text-left focus:outline-hidden" aria-pressed={selected}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className={`ms text-[18px] shrink-0 ${i.severity >= 5 ? 'text-red-emergency' : i.severity >= 4 ? 'text-amber-gold' : 'text-on-surface-variant'}`} aria-hidden="true">
                {meta.icon}
              </span>
              <span className="label-caps text-on-surface! truncate">{i.nature ?? meta.label}</span>
            </div>
            <span className="font-mono text-[11px] text-on-surface-variant shrink-0">
              {hhmm(i.first_seen)}{i.last_seen !== i.first_seen && hhmm(i.last_seen) !== hhmm(i.first_seen) ? `–${hhmm(i.last_seen)}` : ''}
            </span>
          </div>
          <div className="mt-1 text-[13px] font-bold text-on-surface truncate">
            {displayLocation(i.location) ?? <span className="italic font-normal text-on-surface-variant">Location not stated</span>}
            {i.city && <span className="font-normal text-on-surface-variant"> · {i.city}</span>}
          </div>
          {i.cross_streets && (
            <div className="text-[11px] text-on-surface-variant truncate">Cross streets {i.cross_streets}</div>
          )}
          {i.location_heard && (
            <div className="text-[11px] text-on-surface-variant italic truncate">heard as “{i.location_heard}”</div>
          )}
        </button>
        {cam && onOpenCamera && (
          <button
            type="button"
            onClick={() => onOpenCamera(cam.id)}
            className="shrink-0 w-24 relative border border-white/15 hover:border-amber-gold transition-colors bg-onyx-black focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
            title={`Correlated traffic camera: ${cam.name}${camDistKm ? ` (${camDistKm} km away)` : ''}`}
            aria-label={`Open nearby camera ${cam.name}`}
          >
            {cam.url ? (
              <img src={cam.url} alt="" className="w-24 h-14 object-cover" loading="lazy" />
            ) : (
              <div className="w-24 h-14 flex items-center justify-center text-on-surface-variant">
                <span className="ms text-[18px]">videocam</span>
              </div>
            )}
            <span className="absolute top-0.5 right-0.5 px-1 bg-black/80 font-mono text-[9px] text-amber-gold uppercase">
              {camDistKm ? `${camDistKm}km` : 'CAM'}
            </span>
            <span className="absolute bottom-0 inset-x-0 px-1 py-0.5 bg-black/80 font-mono text-[9px] text-on-surface truncate">
              {cam.name}
            </span>
          </button>
        )}
        </div>

        {(i.markers?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {i.markers!.map((m) => (
              <span key={m} className={`text-[11px] font-bold uppercase tracking-wider border px-1.5 py-0.5 ${
                m === 'Entrapment' || m === 'CPR in progress' ? 'border-red-emergency/60 text-red-emergency bg-red-emergency/10'
                  : m === 'Nothing showing' ? 'border-green-ais/50 text-green-ais' : 'border-amber-gold/50 text-amber-gold'}`}>{m}</span>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className={`border px-1.5 py-0.5 uppercase tracking-widest ${active ? 'border-amber-gold/50 text-amber-gold' : 'border-white/10 text-on-surface-variant'}`}>
            {active && <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-gold mr-1 align-middle animate-pulse-slow" aria-hidden="true" />}
            {statusText(i, now)}
          </span>
          <span className="font-mono text-on-surface-variant">{i.call_count} call{i.call_count === 1 ? '' : 's'}</span>
          {i.acuity && <span className="font-mono uppercase text-on-surface-variant">· {i.acuity}</span>}
          {i.unit_summary ? (
            <span className="text-amber-p25" title={i.units.join(', ')}>· {i.unit_summary}</span>
          ) : (
            i.units.slice(0, 5).map((u) => (
              <span key={u} className="font-mono border border-amber-p25/40 text-amber-p25 px-1 py-0.5">{u}</span>
            ))
          )}
          {i.geofences.map((g) => (
            <span key={g} className="border border-outline-variant text-on-surface-variant px-1 py-0.5">{zoneName(g)}</span>
          ))}
          {i.approx && (
            <span className="text-on-surface-variant italic" title="The address is not in the map data; the pin is where its cross streets meet">approx. pin</span>
          )}
          {(i.ai?.length ?? 0) > 0 && (
            <span className="text-on-surface-variant italic" title="The transcript was garbled; an AI model filled this in. Check it against the transmissions.">{i.ai!.join(' and ')} read by AI</span>
          )}
          {i.lat == null && i.location && (
            <span className="text-on-surface-variant italic" title="Address could not be located">not mapped</span>
          )}
          {i.lat != null && i.lon != null && onViewOnMap && (
            <button
              type="button"
              onClick={onViewOnMap}
              className="ml-auto inline-flex items-center gap-1 border border-white/10 hover:border-amber-gold/60 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-widest text-on-surface-variant hover:text-amber-gold transition-colors"
              title="Jump to this incident on the live tactical map"
            >
              <span className="ms text-[12px]" aria-hidden="true">my_location</span>
              Map
            </button>
          )}
        </div>

        {i.writeup && (
          <div className="border-l border-outline-variant pl-2">
            <div className="label-caps">AI summary</div>
            <p className="mt-0.5 text-[12px] text-on-surface leading-relaxed">{i.writeup.text}</p>
            {i.call_count > i.writeup.call_count && (
              <p className="mt-0.5 text-[11px] italic text-on-surface-variant">
                <span className="font-mono not-italic">{i.call_count - i.writeup.call_count}</span> newer transmission{i.call_count - i.writeup.call_count === 1 ? '' : 's'} since this was written.
              </p>
            )}
          </div>
        )}

        <details className="group" open={expanded}>
          <summary className="cursor-pointer text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface list-none flex items-center gap-1">
            <span className="ms text-[14px] group-open:rotate-90 transition-transform" aria-hidden="true">chevron_right</span>
            {i.timeline && i.timeline.length > 1 ? `Timeline · ${i.call_count} transmissions` : 'Radio transcript'}
          </summary>
          {i.timeline && i.timeline.length > 0 ? (
            <ol className="mt-2 border-l border-amber-p25/40 ml-1 stack-y-2">
              {i.timeline.map((c, n) => (
                <li key={`${c.ts}-${n}`} className="pl-3 relative">
                  <span className="absolute -left-[3px] top-1.5 w-1.5 h-1.5 rounded-full bg-amber-p25" aria-hidden="true" />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                    <span className="font-mono text-on-surface">{hhmm(c.ts)}</span>
                    <span className="label-caps">{c.tag || 'radio'}</span>
                    {c.status && <span className="border border-white/10 px-1 uppercase tracking-widest text-on-surface-variant">{c.status.replace('_', ' ')}</span>}
                    {c.units.map((u) => <span key={u} className="font-mono text-amber-p25">{u}</span>)}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-on-surface-variant leading-relaxed">{c.text}</p>
                </li>
              ))}
              {i.call_count > i.timeline.length && (
                <li className="pl-3 text-[11px] italic text-on-surface-variant">{i.call_count - i.timeline.length} transmissions between the first and latest are not shown.</li>
              )}
            </ol>
          ) : (
            <p className="mt-1 font-mono text-[11px] text-on-surface-variant leading-relaxed border-l border-amber-p25/40 pl-2">{i.quote}</p>
          )}
          <p className="mt-1 text-[11px] text-on-surface-variant italic">Automatic transcription — names and numbers may be garbled.</p>
        </details>
      </div>
    </li>
  )
}

// ─── Activity vs usual ───────────────────────────────────────────────────────

/** The last 24 h by category against what is usual for the same hours, so a busy day stands out from an ordinary one. */
function ActivityVsUsual({ baseline }: { baseline: RadioIncidentBaseline | null | undefined }) {
  if (!baseline) return null
  const rows = Object.entries(baseline.categories)
    .filter(([k, v]) => k !== 'total' && (v.count > 0 || (v.usual ?? 0) >= 1))
    .sort((a, b) => Number(b[1].flag) - Number(a[1].flag) || b[1].count - a[1].count)
  if (rows.length === 0) return null
  const total = baseline.categories.total
  return (
    <div className="border border-white/10 bg-surface-container px-3 py-2" aria-label="Dispatch activity compared with usual">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="label-caps">Last 24h vs usual · serious incidents</span>
        {baseline.building ? (
          <span className="font-mono text-[11px] text-on-surface-variant">building baseline · {baseline.baseline_days} of 5 days</span>
        ) : total ? (
          <span className={`font-mono text-[11px] ${total.flag ? 'text-amber-gold' : 'text-on-surface-variant'}`}>
            {total.count} total · usual {total.usual}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {rows.map(([cat, v]) => (
          <span key={cat}
                className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[11px] ${v.flag ? 'border-amber-gold/60 text-amber-gold bg-amber-gold/10' : 'border-white/10 text-on-surface-variant'}`}
                title={v.usual == null ? 'No baseline yet' : `${v.count} in the last 24 h; usual ${v.usual} for the same hours`}>
            {v.flag && <span className="ms text-[13px]" aria-hidden="true">trending_up</span>}
            <span className="uppercase tracking-wider">{(CATEGORY[cat as RadioIncidentCategory] ?? CATEGORY.other).label}</span>
            <span className="font-mono text-on-surface">{v.count}</span>
            {v.usual != null && <span className="font-mono">/ {v.usual}</span>}
          </span>
        ))}
      </div>
    </div>
  )
}

// ─── Section ─────────────────────────────────────────────────────────────────

export function RadioIncidents() {
  const { radioIncidents, focusIncidentId, setFocusIncidentId, cameras, setSelectedCamId, setActiveTab, setDispatchVisible } = useCivicPick('radioIncidents', 'focusIncidentId', 'setFocusIncidentId', 'cameras', 'setSelectedCamId', 'setActiveTab', 'setDispatchVisible')
  const [filter, setFilter] = useState<Group | 'all'>('all')
  const [activeOnly, setActiveOnly] = useState(false)
  const [showRoutine, setShowRoutine] = useState(false)
  const [zone, setZone] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [sort, setSort] = useState<SortKey>('priority')
  const [page, setPage] = useState(0)
  const [now, setNow] = useState(() => Date.now())
  const sectionRef = useRef<HTMLElement>(null)

  const viewOnMap = (inc: RadioIncident) => {
    if (inc.lat == null || inc.lon == null) return
    setDispatchVisible(true)
    setActiveTab('safety')
    requestAnimationFrame(() => flyMapTo(inc.lon!, inc.lat!, 14))
  }

  // Opened from the advisory bar or camera correlation: show that incident without disturbing routine toggle unless needed.
  useEffect(() => {
    if (!focusIncidentId) return
    const target = (radioIncidents?.incidents ?? []).find((inc) => inc.id === focusIncidentId)
    setFilter('all')
    setActiveOnly(false)
    setZone('')
    if (target && target.severity < 3) setShowRoutine(true)
    setSelectedId(focusIncidentId)
    setFocusIncidentId(null)
    // The section sits below the briefing: bring it into view once rendered.
    requestAnimationFrame(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }, [focusIncidentId, setFocusIncidentId, radioIncidents])

  // Re-evaluate "active"/"no update" labels every minute.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const all = radioIncidents?.incidents ?? []
  const zones = useMemo(
    () => [...new Set(all.flatMap((i) => i.geofences.filter((g) => g.endsWith('(area)')).map(zoneName)))].sort(),
    [all],
  )

  const base = useMemo(() => all.filter((i) =>
    (showRoutine || i.severity >= 3)
    && (!activeOnly || isActive(i, now))
    && (!zone || i.geofences.some((g) => zoneName(g) === zone)),
  ), [all, showRoutine, activeOnly, zone, now])

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: base.length }
    for (const i of base) {
      const g = (CATEGORY[i.category] ?? CATEGORY.other).group
      c[g] = (c[g] ?? 0) + 1
    }
    return c
  }, [base])

  const shown = useMemo(() => base
    .filter((i) => filter === 'all' || (CATEGORY[i.category] ?? CATEGORY.other).group === filter)
    .sort(SORTS[sort].compare(now)),
  [base, filter, sort, now])

  // Paged list; the map shows every match. Filters/sort start from page 1.
  // The selected incident (pin tap, or opened from the advisory bar) is lifted
  // out of the pages and shown expanded above them, so it never needs a page turn.
  const pages = Math.max(1, Math.ceil(shown.length / PAGE_SIZE))
  useEffect(() => { setPage(0) }, [filter, sort, activeOnly, showRoutine, zone])
  const current = Math.min(page, pages - 1)
  const selected = shown.find((i) => i.id === selectedId)
  const pageItems = shown.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE).filter((i) => i.id !== selectedId)

  return (
    <section ref={sectionRef} className="stack-y-3 scroll-mt-4" aria-labelledby="radio-incidents-heading">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id="radio-incidents-heading" className="section-heading mb-1! flex items-center gap-2">
            <span className="ms text-[16px]" aria-hidden="true">cell_tower</span>
            Dispatch Incidents
          </h3>
          <p className="text-[12px] text-on-surface-variant">
            From P25 dispatch audio · last <span className="font-mono">{radioIncidents?.window_hours ?? 24}h</span>
            {radioIncidents?.ts && <> · updated <span className="font-mono">{hhmm(radioIncidents.ts)}</span></>}
          </p>
        </div>
        <label className="shrink-0 flex items-center gap-1.5">
          <span className="sr-only">Sort incidents</span>
          <span className="ms text-[16px] text-on-surface-variant" aria-hidden="true">sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
                  className="tactical-select h-8 font-mono uppercase tracking-widest text-[11px]">
            {(Object.keys(SORTS) as SortKey[]).map((k) => <option key={k} value={k}>{SORTS[k].label}</option>)}
          </select>
        </label>
      </div>

      <ChipRow>
        {FILTERS.map((f) => (
          <Chip key={f.id} active={filter === f.id} onClick={() => setFilter(f.id)}
            activeClass="border-amber-gold text-amber-gold bg-amber-gold/10 font-bold">
            {f.label} <span className="opacity-70">{counts[f.id] ?? 0}</span>
          </Chip>
        ))}
        <span className="w-px h-5 bg-white/10" aria-hidden="true" />
        <Chip active={activeOnly} onClick={() => setActiveOnly((v) => !v)}
          activeClass="border-amber-gold text-amber-gold bg-amber-gold/10">
          Active now
        </Chip>
        <Chip active={showRoutine} onClick={() => setShowRoutine((v) => !v)}
          activeClass="border-amber-gold text-amber-gold bg-amber-gold/10">
          Include routine
        </Chip>
        {zones.length > 0 && (
          <select
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            aria-label="Filter by zone"
            className="h-8 bg-onyx-deep border border-white/10 text-on-surface font-mono text-[11px] uppercase tracking-widest px-2 focus:outline-hidden focus:border-amber-gold/60"
          >
            <option value="">All zones</option>
            {zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        )}
      </ChipRow>

      <ActivityVsUsual baseline={radioIncidents?.baseline} />

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4 items-start">
        {/* Phones: map first, list below. Desktop: list left, sticky map right. */}
        <div className="lg:order-2 lg:sticky lg:top-4">
          <MapErrorBoundary>
            <IncidentMap incidents={shown} selectedId={selectedId} onSelect={setSelectedId} />
          </MapErrorBoundary>
        </div>
        <div className="lg:order-1 min-w-0">
          {radioIncidents == null ? (
            <EmptyState icon="hourglass_empty">Waiting for dispatch data…</EmptyState>
          ) : shown.length === 0 ? (
            <EmptyState icon="filter_alt_off">No incidents match these filters.</EmptyState>
          ) : (
            <>
              {selected && (
                <div className="mb-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="label-caps text-amber-gold!">Selected</span>
                    <button type="button" onClick={() => setSelectedId(null)}
                            className="flex items-center gap-1 text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-on-surface focus:outline-hidden">
                      <span className="ms text-[14px]" aria-hidden="true">close</span>Clear
                    </button>
                  </div>
                  <ul>
                    <IncidentCard
                      incident={selected}
                      now={now}
                      selected
                      expanded
                      cam={nearestCamera(cameras, selected.lat ?? undefined, selected.lon ?? undefined, 2.5)}
                      onOpenCamera={setSelectedCamId}
                      onViewOnMap={() => viewOnMap(selected)}
                      onSelect={() => setSelectedId(null)}
                    />
                  </ul>
                </div>
              )}
              <ul className="stack-y-2">
                {pageItems.map((i) => (
                  <IncidentCard
                    key={i.id}
                    incident={i}
                    now={now}
                    selected={i.id === selectedId}
                    cam={nearestCamera(cameras, i.lat ?? undefined, i.lon ?? undefined, 2.5)}
                    onOpenCamera={setSelectedCamId}
                    onViewOnMap={() => viewOnMap(i)}
                    onSelect={() => setSelectedId(i.id === selectedId ? null : i.id)}
                  />
                ))}
              </ul>
              {pages > 1 && (
                <nav className="flex items-center justify-between gap-2 mt-3" aria-label="Incident pages">
                  <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0}
                          className="h-9 px-3 border border-white/10 font-mono text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-amber-gold hover:border-amber-gold/50 disabled:opacity-30 disabled:hover:text-on-surface-variant disabled:hover:border-white/10">
                    ‹ Prev
                  </button>
                  <span className="font-mono text-[11px] text-on-surface-variant">
                    {current * PAGE_SIZE + 1}–{Math.min(shown.length, (current + 1) * PAGE_SIZE)} of {shown.length}
                  </span>
                  <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pages - 1}
                          className="h-9 px-3 border border-white/10 font-mono text-[11px] uppercase tracking-widest text-on-surface-variant hover:text-amber-gold hover:border-amber-gold/50 disabled:opacity-30 disabled:hover:text-on-surface-variant disabled:hover:border-white/10">
                    Next ›
                  </button>
                </nav>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  )
}

import { RegionalFeedStatus } from '../common/RegionalFeedStatus'
import { useEffect, useState } from 'react'
import { useCivicStore, SystemEvent } from '../../store'
import { API_BASE, regionInfo } from '../../config'
import { authHeaders, clearToken } from '../../auth'
import { firePanelEntityFromEntity, type FirePanelEntity, type FireRelevance } from './environment/FireStatusCard'
import { FireSmokeCard } from './environment/FireSmokeCard'
import { GeohazardsCard } from './environment/GeohazardsCard'
import { OutlookCard } from './environment/OutlookCard'
import { WeatherAlertCard } from './environment/WeatherAlertCard'
import { RadarControls } from './environment/RadarMiniMap'
import { NearbyConditionsCard } from './environment/NearbyConditionsCard'
import { NwrRadioCard } from './environment/NwrRadioCard'
import { NwrBroadcastCard } from './environment/NwrBroadcastCard'
import { FeedAge } from '../common/FeedAge'
import { PageHeader, StatTiles, type Stat } from '../common/Page'
import { MasonryGrid, MasonryItem } from '../common/MasonryGrid'
import { dedupeWeatherAlerts } from '../../weatherAlerts'

export function EnvironmentPanel() {
  const weather = useCivicStore((s) => s.weather)
  const liveSystemEvents = useCivicStore((s) => s.systemEvents)
  const entities = useCivicStore((s) => s.entities)
  const [recentEvents, setRecentEvents] = useState<SystemEvent[]>([])
  const [radarOpen, setRadarOpen] = useState(false)
  const [alertsExpanded, setAlertsExpanded] = useState(false)
  const [isMobile, setIsMobile] = useState(false)

  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 1024)
    checkMobile()
    window.addEventListener('resize', checkMobile)
    return () => window.removeEventListener('resize', checkMobile)
  }, [])

  const fireEntities = Object.values(entities)
    .map(firePanelEntityFromEntity)
    .filter((fire): fire is FirePanelEntity => fire !== null)
    .sort((a, b) => {
      const rank = (value: FireRelevance) => value === 'local' ? 0 : 1
      const distanceA = a.distanceKm ?? Number.POSITIVE_INFINITY
      const distanceB = b.distanceKm ?? Number.POSITIVE_INFINITY
      return rank(a.relevance) - rank(b.relevance) || distanceA - distanceB
    })
  const localFires = fireEntities.filter((fire) => fire.relevance === 'local')
  const regionalFires = fireEntities.filter((fire) => fire.relevance === 'regional')

  // Quakes: last 24 h, stored plus live. Disasters: last 72 h, regional only (distant
  // ones are recorded as severity "info" for the briefing), each GDACS event once.
  const dayAgo = Date.now() - 24 * 3600 * 1000
  const quakes = Array.from(
    new Map(
      [...recentEvents, ...liveSystemEvents].filter((ev) => ev.event_type === 'seismic' && Date.parse(ev.ts) >= dayAgo)
        .map((ev) => [ev.event_id, ev]),
    ).values(),
  ).sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
  const seenDisaster = new Set<string>()
  const disasters = recentEvents.filter((ev) => {
    if (ev.event_type !== 'gdacs' || ev.severity === 'info') return false
    const id = String((ev.details as { gdacs_event_id?: string })?.gdacs_event_id ?? ev.event_id)
    if (seenDisaster.has(id)) return false
    seenDisaster.add(id)
    return true
  })

  useEffect(() => {
    let cancelled = false

    const loadEvents = async () => {
      try {
        const res = await fetch(`${API_BASE}/events?hours=72`, { headers: authHeaders() })
        if (res.status === 401) { clearToken(); window.location.reload(); return }
        if (!res.ok) return
        const data = await res.json() as SystemEvent[]
        if (cancelled || !Array.isArray(data)) return
        setRecentEvents(data.filter((ev) => ev.event_type === 'seismic' || ev.event_type === 'gdacs'))
      } catch {
        // Keep last known list when request fails.
      }
    }

    loadEvents()
    const timer = setInterval(loadEvents, 60000)
    return () => { cancelled = true; clearInterval(timer) }
  }, [])

  const aqi = weather.aqi
  const aqiTone = aqi == null ? 'muted' : aqi <= 50 ? 'good' : aqi <= 100 ? 'warn' : 'alert'
  const uniqueAlerts = dedupeWeatherAlerts(weather.alerts)
  const alertCount = uniqueAlerts.length
  const visibleAlerts = alertsExpanded ? uniqueAlerts : uniqueAlerts.slice(0, 2)
  const hiddenAlerts = Math.max(0, alertCount - visibleAlerts.length)
  const tiles: Stat[] = [
    { label: 'Temperature', value: weather.temp_f != null ? `${Math.round(weather.temp_f)}°F` : '—', hint: weather.condition ?? undefined },
    { label: 'Wind', value: weather.wind_mph != null ? `${Math.round(weather.wind_mph)} mph` : '—',
      hint: [weather.wind_dir, weather.wind_gust_mph ? `gusts ${Math.round(weather.wind_gust_mph)}` : null].filter(Boolean).join(' · ') || undefined },
    { label: 'Humidity', value: weather.humidity != null ? `${Math.round(weather.humidity)}%` : '—' },
    { label: 'Air quality', value: aqi ?? '—', tone: aqiTone, hint: weather.aqi_label ?? undefined },
  ]

  // All quiet is one line. Active alerts stay capped to 2 rows by default so Radar + Outlook fit above the fold.
  const statusBlock = alertCount === 0 ? (
    <div className="hud-panel px-4 py-2.5 bg-onyx-deep/40 flex items-center gap-3" role="status">
      <span className="ms text-[18px] leading-none text-green-ais" aria-hidden="true">check_circle</span>
      <span className="label-caps text-green-ais!">ALL CLEAR</span>
      <span className="text-[12px] text-on-surface-variant">No NWS alerts for this region</span>
    </div>
  ) : (
    <section aria-label="Weather advisories" className="stack-y-2">
      <div className={`grid gap-2 ${visibleAlerts.length > 1 ? 'lg:grid-cols-2' : ''}`}>
        {visibleAlerts.map((alert, i) => <WeatherAlertCard key={`${alert.event}-${alert.area_desc ?? i}`} alert={alert} />)}
      </div>
      {alertCount > 2 && (
        <button
          type="button"
          onClick={() => setAlertsExpanded((v) => !v)}
          className="font-mono text-[10px] uppercase tracking-widest text-amber-gold hover:text-white border border-white/10 bg-white/4 px-2.5 py-1 transition-colors"
        >
          {alertsExpanded ? 'Show fewer advisories' : `+ ${hiddenAlerts} more active advisor${hiddenAlerts === 1 ? 'y' : 'ies'}`}
        </button>
      )}
    </section>
  )

  const fireCard = (
    <FireSmokeCard localFires={localFires} regionalFires={regionalFires} aqi={weather.aqi} aqiLabel={weather.aqi_label} />
  )

  // Phones keep radar one tap away: it is a big dark panel that pushed everything else below the fold.
  const radar = isMobile ? (
    <div className="hud-panel bg-onyx-deep/40">
      <button
        type="button"
        onClick={() => setRadarOpen((v) => !v)}
        aria-expanded={radarOpen}
        className="w-full flex items-center gap-2 px-4 py-3 text-left focus:outline-hidden"
      >
        <span className="ms text-[16px] leading-none text-sky-400" aria-hidden="true">radar</span>
        <span className="label-caps">RADAR</span>
        <span className="ml-auto font-mono text-[11px] text-on-surface-variant">{radarOpen ? 'hide' : 'tap to view'}</span>
        <span className="ms text-[16px] leading-none text-on-surface-variant" aria-hidden="true">{radarOpen ? 'expand_less' : 'expand_more'}</span>
      </button>
      {radarOpen && <RadarControls />}
    </div>
  ) : <RadarControls />

  return (
    <div className="flex flex-col h-full z-10">
      <PageHeader
        icon="eco"
        title="Environment"
        subtitle={<span className="flex items-center gap-2">{regionInfo.name} <FeedAge feedKey="weather:current" prefix="Updated" className="text-[11px]" />
          {weather.source === 'nwr' && (
            <span className="status-pill border border-amber-gold/50 text-amber-gold" title="The NWS observation feed is not updating, so these conditions are NOAA Weather Radio's hourly reading">
              via Weather Radio
            </span>
          )}</span>}
      />

      <div className="flex-1 overflow-y-auto min-h-0 pb-14 lg:pb-6">
        <div className="p-4 lg:p-6 stack-y-4">
          <RegionalFeedStatus contracts={['fire.danger', 'roadwx.stations']} />
          {statusBlock}
          <StatTiles items={tiles} />
        </div>

        {isMobile ? (
          <div className="flex flex-col gap-4 px-4 pb-4">
            <OutlookCard />
            {radar}
            <NwrRadioCard />
            <NwrBroadcastCard />
            <NearbyConditionsCard />
            {fireCard}
            <GeohazardsCard quakes={quakes} disasters={disasters} />
          </div>
        ) : (
          <div className="px-6 pb-6">
            {/* Dynamic 2-column masonry: packs Radar, Outlook, Radio, Hazards & Conditions with zero row voids */}
            <MasonryGrid className="lg:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
              <MasonryItem>{radar}</MasonryItem>
              <MasonryItem><OutlookCard /></MasonryItem>
              <MasonryItem><NwrRadioCard /></MasonryItem>
              <MasonryItem><NwrBroadcastCard /></MasonryItem>
              <MasonryItem>{fireCard}</MasonryItem>
              <MasonryItem><NearbyConditionsCard /></MasonryItem>
              <MasonryItem><GeohazardsCard quakes={quakes} disasters={disasters} /></MasonryItem>
            </MasonryGrid>
          </div>
        )}
      </div>
    </div>
  )
}

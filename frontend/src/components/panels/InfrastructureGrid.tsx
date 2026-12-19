import { RegionalFeedStatus } from '../common/RegionalFeedStatus'
import { useMemo, useState } from 'react'
import { TrafficCamera, useCivicPick } from '../../store'
import { nearestCamera, triageIncidents } from '../../incidentUtils'
import { getDistanceMeters } from '../../layers/geoUtils'
import { isActive } from './RadioIncidents'
import { IncidentsNow } from './infrastructure/IncidentsNow'
import { PlannedWork } from './infrastructure/PlannedWork'
import { RoadStatusCard } from './infrastructure/RoadStatusCard'
import { MessageSignsCard } from './infrastructure/MessageSignsCard'
import { TransitCard } from './infrastructure/TransitCard'
import { PowerCard } from './infrastructure/PowerCard'
import { PageHeader, StatTiles, type Stat } from '../common/Page'
import { MasonryGrid, MasonryItem } from '../common/MasonryGrid'
import { useCapabilities, useContractAvailable } from '../../hooks/useCapabilities'

function CctvThumbnail({
  cam, ldi, isFavorite, incidentBadge, onToggleFavorite,
}: {
  cam: TrafficCamera
  ldi: boolean
  isFavorite: boolean
  incidentBadge?: string
  onToggleFavorite: (e: React.MouseEvent) => void
}) {
  const [imgError, setImgError] = useState(false)
  const src = ldi && cam.ldi_url ? cam.ldi_url : cam.url

  const healthDot: Record<string, string> = {
    ok:      'bg-green-ais',
    warn:    'bg-amber-gold animate-pulse',
    down:    'bg-red-emergency animate-pulse',
    unknown: 'bg-on-surface-variant',
  }
  const healthTitle: Record<string, string> = {
    ok:      'Feed reachable',
    warn:    'Feed returned error',
    down:    'Feed unreachable',
    unknown: 'Health unknown',
  }
  const dot = cam.health ? healthDot[cam.health] ?? healthDot.unknown : null

  return (
    <div
      className="cctv-thumb"
      role="img"
      aria-label={`CCTV camera: ${cam.name}`}
      tabIndex={0}
    >
      {imgError || !src ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-surface-container gap-2">
          <span
            className="ms text-[32px] text-on-surface-variant"
            aria-hidden="true"
            style={{ fontVariationSettings: "'FILL' 0" }}
          >
            videocam_off
          </span>
          <span className="font-mono text-[11px] text-on-surface-variant uppercase">
            No Signal
          </span>
        </div>
      ) : (
        <img
          src={src}
          alt={cam.name}
          className="w-full h-full object-cover"
          onError={() => setImgError(true)}
          loading="lazy"
        />
      )}
      {/* Favorite bookmark */}
      <button
        onClick={onToggleFavorite}
        className="absolute top-0 left-0 p-2 lg:top-1 lg:left-1 lg:p-0.5 text-amber-gold hover:scale-110 transition-transform"
        aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        title={isFavorite ? 'Remove from favorites' : 'Bookmark feed'}
      >
        <span
          className="ms text-[20px] lg:text-[16px] leading-none"
          aria-hidden="true"
          style={{ fontVariationSettings: `'FILL' ${isFavorite ? 1 : 0}` }}
        >
          bookmark
        </span>
      </button>
      {/* Camera label overlay */}
      <div className="absolute bottom-0 left-0 right-0 px-2 pt-5 pb-1 flex items-center justify-between bg-linear-to-t from-black/90 via-black/60 to-transparent">
        <span className="text-[12px] font-semibold text-on-surface truncate mr-1">
          {cam.name}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {cam.dist_km && (
            <span className="font-mono text-[11px] text-on-surface/70">
              {cam.dist_km}km
            </span>
          )}
          {dot && (
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`}
              title={cam.health ? healthTitle[cam.health] : ''}
              aria-label={cam.health ? healthTitle[cam.health] : ''}
            />
          )}
        </div>
      </div>
      {incidentBadge && (
        <div className="absolute top-1 right-1 bg-red-emergency/90 border border-red-emergency px-1.5 py-0.5 max-w-[70%]">
          <span className="font-mono text-[10px] font-bold text-white uppercase truncate block">{incidentBadge}</span>
        </div>
      )}
      {!incidentBadge && ldi && cam.ldi_url && (
        <div className="absolute top-1 right-1 bg-amber-gold-muted px-1 py-0.5">
          <span className="font-mono text-[11px] text-amber-gold uppercase">LDI</span>
        </div>
      )}
    </div>
  )
}

export function InfrastructureGrid() {
  const {
    cameras,
    trafficIncidents,
    radioIncidents,
    entities,
    ldiMode,
    setLdiMode,
    setSelectedCamId,
    favoriteCamIds,
    toggleFavoriteCam,
    setActiveTab,
    setFocusIncidentId,
  } = useCivicPick(
    'cameras',
    'trafficIncidents',
    'radioIncidents',
    'entities',
    'ldiMode',
    'setLdiMode',
    'setSelectedCamId',
    'favoriteCamIds',
    'toggleFavoriteCam',
    'setActiveTab',
    'setFocusIncidentId',
  )
  const [radiusKm, setRadiusKm] = useState(5)
  const [page, setPage] = useState(0)
  const PAGE_SIZE = 12

  // Regional data only appears where a provider feeds it (see docs/architecture/region-packs.md).
  const caps = useCapabilities()
  const hasIncidents = useContractAvailable('traffic.incidents')
  const hasCameras = useContractAvailable('traffic.cameras')
  const hasSigns = useContractAvailable('traffic.signs')
  const hasCorridors = useContractAvailable('traffic.corridors')
  const hasOutages = useContractAvailable('outages.areas')
  const nothingHere = !hasIncidents && !hasCameras && !hasSigns && !hasCorridors && !hasOutages
  const needsKey = caps ? Object.values(caps.contracts).find((c) => c.reason === 'not_configured' && c.requires) : undefined

  // Closures and delays near us first; roadwork/notices folded away.
  const triage = useMemo(() => triageIncidents(trafficIncidents), [trafficIncidents])

  const allCameras = cameras

  // Correlate active P25 dispatch incidents and active road incidents to their nearest traffic camera.
  const correlated = useMemo(() => {
    const now = Date.now()
    const byCam = new Map<string, {
      cam: TrafficCamera
      kind: 'dispatch' | 'road'
      label: string
      where: string
      distKm: number | null
      incidentId?: string
    }>()

    const activeDispatch = (radioIncidents?.incidents ?? [])
      .filter((i) => i.severity >= 3 && i.lat != null && i.lon != null && isActive(i, now))
      .sort((a, b) => b.severity - a.severity || Date.parse(b.last_seen) - Date.parse(a.last_seen))

    for (const inc of activeDispatch) {
      const cam = nearestCamera(allCameras, inc.lat ?? undefined, inc.lon ?? undefined, 2.5)
      if (!cam || byCam.has(cam.id)) continue
      const distKm = inc.lat != null && inc.lon != null && cam.lat != null && cam.lon != null
        ? getDistanceMeters(inc.lon, inc.lat, cam.lon, cam.lat) / 1000
        : null
      byCam.set(cam.id, {
        cam,
        kind: 'dispatch',
        label: inc.nature ?? inc.category.replace(/_/g, ' '),
        where: [inc.location, inc.city].filter(Boolean).join(' · ') || cam.name,
        distKm,
        incidentId: inc.id,
      })
    }

    for (const grp of triage.now) {
      const inc = grp.lead
      const cam = nearestCamera(allCameras, inc.lat, inc.lon, 2.0)
      if (!cam || byCam.has(cam.id)) continue
      const distKm = inc.lat != null && inc.lon != null && cam.lat != null && cam.lon != null
        ? getDistanceMeters(inc.lon, inc.lat, cam.lon, cam.lat) / 1000
        : null
      byCam.set(cam.id, {
        cam,
        kind: 'road',
        label: grp.unplanned ? 'Road incident' : grp.kind === 'closure' ? 'Closure' : 'Delay',
        where: inc.location || inc.title || cam.name,
        distKm,
      })
    }
    return [...byCam.values()]
  }, [allCameras, radioIncidents, triage.now])

  const correlatedById = useMemo(() => new Map(correlated.map((c) => [c.cam.id, c])), [correlated])

  // Filter by radius, then sort incident-linked cameras + favorites to top
  const filteredCameras = useMemo(() => allCameras
    .filter((cam) => !cam.dist_km || cam.dist_km <= radiusKm)
    .sort((a, b) => {
      const aInc = correlatedById.has(a.id) ? 0 : 1
      const bInc = correlatedById.has(b.id) ? 0 : 1
      if (aInc !== bInc) return aInc - bInc
      const aFav = favoriteCamIds.includes(a.id) ? 0 : 1
      const bFav = favoriteCamIds.includes(b.id) ? 0 : 1
      return aFav - bFav
    }), [allCameras, radiusKm, correlatedById, favoriteCamIds])

  const totalPages = Math.ceil(filteredCameras.length / PAGE_SIZE)
  const displayCameras = filteredCameras.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const transitCount = useMemo(() => {
    let trains = 0
    let buses = 0
    for (const e of Object.values(entities)) {
      if (e.entity_type === 'train') trains++
      else if (e.entity_type === 'bus') buses++
    }
    return { trains, buses, total: trains + buses }
  }, [entities])

  const jump = (id: string) => () => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const tiles: Stat[] = [
    {
      label: 'Incident cameras',
      value: correlated.length,
      tone: correlated.length > 0 ? 'alert' : 'muted',
      hint: correlated.length > 0 ? 'Matched within 2.5 km' : 'No active matches',
      onClick: correlated.length > 0 ? jump('infra-inc-cams') : undefined,
    },
    {
      label: 'On the road now',
      value: triage.now.length,
      tone: triage.now.some((g) => g.highlight) ? 'warn' : 'muted',
      hint: `${triage.now.filter((g) => g.unplanned).length} unplanned · ${triage.planned.length} planned`,
      onClick: hasIncidents ? jump('infra-roads') : undefined,
    },
    {
      label: 'Active transit',
      value: transitCount.total,
      tone: transitCount.total > 0 ? 'accent' : 'muted',
      hint: `${transitCount.trains} rail · ${transitCount.buses} bus`,
      onClick: jump('infra-transit'),
    },
    {
      label: 'Cameras online',
      value: allCameras.length,
      tone: allCameras.length > 0 ? 'good' : 'muted',
      hint: `${favoriteCamIds.length} bookmarked`,
      onClick: hasCameras ? jump('cctv-heading') : undefined,
    },
  ]

  return (
    <div
      className="relative w-full h-full z-10 flex flex-col overflow-hidden"
      role="region"
      aria-label="Infrastructure panel"
    >

      <PageHeader
        icon="traffic"
        title="Infrastructure"
        subtitle="Incident-correlated cameras, transit lines, roadways and utilities"
        status={hasCameras && <>
          <span className="label-caps" title="Show the last daylight image (LDI) for night cameras">Daylight Img</span>
          <button
            onClick={() => setLdiMode(!ldiMode)}
            className={`
              relative w-9 h-5 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-gold
              ${ldiMode ? 'bg-amber-gold' : 'bg-surface-container-highest border border-amber-gold-muted'}
            `}
            role="switch"
            aria-checked={ldiMode}
            aria-label="Toggle last daylight image mode"
          >
            <span
              className={`
                absolute top-0.5 w-4 h-4 bg-onyx-black transition-all
                ${ldiMode ? 'left-[calc(100%-18px)]' : 'left-0.5'}
              `}
            />
          </button>
        </>}
      />

      <div className="flex-1 overflow-y-auto p-4 lg:p-6 pb-14 lg:pb-6 flex flex-col gap-6">

        <RegionalFeedStatus contracts={['traffic.incidents', 'traffic.cameras', 'traffic.signs', 'traffic.corridors', 'roadwx.stations', 'outages.areas']} />

        {!nothingHere && <StatTiles items={tiles} />}

        {nothingHere && (
          <div className="hud-panel p-6 max-w-2xl">
            <div className="label-caps mb-2">No infrastructure feeds for {caps?.region.name ?? 'this region'}</div>
            <p className="text-[13px] text-on-surface-variant leading-relaxed">
              {needsKey
                ? <>Road data needs a free API key: set <code className="font-mono text-amber-gold">{needsKey.requires}</code> in <code className="font-mono">.env</code> and restart the poller.</>
                : <>Road, camera and outage data comes from region packs — local data sources contributed by the community. None covers this area yet.</>}
              {' '}<a className="text-amber-gold underline" href="https://github.com/d3mocide/Vertex/blob/main/docs/architecture/region-packs.md" target="_blank" rel="noreferrer">How region packs work</a>
            </p>
          </div>
        )}

        {/* Incident-Correlated Cameras — surfaces live eyes on active dispatch & road events */}
        {hasCameras && correlated.length > 0 && (
          <section id="infra-inc-cams" className="scroll-mt-4" aria-labelledby="infra-inc-cams-heading">
            <div className="flex items-center justify-between mb-3">
              <h3 id="infra-inc-cams-heading" className="section-heading mb-0! flex items-center gap-2">
                <span className="ms text-[16px] leading-none text-red-emergency" aria-hidden="true">videocam</span>
                Incident-Correlated Cameras
              </h3>
              <span className="font-mono text-[11px] text-amber-gold uppercase tracking-widest">
                {correlated.length} linked to active events
              </span>
            </div>
            <div className={`grid grid-cols-1 gap-3 ${
              correlated.length === 1 ? 'sm:grid-cols-1 max-w-xl'
                : correlated.length === 2 ? 'sm:grid-cols-2'
                  : correlated.length === 3 ? 'sm:grid-cols-2 lg:grid-cols-3'
                    : 'sm:grid-cols-2 lg:grid-cols-4'
            }`}>
              {correlated.slice(0, 8).map((item) => (
                <div key={item.cam.id} className="border border-amber-gold/35 bg-white/4 backdrop-blur-md flex flex-col">
                  <div className="cursor-pointer" onClick={() => setSelectedCamId(item.cam.id)}>
                    <CctvThumbnail
                      cam={item.cam}
                      ldi={ldiMode}
                      isFavorite={favoriteCamIds.includes(item.cam.id)}
                      incidentBadge={item.kind === 'dispatch' ? 'P25 DISPATCH' : 'ROAD'}
                      onToggleFavorite={(e) => { e.stopPropagation(); toggleFavoriteCam(item.cam.id) }}
                    />
                  </div>
                  <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-white/10">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-gold truncate">{item.label}</div>
                      <div className="text-[11px] text-on-surface-variant truncate">{item.where}</div>
                    </div>
                    {item.incidentId && (
                      <button
                        type="button"
                        onClick={() => {
                          setFocusIncidentId(item.incidentId!)
                          setActiveTab('incidents')
                        }}
                        className="shrink-0 font-mono text-[10px] uppercase tracking-widest text-amber-gold hover:text-white border border-amber-gold/30 px-1.5 py-0.5"
                      >
                        Open →
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Primary Operational Grid: dynamic 2-column masonry packs cards into the shortest column */}
        {(hasIncidents || hasCorridors || hasSigns || hasOutages) && (
          <MasonryGrid className="lg:grid-cols-2">
            {hasIncidents && (
              <MasonryItem id="infra-roads">
                <IncidentsNow groups={triage.now} cameras={allCameras} onOpenCamera={setSelectedCamId} />
              </MasonryItem>
            )}
            <MasonryItem id="infra-transit">
              <TransitCard />
            </MasonryItem>
            {hasCorridors && (
              <MasonryItem>
                <RoadStatusCard />
              </MasonryItem>
            )}
            {hasIncidents && (
              <MasonryItem>
                <PlannedWork incidents={triage.planned} hiddenStale={triage.hiddenStale} />
              </MasonryItem>
            )}
            {hasOutages && (
              <MasonryItem>
                <PowerCard />
              </MasonryItem>
            )}
            {hasSigns && (
              <MasonryItem>
                <MessageSignsCard />
              </MasonryItem>
            )}
          </MasonryGrid>
        )}

        {/* Cameras */}
    {hasCameras && <section aria-labelledby="cctv-heading">
      <div className="flex items-center justify-between mb-3">
        <h3 id="cctv-heading" className="section-heading">
          <span className="ms text-[14px] leading-none" aria-hidden="true">videocam</span>
          Traffic Cameras
        </h3>

        {/* Radius filter */}
        <div className="flex items-center gap-1 bg-surface-container-highest/50 p-0.5">
          {[5, 10, 20].map((r) => (
            <button
              key={r}
              onClick={() => { setRadiusKm(r); setPage(0); }}
              className={`
                px-2 py-0.5 font-mono text-[11px] uppercase transition-colors
                ${radiusKm === r ? 'bg-amber-gold text-onyx-black font-bold' : 'text-on-surface-variant hover:text-on-surface'}
              `}
            >
              {r}km
            </button>
          ))}
        </div>
      </div>

      {/* Phones: one swipeable row of every camera in range, so the
          camera wall doesn't push status and incidents off-screen. */}
      <div className="lg:hidden -mx-4 px-4 flex gap-2 overflow-x-auto no-scrollbar snap-x snap-mandatory">
        {filteredCameras.map((cam) => (
          <div key={cam.id} className="w-[78%] shrink-0 snap-start cursor-pointer" onClick={() => setSelectedCamId(cam.id)}>
            <CctvThumbnail
              cam={cam}
              ldi={ldiMode}
              isFavorite={favoriteCamIds.includes(cam.id)}
              incidentBadge={correlatedById.has(cam.id) ? 'INCIDENT' : undefined}
              onToggleFavorite={(e) => { e.stopPropagation(); toggleFavoriteCam(cam.id) }}
            />
          </div>
        ))}
      </div>

      <div className="hidden lg:grid grid-cols-3 xl:grid-cols-6 gap-2">
        {displayCameras.map((cam) => (
          <div key={cam.id} className="cursor-pointer" onClick={() => setSelectedCamId(cam.id)}>
            <CctvThumbnail
              cam={cam}
              ldi={ldiMode}
              isFavorite={favoriteCamIds.includes(cam.id)}
              incidentBadge={correlatedById.has(cam.id) ? 'INCIDENT' : undefined}
              onToggleFavorite={(e) => { e.stopPropagation(); toggleFavoriteCam(cam.id) }}
            />
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mt-3">
        <p className="font-mono text-[11px] text-on-surface-variant uppercase tracking-widest">
          {filteredCameras.length} cameras in range
        </p>

        {/* Pagination (desktop grid; phones swipe the strip) */}
        {totalPages > 1 && (
          <div className="hidden lg:flex items-center gap-2">
            <button
              disabled={page === 0}
              onClick={() => setPage(p => p - 1)}
              className="ms text-[16px] text-on-surface-variant disabled:opacity-20 hover:text-amber-gold transition-colors"
            >
              chevron_left
            </button>
            <span className="font-mono text-[11px] text-amber-gold">
              {page + 1} / {totalPages}
            </span>
            <button
              disabled={page === totalPages - 1}
              onClick={() => setPage(p => p + 1)}
              className="ms text-[16px] text-on-surface-variant disabled:opacity-20 hover:text-amber-gold transition-colors"
            >
              chevron_right
            </button>
          </div>
        )}
      </div>
    </section>}

      </div>
    </div>
  )
}

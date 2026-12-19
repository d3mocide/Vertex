import { useMemo, useState } from 'react'
import { type EntityTypeFilter, useCivicPick } from '../../store'
import { useContractAvailable } from '../../hooks/useCapabilities'

interface QuickChip {
  id: string
  icon: string
  label: string
  count?: number
  active: boolean
  color: string
  onClick: () => void
}

/**
 * Map-only 1-click quick filter chip bar (D1 / MAP-07).
 * Replaces the retired sidebar's quick entity toggles without requiring
 * the operator to open the full Layers drawer.
 */
export function MapQuickFilters() {
  const {
    entities,
    cameras,
    lightningStrikes,
    radioIncidents,
    entityFilter,
    setEntityFilter,
    radarVisible,
    setRadarVisible,
    dispatchVisible,
    setDispatchVisible,
    gaugesVisible,
    setGaugesVisible,
    camerasVisible,
    setCamerasVisible,
    lightningVisible,
    setLightningVisible,
  } = useCivicPick(
    'entities',
    'cameras',
    'lightningStrikes',
    'radioIncidents',
    'entityFilter',
    'setEntityFilter',
    'radarVisible',
    'setRadarVisible',
    'dispatchVisible',
    'setDispatchVisible',
    'gaugesVisible',
    'setGaugesVisible',
    'camerasVisible',
    'setCamerasVisible',
    'lightningVisible',
    'setLightningVisible',
  )

  const [collapsed, setCollapsed] = useState(false)
  const hasCameras = useContractAvailable('traffic.cameras')
  const hasTransitVehicles = useContractAvailable('transit.vehicles')

  const counts = useMemo(() => {
    let aircraft = 0
    let vessels = 0
    let trains = 0
    let buses = 0
    let aprs = 0
    let hazards = 0
    let mesh = 0
    let gauges = 0
    for (const e of Object.values(entities)) {
      if (e.entity_type === 'aircraft') aircraft++
      else if (e.entity_type === 'vessel') vessels++
      else if (e.entity_type === 'train') trains++
      else if (e.entity_type === 'bus') buses++
      else if (e.entity_type === 'aprs') aprs++
      else if (e.entity_type === 'fire_incident') hazards++
      else if (e.entity_type === 'mesh_node') mesh++
      else if (e.entity_type === 'stream_gauge') gauges++
    }
    const dispatch = (radioIncidents?.incidents ?? []).filter(
      (i) => i.lat != null && i.severity >= 3 && i.status !== 'cleared' && Date.now() - Date.parse(i.last_seen) < 6 * 3600_000,
    ).length
    return { aircraft, vessels, trains, buses, aprs, hazards, mesh, gauges, dispatch, cameras: cameras.length, lightning: lightningStrikes.length }
  }, [entities, cameras.length, lightningStrikes.length, radioIncidents])

  const toggleEntity = (key: keyof EntityTypeFilter | 'aircraft_group') => {
    if (key === 'aircraft_group') {
      const next = !entityFilter.aircraft
      setEntityFilter({ aircraft: next, adsbLocal: next, adsbSupplement: next })
    } else {
      setEntityFilter({ [key]: !entityFilter[key] })
    }
  }

  const chips: QuickChip[] = [
    { id: 'aircraft',  icon: 'flight',                label: 'Air',      count: counts.aircraft,  active: entityFilter.aircraft,      color: 'text-cyan-adsb',     onClick: () => toggleEntity('aircraft_group') },
    { id: 'vessels',   icon: 'sailing',               label: 'Sea',      count: counts.vessels,   active: entityFilter.vessel,        color: 'text-green-ais',     onClick: () => toggleEntity('vessel') },
    { id: 'trains',    icon: 'directions_railway',    label: 'Rail',     count: counts.trains,    active: entityFilter.train,         color: 'text-amber-gold',    onClick: () => toggleEntity('train') },
    ...(hasTransitVehicles ? [{ id: 'buses', icon: 'directions_bus', label: 'Bus', count: counts.buses, active: entityFilter.bus, color: 'text-transit-bus', onClick: () => toggleEntity('bus') }] : []),
    { id: 'aprs',      icon: 'sensors',               label: 'APRS',     count: counts.aprs,      active: entityFilter.aprs,          color: 'text-cyan-adsb',     onClick: () => toggleEntity('aprs') },
    { id: 'hazards',   icon: 'local_fire_department', label: 'Fire',     count: counts.hazards,   active: entityFilter.fire_incident, color: 'text-red-emergency', onClick: () => toggleEntity('fire_incident') },
    { id: 'dispatch',  icon: 'cell_tower',            label: 'Dispatch', count: counts.dispatch,  active: dispatchVisible,            color: 'text-amber-p25',     onClick: () => setDispatchVisible(!dispatchVisible) },
    { id: 'mesh',      icon: 'hub',                   label: 'Mesh',     count: counts.mesh,      active: entityFilter.mesh_node,     color: 'text-lime-rf',       onClick: () => toggleEntity('mesh_node') },
    { id: 'gauges',    icon: 'waves',                 label: 'Gauges',   count: counts.gauges,    active: gaugesVisible,              color: 'text-cyan-adsb',     onClick: () => setGaugesVisible(!gaugesVisible) },
    { id: 'lightning', icon: 'electric_bolt',         label: 'Bolts',    count: counts.lightning, active: lightningVisible,           color: 'text-amber-gold',    onClick: () => setLightningVisible(!lightningVisible) },
    { id: 'radar',     icon: 'radar',                 label: 'Radar',    active: radarVisible,                                        color: 'text-cyan-adsb',     onClick: () => setRadarVisible(!radarVisible) },
    ...(hasCameras ? [{ id: 'cameras', icon: 'videocam', label: 'Cams', count: counts.cameras, active: camerasVisible, color: 'text-on-surface', onClick: () => setCamerasVisible(!camerasVisible) }] : []),
  ]

  return (
    <div
      className="hidden lg:flex items-center gap-1 absolute bottom-3 left-4 max-w-[calc(100%-5rem)] z-30 pointer-events-auto"
      role="group"
      aria-label="Quick map layer filters"
    >
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        title={collapsed ? 'Expand quick map filters' : 'Collapse quick map filters'}
        aria-expanded={!collapsed}
        className="h-8 px-2 flex items-center gap-1 border border-white/12 bg-white/5 backdrop-blur-md text-on-surface-variant hover:text-amber-gold hover:border-amber-gold/50 transition-colors shrink-0 shadow-[0_4px_18px_rgba(0,0,0,0.45)] focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold"
      >
        <span className="ms text-[15px] leading-none" aria-hidden="true">filter_list</span>
        <span className="font-mono text-[10px] font-bold uppercase tracking-widest">{collapsed ? 'Filters' : ''}</span>
      </button>

      {!collapsed && (
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar bg-white/4 backdrop-blur-md border border-white/10 p-1 shadow-[0_8px_28px_rgba(0,0,0,0.45)]">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={c.onClick}
              aria-pressed={c.active}
              title={`Toggle ${c.label}${c.count != null ? ` (${c.count.toLocaleString()})` : ''}`}
              className={`h-6 px-2 flex items-center gap-1.5 border font-mono text-[10px] uppercase tracking-wider transition-colors shrink-0 focus:outline-hidden focus-visible:ring-1 focus-visible:ring-amber-gold ${
                c.active
                  ? 'border-white/25 bg-white/10 text-on-surface hover:border-amber-gold/60'
                  : 'border-transparent bg-transparent text-on-surface-variant/50 hover:text-on-surface-variant hover:border-white/10'
              }`}
            >
              <span className={`ms text-[13px] leading-none ${c.active ? c.color : ''}`} aria-hidden="true">{c.icon}</span>
              <span className="font-bold">{c.label}</span>
              {c.count != null && (
                <span className={`tabular-nums ${c.active ? 'text-on-surface/80' : 'opacity-60'}`}>{c.count}</span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

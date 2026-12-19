import type { Track } from '../store'
import { projectMercatorPx } from './pointCluster'

export const BUS_CLUSTER_MAX_ZOOM = 11.5
export const RAIL_CLUSTER_MAX_ZOOM = 9.5

export interface TransitCluster {
  id: string
  kind: 'bus' | 'rail'
  lon: number
  lat: number
  count: number
  routes: string[]
  expandZoom: number
}

function routeLabel(t: Track): string | null {
  const raw = (t.callsign || '').trim()
  if (!raw) return null
  // TriMet / GTFS callsigns often start with route token ("57 — TV Hwy" or "20 Burnside")
  const token = raw.split(/\s+[—–-]\s+|\s+/)[0]
  return token ? token.slice(0, 12) : null
}

/**
 * Density-aware regional grouping for local transit vehicles.
 *
 * Keeps individual vehicles when zoomed in (or when a cell has only one vehicle, or
 * for the currently selected vehicle), and collapses dense bus/rail cells into
 * clickable count clusters at regional zoom so the metro core stays readable.
 */
export function partitionTransitTracks(
  tracks: Track[],
  zoom: number,
  selectedUid: string | null,
): { singles: Track[]; clusters: TransitCluster[] } {
  const bucketZoom = Math.max(4, Math.floor(zoom))
  const cellPx = bucketZoom <= 8 ? 64 : 56
  const singles: Track[] = []
  const cells = new Map<string, { kind: 'bus' | 'rail'; members: Track[] }>()

  for (const t of tracks) {
    const shouldCluster =
      t.uid !== selectedUid &&
      ((t.type === 'bus' && zoom < BUS_CLUSTER_MAX_ZOOM) ||
        (t.type === 'rail' && zoom < RAIL_CLUSTER_MAX_ZOOM))

    if (!shouldCluster) {
      singles.push(t)
      continue
    }

    const kind = t.type as 'bus' | 'rail'
    const [px, py] = projectMercatorPx(t.lon, t.lat, bucketZoom)
    const key = `${kind}:${Math.floor(px / cellPx)}:${Math.floor(py / cellPx)}`
    let cell = cells.get(key)
    if (!cell) {
      cell = { kind, members: [] }
      cells.set(key, cell)
    }
    cell.members.push(t)
  }

  const clusters: TransitCluster[] = []
  for (const [key, cell] of cells) {
    if (cell.members.length < 2) {
      singles.push(cell.members[0])
      continue
    }
    let sumLon = 0
    let sumLat = 0
    const routeSet = new Set<string>()
    for (const m of cell.members) {
      sumLon += m.lon
      sumLat += m.lat
      const r = routeLabel(m)
      if (r && routeSet.size < 5) routeSet.add(r)
    }
    const maxZ = cell.kind === 'bus' ? BUS_CLUSTER_MAX_ZOOM + 0.5 : RAIL_CLUSTER_MAX_ZOOM + 0.8
    clusters.push({
      id: `tc:${key}`,
      kind: cell.kind,
      lon: sumLon / cell.members.length,
      lat: sumLat / cell.members.length,
      count: cell.members.length,
      routes: [...routeSet],
      expandZoom: Math.min(13.5, Math.max(zoom + 2, maxZ)),
    })
  }

  return { singles, clusters }
}

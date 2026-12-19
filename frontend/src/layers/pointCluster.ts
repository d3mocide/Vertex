/**
 * Shared Web-Mercator pixel-grid spatial clusterer for dense regional point layers
 * (local transit vehicles, traffic cameras, MeshCore nodes/repeaters).
 */

export function projectMercatorPx(lon: number, lat: number, zoom: number): [number, number] {
  const scale = 256 * Math.pow(2, zoom)
  const x = ((lon + 180) / 360) * scale
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat))
  const rad = (clampedLat * Math.PI) / 180
  const y = (0.5 - Math.log((1 + Math.sin(rad)) / (1 - Math.sin(rad))) / (4 * Math.PI)) * scale
  return [x, y]
}

export interface PointCluster<T> {
  id: string
  lon: number
  lat: number
  count: number
  members: T[]
  expandZoom: number
}

export function clusterPoints<T>(
  items: T[],
  opts: {
    zoom: number
    maxClusterZoom: number
    cellPx?: number
    getLon: (item: T) => number
    getLat: (item: T) => number
    isPinned?: (item: T) => boolean
    prefix: string
  },
): { singles: T[]; clusters: PointCluster<T>[] } {
  const { zoom, maxClusterZoom, getLon, getLat, isPinned, prefix } = opts
  if (zoom >= maxClusterZoom || items.length < 2) {
    return { singles: items, clusters: [] }
  }

  const bucketZoom = Math.max(4, Math.floor(zoom))
  const cellPx = opts.cellPx ?? (bucketZoom <= 8 ? 64 : 56)
  const singles: T[] = []
  const cells = new Map<string, T[]>()

  for (const item of items) {
    if (isPinned?.(item)) {
      singles.push(item)
      continue
    }
    const [px, py] = projectMercatorPx(getLon(item), getLat(item), bucketZoom)
    const key = `${Math.floor(px / cellPx)}:${Math.floor(py / cellPx)}`
    let bucket = cells.get(key)
    if (!bucket) {
      bucket = []
      cells.set(key, bucket)
    }
    bucket.push(item)
  }

  const clusters: PointCluster<T>[] = []
  for (const [key, members] of cells) {
    if (members.length < 2) {
      singles.push(members[0])
      continue
    }
    let sumLon = 0
    let sumLat = 0
    for (const m of members) {
      sumLon += getLon(m)
      sumLat += getLat(m)
    }
    clusters.push({
      id: `${prefix}:${key}`,
      lon: sumLon / members.length,
      lat: sumLat / members.length,
      count: members.length,
      members,
      expandZoom: Math.min(14, Math.max(zoom + 2.2, maxClusterZoom + 0.4)),
    })
  }

  return { singles, clusters }
}

import type { Layer } from '@deck.gl/core'
import { IconLayer, TextLayer } from '@deck.gl/layers'
import type { Entity } from '../store'
import { getAtlasIcons, SHARP_ICON_SAMPLER, SHARP_TEXT_FONT } from './atlasIcons'
import { MESH_NODE_STALE_MS } from '../config'
import { lift, terrainVersion } from './terrainElevation'
import { clusterPoints } from './pointCluster'

export interface MeshNodePoint {
  entity_id: string
  name: string
  lon: number
  lat: number
  stale: boolean
  status: string
  role: string
}

export interface MeshNodeCluster {
  id: string
  lon: number
  lat: number
  count: number
  activeCount: number
  repeaterCount: number
  sampleNames: string[]
  expandZoom: number
}

// Atlas hue: lime-rf #76DD00 — mesh is RF infrastructure; orange is P25/dispatch
const MESH_ACTIVE: [number, number, number, number] = [118, 221,   0, 240]
const MESH_STALE:  [number, number, number, number] = [136, 136, 136, 200]
const MESH_CLUSTER_MAX_ZOOM = 11.5

function toMeshNodePoint(e: Entity, nowMs: number): MeshNodePoint | null {
  if (e.entity_type !== 'mesh_node' || e.lat == null || e.lon == null) return null
  const lastMs = e.last_seen ? Date.parse(e.last_seen) : 0
  const stale  = !lastMs || (nowMs - lastMs > MESH_NODE_STALE_MS)
  const role = String(e.identity?.['node_type'] ?? e.identity?.['role'] ?? '').toLowerCase()
  return {
    entity_id: e.entity_id,
    name:   e.display_name ?? e.entity_id,
    lon: e.lon, lat: e.lat,
    stale,
    status: e.status ?? '',
    role,
  }
}

function iconForZoom(zoom: number): string {
  if (zoom >= 9) return 'mesh'
  if (zoom >= 6) return 'ring-3'
  return 'dot'
}

function iconSize(zoom: number): number {
  if (zoom >= 9) return 20
  if (zoom >= 6) return 12
  return 8
}

export function buildMeshNodeLayers(
  entities: Entity[],
  visible: boolean,
  nowMs: number,
  zoom: number,
  staleEpoch: number,
  selectedEntityId?: string | null,
): Layer[] {
  if (!visible) return []
  const points = entities
    .map((e) => toMeshNodePoint(e, nowMs))
    .filter((p): p is MeshNodePoint => p !== null)

  if (points.length === 0) return []

  const { singles, clusters: rawClusters } = clusterPoints(points, {
    zoom,
    maxClusterZoom: MESH_CLUSTER_MAX_ZOOM,
    getLon: (p) => p.lon,
    getLat: (p) => p.lat,
    isPinned: (p) => p.entity_id === selectedEntityId,
    prefix: 'mesh',
  })

  const clusters: MeshNodeCluster[] = rawClusters.map((c) => {
    let activeCount = 0
    let repeaterCount = 0
    const sampleNames: string[] = []
    for (const m of c.members) {
      if (!m.stale) activeCount++
      if (/repeater|rout/i.test(m.role)) repeaterCount++
      if (sampleNames.length < 3) sampleNames.push(m.name)
    }
    return {
      id: c.id,
      lon: c.lon,
      lat: c.lat,
      count: c.count,
      activeCount,
      repeaterCount,
      sampleNames,
      expandZoom: c.expandZoom,
    }
  })

  const atlas = getAtlasIcons()
  const layers: Layer[] = []

  // Icon layer — pickable, hex shape degrades with zoom bucket.
  if (singles.length > 0) {
    layers.push(new IconLayer<MeshNodePoint>({
      id:                'mesh-node-dots',   // id kept for tooltip + click handler compat
      data:              singles,
      pickable:          true,
      iconAtlas:         atlas.url,
      iconMapping:       atlas.mapping,
      textureParameters: SHARP_ICON_SAMPLER,
      getIcon:     () => iconForZoom(zoom),
      getPosition: (p) => lift(p.lon, p.lat),
      getSize:     () => iconSize(zoom),
      getColor:    (p) => p.stale ? MESH_STALE : MESH_ACTIVE,
      sizeUnits:   'pixels',
      billboard:   false,
      updateTriggers: {
        getPosition: terrainVersion(),
        getIcon:  zoom,
        getSize:  zoom,
        // Scalar trigger: an array here is a new object every build, so deck
        // always recomputed colours. Staleness only changes as time passes.
        getColor: staleEpoch,
      },
    }))
  }

  if (clusters.length > 0) {
    const clusterSize = (c: MeshNodeCluster) => (c.count >= 20 ? 32 : c.count >= 6 ? 28 : 24)
    layers.push(new IconLayer<MeshNodeCluster>({
      id:                'mesh-node-clusters',
      data:              clusters,
      iconAtlas:         atlas.url,
      iconMapping:       atlas.mapping,
      textureParameters: SHARP_ICON_SAMPLER,
      getIcon:           () => 'cluster_bg',
      getPosition:       (c) => lift(c.lon, c.lat),
      getSize:           clusterSize,
      getColor:          [12, 13, 17, 236],
      sizeUnits:         'pixels',
      billboard:         true,
      pickable:          true,
      updateTriggers:    { getPosition: terrainVersion() },
    }))
    layers.push(new IconLayer<MeshNodeCluster>({
      id:                'mesh-node-cluster-frames',
      data:              clusters,
      iconAtlas:         atlas.url,
      iconMapping:       atlas.mapping,
      textureParameters: SHARP_ICON_SAMPLER,
      getIcon:           () => 'cluster_frame',
      getPosition:       (c) => lift(c.lon, c.lat),
      getSize:           clusterSize,
      getColor:          (c) => (c.activeCount > 0 ? MESH_ACTIVE : MESH_STALE),
      sizeUnits:         'pixels',
      billboard:         true,
      pickable:          false,
      updateTriggers:    { getPosition: terrainVersion(), getColor: staleEpoch },
    }))
    layers.push(new TextLayer<MeshNodeCluster>({
      id:                   'mesh-node-cluster-labels',
      data:                 clusters,
      getPosition:          (c) => lift(c.lon, c.lat),
      getText:              (c) => String(c.count),
      getSize:              11,
      sizeUnits:            'pixels',
      getColor:             (c) => (c.activeCount > 0 ? MESH_ACTIVE : MESH_STALE),
      getTextAnchor:        'middle',
      getAlignmentBaseline: 'center',
      fontFamily:           "'Roboto Mono', monospace",
      fontWeight:           700,
      fontSettings:         SHARP_TEXT_FONT,
      pickable:             false,
      updateTriggers:       { getPosition: terrainVersion(), getColor: staleEpoch },
    }))
  }

  return layers
}

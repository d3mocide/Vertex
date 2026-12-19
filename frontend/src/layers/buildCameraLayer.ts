import type { Layer } from '@deck.gl/core'
import { IconLayer, TextLayer } from '@deck.gl/layers'
import type { TrafficCamera } from '../store'
import { getAtlasIcons, SHARP_ICON_SAMPLER, SHARP_TEXT_FONT } from './atlasIcons'
import { lift, terrainVersion } from './terrainElevation'
import { clusterPoints } from './pointCluster'

// Atlas hue: --cat-cam #FFB800 (amber gold)
const COLOR_DEFAULT:  [number, number, number, number] = [255, 184,   0, 200]
const COLOR_SELECTED: [number, number, number, number] = [255, 184,   0, 255]
const CAMERA_CLUSTER_MAX_ZOOM = 12

export interface CameraCluster {
  id: string
  lon: number
  lat: number
  count: number
  roads: string[]
  expandZoom: number
}

function iconForZoom(zoom: number): string {
  if (zoom >= 9) return 'camera'
  if (zoom >= 6) return 'ring-3'
  return 'dot'
}

function iconSize(selectedId: string | null, id: string, zoom: number): number {
  if (zoom < 6) return 8
  if (zoom < 9) return 12
  return id === selectedId ? 28 : 22
}

export function buildCameraLayers(
  cameras: TrafficCamera[],
  selectedCamId: string | null,
  zoom: number,
): Layer[] {
  const valid = cameras.filter((c) => c.lat != null && c.lon != null)
  if (valid.length === 0) return []

  const { singles, clusters: rawClusters } = clusterPoints(valid, {
    zoom,
    maxClusterZoom: CAMERA_CLUSTER_MAX_ZOOM,
    getLon: (c) => c.lon!,
    getLat: (c) => c.lat!,
    isPinned: (c) => c.id === selectedCamId,
    prefix: 'cam',
  })

  const clusters: CameraCluster[] = rawClusters.map((c) => {
    const roadSet = new Set<string>()
    for (const m of c.members) {
      if (m.road && roadSet.size < 4) roadSet.add(m.road)
    }
    return {
      id: c.id,
      lon: c.lon,
      lat: c.lat,
      count: c.count,
      roads: [...roadSet],
      expandZoom: c.expandZoom,
    }
  })

  const atlas = getAtlasIcons()
  const layers: Layer[] = []

  if (singles.length > 0) {
    layers.push(new IconLayer<TrafficCamera>({
      id:                'camera-points',   // id kept for tooltip + click handler compat
      data:              singles,
      pickable:          true,
      iconAtlas:         atlas.url,
      iconMapping:       atlas.mapping,
      textureParameters: SHARP_ICON_SAMPLER,
      getIcon:     () => iconForZoom(zoom),
      getPosition: (c) => lift(c.lon!, c.lat!),
      getSize:     (c) => iconSize(selectedCamId, c.id, zoom),
      getColor:    (c) => c.id === selectedCamId ? COLOR_SELECTED : COLOR_DEFAULT,
      sizeUnits:   'pixels',
      billboard:   false,
      updateTriggers: {
        getPosition: terrainVersion(),
        getIcon:  zoom,
        getSize:  [selectedCamId, zoom],
        getColor: selectedCamId,
      },
    }))
  }

  if (clusters.length > 0) {
    const clusterSize = (c: CameraCluster) => (c.count >= 20 ? 32 : c.count >= 6 ? 28 : 24)
    layers.push(new IconLayer<CameraCluster>({
      id:                'camera-clusters',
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
    layers.push(new IconLayer<CameraCluster>({
      id:                'camera-cluster-frames',
      data:              clusters,
      iconAtlas:         atlas.url,
      iconMapping:       atlas.mapping,
      textureParameters: SHARP_ICON_SAMPLER,
      getIcon:           () => 'cluster_frame',
      getPosition:       (c) => lift(c.lon, c.lat),
      getSize:           clusterSize,
      getColor:          COLOR_SELECTED,
      sizeUnits:         'pixels',
      billboard:         true,
      pickable:          false,
      updateTriggers:    { getPosition: terrainVersion() },
    }))
    layers.push(new TextLayer<CameraCluster>({
      id:                   'camera-cluster-labels',
      data:                 clusters,
      getPosition:          (c) => lift(c.lon, c.lat),
      getText:              (c) => String(c.count),
      getSize:              11,
      sizeUnits:            'pixels',
      getColor:             COLOR_SELECTED,
      getTextAnchor:        'middle',
      getAlignmentBaseline: 'center',
      fontFamily:           "'Roboto Mono', monospace",
      fontWeight:           700,
      fontSettings:         SHARP_TEXT_FONT,
      pickable:             false,
      updateTriggers:       { getPosition: terrainVersion() },
    }))
  }

  return layers
}

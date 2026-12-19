import { Layer, type LayerContext } from '@deck.gl/core'
import { IconLayer, LineLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers'
import type { Track } from '../store'
import { getAtlasIcons, SHARP_ICON_SAMPLER, SHARP_TEXT_FONT } from './atlasIcons'
import { entityColor } from './colorUtils'
import { roleMeta } from '../aircraftRoles'
import { groupTracks, tierLayers } from './layerPriority'
import { lift, liftMsl, terrainActive, terrainVersion, type Lifted } from './terrainElevation'
import { partitionTransitTracks, type TransitCluster } from './transitCluster'

// ─── StencilClearLayer ────────────────────────────────────────────────────────
// Clears MapLibre tile stencil buffer bleed before deck.gl draws.
export class StencilClearLayer extends Layer {
  static layerName = 'StencilClearLayer'

  initializeState(_context: LayerContext): void {}

  // DrawOptions carries context: LayerContext which exposes gl (deprecated but present in v9)
  draw(opts: Parameters<Layer['draw']>[0]): void {
    const { gl } = opts.context
    gl.disable(gl.STENCIL_TEST)
    gl.stencilMask(0xff)
    gl.clear(gl.STENCIL_BUFFER_BIT)
  }

  renderLayers() { return [] }
}

// Zoom bucket helpers — mirrors the Atlas spec (FULL >= 9 / RING 6-8 / DOT < 6).
function iconForZoom(fullName: string, zoom: number): string {
  if (zoom >= 9) return fullName
  if (zoom >= 6) return 'ring-3'
  return 'dot'
}

function entityIconSize(selectedUid: string | null, track: Track, zoom: number): number {
  if (zoom < 6) return 8
  if (zoom < 9) {
    // Keep ADSB/AIS at full icon-layer size in mid zoom.
    if (track.type === 'air' || track.type === 'sea') {
      return track.uid === selectedUid ? 40 : 32
    }
    return 10
  }
  if (track.type === 'ground') {
    return track.uid === selectedUid ? 30 : 24
  }
  if ((track.type === 'rail' || track.type === 'bus')) {
    return track.uid === selectedUid ? 36 : 28
  }
  return track.uid === selectedUid ? 40 : 32
}

const TAK_ICON_COLOR: [number, number, number, number] = [0, 230, 180, 240]   // teal — friendly ground
const TRAIN_ICON_COLOR: [number, number, number, number] = [255, 193, 7, 240]   // amber — Amtrak rail
const BUS_ICON_COLOR: [number, number, number, number] = [255, 229, 132, 240]  // softer transit yellow

function aprsColor(stationType: string | undefined): [number, number, number, number] {
  switch (stationType) {
    case 'emergency':      return [255,  80,  80, 255]
    case 'weather':        return [100, 200, 255, 230]
    case 'infrastructure': return [180, 100, 255, 230]
    case 'aircraft':       return [  0, 230, 255, 230]
    case 'marine':         return [  0, 120, 255, 230]
    case 'fixed':          return [100, 180, 100, 200]
    default:               return [179, 136, 255, 230]  // mobile / unknown
  }
}

/** Where a track is drawn: on the terrain surface, aircraft at their altitude. */
function trackPosition(t: Track): Lifted {
  return t.type === 'air' && t.altMeters > 0 ? liftMsl(t.lon, t.lat, t.altMeters) : lift(t.lon, t.lat)
}

/** Thin lines from airborne aircraft down to the ground beneath them, drawn only while 3D terrain is on. */
function aircraftStalks(trackArr: Track[]): Layer[] {
  if (!terrainActive()) return []
  const air = trackArr.filter(t => t.type === 'air' && t.altMeters > 150)
  if (air.length === 0) return []
  return [new LineLayer<Track>({
    id: 'aircraft-stalks', data: air,
    getSourcePosition: (t) => lift(t.lon, t.lat) as [number, number, number],
    getTargetPosition: (t) => trackPosition(t) as [number, number, number],
    getColor: (t) => entityColor(t, 70), getWidth: 1, widthUnits: 'pixels', pickable: false,
    updateTriggers: { getSourcePosition: terrainVersion(), getTargetPosition: terrainVersion() },
  })]
}

// ─── buildEntityLayers ────────────────────────────────────────────────────────
// Returns: [selectionRingLayer, iconLayer, labelLayer]
function buildEntityTier(
  tracks: Record<string, Track>,
  selectedUid: string | null,
  cycle: number,
  zoom: number,
  tagColorMap?: Record<string, [number, number, number, number]>,
): Layer[] {
  const atlas    = getAtlasIcons()
  const rawArr   = Object.values(tracks)
  const { singles: trackArr, clusters: transitClusters } = partitionTransitTracks(rawArr, zoom, selectedUid)

  const selectedTrack = selectedUid ? tracks[selectedUid] : undefined

  const selectionRingLayer = new ScatterplotLayer<Track>({
    id:             'selection-ring',
    data:           selectedTrack ? [selectedTrack] : [],
    getPosition:    trackPosition,
    getRadius:      () => 30 + cycle * 40,
    getFillColor:   (t) => {
      const [r, g, b] = entityColor(t)
      return [r, g, b, Math.round(255 * (1 - cycle * cycle))]
    },
    getLineColor:   (t) => {
      const [r, g, b] = entityColor(t)
      return [r, g, b, Math.round(255 * (1 - cycle * cycle))]
    },
    radiusUnits:    'pixels',
    stroked:        true,
    filled:         false,
    getLineWidth:   2,
    lineWidthUnits: 'pixels',
  })

  // Design-guide color for fire_incident: red-emergency #C62828
  const FIRE_ICON_COLOR: [number, number, number, number] = [198, 40, 40, 235]
  const RF_SENSOR_COLOR: [number, number, number, number] = [118, 221, 0, 220]

  const baseIcon = (t: Track) =>
    t.type === 'sea'    ? 'vessel'
    : t.type === 'ground' ? 'aprs'
    : t.type === 'hazard' ? 'fire'
    : t.type === 'tak'    ? 'tak_client'
    : t.type === 'bus'    ? 'bus'
    : t.type === 'rail'   ? 'train'
    : t.type === 'sensor' ? 'rf_sensor'
    : 'aircraft'

  const iconOutlineLayer = new IconLayer<Track>({
    id:          'entity-icons-outline',
    data:        trackArr,
    iconAtlas:   atlas.url,
    iconMapping: atlas.mapping,
    textureParameters: SHARP_ICON_SAMPLER,
    getIcon:     (t) => {
      const icon = baseIcon(t)
      if (zoom >= 9) return icon
      if (zoom >= 6) {
        if (t.type === 'air' || t.type === 'sea' || t.type === 'tak' || t.type === 'rail' || t.type === 'bus') return icon
        return 'dot'
      }
      return 'dot'
    },
    getPosition: trackPosition,
    getAngle:    (t) => -(t.vesselHeading ?? t.courseTrue),
    getColor:    [15, 23, 42, 220], // Slate-900 with high alpha for contrast
    getSize:     (t) => entityIconSize(selectedUid, t, zoom) + 2,
    sizeUnits:   'pixels',
    billboard:   false,
    pickable:    false, // Only top layer needs to be pickable
    updateTriggers: {
      getIcon:  zoom,
      getAngle: trackArr.map(t => t.vesselHeading ?? t.courseTrue),
      getSize:  [selectedUid, zoom],
    },
  })

  const iconLayer = new IconLayer<Track>({
    id:          'entity-icons',
    data:        trackArr,
    iconAtlas:   atlas.url,
    iconMapping: atlas.mapping,
    textureParameters: SHARP_ICON_SAMPLER,
    getIcon:     (t) => {
      const icon = baseIcon(t)
      if (zoom >= 9) return icon
      if (zoom >= 6) {
        // Keep ADSB (air), AIS (sea), TAK clients, and trains as full icons at mid zoom.
        if (t.type === 'air' || t.type === 'sea' || t.type === 'tak' || t.type === 'rail' || t.type === 'bus') return icon
        return 'dot'
      }
      return 'dot'
    },
    getPosition: trackPosition,
    getAngle:    (t) => -(t.vesselHeading ?? t.courseTrue),
    getColor:    (t) => {
      if (t.type === 'ground')  return aprsColor(t.stationType)
      if (t.type === 'tak')     return TAK_ICON_COLOR
      if (t.type === 'hazard')  return FIRE_ICON_COLOR
      if (t.type === 'rail')  return tagColorMap?.[t.uid] ?? TRAIN_ICON_COLOR
      if (t.type === 'bus')   return tagColorMap?.[t.uid] ?? BUS_ICON_COLOR
      if (t.type === 'sensor')  return RF_SENSOR_COLOR
      // Source is provenance; only freshness and estimation reduce visibility.
      if ((t.type === 'air' || t.type === 'sea') && (t.positionStale || t.positionDr)) {
        const color = tagColorMap?.[t.uid] ?? entityColor(t)
        return [color[0], color[1], color[2], 140]
      }
      return tagColorMap?.[t.uid] ?? entityColor(t)
    },
    getSize:     (t) => entityIconSize(selectedUid, t, zoom),
    sizeUnits:   'pixels',
    billboard:   false,
    pickable:    true,
    updateTriggers: {
      getIcon:  zoom,
      getAngle: trackArr.map(t => t.vesselHeading ?? t.courseTrue),
      getColor: trackArr.map(t => tagColorMap?.[t.uid]?.join(',') ?? `${t.altMeters + t.speedMs}${t.stationType ?? ''}${t.source ?? ''}${t.positionStale ? 's' : ''}${t.positionDr ? 'd' : ''}`),
      getSize:  [selectedUid, zoom],
    },
  })

  // Pulsing red ring for APRS emergency stations.
  const emergencyAprs = trackArr.filter(t => t.type === 'ground' && t.stationType === 'emergency')
  const emergencyRingLayer = new ScatterplotLayer<Track>({
    id:             'aprs-emergency-rings',
    data:           emergencyAprs,
    getPosition:    trackPosition,
    getRadius:      () => 20 + cycle * 30,
    getFillColor:   () => [255, 80, 80, Math.round(140 * (1 - cycle * cycle))],
    getLineColor:   () => [255, 80, 80, Math.round(255 * (1 - cycle * cycle))],
    radiusUnits:    'pixels',
    stroked:        true,
    filled:         true,
    getLineWidth:   2,
    lineWidthUnits: 'pixels',
    updateTriggers: { getRadius: cycle, getFillColor: cycle, getLineColor: cycle },
  })

  // Glow behind aircraft with a job: the plane's own silhouette, enlarged and soft, in the role
  // colour — red for air ambulance / rescue / fire, amber for police, grey for military / news /
  // government. An emergency squawk glows red and breathes (opacity, not size).
  const roleAircraft = trackArr.filter((t) => t.type === 'air' && (t.role || t.alert))
  const pulse = Number.isFinite(cycle) ? cycle : 0
  const glowIcon = (t: Track) => {
    const icon = baseIcon(t)
    if (zoom >= 9) return icon
    if (zoom >= 6 && (t.type === 'air')) return icon
    return 'dot'
  }
  const glowColor = (t: Track, strength: number): [number, number, number, number] => {
    if (t.alert) {
      const breathe = 0.65 + 0.35 * Math.sin(pulse * Math.PI)   // 0.65 … 1.0
      return [255, 80, 80, Math.round(255 * strength * breathe)]
    }
    const [r, g, b] = roleMeta(t.role)?.rgb ?? [140, 140, 140]
    return [r, g, b, Math.round(255 * strength)]
  }
  const roleGlowLayers = ['outer', 'inner'].map((ring, i) => new IconLayer<Track>({
    id:          `aircraft-role-glow-${ring}`,
    data:        roleAircraft,
    iconAtlas:   atlas.url,
    iconMapping: atlas.mapping,
    getIcon:     glowIcon,
    getPosition: trackPosition,
    getAngle:    (t) => -(t.vesselHeading ?? t.courseTrue),
    getColor:    (t) => glowColor(t, i === 0 ? 0.22 : 0.5),
    getSize:     (t) => entityIconSize(selectedUid, t, zoom) + (i === 0 ? 20 : 10),
    sizeUnits:   'pixels',
    billboard:   false,
    pickable:    false,
    updateTriggers: {
      getIcon:  zoom,
      getAngle: roleAircraft.map(t => t.courseTrue),
      getColor: [pulse, roleAircraft.map(t => `${t.role}${t.alert}`).join()],
      getSize:  [selectedUid, zoom],
    },
  }))

  // APRS labels: show at z10+, color matches station type
  const aprsLabelLayer = new TextLayer<Track>({
    id: 'aprs-labels',
    data: zoom >= 10 ? trackArr.filter((t) => t.type === 'ground') : [],
    getPosition: trackPosition,
    getText: (t) => t.callsign ?? t.uid,
    getSize: 10,
    sizeUnits: 'pixels',
    getColor: (t) => {
      const [r, g, b] = aprsColor(t.stationType)
      return [r, g, b, 235]
    },
    getPixelOffset: [0, 12],
    getTextAnchor: 'middle',
    getAlignmentBaseline: 'top',
    fontFamily: "'Roboto Mono', monospace",
    fontWeight: 600,
    fontSettings: SHARP_TEXT_FONT,
    outlineWidth: 2,
    outlineColor: [10, 11, 14, 220],
    updateTriggers: {
      getColor: trackArr.map(t => t.stationType ?? ''),
    },
  })

  // TAK client labels: show at z9+ with teal tint
  const takLabelLayer = new TextLayer<Track>({
    id: 'tak-labels',
    data: zoom >= 9 ? trackArr.filter((t) => t.type === 'tak') : [],
    getPosition: trackPosition,
    getText: (t) => t.callsign ?? t.uid,
    getSize: 11,
    sizeUnits: 'pixels',
    getColor: TAK_ICON_COLOR,
    getPixelOffset: [0, 14],
    getTextAnchor: 'middle',
    getAlignmentBaseline: 'top',
    fontFamily: "'Roboto Mono', monospace",
    fontWeight: 600,
    fontSettings: SHARP_TEXT_FONT,
    outlineWidth: 2,
    outlineColor: [10, 11, 14, 220],
  })

  // RF sensor labels: show at z10+ with lime tint
  const sensorLabelLayer = new TextLayer<Track>({
    id: 'rf-sensor-labels',
    data: zoom >= 10 ? trackArr.filter((t) => t.type === 'sensor') : [],
    getPosition: trackPosition,
    getText: (t) => t.callsign ?? t.uid,
    getSize: 10,
    sizeUnits: 'pixels',
    getColor: RF_SENSOR_COLOR,
    getPixelOffset: [0, 14],
    getTextAnchor: 'middle',
    getAlignmentBaseline: 'top',
    fontFamily: "'Roboto Mono', monospace",
    fontWeight: 600,
    fontSettings: SHARP_TEXT_FONT,
    outlineWidth: 2,
    outlineColor: [10, 11, 14, 220],
  })

  // Regional transit clusters — Vertex 0px Scope-bracket square tactical plates
  const transitClusterSize = (c: TransitCluster) => (c.count >= 20 ? 32 : c.count >= 6 ? 28 : 24)
  const transitClusterLayer = new IconLayer<TransitCluster>({
    id:                'transit-clusters',
    data:              transitClusters,
    iconAtlas:         atlas.url,
    iconMapping:       atlas.mapping,
    textureParameters: SHARP_ICON_SAMPLER,
    getIcon:           () => 'cluster_bg',
    getPosition:       (c) => lift(c.lon, c.lat),
    getSize:           transitClusterSize,
    getColor:          [12, 13, 17, 236],
    sizeUnits:         'pixels',
    billboard:         true,
    pickable:          true,
    updateTriggers:    { getPosition: terrainVersion() },
  })

  const transitClusterFrameLayer = new IconLayer<TransitCluster>({
    id:                'transit-cluster-frames',
    data:              transitClusters,
    iconAtlas:         atlas.url,
    iconMapping:       atlas.mapping,
    textureParameters: SHARP_ICON_SAMPLER,
    getIcon:           () => 'cluster_frame',
    getPosition:       (c) => lift(c.lon, c.lat),
    getSize:           transitClusterSize,
    getColor:          (c) => (c.kind === 'rail' ? TRAIN_ICON_COLOR : BUS_ICON_COLOR),
    sizeUnits:         'pixels',
    billboard:         true,
    pickable:          false,
    updateTriggers:    { getPosition: terrainVersion() },
  })

  const transitClusterLabelLayer = new TextLayer<TransitCluster>({
    id:                   'transit-cluster-labels',
    data:                 transitClusters,
    getPosition:          (c) => lift(c.lon, c.lat),
    getText:              (c) => String(c.count),
    getSize:              11,
    sizeUnits:            'pixels',
    getColor:             (c) => (c.kind === 'rail' ? TRAIN_ICON_COLOR : BUS_ICON_COLOR),
    getTextAnchor:        'middle',
    getAlignmentBaseline: 'center',
    fontFamily:           "'Roboto Mono', monospace",
    fontWeight:           700,
    fontSettings:         SHARP_TEXT_FONT,
    pickable:             false,
    updateTriggers:       { getPosition: terrainVersion() },
  })

  return [...aircraftStalks(trackArr), selectionRingLayer, emergencyRingLayer, ...roleGlowLayers, iconOutlineLayer, iconLayer, transitClusterLayer, transitClusterFrameLayer, transitClusterLabelLayer, aprsLabelLayer, takLabelLayer, sensorLabelLayer]
    .filter(layer => Array.isArray(layer.props.data) && layer.props.data.length > 0)
}

export function buildEntityLayers(
  tracks: Record<string, Track>, selectedUid: string | null, cycle: number,
  zoom: number, tagColorMap?: Record<string, [number, number, number, number]>,
): Layer[] {
  return Array.from(groupTracks(tracks), ([priority, group]) =>
    tierLayers(buildEntityTier(group, selectedUid, cycle, zoom, tagColorMap), priority),
  ).flat()
}

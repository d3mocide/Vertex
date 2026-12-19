import { useEffect } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useCivicStore } from '../../store'
import { API_BASE, regionInfo } from '../../config'

interface Props {
  map: maplibregl.Map
  visible?: boolean
  /** When true, request unclipped wide-area NWS alerts matching the full radar viewport. */
  wide?: boolean
  /** When true, soften opacity and stack below radar layers so precipitation stays prominent. */
  overRadar?: boolean
}

const SRC_ALERTS = 'nws-alerts-overlay'
const LYR_ALERTS = 'nws-alerts-layer'

const ALERTS_WMS_PROXY = `${API_BASE}/weather/alerts/wms`

const RADAR_LAYER_IDS = [
  'noaa-radar-reflectivity-layer',
  'nexrad-radar-local-layer',
  'nexrad-radar-wide-layer',
  'radar-loop-lyr-0',
]

function alertsBeforeId(map: maplibregl.Map): string | undefined {
  for (const id of RADAR_LAYER_IDS) {
    if (map.getLayer(id)) return id
  }
  return map.getStyle()?.layers?.find((l) => l.type === 'symbol')?.id
}

export function NWSAlertsLayer({ map, visible, wide = false, overRadar }: Props) {
  const storeVisible = useCivicStore((s) => s.nwsAlertsVisible)
  const storeRadarVisible = useCivicStore((s) => s.radarVisible)
  const isVisible = visible !== undefined ? visible : storeVisible
  const hasRadar = overRadar !== undefined ? overRadar : storeRadarVisible
  const targetOpacity = hasRadar ? 0.24 : 0.4

  useEffect(() => {
    if (!map || typeof map.getLayer !== 'function') return
    if (!isVisible) return

    const render = (bust: number) => {
      const scopeParam = wide ? '&scope=wide' : ''
      const url = `${ALERTS_WMS_PROXY}?service=WMS&request=GetMap&version=1.3.0&layers=alerts:watches_warnings_advisories&styles=&format=image/png&transparent=true&crs=EPSG:3857&width=512&height=512&bbox={bbox-epsg-3857}${scopeParam}&_=${bust}`

      const source = map.getSource(SRC_ALERTS) as maplibregl.RasterTileSource | undefined
      if (source) {
        source.setTiles([url])
        map.triggerRepaint()
      } else {
        map.addSource(SRC_ALERTS, {
          type: 'raster',
          tiles: [url],
          tileSize: 256,
          ...(!wide && regionInfo.bbox ? { bounds: [regionInfo.bbox.min_lon, regionInfo.bbox.min_lat, regionInfo.bbox.max_lon, regionInfo.bbox.max_lat] as [number, number, number, number] } : {}),
          attribution: 'NWS',
        })
        map.addLayer(
          {
            id: LYR_ALERTS,
            type: 'raster',
            source: SRC_ALERTS,
            paint: {
              'raster-opacity': targetOpacity,
              'raster-saturation': -0.15,
            },
          },
          alertsBeforeId(map),
        )
      }
    }

    render(Date.now())

    const timer = setInterval(() => {
      render(Date.now())
    }, 5 * 60_000) // 5 min refresh

    try {
      if (map.getLayer(LYR_ALERTS)) {
        map.setLayoutProperty(LYR_ALERTS, 'visibility', 'visible')
      }
    } catch { /* ignore */ }

    return () => {
      clearInterval(timer)
      try {
        if (map.getLayer(LYR_ALERTS)) map.removeLayer(LYR_ALERTS)
        if (map.getSource(SRC_ALERTS)) map.removeSource(SRC_ALERTS)
      } catch { /* ignore */ }
    }
  }, [map, isVisible, wide])

  // Keep opacity and stacking order harmonized as radar layers toggle on/off
  useEffect(() => {
    if (!map || !isVisible) return
    try {
      if (map.getLayer(LYR_ALERTS)) {
        map.setPaintProperty(LYR_ALERTS, 'raster-opacity', targetOpacity)
        const before = alertsBeforeId(map)
        if (before) map.moveLayer(LYR_ALERTS, before)
      }
    } catch { /* ignore */ }
  }, [map, isVisible, targetOpacity, hasRadar])

  return null
}

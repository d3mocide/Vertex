import { useEffect, useRef, useState, useCallback } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_STYLE, DEFAULT_CENTER, DEFAULT_ZOOM, PRESERVE_DRAWING_BUFFER } from '../config'
import { RadarLayer }           from './layers/RadarLayer'
import { SmokeLayer }           from './layers/SmokeLayer'
import { GOESLayer }            from './layers/GOESLayer'
import { FirePerimeterLayer }   from './layers/FirePerimeterLayer'
import { FireDangerLayer }      from './layers/FireDangerLayer'
import { OutagesLayer }         from './layers/OutagesLayer'
import { GeofenceLayer }        from './layers/GeofenceLayer'
import { CustomLayersLayer }    from './layers/CustomLayersLayer'
import { AnnotationOverlay }    from './layers/AnnotationOverlay'
import { TerrainLayer }         from './layers/TerrainLayer'
import { NWSAlertsLayer }         from './layers/NWSAlertsLayer'
import { LightningDensityLayer }  from './layers/LightningDensityLayer'
import { MapOverlay }           from './MapOverlay'
import { installDeckTerrainCompat } from '../layers/deckTerrainCompat'
import { useWebSocket }  from '../hooks/useWebSocket'
import { useRegions }    from '../hooks/useRegions'
import { useContractAvailable } from '../hooks/useCapabilities'
import { RegionLayer }      from './layers/RegionLayer'
import { MeshLinksLayer }   from './layers/MeshLinksLayer'
import { installMapStylePriority } from '../layers/mapStylePriority'
import { RailLayer }        from './layers/RailLayer'

function makeCircleImage(size: number, rgba: [number, number, number, number]) {
  const [r, g, b, a] = rgba
  const data = new Uint8Array(size * size * 4)
  const radius = size / 2 - 0.5
  const cx = (size - 1) / 2
  const cy = (size - 1) / 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - cx
      const dy = y - cy
      const idx = (y * size + x) * 4
      if (dx * dx + dy * dy <= radius * radius) {
        data[idx] = r
        data[idx + 1] = g
        data[idx + 2] = b
        data[idx + 3] = a
      }
    }
  }
  return { width: size, height: size, data }
}

function makeWoodPatternImage(size: number) {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4
      // Low-contrast mottled green so park/wood fills remain readable without banding.
      const noise = ((x * 13 + y * 17) % 19) - 9
      const r = Math.max(0, Math.min(255, 26 + noise))
      const g = Math.max(0, Math.min(255, 52 + noise * 2))
      const b = Math.max(0, Math.min(255, 34 + noise))
      data[idx] = r
      data[idx + 1] = g
      data[idx + 2] = b
      data[idx + 3] = 42
    }
  }
  return { width: size, height: size, data }
}

export const KNOWN_STYLE_IMAGE_FALLBACKS: Record<string, () => { width: number; height: number; data: Uint8Array }> = {
  'circle-11': () => makeCircleImage(11, [173, 181, 189, 220]),
  'wood-pattern': () => makeWoodPatternImage(16),
}

const SELF_HOSTED_STYLE_IMAGES: Record<string, string> = {
  'circle-11': '/sprites/circle-11.png',
  'wood-pattern': '/sprites/wood-pattern.png',
}

function loadMapImage(map: maplibregl.Map, url: string): Promise<ImageBitmap | HTMLImageElement | ImageData> {
  return map.loadImage(url).then((result) => {
    if (result && typeof result === 'object' && 'data' in result) {
      return (result as { data: ImageBitmap | HTMLImageElement | ImageData }).data
    }
    return result as ImageBitmap | HTMLImageElement | ImageData
  })
}

export async function ensureKnownStyleImages(map: maplibregl.Map) {
  for (const [id, makeFallback] of Object.entries(KNOWN_STYLE_IMAGE_FALLBACKS)) {
    if (map.hasImage(id)) continue

    const selfHostedUrl = SELF_HOSTED_STYLE_IMAGES[id]
    if (selfHostedUrl) {
      try {
        const image = await loadMapImage(map, selfHostedUrl)
        if (!map.hasImage(id)) map.addImage(id, image)
        continue
      } catch {
        // Fallback below keeps map resilient if local sprite files are unavailable.
      }
    }

    if (!map.hasImage(id)) map.addImage(id, makeFallback())
  }
}

interface CameraView {
  center:  [number, number]
  zoom:    number
  bearing: number
  pitch:   number
}

/** How long to let the GPU settle after a lost context before rebuilding, growing on repeated losses. */
const CONTEXT_RECOVERY_BASE_MS = 1_000
const CONTEXT_RECOVERY_MAX_MS  = 60_000
/** A map that has stayed up this long resets the backoff. */
const CONTEXT_STABLE_MS        = 10 * 60_000

/**
 * The browser can drop a page's WebGL context at any time: a GPU driver reset, display sleep/wake, memory pressure, or
 * simply a tab left running for days. Neither MapLibre nor deck.gl's overlay fully recovers from that, and the map
 * goes blank (white) while the rest of the dashboard keeps updating. This wrapper rebuilds the whole map instance when
 * either canvas loses its context, keeping the camera where the operator left it.
 */
export function Map() {
  useWebSocket()
  const regions = useRegions()
  const [generation, setGeneration] = useState(0)
  const viewRef     = useRef<CameraView | null>(null)
  const lossesRef   = useRef(0)
  const timerRef    = useRef(0)

  useEffect(() => () => window.clearTimeout(timerRef.current), [])

  const onContextLost = useCallback((view: CameraView | null, upMs: number) => {
    if (view) viewRef.current = view
    if (timerRef.current) return
    if (upMs > CONTEXT_STABLE_MS) lossesRef.current = 0
    const delay = Math.min(CONTEXT_RECOVERY_BASE_MS * 2 ** lossesRef.current, CONTEXT_RECOVERY_MAX_MS)
    lossesRef.current += 1
    console.warn(`[map] WebGL context lost; rebuilding the map in ${delay} ms`)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0
      setGeneration((g) => g + 1)
    }, delay)
  }, [])

  return (
    <MapInstance
      key={generation}
      regions={regions}
      initialView={viewRef.current}
      onContextLost={onContextLost}
    />
  )
}

interface MapInstanceProps {
  regions:       ReturnType<typeof useRegions>
  initialView:   CameraView | null
  onContextLost: (view: CameraView | null, upMs: number) => void
}

function MapInstance({ regions, initialView, onContextLost }: MapInstanceProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const [lost, setLost] = useState(false)
  const hasFireDanger = useContractAvailable('fire.danger')
  const hasOutages = useContractAvailable('outages.areas')

  useEffect(() => {
    if (!containerRef.current) return
    const container = containerRef.current
    const createdAt = performance.now()
    const m = new maplibregl.Map({
      container,
      style:     MAP_STYLE,
      center:    initialView?.center  ?? DEFAULT_CENTER,
      zoom:      initialView?.zoom    ?? DEFAULT_ZOOM,
      bearing:   initialView?.bearing ?? 0,
      pitch:     initialView?.pitch   ?? 0,
      attributionControl: false,
      canvasContextAttributes: {
        antialias: true,
        preserveDrawingBuffer: PRESERVE_DRAWING_BUFFER,
      },
    })

    installDeckTerrainCompat(m)   // deck.gl 9.4 vs MapLibre 6: without this, enabling 3D terrain crashes the app
    const removeStylePriority = installMapStylePriority(m)

    // Static region-center marker so operators can quickly orient to the
    // configured area of responsibility.
    const regionMarkerEl = document.createElement('div')
    regionMarkerEl.className = 'ms text-[18px] text-green-ais drop-shadow-[0_0_6px_rgba(0,200,83,0.55)]'
    regionMarkerEl.textContent = 'my_location'
    regionMarkerEl.setAttribute('aria-hidden', 'true')

    const regionMarker = new maplibregl.Marker({
      element: regionMarkerEl,
      anchor: 'center',
    })
      .setLngLat(DEFAULT_CENTER)
      .addTo(m)

    m.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right')
    const warnedMissing = new Set<string>()
    let ensureKnownImagesInFlight = false

    const ensureKnownImages = async () => {
      if (ensureKnownImagesInFlight) return
      ensureKnownImagesInFlight = true
      try {
        await ensureKnownStyleImages(m)
      } finally {
        ensureKnownImagesInFlight = false
      }
    }

    // Pre-register known missing sprite IDs as soon as style data is available
    // so style layers never hit the missing-image warning path.
    m.on('styledata', () => {
      if (m.isStyleLoaded()) void ensureKnownImages()
    })

    m.on('styleimagemissing', (e) => {
      const id = e.id
      if (m.hasImage(id)) return

      const makeFallback = KNOWN_STYLE_IMAGE_FALLBACKS[id]
      if (makeFallback) {
        m.addImage(id, makeFallback())
        return
      }

      if (!warnedMissing.has(id)) {
        warnedMissing.add(id)
        console.warn(`Map style image missing: ${id}. Using transparent fallback.`)
      }
      const data = new Uint8Array(4)
      m.addImage(id, { width: 1, height: 1, data })
    })

    m.on('error', (event) => {
      const error = (event as { error?: unknown }).error
      if (error) {
        console.error('[map] MapLibre error:', error)
      }
    })

    m.on('load', () => {
      void ensureKnownImages()
      setMap(m)
    })

    // webglcontextlost does not bubble, so listen in the capture phase to catch both the MapLibre canvas and the
    // deck.gl overlay canvas, which live inside this container.
    const onLost = () => {
      let view: CameraView | null = null
      try {
        const c = m.getCenter()
        view = { center: [c.lng, c.lat], zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch() }
      } catch {
        // The camera is plain JS state and should always be readable; fall back to the last saved view if not.
      }
      setLost(true)
      onContextLost(view, performance.now() - createdAt)
    }
    container.addEventListener('webglcontextlost', onLost, true)

    let resizeRaf = 0
    const resizeObserver = new ResizeObserver(() => {
      if (resizeRaf) return
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0
        m.resize()
      })
    })
    resizeObserver.observe(container)

    return () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf)
      resizeObserver.disconnect()
      container.removeEventListener('webglcontextlost', onLost, true)
      regionMarker.remove()
      removeStylePriority()
      m.remove()
    }
  // Created once per instance; a lost context remounts the instance with the camera it had.
  }, [])

  return (
    <div
      className="w-full h-full relative"
      id="main-content"
      role="main"
      aria-label="Situational awareness map"
    >
      <div ref={containerRef} className="w-full h-full" />
      {lost && (
        <div className="absolute inset-0 flex items-center justify-center bg-onyx-black pointer-events-none" role="status">
          <span className="label-caps text-on-surface-variant">Graphics reset · restoring map</span>
        </div>
      )}
      {map && !lost && (
        <>
          <TerrainLayer          map={map} />
          <RadarLayer            map={map} />
          <NWSAlertsLayer        map={map} />
          <LightningDensityLayer map={map} />
          <SmokeLayer            map={map} />
          <GOESLayer             map={map} />
          {hasFireDanger && <FireDangerLayer map={map} />}
          {hasOutages && <OutagesLayer map={map} />}
          <FirePerimeterLayer    map={map} />
          <GeofenceLayer         map={map} />
          <CustomLayersLayer     map={map} />
          <AnnotationOverlay     map={map} />
          <RegionLayer           map={map} regions={regions} />
          <MeshLinksLayer        map={map} />
          <RailLayer             map={map} />
          <MapOverlay            map={map} />
        </>
      )}
    </div>
  )
}

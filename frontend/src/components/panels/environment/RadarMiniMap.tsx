import { useCallback, useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import { useCivicStore } from '../../../store'
import { RADAR_LAYER, MAP_STYLE, DEFAULT_CENTER } from '../../../config'
import { RadarLayer } from '../../layers/RadarLayer'
import { RadarReflectivityLayer } from '../../layers/RadarReflectivityLayer'
import { NWSAlertsLayer } from '../../layers/NWSAlertsLayer'
import { LightningDensityLayer } from '../../layers/LightningDensityLayer'
import { GOESLayer } from '../../layers/GOESLayer'
import { ensureKnownStyleImages, KNOWN_STYLE_IMAGE_FALLBACKS } from '../../Map'
import { MapErrorBoundary } from '../../MapErrorBoundary'

type RadarMode = 'noaa' | 'iem' | 'off'

interface MiniMapVisibility {
  radarMode: RadarMode
  nwsAlerts: boolean
  lightning: boolean
  satellite: boolean
}

const DEFAULT_RADAR_ZOOM = 7.5
const LOOP_OFFSETS_MIN = [50, 45, 40, 35, 30, 25, 20, 15, 10, 5, 0] as const
const LIVE_FRAME_IDX = LOOP_OFFSETS_MIN.length - 1

function loopLayerName(offsetMin: number): string {
  return offsetMin === 0
    ? 'nexrad-n0q-900913'
    : `nexrad-n0q-900913-m${String(offsetMin).padStart(2, '0')}m`
}

function firstSymbolLayerId(map: maplibregl.Map): string | undefined {
  return map.getStyle()?.layers?.find((l) => l.type === 'symbol')?.id
}

function RadarLoopLayer({
  map,
  active,
  frameIdx,
  opacity,
}: {
  map: maplibregl.Map | null
  active: boolean
  frameIdx: number
  opacity: number
}) {
  const mountedRef = useRef(false)

  useEffect(() => {
    if (!map || !active || mountedRef.current) return
    const attach = () => {
      if (mountedRef.current) return
      const beforeId = firstSymbolLayerId(map)
      for (let i = 0; i < LOOP_OFFSETS_MIN.length; i++) {
        const srcId = `radar-loop-src-${i}`
        const lyrId = `radar-loop-lyr-${i}`
        const layerName = loopLayerName(LOOP_OFFSETS_MIN[i])
        if (!map.getSource(srcId)) {
          map.addSource(srcId, {
            type: 'raster',
            tiles: [`https://mesonet.agron.iastate.edu/cache/tile.py/1.0.0/${layerName}/{z}/{x}/{y}.png`],
            tileSize: 256,
            maxzoom: 12,
          })
        }
        if (!map.getLayer(lyrId)) {
          map.addLayer(
            {
              id: lyrId,
              type: 'raster',
              source: srcId,
              paint: {
                'raster-opacity': 0,
                'raster-opacity-transition': { duration: 120 },
                'raster-fade-duration': 0,
                'raster-contrast': 0.1,
                'raster-saturation': 0.15,
              },
            },
            beforeId,
          )
        }
      }
      mountedRef.current = true
    }
    if (map.isStyleLoaded()) attach()
    else map.once('load', attach)

    return () => {
      if (!mountedRef.current) return
      for (let i = 0; i < LOOP_OFFSETS_MIN.length; i++) {
        const lyrId = `radar-loop-lyr-${i}`
        const srcId = `radar-loop-src-${i}`
        if (map.getLayer(lyrId)) map.removeLayer(lyrId)
        if (map.getSource(srcId)) map.removeSource(srcId)
      }
      mountedRef.current = false
    }
  }, [map, active])

  useEffect(() => {
    if (!map || !mountedRef.current) return
    for (let i = 0; i < LOOP_OFFSETS_MIN.length; i++) {
      const lyrId = `radar-loop-lyr-${i}`
      if (map.getLayer(lyrId)) {
        map.setPaintProperty(lyrId, 'raster-opacity', active && i === frameIdx ? opacity : 0)
      }
    }
  }, [map, active, frameIdx, opacity])

  return null
}

const DBZ_STOPS = [
  { label: '5',   bg: '#00c8ff' },
  { label: '20',  bg: '#00c853' },
  { label: '35',  bg: '#ffd600' },
  { label: '50',  bg: '#ff6d00' },
  { label: '65+', bg: '#d50000' },
]

function RadarMiniMapCanvas({
  isFullHeight,
  visibility,
  resetTick,
  loopActive,
  frameIdx,
}: {
  isFullHeight?: boolean
  visibility: MiniMapVisibility
  resetTick: number
  loopActive: boolean
  frameIdx: number
}) {
  const mapContainerRef = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const radarOpacity = useCivicStore((s) => s.radarOpacity)

  useEffect(() => {
    if (!mapContainerRef.current) return

    const m = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE,
      center: DEFAULT_CENTER,
      zoom: DEFAULT_RADAR_ZOOM,
      interactive: true,
      attributionControl: false,
    })

    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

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

    m.on('load', () => {
      void ensureKnownImages()
      setMap(m)
    })

    return () => { m.remove() }
  }, [])

  useEffect(() => {
    if (!map || resetTick === 0) return
    map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_RADAR_ZOOM, duration: 350 })
  }, [map, resetTick])

  const offsetMin = LOOP_OFFSETS_MIN[frameIdx]

  return (
    <div
      className={`relative w-full ${isFullHeight ? 'flex-1 min-h-0' : 'h-[360px] xl:h-[420px]'} bg-onyx-black overflow-hidden border border-white/10`}
    >
      <div ref={mapContainerRef} className="w-full h-full" />

      {map && (
        <>
          <RadarLayer map={map} forceVisible={!loopActive && visibility.radarMode === 'iem'} />
          <RadarReflectivityLayer map={map} visible={!loopActive && visibility.radarMode === 'noaa'} opacity={radarOpacity} />
          <RadarLoopLayer map={map} active={loopActive} frameIdx={frameIdx} opacity={radarOpacity} />
          <NWSAlertsLayer
            map={map}
            visible={visibility.nwsAlerts}
            wide
            overRadar={loopActive || visibility.radarMode !== 'off'}
          />
          <LightningDensityLayer map={map} visible={visibility.lightning} />
          <GOESLayer map={map} visible={visibility.satellite} />
        </>
      )}

      {/* Subtle center crosshair marker without muddy vignette or spinning sweep */}
      <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-30" aria-hidden="true">
        <div className="w-3 h-px bg-amber-gold" />
        <div className="h-3 w-px bg-amber-gold -ml-1.5" />
      </div>

      {/* Live / Loop source tag */}
      <div className="absolute top-2 left-2 pointer-events-none px-2 py-0.5 bg-onyx-black/80 border border-white/10 font-mono text-[10px] uppercase tracking-widest text-on-surface-variant flex items-center gap-2">
        {loopActive ? (
          <>
            <span className="text-amber-gold font-bold">NEXRAD LOOP</span>
            <span className="text-on-surface">{offsetMin === 0 ? 'LIVE' : `-${offsetMin}M`}</span>
          </>
        ) : visibility.radarMode === 'noaa'
          ? 'NOAA Hi-Res Mosaic (512px)'
          : visibility.radarMode === 'iem'
            ? `IEM NEXRAD · ${RADAR_LAYER}`
            : 'Radar Off'}
      </div>
    </div>
  )
}

export function RadarControls({ isFullHeight }: { isFullHeight?: boolean }) {
  const radarOpacity = useCivicStore((s) => s.radarOpacity)
  const setRadarOpacity = useCivicStore((s) => s.setRadarOpacity)
  const setActiveTab = useCivicStore((s) => s.setActiveTab)
  const setRadarVisible = useCivicStore((s) => s.setRadarVisible)
  const [resetTick, setResetTick] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [frameIdx, setFrameIdx] = useState<number>(LIVE_FRAME_IDX)

  const [visibility, setVisibility] = useState<MiniMapVisibility>({
    radarMode: 'noaa',
    nwsAlerts: true,
    lightning: false,
    satellite: false,
  })

  const loopActive = playing || frameIdx !== LIVE_FRAME_IDX

  // Advance animation frames with a brief dwell on the LIVE frame
  useEffect(() => {
    if (!playing) return
    const delay = frameIdx === LIVE_FRAME_IDX ? 1400 : 650
    const t = setTimeout(() => {
      setFrameIdx((prev) => (prev + 1) % LOOP_OFFSETS_MIN.length)
    }, delay)
    return () => clearTimeout(t)
  }, [playing, frameIdx])

  const setRadarMode = (mode: RadarMode) => {
    setPlaying(false)
    setFrameIdx(LIVE_FRAME_IDX)
    setVisibility((prev) => ({ ...prev, radarMode: prev.radarMode === mode ? 'off' : mode }))
  }
  const toggle = (key: 'nwsAlerts' | 'lightning' | 'satellite') => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const handleOpacity = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => setRadarOpacity(Number(e.target.value)),
    [setRadarOpacity],
  )

  const offsetMin = LOOP_OFFSETS_MIN[frameIdx]

  return (
    <div className={`hud-panel p-4 bg-white/4 backdrop-blur-md flex flex-col gap-3 ${isFullHeight ? 'h-full' : ''}`}>
      {/* Header + quick actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="ms text-[15px] leading-none text-cyan-adsb" aria-hidden="true">radar</span>
          <span className="label-caps">Weather Radar</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setResetTick((t) => t + 1)}
            className="font-mono text-[10px] uppercase tracking-widest text-on-surface-variant hover:text-amber-gold border border-white/10 px-2 py-0.5 transition-colors"
            title="Recenter radar on monitoring region"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={() => {
              setRadarVisible(true)
              setActiveTab('safety')
            }}
            className="font-mono text-[10px] uppercase tracking-widest text-amber-gold hover:text-white transition-colors"
          >
            Full Map →
          </button>
        </div>
      </div>

      {/* Mutually-exclusive radar source + overlay toggles */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        <MiniToggle
          active={!loopActive && visibility.radarMode === 'noaa'}
          onClick={() => setRadarMode('noaa')}
          icon="radar"
          label="NOAA Mosaic"
        />
        <MiniToggle
          active={!loopActive && visibility.radarMode === 'iem'}
          onClick={() => setRadarMode('iem')}
          icon="radar"
          label="NEXRAD Site"
        />
        <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" aria-hidden="true" />
        <MiniToggle
          active={visibility.nwsAlerts}
          onClick={() => toggle('nwsAlerts')}
          icon="notification_important"
          label="Alerts"
        />
        <MiniToggle
          active={visibility.lightning}
          onClick={() => toggle('lightning')}
          icon="electric_bolt"
          label="Bolts"
        />
        <MiniToggle
          active={visibility.satellite}
          onClick={() => toggle('satellite')}
          icon="satellite_alt"
          label="IR Sat"
        />
      </div>

      <MapErrorBoundary>
        <RadarMiniMapCanvas
          isFullHeight={isFullHeight}
          visibility={visibility}
          resetTick={resetTick}
          loopActive={loopActive}
          frameIdx={frameIdx}
        />
      </MapErrorBoundary>

      {/* 50-minute NEXRAD loop scrubber */}
      <div className="flex items-center gap-2.5 border border-white/10 bg-onyx-black/50 px-2.5 py-1.5">
        <button
          type="button"
          onClick={() => {
            if (!playing && frameIdx === LIVE_FRAME_IDX) setFrameIdx(0)
            setPlaying((p) => !p)
          }}
          className={`flex items-center gap-1 px-2.5 lg:px-2 min-h-8 lg:min-h-0 py-1 lg:py-0.5 border font-mono text-[10px] font-bold uppercase tracking-widest transition-colors shrink-0 ${
            playing
              ? 'border-amber-gold bg-amber-gold text-onyx-black'
              : 'border-white/15 bg-white/5 text-on-surface hover:border-amber-gold/60 hover:text-amber-gold'
          }`}
          aria-label={playing ? 'Pause 50-minute radar loop' : 'Play 50-minute radar loop'}
        >
          <span className="ms text-[14px] leading-none" aria-hidden="true">
            {playing ? 'pause' : 'play_arrow'}
          </span>
          {playing ? 'Pause' : 'Loop'}
        </button>

        <input
          type="range"
          min={0}
          max={LIVE_FRAME_IDX}
          step={1}
          value={frameIdx}
          onChange={(e) => {
            setPlaying(false)
            setFrameIdx(Number(e.target.value))
          }}
          aria-label="Radar loop frame"
          className="flex-1 h-1 accent-amber-gold cursor-pointer"
        />

        <button
          type="button"
          onClick={() => {
            setPlaying(false)
            setFrameIdx(LIVE_FRAME_IDX)
          }}
          className={`font-mono text-[10px] font-bold uppercase tracking-widest px-2 lg:px-1.5 min-h-8 lg:min-h-0 py-1 lg:py-0.5 border shrink-0 transition-colors ${
            offsetMin === 0 && !playing
              ? 'border-green-ais/40 text-green-ais bg-green-ais/10'
              : 'border-amber-gold/50 text-amber-gold bg-amber-gold/10 hover:bg-amber-gold/20'
          }`}
          title="Jump back to live high-res radar"
        >
          {offsetMin === 0 ? 'LIVE' : `-${offsetMin}M`}
        </button>
      </div>

      {/* Reflectivity Legend + Opacity */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <div className="flex items-center gap-2" aria-label="Radar reflectivity scale in dBZ">
          <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-variant">dBZ</span>
          <div className="flex items-center">
            {DBZ_STOPS.map((stop) => (
              <div key={stop.label} className="flex flex-col items-center">
                <span className="w-7 h-1.5 block" style={{ backgroundColor: stop.bg }} />
                <span className="font-mono text-[9px] text-on-surface-variant mt-0.5">{stop.label}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 min-w-[140px]">
          <span className="font-mono text-[10px] uppercase tracking-wider text-on-surface-variant">Opacity</span>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={radarOpacity}
            onChange={handleOpacity}
            aria-label="Radar opacity"
            className="flex-1 h-1 accent-amber-gold cursor-pointer"
          />
          <span className="font-mono text-[10px] text-amber-gold font-bold w-8 text-right">
            {Math.round(radarOpacity * 100)}%
          </span>
        </div>
      </div>
    </div>
  )
}

function MiniToggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`
        flex items-center gap-1.5 px-2.5 lg:px-2 min-h-8 lg:min-h-0 py-1 border transition-colors shrink-0
        ${active
          ? 'bg-amber-gold/15 border-amber-gold/50 text-amber-gold'
          : 'bg-white/5 border-white/10 text-on-surface-variant hover:bg-white/10 hover:text-on-surface'}
      `}
    >
      <span className="ms text-[14px] leading-none" style={{ fontVariationSettings: `'FILL' ${active ? 1 : 0}` }}>{icon}</span>
      <span className="font-mono text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">{label}</span>
    </button>
  )
}

// Atlas icon system — 8 categories on a 32×32 design grid, rendered to 64px canvas cells.
// Layout: 4 cols × 3 rows = 256×192 px atlas.
//
// Row 0: aircraft | vessel | mesh    | aprs
// Row 1: stream   | lightning | fire | camera
// Row 2: ring     | dot    | halo    | tak_client
// Row 3: train    | rf_sensor | dispatch_life | dispatch_fire
// Row 4: dispatch_medical | dispatch_hazard | dispatch_traffic | dispatch_other

export interface IconAtlasResult {
  url: string
  width: number
  height: number
  mapping: Record<string, {
    x: number; y: number; width: number; height: number
    anchorX: number; anchorY: number; mask: boolean
  }>
}

const CELL = 64
const ATLAS_SCALE = 2
const TEX_CELL = CELL * ATLAS_SCALE   // 128 px per cell → 512×1024 power-of-two HiDPI atlas

/** Shared SDF font configuration for razor-sharp deck.gl TextLayer labels and cluster counts. */
export const SHARP_TEXT_FONT = {
  sdf: true,
  fontSize: 64,
  buffer: 8,
  radius: 8,
  smoothing: 0.04,
} as const

/**
 * Sampler parameters for deck.gl IconLayers: avoids trilinearly blending into the
 * blurry 16x16 mip level when 128px atlas cells are drawn at 20-32px on 1x displays.
 */
export const SHARP_ICON_SAMPLER = {
  minFilter: 'linear' as const,
  magFilter: 'linear' as const,
  mipmapFilter: 'nearest' as const,
  lodMaxClamp: 2,
  addressModeU: 'clamp-to-edge' as const,
  addressModeV: 'clamp-to-edge' as const,
}

function cellOrigin(col: number, row: number): [number, number] {
  return [col * CELL, row * CELL]
}

function entry(col: number, row: number) {
  return {
    x: col * TEX_CELL, y: row * TEX_CELL,
    width: TEX_CELL, height: TEX_CELL,
    anchorX: TEX_CELL / 2, anchorY: TEX_CELL / 2,
    mask: true,
  }
}

export function createAtlasIcons(): IconAtlasResult {
  const canvas = document.createElement('canvas')
  canvas.width  = TEX_CELL * 4   // 512 (power of two for WebGL mipmaps)
  canvas.height = TEX_CELL * 8   // 1024 (power of two; rows 0..5 used)
  const ctx = canvas.getContext('2d')!
  ctx.scale(ATLAS_SCALE, ATLAS_SCALE)

  const W = '#ffffff'
  const B = '#000000'

  // ─── Row 0, Col 0 · AIRCRAFT — clean chevron (CoT-style) ─────────────────
  {
    const [ox, oy] = cellOrigin(0, 0)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 8)   // nose
    ctx.lineTo(ox + 46, oy + 44)  // right tip
    ctx.lineTo(ox + 32, oy + 38)  // tail notch
    ctx.lineTo(ox + 18, oy + 44)  // left tip
    ctx.closePath()
    ctx.fill()
  }

  // ─── Row 0, Col 1 · VESSEL — clean chevron (CoT-style) ───────────────────
  {
    const [ox, oy] = cellOrigin(1, 0)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 8)   // nose
    ctx.lineTo(ox + 46, oy + 44)  // right tip
    ctx.lineTo(ox + 32, oy + 38)  // tail notch
    ctx.lineTo(ox + 18, oy + 44)  // left tip
    ctx.closePath()
    ctx.fill()
  }

  // ─── Row 0, Col 2 · MESH NODE — hex chip with inner square void ───────────
  // Design guide: atlas-mesh polygon "16,4 26,10 26,22 16,28 6,22 6,10" (×2)
  // Inner void: rect x=13 y=13 w=6 h=6 (×2 → x=26 y=26 w=12 h=12)
  // NOTE: Deck.gl mask=true uses alpha only — clearRect punches a truly
  //       transparent hole so the void shows through on the map.
  {
    const [ox, oy] = cellOrigin(2, 0)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 8)   // 16,4 ×2
    ctx.lineTo(ox + 52, oy + 20)  // 26,10 ×2
    ctx.lineTo(ox + 52, oy + 44)  // 26,22 ×2
    ctx.lineTo(ox + 32, oy + 56)  // 16,28 ×2
    ctx.lineTo(ox + 12, oy + 44)  // 6,22 ×2
    ctx.lineTo(ox + 12, oy + 20)  // 6,10 ×2
    ctx.closePath()
    ctx.fill()
    // Punch transparent hole — clearRect sets alpha=0 so mask mode shows a void
    ctx.clearRect(ox + 26, oy + 26, 12, 12)
  }

  // ─── Row 0, Col 3 · APRS — stroke diamond + crosshair lines + center dot ───
  // Matches atlas-aprs SVG: outline polygon, inner crosshair, filled center dot.
  {
    const [ox, oy] = cellOrigin(3, 0)
    ctx.strokeStyle = W
    ctx.lineWidth   = 3.2   // SVG stroke-width 1.6 × scale 2
    ctx.lineJoin    = 'miter'
    ctx.lineCap     = 'square'
    // Diamond outline (SVG points 16,5 27,16 16,27 5,16 scaled ×2)
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 10)
    ctx.lineTo(ox + 54, oy + 32)
    ctx.lineTo(ox + 32, oy + 54)
    ctx.lineTo(ox + 10, oy + 32)
    ctx.closePath()
    ctx.stroke()
    // Crosshair lines (SVG: x1=16,y1=11 to 16,21 and x1=11,y1=16 to 21,16, scaled ×2)
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 22)
    ctx.lineTo(ox + 32, oy + 42)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(ox + 22, oy + 32)
    ctx.lineTo(ox + 42, oy + 32)
    ctx.stroke()
    // Center dot (SVG r=2.2 scaled ×2)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.arc(ox + 32, oy + 32, 4.4, 0, Math.PI * 2)
    ctx.fill()
  }

  // ─── Row 1, Col 0 · STREAM GAUGE — outlined tower + tick marks + water fill
  // Matches atlas-stream SVG: stroked rect, left-side ticks, filled lower portion, cap.
  {
    const [ox, oy] = cellOrigin(0, 1)
    ctx.strokeStyle = W
    ctx.lineWidth   = 3.2
    ctx.lineJoin    = 'miter'
    ctx.lineCap     = 'square'
    // Gauge tower outline (SVG rect x=9,y=5,w=14,h=22 scaled ×2)
    ctx.strokeRect(ox + 18, oy + 10, 28, 44)
    // Tick marks on left side (SVG ticks at y=11,16,21 scaled ×2 → y=22,32,42)
    ctx.beginPath()
    ctx.moveTo(ox + 18, oy + 22); ctx.lineTo(ox + 26, oy + 22)
    ctx.moveTo(ox + 18, oy + 32); ctx.lineTo(ox + 26, oy + 32)
    ctx.moveTo(ox + 18, oy + 42); ctx.lineTo(ox + 26, oy + 42)
    ctx.stroke()
    // Water level fill — lower ~37% of tower interior
    ctx.fillStyle = W
    ctx.fillRect(ox + 20, oy + 36, 24, 16)
    // Top cap (SVG rect x=13,y=3,w=6,h=2 scaled ×2)
    ctx.fillRect(ox + 26, oy +  6, 12, 4)
  }

  // ─── Row 1, Col 1 · LIGHTNING — bolt ──────────────────────────────────────
  {
    const [ox, oy] = cellOrigin(1, 1)
    ctx.fillStyle = W
    ctx.beginPath()
    // SVG M18,3 L7,18 L14,18 L12,29 L25,13 L17,13 L20,3 scaled 2× from (0,0)
    ctx.moveTo(ox + 36, oy + 6)
    ctx.lineTo(ox + 14, oy + 36)
    ctx.lineTo(ox + 28, oy + 36)
    ctx.lineTo(ox + 24, oy + 58)
    ctx.lineTo(ox + 50, oy + 26)
    ctx.lineTo(ox + 34, oy + 26)
    ctx.lineTo(ox + 40, oy + 6)
    ctx.closePath()
    ctx.fill()
  }

  // ─── Row 1, Col 2 · FIRE — flame with inner core void ────────────────────
  // Design guide: atlas-fire — flame path + inner core at 60% opacity.
  // SVG coords scaled 2× to fit 64px cell.
  // Flame: M16 3 C19 8,23 10,23 16 C23 22,19 27,16 28 C13 27,9 22,9 16
  //        C9 12,11 11,13 9 C13 13,16 13,14 9 C15 7,16 5,16 3 Z
  // Core:  M16 14 C18 17,19 19,19 22 C19 25,17 26,16 26
  //        C15 26,13 25,13 22 C13 19,14 17,16 14 Z
  // NOTE: Deck.gl mask=true reads alpha only. Use destination-out compositing
  //       at 60% to create a semi-transparent core (matches opacity="0.6").
  {
    const [ox, oy] = cellOrigin(2, 1)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 6)   // M16 3
    ctx.bezierCurveTo(ox + 38, oy + 16, ox + 46, oy + 20, ox + 46, oy + 32) // C19 8,23 10,23 16
    ctx.bezierCurveTo(ox + 46, oy + 44, ox + 38, oy + 54, ox + 32, oy + 56) // C23 22,19 27,16 28
    ctx.bezierCurveTo(ox + 26, oy + 54, ox + 18, oy + 44, ox + 18, oy + 32) // C13 27,9 22,9 16
    ctx.bezierCurveTo(ox + 18, oy + 24, ox + 22, oy + 22, ox + 26, oy + 18) // C9 12,11 11,13 9
    ctx.bezierCurveTo(ox + 26, oy + 26, ox + 32, oy + 26, ox + 28, oy + 18) // C13 13,16 13,14 9
    ctx.bezierCurveTo(ox + 30, oy + 14, ox + 32, oy + 10, ox + 32, oy + 6)  // C15 7,16 5,16 3
    ctx.closePath()
    ctx.fill()
    // Inner core — destination-out at 60% cuts alpha, matching opacity="0.6"
    // This leaves the core 40% opaque so the map shows faintly through it.
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,0.6)'
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 28)  // M16 14
    ctx.bezierCurveTo(ox + 36, oy + 34, ox + 38, oy + 38, ox + 38, oy + 44) // C18 17,19 19,19 22
    ctx.bezierCurveTo(ox + 38, oy + 50, ox + 34, oy + 52, ox + 32, oy + 52) // C19 25,17 26,16 26
    ctx.bezierCurveTo(ox + 30, oy + 52, ox + 26, oy + 50, ox + 26, oy + 44) // C15 26,13 25,13 22
    ctx.bezierCurveTo(ox + 26, oy + 38, ox + 28, oy + 34, ox + 32, oy + 28) // C13 19,14 17,16 14
    ctx.closePath()
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'  // restore default compositing
  }

  // ─── Row 1, Col 3 · CAMERA — CCTV housing + mount + lens ─────────────────
  // Design guide: body trapezoid + mount + base (all fill) + lens hole (onyx-black)
  //              + lens highlight (fill currentColor). Lens hole must be transparent
  //              in mask mode — use destination-out to punch through the camera body.
  {
    const [ox, oy] = cellOrigin(3, 1)
    ctx.fillStyle = W
    // body trapezoid
    ctx.beginPath()
    ctx.moveTo(ox + 10, oy + 22)
    ctx.lineTo(ox + 48, oy + 16)
    ctx.lineTo(ox + 48, oy + 40)
    ctx.lineTo(ox + 10, oy + 34)
    ctx.closePath()
    ctx.fill()
    ctx.fillRect(ox + 20, oy + 34, 4, 18)  // mount post
    ctx.fillRect(ox + 12, oy + 50, 20, 4)  // base
    // Lens cutout — punch transparent hole through camera body
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,1)'
    ctx.beginPath()
    ctx.arc(ox + 28, oy + 28, 7, 0, Math.PI * 2)
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
    // Lens center highlight
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.arc(ox + 28, oy + 28, 3, 0, Math.PI * 2)
    ctx.fill()
  }

  // ─── Row 2, Col 0 · RING — annulus + center dot (zoom mid) ───────────────
  // Design guide: atlas-ring = stroked circle (r=9, stroke-width=2) + filled dot (r=3)
  // Scaled ×2: stroke r=18, lineWidth=4, dot r=6.
  // Using stroke naturally leaves interior transparent — no alpha hack needed.
  {
    const [ox, oy] = cellOrigin(0, 2)
    ctx.strokeStyle = W
    ctx.lineWidth = 4        // stroke-width 2 ×2
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'square'
    ctx.beginPath()
    ctx.arc(ox + 32, oy + 32, 18, 0, Math.PI * 2)  // r=9 ×2
    ctx.stroke()
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.arc(ox + 32, oy + 32, 6, 0, Math.PI * 2)   // r=3 ×2
    ctx.fill()
  }

  // ─── Row 2, Col 1 · DOT — solid circle (zoom min) ────────────────────────
  {
    const [ox, oy] = cellOrigin(1, 2)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.arc(ox + 32, oy + 32, 16, 0, Math.PI * 2)
    ctx.fill()
  }

  // ─── Row 2, Col 2 · HALO — radial glow for special-category entities ──────
  {
    const [ox, oy] = cellOrigin(2, 2)
    const hx = ox + 32, hy = oy + 32
    const grad = ctx.createRadialGradient(hx, hy, 0, hx, hy, 30)
    grad.addColorStop(0.00, 'rgba(255,255,255,1.0)')
    grad.addColorStop(0.30, 'rgba(255,255,255,0.6)')
    grad.addColorStop(0.70, 'rgba(255,255,255,0.2)')
    grad.addColorStop(1.00, 'rgba(255,255,255,0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(ox, oy, CELL, CELL)
  }

  // ─── Row 2, Col 3 · TAK CLIENT — person silhouette (head + torso) ─────────
  // Matches CoT military symbology for a friendly ground individual (a-f-G-U-C-I).
  {
    const [ox, oy] = cellOrigin(3, 2)
    ctx.fillStyle = W
    // Head — circle
    ctx.beginPath()
    ctx.arc(ox + 32, oy + 16, 8, 0, Math.PI * 2)
    ctx.fill()
    // Torso — rounded trapezoid (shoulders wider than waist)
    ctx.beginPath()
    ctx.moveTo(ox + 18, oy + 28)   // left shoulder
    ctx.lineTo(ox + 46, oy + 28)   // right shoulder
    ctx.lineTo(ox + 40, oy + 52)   // right hip
    ctx.lineTo(ox + 24, oy + 52)   // left hip
    ctx.closePath()
    ctx.fill()
  }

  // Bus: a shorter capsule in the train marker family, pointing along bearing.
  // A small windshield cutout distinguishes road transit without a bulky pictogram.
  {
    const [ox, oy] = cellOrigin(0, 5)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.roundRect(ox + 24, oy + 17, 16, 30, 6)
    ctx.fill()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillRect(ox + 28, oy + 22, 8, 3)
    ctx.globalCompositeOperation = 'source-over'
  }

  // ─── Row 3, Col 0 · TRAIN — pill (rounded rectangle) ────────────────────────
  // Abstract pill: long axis = direction-of-travel, rotates with GTFS-RT bearing.
  // Design guide atlas-train: rect x=11 y=6 w=10 h=20 rx=5 ry=5 (32-grid ×2).
  {
    const [ox, oy] = cellOrigin(0, 3)
    ctx.fillStyle = W
    ctx.beginPath()
    // x=24 y=10 w=16 h=44 rx=8 (smoother pill shape)
    ctx.roundRect(ox + 24, oy + 10, 16, 44, 8)
    ctx.fill()
  }

  // ─── Row 3, Col 1 · RF_SENSOR — diamond with hollow center ──────────────
  {
    const [ox, oy] = cellOrigin(1, 3)
    ctx.fillStyle = W
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 8)
    ctx.lineTo(ox + 56, oy + 32)
    ctx.lineTo(ox + 32, oy + 56)
    ctx.lineTo(ox + 8,  oy + 32)
    ctx.closePath()
    ctx.fill()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 20)
    ctx.lineTo(ox + 44, oy + 32)
    ctx.lineTo(ox + 32, oy + 44)
    ctx.lineTo(ox + 20, oy + 32)
    ctx.closePath()
    ctx.fill()
    ctx.globalCompositeOperation = 'source-over'
  }

  // ─── Dispatch incidents (radio) — Scope-mark brackets + solid plate ────────
  // The brackets (from the Vertex logo) mark "heard on dispatch" — a signal,
  // not an entity. Inside, a solid plate carries the glyph knocked out of it,
  // so the icon reads as a block of colour (priority) rather than a thin
  // outline. Glyphs are drawn in the old 18..46 box and scaled onto the plate.
  const dispatchCell = (
    col: number, row: number,
    glyph: (ox: number, oy: number) => void,
    inlay?: (ox: number, oy: number) => void,
  ) => {
    const [ox, oy] = cellOrigin(col, row)
    ctx.fillStyle = W
    ctx.strokeStyle = W
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'square'
    // Brackets, box 5..59
    ctx.lineWidth = 3.4
    const a = 11, lo = 5, hi = 59
    ctx.beginPath()
    ctx.moveTo(ox + lo, oy + lo + a); ctx.lineTo(ox + lo, oy + lo); ctx.lineTo(ox + lo + a, oy + lo)
    ctx.moveTo(ox + hi - a, oy + lo); ctx.lineTo(ox + hi, oy + lo); ctx.lineTo(ox + hi, oy + lo + a)
    ctx.moveTo(ox + hi, oy + hi - a); ctx.lineTo(ox + hi, oy + hi); ctx.lineTo(ox + hi - a, oy + hi)
    ctx.moveTo(ox + lo + a, oy + hi); ctx.lineTo(ox + lo, oy + hi); ctx.lineTo(ox + lo, oy + hi - a)
    ctx.stroke()
    // Plate 15..49
    ctx.fillRect(ox + 15, oy + 15, 34, 34)
    // Glyph knocked out of the plate
    const s = 0.62
    const withGlyphSpace = (fn: () => void) => {
      ctx.save()
      ctx.translate(ox + 32, oy + 32)
      ctx.scale(s, s)
      ctx.translate(-(ox + 32), -(oy + 32))
      fn()
      ctx.restore()
    }
    ctx.globalCompositeOperation = 'destination-out'
    ctx.fillStyle = 'rgba(0,0,0,1)'
    ctx.strokeStyle = 'rgba(0,0,0,1)'
    withGlyphSpace(() => glyph(ox, oy))
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = W
    ctx.strokeStyle = W
    if (inlay) withGlyphSpace(() => inlay(ox, oy))
  }

  // Row 3, Col 2 · DISPATCH LIFE SAFETY — the logo's diamond, pip inlaid
  dispatchCell(2, 3, (ox, oy) => {
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 16); ctx.lineTo(ox + 48, oy + 32)
    ctx.lineTo(ox + 32, oy + 48); ctx.lineTo(ox + 16, oy + 32)
    ctx.closePath(); ctx.fill()
  }, (ox, oy) => ctx.fillRect(ox + 27, oy + 27, 10, 10))

  // Row 3, Col 3 · DISPATCH FIRE — flame
  dispatchCell(3, 3, (ox, oy) => {
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 16)
    ctx.bezierCurveTo(ox + 37, oy + 23, ox + 43, oy + 27, ox + 43, oy + 35)
    ctx.bezierCurveTo(ox + 43, oy + 43, ox + 37, oy + 48, ox + 32, oy + 48)
    ctx.bezierCurveTo(ox + 27, oy + 48, ox + 21, oy + 43, ox + 21, oy + 35)
    ctx.bezierCurveTo(ox + 21, oy + 29, ox + 25, oy + 27, ox + 27, oy + 23)
    ctx.bezierCurveTo(ox + 27, oy + 29, ox + 31, oy + 29, ox + 30, oy + 24)
    ctx.bezierCurveTo(ox + 31, oy + 21, ox + 32, oy + 18, ox + 32, oy + 16)
    ctx.closePath(); ctx.fill()
  })

  // Row 4, Col 0 · DISPATCH MEDICAL — square-cut cross
  dispatchCell(0, 4, (ox, oy) => {
    ctx.fillRect(ox + 27, oy + 16, 10, 32)
    ctx.fillRect(ox + 16, oy + 27, 32, 10)
  })

  // Row 4, Col 1 · DISPATCH HAZARD — triangle, "!" inlaid
  dispatchCell(1, 4, (ox, oy) => {
    ctx.beginPath()
    ctx.moveTo(ox + 32, oy + 16); ctx.lineTo(ox + 49, oy + 47); ctx.lineTo(ox + 15, oy + 47)
    ctx.closePath(); ctx.fill()
  }, (ox, oy) => {
    ctx.fillRect(ox + 29.5, oy + 28, 5, 10)
    ctx.fillRect(ox + 29.5, oy + 40, 5, 5)
  })

  // Row 4, Col 2 · DISPATCH TRAFFIC — crossed bars (collision)
  dispatchCell(2, 4, (ox, oy) => {
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.moveTo(ox + 20, oy + 20); ctx.lineTo(ox + 44, oy + 44)
    ctx.moveTo(ox + 44, oy + 20); ctx.lineTo(ox + 20, oy + 44)
    ctx.stroke()
  })

  // Row 4, Col 3 · DISPATCH OTHER — the logo's pip
  dispatchCell(3, 4, (ox, oy) => ctx.fillRect(ox + 22, oy + 22, 20, 20))

  // Row 5, Col 1 · CLUSTER BG — crisp 0px square plate backing (tinted dark onyx)
  {
    const [ox, oy] = cellOrigin(1, 5)
    ctx.fillStyle = W
    ctx.fillRect(ox + 6, oy + 6, 52, 52)
  }

  // Row 5, Col 2 · CLUSTER FRAME — Vertex Scope corner brackets + hairline square border
  {
    const [ox, oy] = cellOrigin(2, 5)
    ctx.strokeStyle = W
    ctx.lineCap = 'square'
    // Crisp subtle full square border
    ctx.globalAlpha = 0.55
    ctx.lineWidth = 2.5
    ctx.strokeRect(ox + 6, oy + 6, 52, 52)
    // Bold Scope corner brackets
    ctx.globalAlpha = 1
    ctx.lineWidth = 5
    const arm = 13
    const x0 = ox + 6, y0 = oy + 6, x1 = ox + 58, y1 = oy + 58
    ctx.beginPath()
    ctx.moveTo(x0, y0 + arm); ctx.lineTo(x0, y0); ctx.lineTo(x0 + arm, y0)
    ctx.moveTo(x1 - arm, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + arm)
    ctx.moveTo(x1, y1 - arm); ctx.lineTo(x1, y1); ctx.lineTo(x1 - arm, y1)
    ctx.moveTo(x0 + arm, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - arm)
    ctx.stroke()
  }

  return {
    url:    canvas.toDataURL(),
    width:  canvas.width,
    height: canvas.height,
    mapping: {
      aircraft:  entry(0, 0),
      vessel:    entry(1, 0),
      mesh:      entry(2, 0),
      aprs:      entry(3, 0),
      stream:    entry(0, 1),
      lightning: entry(1, 1),
      fire:      entry(2, 1),
      camera:    entry(3, 1),
      ring:       entry(0, 2),
      dot:        entry(1, 2),
      halo:       entry(2, 2),
      tak_client: entry(3, 2),
      train:      entry(0, 3),
      bus:        entry(0, 5),
      cluster_bg:    entry(1, 5),
      cluster_frame: entry(2, 5),
      rf_sensor:  entry(1, 3),
      dispatch_life:    entry(2, 3),
      dispatch_fire:    entry(3, 3),
      dispatch_medical: entry(0, 4),
      dispatch_hazard:  entry(1, 4),
      dispatch_traffic: entry(2, 4),
      dispatch_other:   entry(3, 4),
    },
  }
}

let _cache: IconAtlasResult | null = null
export function getAtlasIcons(): IconAtlasResult {
  if (!_cache) _cache = createAtlasIcons()
  return _cache
}

/**
 * One atlas icon tinted to a colour, as ImageData — for plain MapLibre maps
 * (map.addImage, pixelRatio 2) that can't read the deck.gl atlas mask.
 */
export async function atlasIconImage(name: string, color: string): Promise<ImageData | null> {
  const atlas = getAtlasIcons()
  const cell = atlas.mapping[name]
  if (!cell) return null
  const img = new Image()
  img.src = atlas.url
  await img.decode()
  const c = document.createElement('canvas')
  c.width = CELL
  c.height = CELL
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, cell.x, cell.y, cell.width, cell.height, 0, 0, CELL, CELL)
  ctx.globalCompositeOperation = 'source-in'   // keep the icon's alpha, take the colour
  ctx.fillStyle = color
  ctx.fillRect(0, 0, CELL, CELL)
  return ctx.getImageData(0, 0, CELL, CELL)
}

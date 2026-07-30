/**
 * Frosted-glass pipeline: pointer-driven glow behind a translucent panel, with a
 * Fluent-style reveal highlight running along the panel edges.
 *
 * Two rules shape the pass order:
 *  1. The form is drawn LAST, unfiltered. Every effect lives behind or around it,
 *     so glyphs stay pixel-crisp — the opposite of the old CRT pipeline, where
 *     filtering the element itself is what made text hard to read.
 *  2. Exactly ONE drawElementImage call per frame. That keeps the per-frame cost
 *     near a plain canvas draw (it animates at 60fps) and sidesteps the open
 *     question of whether filters and repeat calls behave on element draws.
 *
 * THE PART CSS CANNOT DO (the demo's centrepiece — see extractGlyphMask):
 * the focused field's glow is derived from the browser's own rasterisation of a
 * live <input>. We snapshot the field region before and after the element draw,
 * diff the two, and recover the glyph coverage the text engine produced — for
 * text the user is typing right now, in a real focused input, including its
 * caret-time layout, kerning and subpixel antialiasing. That mask then becomes a
 * *light source*: it blooms outward to illuminate the surrounding glass, and gets
 * refilled with a specular gradient so the letters read as lit glass.
 *
 * CSS has no operation that reads back its own rendered output. text-shadow can
 * only smear a colour it already knows; background-clip:text does not apply to
 * the value text of an <input> at all; and no filter can make one element's glyph
 * coverage light up a sibling's backdrop. Reading pixels the layout engine just
 * produced and feeding them back into the composite is only possible because the
 * element is drawn into a canvas we own.
 */

export interface GlassPaintOptions {
  /** Canvas-local device-px rect of the glass panel (the form's box). */
  panelRect: DOMRect | null
  /** Canvas-local device-px rect of the focused control, or null. */
  focusRect: DOMRect | null
  /** Canvas-local device-px pointer position, already eased. */
  pointer: { x: number; y: number }
  /** performance.now(), drives the idle orb drift. */
  time: number
  reducedMotion: boolean
}

interface Palette {
  bg: string
  orb1: string
  orb2: string
  orb3: string
  glassScrim: string
  glassTint: string
  sheen: string
  edge: string
  edgeBase: string
  focus: string
}

// The glow is blurred anyway, so rendering it at half resolution costs a quarter
// of the fill and blur work and looks identical.
const GLOW_SCALE = 0.5
const PANEL_RADIUS_CSS = 20
const REVEAL_REACH_CSS = 320
const REFRACTION_BLUR_CSS = 22
const REFRACTION_MAGNIFY = 1.12
// Tuned against measured WCAG contrast of --g-ink over the panel interior, not by eye.
const REFRACTION_ALPHA = 0.34
const GRAIN_TILE = 128
const GRAIN_ALPHA = 0.035

const FIELD_RADIUS_CSS = 12
// Inner neon: three blurred strokes of the field outline, clipped to its interior so
// the falloff lands inside the box instead of bleeding onto the panel.
const INNER_NEON_LAYERS = [
  { blur: 4, width: 1.2, alpha: 0.9 },
  { blur: 13, width: 2.4, alpha: 0.5 },
  { blur: 28, width: 3.5, alpha: 0.28 },
]
// Glyph-derived light. Threshold discards the field's own translucent fill and
// border from the before/after diff, leaving text coverage; gain lifts the
// antialiased edges back up after thresholding.
const GLYPH_DIFF_THRESHOLD = 38
const GLYPH_DIFF_GAIN = 1.9
// The tightest pass is deliberately the weakest: light landing within a pixel or
// two of a glyph raises the local background and eats the text's own contrast.
// Measured glyph-vs-halo sat at 4.47 with this at 0.55, just under AA.
const GLYPH_BLOOM = [
  { blur: 3, alpha: 0.4 },
  { blur: 9, alpha: 0.38 },
  { blur: 20, alpha: 0.24 },
]
// Glass shading of the glyphs themselves. --g-ink is already near-white, so any
// additive pass clips the letters to flat white and destroys the modelling. The
// depth therefore comes from DARKENING the lower body of each glyph, with only a
// narrow additive rim on top and coloured light bleeding up from the field's neon.
const GLYPH_SHADE_ALPHA = 0.62 // darkens lower glyph body
const GLYPH_RIM_ALPHA = 0.45 // bright top edge
const GLYPH_UNDERGLOW_ALPHA = 0.5 // focus colour reflected up into the glass
// Cools the raw near-white ink so the letters read as tinted glass rather than paint.
// Applied with 'multiply', which cannot brighten, so it costs little contrast.
const GLYPH_TINT = '#A9C4F5'
const GLYPH_TINT_ALPHA = 0.45
// Transmission: the drifting orb glow drawn THROUGH the glyph coverage, so the
// letters behave like windows onto the light behind the glass and change as it
// moves. This is the part that makes them read as glass instead of white paint.
const GLYPH_TRANSMISSION_ALPHA = 0.55

// Ambient glow falloff so the canvas never shows a hard rectangular cut: a radial
// wash plus a fade on each side, both painted in the page background colour.
const VIGNETTE_INNER = 0.26 // fraction of min(w,h) left untouched
const EDGE_FADE_CSS = 84

function readVar(ctx: CanvasRenderingContext2D, name: string, fallback: string): string {
  const value = getComputedStyle(ctx.canvas).getPropertyValue(name).trim()
  return value || fallback
}

// Read every colour from CSS custom properties each frame: editing one in DevTools
// then repaints the canvas live, which is the point of the demo.
function readPalette(ctx: CanvasRenderingContext2D): Palette {
  return {
    bg: readVar(ctx, '--g-bg', '#07080C'),
    orb1: readVar(ctx, '--g-orb-1', '#7C5CFF'),
    orb2: readVar(ctx, '--g-orb-2', '#22D3EE'),
    orb3: readVar(ctx, '--g-orb-3', '#F472B6'),
    glassScrim: readVar(ctx, '--g-glass-scrim', 'rgba(7,8,12,0.72)'),
    glassTint: readVar(ctx, '--g-glass-tint', 'rgba(255,255,255,0.05)'),
    sheen: readVar(ctx, '--g-sheen', 'rgba(255,255,255,0.10)'),
    edge: readVar(ctx, '--g-edge', '#A9B4FF'),
    edgeBase: readVar(ctx, '--g-edge-base', 'rgba(255,255,255,0.12)'),
    focus: readVar(ctx, '--g-focus', '#9C8CFF'),
  }
}

export function createGlassPainter() {
  let glow: OffscreenCanvas | null = null
  let glowCtx: OffscreenCanvasRenderingContext2D | null = null
  let grainTile: OffscreenCanvas | null = null
  let grain: CanvasPattern | null = null
  let mask: OffscreenCanvas | null = null
  let maskCtx: OffscreenCanvasRenderingContext2D | null = null
  let tint: OffscreenCanvas | null = null
  let tintCtx: OffscreenCanvasRenderingContext2D | null = null
  let spec: OffscreenCanvas | null = null
  let specCtx: OffscreenCanvasRenderingContext2D | null = null

  // Three distinct surfaces on purpose: `mask` holds white glyph coverage, `tint`
  // the colourised copy used for the bloom, `spec` the specular refill. Sharing one
  // would clobber a mask still needed later in the same frame.
  function ensureMask(w: number, h: number) {
    if (!mask || mask.width !== w || mask.height !== h) {
      mask = new OffscreenCanvas(w, h)
      maskCtx = mask.getContext('2d')
      tint = new OffscreenCanvas(w, h)
      tintCtx = tint.getContext('2d')
      spec = new OffscreenCanvas(w, h)
      specCtx = spec.getContext('2d')
    }
    return maskCtx && tintCtx && specCtx ? { maskCtx, tintCtx, specCtx } : null
  }

  function ensureGlow(width: number, height: number) {
    const w = Math.max(1, Math.round(width * GLOW_SCALE))
    const h = Math.max(1, Math.round(height * GLOW_SCALE))
    if (!glow || glow.width !== w || glow.height !== h) {
      glow = new OffscreenCanvas(w, h)
      glowCtx = glow.getContext('2d')
    }
    return glowCtx
  }

  function ensureGrain(ctx: CanvasRenderingContext2D) {
    if (grain) return grain
    grainTile = new OffscreenCanvas(GRAIN_TILE, GRAIN_TILE)
    const tileCtx = grainTile.getContext('2d')
    if (!tileCtx) return null
    const image = tileCtx.createImageData(GRAIN_TILE, GRAIN_TILE)
    for (let i = 0; i < image.data.length; i += 4) {
      image.data[i] = 255
      image.data[i + 1] = 255
      image.data[i + 2] = 255
      image.data[i + 3] = Math.random() * 255
    }
    tileCtx.putImageData(image, 0, 0)
    grain = ctx.createPattern(grainTile, 'repeat')
    return grain
  }

  function paintGlow(gctx: OffscreenCanvasRenderingContext2D, w: number, h: number, o: GlassPaintOptions, p: Palette) {
    gctx.clearRect(0, 0, w, h)
    gctx.globalCompositeOperation = 'lighter'

    // Frozen at t=0 under reduced motion: composition still reacts to the pointer,
    // it just stops drifting on its own.
    const t = o.reducedMotion ? 0 : o.time / 1000
    const span = Math.min(w, h)

    // Clamp only the pointer-driven orb's centre, keeping its bright core away from
    // the bitmap edge where the falloff would otherwise be sliced off. The edge
    // reveal still uses the true pointer, so the border highlight stays accurate.
    const inset = span * 0.22
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

    const orbs = [
      // Locked to the eased pointer — the light source the user actually steers.
      {
        x: clamp(o.pointer.x * GLOW_SCALE, inset, w - inset),
        y: clamp(o.pointer.y * GLOW_SCALE, inset, h - inset),
        r: span * 0.78,
        color: p.orb1,
        alpha: 0.58,
      },
      {
        x: w * (0.5 + 0.30 * Math.sin(t * 0.23)),
        y: h * (0.34 + 0.20 * Math.cos(t * 0.31)),
        r: span * 0.70,
        color: p.orb2,
        alpha: 0.40,
      },
      {
        x: w * (0.5 + 0.34 * Math.cos(t * 0.17 + 1.7)),
        y: h * (0.70 + 0.22 * Math.sin(t * 0.21 + 0.6)),
        r: span * 0.60,
        color: p.orb3,
        alpha: 0.32,
      },
    ]

    for (const orb of orbs) {
      const gradient = gctx.createRadialGradient(orb.x, orb.y, 0, orb.x, orb.y, orb.r)
      gradient.addColorStop(0, orb.color)
      gradient.addColorStop(1, 'transparent')
      gctx.globalAlpha = orb.alpha
      gctx.fillStyle = gradient
      gctx.fillRect(0, 0, w, h)
    }

    gctx.globalAlpha = 1
    gctx.globalCompositeOperation = 'source-over'
  }

  /**
   * Sinks the ambient glow into the background towards every border, so the canvas
   * has no visible rectangular boundary however the pointer moves. A radial wash
   * handles the corners; per-side fades cover the edge midpoints, which sit inside
   * the radial's outer radius and would otherwise stay lit.
   */
  function paintEdgeFalloff(ctx: CanvasRenderingContext2D, width: number, height: number, p: Palette, dpr: number) {
    const cx = width / 2
    const cy = height / 2
    const inner = Math.min(width, height) * VIGNETTE_INNER
    const outer = Math.hypot(width, height) / 2

    const radial = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer)
    radial.addColorStop(0, 'transparent')
    radial.addColorStop(0.55, 'transparent')
    radial.addColorStop(1, p.bg)
    ctx.fillStyle = radial
    ctx.fillRect(0, 0, width, height)

    const fade = Math.min(EDGE_FADE_CSS * dpr, Math.min(width, height) / 2)
    const sides: Array<[number, number, number, number, number, number]> = [
      [0, 0, 0, fade, width, fade], // top
      [0, height, 0, height - fade, width, fade], // bottom
      [0, 0, fade, 0, fade, height], // left
      [width, 0, width - fade, 0, fade, height], // right
    ]
    for (const [x0, y0, x1, y1, w, h] of sides) {
      const g = ctx.createLinearGradient(x0, y0, x1, y1)
      g.addColorStop(0, p.bg)
      g.addColorStop(1, 'transparent')
      ctx.fillStyle = g
      ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), w, h)
    }
  }

  /**
   * Soft neon inside the focused field. Drawn before the element so it sits behind
   * the field's own translucent fill and its text — light coming from within the
   * glass, not a ring bolted to the outside.
   */
  function paintInnerNeon(ctx: CanvasRenderingContext2D, fr: DOMRect, p: Palette, dpr: number) {
    const radius = FIELD_RADIUS_CSS * dpr
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(fr.x, fr.y, fr.width, fr.height, radius)
    ctx.clip()

    // A faint wash first so the whole interior lifts, not just the rim.
    const wash = ctx.createLinearGradient(0, fr.y, 0, fr.y + fr.height)
    wash.addColorStop(0, p.focus)
    wash.addColorStop(1, 'transparent')
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = 0.12
    ctx.fillStyle = wash
    ctx.fillRect(fr.x, fr.y, fr.width, fr.height)

    // Blurred outline strokes: the clip keeps only the half of each blur that falls
    // inside the box, which is what makes it read as an inner glow.
    ctx.strokeStyle = p.focus
    ctx.shadowColor = p.focus
    for (const layer of INNER_NEON_LAYERS) {
      ctx.globalAlpha = layer.alpha
      ctx.lineWidth = layer.width * dpr
      ctx.shadowBlur = layer.blur * dpr
      ctx.beginPath()
      ctx.roundRect(fr.x, fr.y, fr.width, fr.height, radius)
      ctx.stroke()
    }

    ctx.shadowBlur = 0
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.restore()
  }

  /**
   * Recover glyph coverage by diffing the field region across the element draw.
   * `before` is the glass as we painted it; `after` additionally contains whatever
   * the browser rasterised for the live <input> — its value text, caret and all.
   * The difference is the text engine's own output, which nothing in CSS exposes.
   */
  function extractGlyphMask(before: ImageData, after: ImageData, w: number, h: number, colour: string) {
    const surfaces = ensureMask(w, h)
    if (!surfaces) return null
    const { maskCtx: mc, tintCtx: tc } = surfaces

    const out = mc.createImageData(w, h)
    let hit = 0
    for (let i = 0; i < out.data.length; i += 4) {
      const d = Math.max(
        Math.abs(after.data[i]! - before.data[i]!),
        Math.abs(after.data[i + 1]! - before.data[i + 1]!),
        Math.abs(after.data[i + 2]! - before.data[i + 2]!),
      )
      const a = d <= GLYPH_DIFF_THRESHOLD ? 0 : Math.min(255, (d - GLYPH_DIFF_THRESHOLD) * GLYPH_DIFF_GAIN)
      if (a > 0) hit++
      out.data[i] = 255
      out.data[i + 1] = 255
      out.data[i + 2] = 255
      out.data[i + 3] = a
    }
    if (!hit) return null // empty field: nothing to light up
    mc.putImageData(out, 0, 0)

    // Colourised copy for the bloom; the white original stays for the specular pass.
    tc.clearRect(0, 0, w, h)
    tc.globalCompositeOperation = 'source-over'
    tc.drawImage(mask!, 0, 0)
    tc.globalCompositeOperation = 'source-in'
    tc.fillStyle = colour
    tc.fillRect(0, 0, w, h)
    tc.globalCompositeOperation = 'source-over'

    return { white: mask!, coloured: tint! }
  }

  /**
   * Make the glyphs act like lit glass: bloom the coloured mask outward so the text
   * illuminates the field around it, then model the letters themselves with three
   * gradient passes confined to the glyph coverage.
   */
  function paintGlyphLight(
    ctx: CanvasRenderingContext2D,
    fr: DOMRect,
    region: { x: number; y: number; w: number; h: number },
    masks: { white: OffscreenCanvas; coloured: OffscreenCanvas },
    p: Palette,
    dpr: number,
  ) {
    const surfaces = ensureMask(region.w, region.h)

    // Paints `stops` through the glyph mask, so the gradient only ever touches
    // pixels the text engine actually covered.
    const shade = (stops: Array<[number, string]>, mode: GlobalCompositeOperation, alpha: number) => {
      if (!surfaces) return
      const sc = surfaces.specCtx
      sc.globalCompositeOperation = 'source-over'
      sc.clearRect(0, 0, region.w, region.h)
      sc.drawImage(masks.white, 0, 0)
      sc.globalCompositeOperation = 'source-in'
      const g = sc.createLinearGradient(0, 0, 0, region.h)
      for (const [offset, colour] of stops) g.addColorStop(offset, colour)
      sc.fillStyle = g
      sc.fillRect(0, 0, region.w, region.h)
      sc.globalCompositeOperation = 'source-over'

      ctx.globalCompositeOperation = mode
      ctx.globalAlpha = alpha
      ctx.drawImage(sc.canvas, region.x, region.y)
    }

    ctx.save()
    ctx.beginPath()
    ctx.roundRect(fr.x, fr.y, fr.width, fr.height, FIELD_RADIUS_CSS * dpr)
    ctx.clip()

    // 1. The text lights the field around it.
    ctx.globalCompositeOperation = 'lighter'
    for (const pass of GLYPH_BLOOM) {
      ctx.filter = `blur(${pass.blur * dpr}px)`
      ctx.globalAlpha = pass.alpha
      ctx.drawImage(masks.coloured, region.x, region.y)
    }
    ctx.filter = 'none'

    // 2. Cool the ink. Straight --g-ink is near-white and reads as paint; multiply
    //    shifts it towards tinted glass and cannot brighten, so it barely costs
    //    contrast.
    shade([[0, GLYPH_TINT], [1, GLYPH_TINT]], 'multiply', GLYPH_TINT_ALPHA)

    // 3. Body shading: darken downward so the letters have thickness. Drawn
    //    source-over because additive light cannot darken anything.
    shade(
      [
        [0, 'rgba(4,6,12,0)'],
        [0.4, 'rgba(4,6,12,0.18)'],
        [1, 'rgba(4,6,12,0.9)'],
      ],
      'source-over',
      GLYPH_SHADE_ALPHA,
    )

    // 4. Transmission: the live orb glow, sampled from behind this exact field and
    //    drawn through the glyph coverage. The interior of every letter now carries
    //    the moving light from behind the glass, so the text changes as the glow
    //    drifts — the letters are windows, not fills.
    if (surfaces && glow) {
      const sc = surfaces.specCtx
      sc.globalCompositeOperation = 'source-over'
      sc.clearRect(0, 0, region.w, region.h)
      sc.drawImage(
        glow,
        region.x * GLOW_SCALE,
        region.y * GLOW_SCALE,
        region.w * GLOW_SCALE,
        region.h * GLOW_SCALE,
        0,
        0,
        region.w,
        region.h,
      )
      // Keep the glow only where the text engine put ink.
      sc.globalCompositeOperation = 'destination-in'
      sc.drawImage(masks.white, 0, 0)
      sc.globalCompositeOperation = 'source-over'

      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = GLYPH_TRANSMISSION_ALPHA
      ctx.drawImage(sc.canvas, region.x, region.y)
    }

    // 5. Narrow specular rim along the top edge only.
    shade(
      [
        [0, 'rgba(255,255,255,0.9)'],
        [0.28, 'rgba(255,255,255,0)'],
        [1, 'rgba(255,255,255,0)'],
      ],
      'lighter',
      GLYPH_RIM_ALPHA,
    )

    // 6. Focus colour reflected up into the underside — this is what visually ties
    //    the letters to the field's inner neon.
    shade(
      [
        [0, 'transparent'],
        [0.55, 'transparent'],
        [1, p.focus],
      ],
      'lighter',
      GLYPH_UNDERGLOW_ALPHA,
    )

    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    ctx.restore()
  }

  function paintEdges(
    ctx: CanvasRenderingContext2D,
    panel: DOMRect,
    radius: number,
    o: GlassPaintOptions,
    p: Palette,
    dpr: number,
  ) {
    const inset = dpr / 2
    const trace = () => {
      ctx.beginPath()
      ctx.roundRect(panel.x + inset, panel.y + inset, panel.width - dpr, panel.height - dpr, radius)
    }

    ctx.save()

    // Always-on hairline so the panel has an edge even far from the cursor.
    trace()
    ctx.lineWidth = dpr
    ctx.strokeStyle = p.edgeBase
    ctx.stroke()

    // Fluent reveal: only the stretch of border near the pointer lights up, because
    // the gradient is centred on the pointer and fades to transparent.
    const reveal = ctx.createRadialGradient(o.pointer.x, o.pointer.y, 0, o.pointer.x, o.pointer.y, REVEAL_REACH_CSS * dpr)
    reveal.addColorStop(0, p.edge)
    reveal.addColorStop(1, 'transparent')
    trace()
    ctx.globalCompositeOperation = 'lighter'
    ctx.lineWidth = 1.6 * dpr
    ctx.strokeStyle = reveal
    ctx.stroke()

    ctx.restore()
  }

  return function glassPaint(
    ctx: CanvasRenderingContext2D,
    el: HTMLElement,
    o: GlassPaintOptions,
  ): DOMMatrix | null {
    const width = ctx.canvas.width
    const height = ctx.canvas.height
    const dpr = window.devicePixelRatio || 1
    const p = readPalette(ctx)

    ctx.reset()
    ctx.fillStyle = p.bg
    ctx.fillRect(0, 0, width, height)

    const gctx = ensureGlow(width, height)
    if (gctx && glow) {
      paintGlow(gctx, glow.width, glow.height, o, p)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = 0.8
      ctx.drawImage(glow, 0, 0, width, height)
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'

      // Immediately after the ambient wash and before the panel, so the glass itself
      // is never dimmed by the falloff.
      paintEdgeFalloff(ctx, width, height, p, dpr)
    }

    const panel = o.panelRect
    if (panel && panel.width > 0 && glow) {
      const radius = PANEL_RADIUS_CSS * dpr

      ctx.save()
      ctx.beginPath()
      ctx.roundRect(panel.x, panel.y, panel.width, panel.height, radius)
      ctx.clip()

      // Scrim first. Real frosted glass attenuates what is behind it, so the panel
      // interior must end up DARKER than the open glow around it — otherwise the
      // light piles up under the text and contrast collapses.
      ctx.fillStyle = p.glassScrim
      ctx.fillRect(panel.x, panel.y, panel.width, panel.height)

      // Refraction: the same glow, blurred and slightly magnified, so the light
      // behind the panel reads as bent rather than merely dimmed. Kept at a low
      // alpha over the scrim — enough to colour the glass, not enough to wash out
      // the type. The blur runs on our own offscreen bitmap, never on the element.
      const k = REFRACTION_MAGNIFY
      ctx.filter = `blur(${REFRACTION_BLUR_CSS * dpr}px)`
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = REFRACTION_ALPHA
      ctx.drawImage(glow, (width - width * k) / 2, (height - height * k) / 2, width * k, height * k)
      ctx.filter = 'none'
      ctx.globalAlpha = 1
      ctx.globalCompositeOperation = 'source-over'

      ctx.fillStyle = p.glassTint
      ctx.fillRect(panel.x, panel.y, panel.width, panel.height)

      const pattern = ensureGrain(ctx)
      if (pattern) {
        ctx.globalAlpha = GRAIN_ALPHA
        ctx.fillStyle = pattern
        ctx.fillRect(panel.x, panel.y, panel.width, panel.height)
        ctx.globalAlpha = 1
      }

      const sheenHeight = Math.min(panel.height, 180 * dpr)
      const sheen = ctx.createLinearGradient(0, panel.y, 0, panel.y + sheenHeight)
      sheen.addColorStop(0, p.sheen)
      sheen.addColorStop(1, 'transparent')
      ctx.fillStyle = sheen
      ctx.fillRect(panel.x, panel.y, panel.width, sheenHeight)

      ctx.restore()

      paintEdges(ctx, panel, radius, o, p, dpr)
    }

    // Soft neon inside the focused field, behind the text that is about to be drawn.
    if (o.focusRect) paintInnerNeon(ctx, o.focusRect, p, dpr)

    // Snapshot the field interior while it still holds only our own painting. The
    // element draw lands on top of it, and the difference is the browser's glyph
    // rasterisation — see extractGlyphMask.
    let before: ImageData | null = null
    let region: { x: number; y: number; w: number; h: number } | null = null
    if (o.focusRect) {
      const pad = 3 * dpr // skip the field's own border, which is not text
      const x = Math.max(0, Math.round(o.focusRect.x + pad))
      const y = Math.max(0, Math.round(o.focusRect.y + pad))
      const w = Math.min(width - x, Math.round(o.focusRect.width - pad * 2))
      const h = Math.min(height - y, Math.round(o.focusRect.height - pad * 2))
      if (w > 0 && h > 0) {
        region = { x, y, w, h }
        before = ctx.getImageData(x, y, w, h)
      }
    }

    // The form, clean and last: readable text, and the transform we sync back.
    ctx.filter = 'none'
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    const transform = ctx.drawElementImage(el, 0, 0)

    if (o.focusRect && before && region) {
      const after = ctx.getImageData(region.x, region.y, region.w, region.h)
      const masks = extractGlyphMask(before, after, region.w, region.h, p.focus)
      if (masks) paintGlyphLight(ctx, o.focusRect, region, masks, p, dpr)
    }

    return transform
  }
}

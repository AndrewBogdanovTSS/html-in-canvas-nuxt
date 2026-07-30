import type { Ref } from 'vue'

export type PaintFn = (ctx: CanvasRenderingContext2D, el: HTMLElement) => DOMMatrix | null

// drawElementImage throws until the browser has recorded an initial snapshot of
// the target, which takes a frame or two after mount. Retry a bounded number of
// frames, then give up loudly — an unbounded silent retry hides real errors
// (e.g. passing an element that is not a direct child of the canvas) behind an
// invisible form, since canvas children never render unless they are drawn.
const MAX_SNAPSHOT_RETRIES = 60

/**
 * Wires a DOM element into a <canvas layoutsubtree> host: sizing, the paint
 * loop, and transform sync. `onPaint` must be a pure draw function — this
 * composable owns every side effect (canvas backing-store size, style.transform,
 * observer lifecycle) so callers never touch the DOM directly.
 *
 * `el` MUST be a direct child of `canvas`: the spec requires the drawn element
 * to be a direct child in the most recent rendering update. Descendants deeper
 * than one level throw. Draw the wrapper, not what is inside it.
 */
export interface HtmlInCanvasOptions {
  /**
   * While true, drive a paint every frame. The browser only fires `paint` when
   * canvas children change, so anything animated in JS (a drifting glow, an eased
   * pointer) needs this — the browser has no idea that state exists.
   */
  animate?: Ref<boolean>
}

export function useHtmlInCanvas(
  canvas: Ref<HTMLCanvasElement | null>,
  el: Ref<HTMLElement | null>,
  onPaint: PaintFn,
  options: HtmlInCanvasOptions = {},
) {
  let ctx: CanvasRenderingContext2D | null = null
  let resizeObserver: ResizeObserver | null = null
  let paintHandler: ((ev: PaintEvent) => void) | null = null
  let frame = 0
  let retries = 0

  const paint = () => {
    const canvasNode = canvas.value
    const targetEl = el.value
    if (!ctx || !canvasNode || !targetEl) return

    if (import.meta.dev && targetEl.parentElement !== canvasNode) {
      console.error(
        '[useHtmlInCanvas] target must be a direct child of the <canvas>; got parent',
        targetEl.parentElement,
      )
    }

    try {
      const transform = onPaint(ctx, targetEl)
      if (transform) targetEl.style.transform = transform.toString()
      retries = 0
    } catch (error) {
      if (retries >= MAX_SNAPSHOT_RETRIES) {
        console.error('[useHtmlInCanvas] paint failed, giving up after retries:', error)
        return
      }
      retries += 1
      requestAnimationFrame(() => canvasNode.requestPaint())
    }
  }

  const requestPaint = () => canvas.value?.requestPaint()

  onMounted(async () => {
    const canvasNode = canvas.value
    if (!canvasNode) return

    ctx = canvasNode.getContext('2d')
    if (!ctx || !('drawElementImage' in ctx)) return

    // Self-hosted webfonts must be ready before the first snapshot, or the
    // pipeline rasterizes fallback-font metrics and the first frame glitches.
    await document.fonts.ready

    paintHandler = () => paint()
    canvasNode.addEventListener('paint', paintHandler)

    resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return
      const devicePixelBox = entry.devicePixelContentBoxSize?.[0]
      if (devicePixelBox) {
        canvasNode.width = devicePixelBox.inlineSize
        canvasNode.height = devicePixelBox.blockSize
      } else {
        const dpr = window.devicePixelRatio || 1
        canvasNode.width = Math.round(entry.contentRect.width * dpr)
        canvasNode.height = Math.round(entry.contentRect.height * dpr)
      }
      canvasNode.requestPaint()
    })
    resizeObserver.observe(canvasNode, { box: 'device-pixel-content-box' })

    if (options.animate) {
      const tick = () => {
        canvasNode.requestPaint()
        frame = requestAnimationFrame(tick)
      }
      watch(
        options.animate,
        (on) => {
          if (on && !frame) frame = requestAnimationFrame(tick)
          if (!on && frame) {
            cancelAnimationFrame(frame)
            frame = 0
          }
        },
        { immediate: true },
      )
    }

    canvasNode.requestPaint()
  })

  onScopeDispose(() => {
    if (canvas.value && paintHandler) canvas.value.removeEventListener('paint', paintHandler)
    resizeObserver?.disconnect()
    if (frame) cancelAnimationFrame(frame)
  })

  return { requestPaint }
}

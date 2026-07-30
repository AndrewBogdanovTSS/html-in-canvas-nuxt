// Declaration merging for the WICG HTML-in-Canvas proposal.
// Not yet in lib.dom.d.ts — implemented behind chrome://flags/#canvas-draw-element (M148+).
// Spec: https://wicg.github.io/html-in-canvas/
export {}

declare global {
  interface PaintEvent extends Event {
    readonly changedElements: ReadonlyArray<Element>
  }

  interface CanvasRenderingContext2D {
    /**
     * Draws a canvas child element into the canvas and returns the CSS transform
     * to apply to `element.style.transform` to keep its DOM position in sync.
     * Throws if called before an initial snapshot of `element` has been recorded
     * (i.e. before the browser has laid out and painted it at least once).
     */
    drawElementImage(element: Element, dx: number, dy: number): DOMMatrix | null
    drawElementImage(
      element: Element,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ): DOMMatrix | null
    drawElementImage(
      element: Element,
      sx: number,
      sy: number,
      sw: number,
      sh: number,
      dx: number,
      dy: number,
      dw: number,
      dh: number,
    ): DOMMatrix | null
  }

  interface HTMLCanvasElement {
    /** Reflects the `layoutsubtree` content attribute. */
    layoutSubtree: boolean
    /** Fires `paint` once even if no canvas children changed, analogous to requestAnimationFrame. */
    requestPaint(): void
    onpaint: ((this: HTMLCanvasElement, ev: PaintEvent) => unknown) | null

    addEventListener<K extends 'paint'>(
      type: K,
      listener: (this: HTMLCanvasElement, ev: PaintEvent) => unknown,
      options?: boolean | AddEventListenerOptions,
    ): void
    removeEventListener<K extends 'paint'>(
      type: K,
      listener: (this: HTMLCanvasElement, ev: PaintEvent) => unknown,
      options?: boolean | EventListenerOptions,
    ): void
  }

  interface HTMLCanvasElementEventMap {
    paint: PaintEvent
  }
}

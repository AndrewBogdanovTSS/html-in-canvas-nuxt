<script setup lang="ts">
import { createGlassPainter } from '~/composables/useGlassPipeline'

const canvasEl = useTemplateRef<HTMLCanvasElement>('canvas')
// The teleport target is also the element we draw: the spec requires the drawn
// element to be a direct child of the <canvas>, so the form inside it is drawn
// as part of this wrapper's snapshot rather than on its own.
const hostEl = useTemplateRef<HTMLDivElement>('host')

// SSR and the first client render must agree, or hydration mismatches.
const supported = ref(false)
const reducedMotion = ref(false)
const animate = computed(() => supported.value && !reducedMotion.value)

const focusedEl = shallowRef<HTMLElement | null>(null)
const accent = ref<'violet' | 'cyan'>('violet')

// Plain objects, not refs: these change every frame and nothing in the template
// reads them, so reactivity would only cost re-renders.
const pointerTarget = { x: 0, y: 0 }
const pointer = { x: 0, y: 0 }
let pointerSeeded = false

const paintGlass = createGlassPainter()

/** The glass panel is whatever the teleport dropped in — no coupling to GlassForm. */
function panelElement(): HTMLElement | null {
  return (hostEl.value?.firstElementChild as HTMLElement | null) ?? null
}

function toDeviceRect(target: HTMLElement | null, canvas: HTMLCanvasElement | null): DOMRect | null {
  if (!target || !canvas) return null
  const dpr = window.devicePixelRatio || 1
  const canvasRect = canvas.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  return new DOMRect(
    (targetRect.x - canvasRect.x) * dpr,
    (targetRect.y - canvasRect.y) * dpr,
    targetRect.width * dpr,
    targetRect.height * dpr,
  )
}

function onPaint(ctx: CanvasRenderingContext2D, el: HTMLElement): DOMMatrix | null {
  const canvas = canvasEl.value
  const dpr = window.devicePixelRatio || 1

  if (!pointerSeeded && canvas) {
    const rect = canvas.getBoundingClientRect()
    pointerTarget.x = pointer.x = rect.width / 2
    pointerTarget.y = pointer.y = rect.height / 2
    pointerSeeded = true
  }

  // Ease toward the cursor instead of snapping to it: the lag is what makes the
  // light feel like it has mass.
  const ease = reducedMotion.value ? 1 : 0.14
  pointer.x += (pointerTarget.x - pointer.x) * ease
  pointer.y += (pointerTarget.y - pointer.y) * ease

  return paintGlass(ctx, el, {
    panelRect: toDeviceRect(panelElement(), canvas),
    focusRect: toDeviceRect(focusedEl.value, canvas),
    pointer: { x: pointer.x * dpr, y: pointer.y * dpr },
    time: performance.now(),
    reducedMotion: reducedMotion.value,
  })
}

const { requestPaint } = useHtmlInCanvas(canvasEl, hostEl, onPaint, { animate })

function movePointer(event: PointerEvent) {
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  pointerTarget.x = event.clientX - rect.left
  pointerTarget.y = event.clientY - rect.top
  // With the rAF loop off (reduced motion) the pointer still needs to paint.
  if (!animate.value) requestPaint()
}

function recentrePointer() {
  const canvas = canvasEl.value
  if (!canvas) return
  const rect = canvas.getBoundingClientRect()
  pointerTarget.x = rect.width / 2
  pointerTarget.y = rect.height / 2
  if (!animate.value) requestPaint()
}

function handleFocusIn(event: FocusEvent) {
  focusedEl.value = event.target as HTMLElement
  if (!animate.value) requestPaint()
}

function handleFocusOut() {
  focusedEl.value = null
  if (!animate.value) requestPaint()
}

function toggleAccent() {
  accent.value = accent.value === 'violet' ? 'cyan' : 'violet'
  if (accent.value === 'cyan') document.documentElement.dataset.glassAccent = 'cyan'
  else delete document.documentElement.dataset.glassAccent
  if (!animate.value) requestPaint()
}

let motionQuery: MediaQueryList | null = null
function syncReducedMotion(event: MediaQueryListEvent | MediaQueryList) {
  reducedMotion.value = event.matches
}

onMounted(() => {
  const ctx = canvasEl.value?.getContext('2d')
  supported.value = !!ctx && 'drawElementImage' in ctx

  motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
  syncReducedMotion(motionQuery)
  motionQuery.addEventListener('change', syncReducedMotion)

  // focusin/focusout bubble, so listening on the wrapper covers every control the
  // form teleports in — no coupling to GlassForm's internals.
  hostEl.value?.addEventListener('focusin', handleFocusIn)
  hostEl.value?.addEventListener('focusout', handleFocusOut)
})

onScopeDispose(() => {
  hostEl.value?.removeEventListener('focusin', handleFocusIn)
  hostEl.value?.removeEventListener('focusout', handleFocusOut)
  motionQuery?.removeEventListener('change', syncReducedMotion)
})
</script>

<template>
  <div class="glass-stage">
    <canvas
      ref="canvas"
      layoutsubtree
      :class="supported ? 'glass-surface' : 'glass-surface-collapsed'"
      @pointermove="movePointer"
      @pointerleave="recentrePointer"
    >
      <div id="glass-host" ref="host" class="glass-host" />
    </canvas>

    <Teleport to="#glass-host" defer :disabled="!supported">
      <GlassForm />
    </Teleport>

    <button v-if="supported" type="button" class="glass-toggle" @click="toggleAccent">
      {{ accent === 'violet' ? 'Cyan accent' : 'Violet accent' }}
    </button>
  </div>
</template>

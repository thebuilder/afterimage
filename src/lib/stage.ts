import { frame, surface, type Gpu, type Surface } from "vgpu"
import type { EffectInstance, FrameInputs, HeroEffect } from "@/effects/types"
import { yieldToFrames } from "./breathe"
import { acquireGpu } from "./gpu"
import { rehearse } from "./rehearse"

interface StageOptions {
  /** Internal render scale relative to the CSS box. 1 = native, 0.6 = cheaper. */
  readonly quality?: number
  /** Device pixel ratio ceiling. */
  readonly maxDpr?: number
  /** Frames per second cap. Omit for uncapped. */
  readonly fps?: number
  /**
   * Called once when this entry's render throws and the loop drops it. The
   * canvas is dead from here on, so the owner can say so instead of leaving a
   * frozen frame that still looks live.
   */
  readonly onFail?: () => void
}

/** Options with the numeric defaults filled in; `onFail` stays as given. */
type ResolvedOptions = Required<Omit<StageOptions, "onFail">> & Pick<StageOptions, "onFail">

export interface StageHandle {
  setEffect(effect: HeroEffect): void
  setControls(values: Readonly<Record<string, number>>): void
  setActive(active: boolean): void
  /** Off turns the effect's volume down to nothing, whatever its controls say. */
  setAudible(audible: boolean): void
  /** Draw a few frames off screen, spread out, so the screen arrives with a picture on it. */
  prime(): void
  /** Frames per second, averaged over the last second. */
  readonly fps: number
  /** True once the effect has drawn a frame of its own, not a stand-in, to its canvas. */
  readonly drawn: boolean
  dispose(): void
}

/** A pointer that is down. One that lifts before a frame has shown it stays for that frame. */
interface Touching {
  id: number
  pointer: number
  x: number
  y: number
  up: boolean
  seen: boolean
}

let fingerCount = 0

interface Entry {
  gpu: Gpu
  canvas: HTMLCanvasElement
  surface: Surface
  effect: HeroEffect
  instance: EffectInstance
  opts: ResolvedOptions
  active: boolean
  audible: boolean
  /** Frames still to draw for `prime()`. */
  priming: number
  controls: Record<string, number>
  time: number
  pointer: number
  gesture: number
  pressed: boolean
  /** Everything that is down, plus what came and went since the last frame. */
  fingers: Touching[]
  mouse: [number, number]
  /** When the frame cap last let a frame through. Moves in whole steps. */
  lastDraw: number
  /** When the last frame was really drawn, which is what its `dt` counts from. */
  drawnAt: number
  hasDrawn: boolean
  frames: number
  fpsWindow: number
  fps: number
  detachPointer: () => void
}

const entries = new Set<Entry>()
let raf = 0

yieldToFrames(() => [...entries].some((e) => e.active && e.instance.settled !== false))

/** Primed frames: how many, and how far apart. Enough for a simulation to have begun. */
const PRIME_FRAMES = 8
const PRIME_STEP_MS = 80

/** One frame of one entry, `dt` after its last. False if the effect threw and was dropped. */
function draw(e: Entry, dt: number): boolean {
  e.time += dt
  e.pointer = Math.max(0, e.pointer - dt * 1.6)

  const inputs: FrameInputs = {
    time: e.time,
    dt,
    mouse: e.mouse,
    pointer: e.pointer,
    gesture: e.gesture,
    pressed: e.pressed,
    fingers: e.fingers,
    // Not `muted`: an effect takes that being lifted for a hand on the sound toggle.
    controls: e.effect.sound && !e.audible ? { ...e.controls, volume: 0 } : e.controls,
  }
  try {
    frame(e.gpu, (f) => e.instance.render(f, e.surface, inputs))
  } catch (err) {
    const v = err as { code?: string; message?: string; where?: string }
    console.error(`vgpu-fail ${e.effect.id} code=${v?.code} where=${v?.where} msg=${v?.message}`)
    e.active = false
    e.priming = 0
    e.opts.onFail?.()
    return false
  }
  for (const f of e.fingers) f.seen = true
  if (e.fingers.some((f) => f.up)) e.fingers = e.fingers.filter((f) => !f.up)

  return true
}

/**
 * Get an effect that is not on the page yet as far as it goes without a canvas:
 * its code downloaded and its pipelines compiled. Needs one that is on the page.
 */
export async function warmEffect(effect: HeroEffect): Promise<void> {
  effect.create.preload?.()
  const [host] = entries
  if (host) await rehearse(host.gpu, host.surface, effect, host.opts.quality)
}

/** Longest side of a photograph. It only has to survive one trip across the screen. */
const PHOTO_MAX = 2560

/**
 * A copy of what a canvas shows, for the Archive to carry off as a picture.
 *
 * A WebGPU canvas is only sure to be readable in the task that drew it, so this
 * draws one more frame first. Deactivate the effect in the same task and that
 * frame is also the one left on the canvas. Null when there is nothing to copy.
 */
export function photograph(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const e = [...entries].find((entry) => entry.canvas === canvas)
  if (!e?.hasDrawn || e.instance.settled === false) return null
  const now = performance.now()
  // A paused effect should not visibly move on for having its picture taken.
  const dt = e.active ? Math.max(1 / 240, Math.min((now - e.drawnAt) / 1000, 1 / 20)) : 1 / 240
  e.lastDraw = e.drawnAt = now
  if (!draw(e, dt)) return null

  const scale = Math.min(1, PHOTO_MAX / Math.max(canvas.width, canvas.height))
  const photo = document.createElement("canvas")
  photo.width = Math.round(canvas.width * scale)
  photo.height = Math.round(canvas.height * scale)
  const check = document.createElement("canvas")
  check.width = check.height = 16
  try {
    photo.getContext("2d")?.drawImage(canvas, 0, 0, photo.width, photo.height)
    // Some browsers hand back an empty picture instead of an error.
    const c = check.getContext("2d", { willReadFrequently: true })
    c?.drawImage(photo, 0, 0, 16, 16)
    const seen = c?.getImageData(0, 0, 16, 16).data
    return seen?.some((v, i) => i % 4 !== 3 && v > 3) ? photo : null
  } catch {
    return null
  }
}

/**
 * One requestAnimationFrame for the whole page.
 *
 * Every canvas could own a `frameLoop`, but then every preview adds another rAF
 * callback fighting over the same device, and each one advances vgpu's frame
 * clock, so time runs as many times too fast as there are canvases. Driving them
 * from here with an explicit `time` per entry keeps each effect on its own clock.
 *
 * One entry draws per tick, whoever has waited longest. Two are only live at
 * once while the feed moves between them, and two full-screen effects in one
 * tick is what a phone cannot keep up with. In turns the scroll stays smooth.
 */
function tick(now: number) {
  raf = requestAnimationFrame(tick)

  let e: Entry | null = null
  let longest = 0
  for (const entry of entries) {
    const waited = (now - entry.lastDraw) / stepOf(entry)
    if (waited < 1 || waited <= longest) continue
    longest = waited
    e = entry
  }
  if (!e) return

  // Each entry advances by its own elapsed time, so a capped tile plays at
  // the same speed as the hero instead of at cap/refresh speed. The clamp
  // keeps a backgrounded tab from integrating one enormous step.
  const dt = e.hasDrawn ? Math.min((now - e.drawnAt) / 1000, 1 / 20) : 1 / 60
  e.hasDrawn = true
  e.drawnAt = now
  // Advance by the step, not to `now`: snapping to `now` quantizes a 24fps
  // cap up to whole rAF ticks (~20fps). If we fell behind more than one
  // step, drop the backlog rather than spiraling to catch up.
  const step = e.active && e.opts.fps > 0 ? 1000 / e.opts.fps : 0
  e.lastDraw = step > 0 ? e.lastDraw + step : now
  if (now - e.lastDraw > step) e.lastDraw = now
  if (e.priming > 0) e.priming--

  if (!draw(e, dt)) return

  e.frames++
  e.fpsWindow += dt
  if (e.fpsWindow >= 0.5) {
    e.fps = e.frames / e.fpsWindow
    e.frames = 0
    e.fpsWindow = 0
  }
}

/** How long after its last frame an entry wants the next one. Never, while it rests. */
function stepOf(e: Entry): number {
  if (e.active) {
    // A little slack, so a 60fps cap on a 60Hz display does not drop the
    // frames whose rAF lands a fraction of a millisecond early.
    return e.opts.fps > 0 ? Math.max(1, 1000 / e.opts.fps - 2) : 1
  }
  // Still loading: a frame would only be the stand-in.
  if (e.priming === 0 || e.instance.settled === false) return Number.POSITIVE_INFINITY
  return e.hasDrawn ? PRIME_STEP_MS : 1
}

function ensureLoop() {
  if (!raf) {
    raf = requestAnimationFrame(tick)
  }
}

function maybeStopLoop() {
  if (entries.size === 0 && raf) {
    cancelAnimationFrame(raf)
    raf = 0
  }
}

/**
 * One teardown per canvas, registered synchronously.
 *
 * A canvas can hold exactly one live `Surface`. A second `surface(gpu, canvas)`
 * throws, because reconfiguring the context out from under the first one
 * silently invalidates its textures. React StrictMode mounts every effect twice,
 * so the second mount has to cancel the first one *while it is still awaiting
 * the device*, which a returned handle cannot do.
 */
const teardowns = new Map<HTMLCanvasElement, () => void>()

/** Tears down whatever is attached to this canvas, mounted or still mounting. */
export function releaseCanvas(canvas: HTMLCanvasElement) {
  teardowns.get(canvas)?.()
}

export async function mountStage(
  canvas: HTMLCanvasElement,
  effect: HeroEffect,
  options: StageOptions = {}
): Promise<StageHandle | null> {
  releaseCanvas(canvas)

  let cancelled = false
  let live: (() => void) | null = null
  const teardown = () => {
    cancelled = true
    live?.()
    live = null
    if (teardowns.get(canvas) === teardown) teardowns.delete(canvas)
  }
  teardowns.set(canvas, teardown)

  const status = await acquireGpu()
  if (cancelled || status.state !== "ready") return null
  const gpu = status.gpu

  const opts: ResolvedOptions = {
    quality: options.quality ?? 1,
    maxDpr: options.maxDpr ?? 2,
    fps: options.fps ?? 0,
    onFail: options.onFail,
  }

  // `dpr: [1, max]` lets the surface track the device pixel ratio but stops it
  // from allocating a 3x buffer on a phone.
  const surf = surface(gpu, canvas, { dpr: [1, opts.maxDpr] })
  live = () => surf.dispose()

  const view: { entry?: Entry } = {}
  const watched = () => view.entry?.active === true
  let instance: EffectInstance
  try {
    await rehearse(gpu, surf, effect, opts.quality)
    if (cancelled) return null
    instance = effect.create({ gpu, target: surf, quality: opts.quality, watched })
  } catch (err) {
    if (cancelled) return null
    teardown()
    throw err
  }

  const entry: Entry = {
    gpu,
    canvas,
    surface: surf,
    effect,
    instance,
    opts,
    active: false,
    audible: true,
    priming: 0,
    controls: Object.fromEntries(effect.controls.map((c) => [c.key, c.value])),
    time: Math.random() * 40, // stagger, so a grid of cards is not in lockstep
    pointer: 0,
    gesture: 0,
    pressed: false,
    fingers: [],
    mouse: [0.5, 0.45],
    // Stagger the first draw across the cap window so 20 tiles capped at the
    // same fps do not all land on the same rAF tick and arrive as a burst.
    lastDraw: performance.now() - Math.random() * (opts.fps > 0 ? 1000 / opts.fps : 0),
    drawnAt: 0,
    hasDrawn: false,
    frames: 0,
    fpsWindow: 0,
    fps: 0,
    detachPointer: () => {},
  }

  // Touch. For most effects vertical swipes stay the browser's, so the feed
  // scrolls, and horizontal or diagonal drags drive the effect. An effect that
  // is painted or grabbed (`touch: "drag"`) needs drags in every direction, so
  // its canvas keeps them all, and the first moments of a touch decide what it
  // was: a quick vertical flick moves the feed a screen, anything else presses.
  // In fullscreen (`data-held`) the feed holds still, so there is nothing to
  // decide: every touch presses, at once.
  const applyTouchAction = () => {
    const isDrag = entry.effect.touch === "drag"
    canvas.style.touchAction = isDrag ? "none" : "pan-y"
    if (isDrag) canvas.addEventListener("touchmove", keepTouch, { passive: false })
    else canvas.removeEventListener("touchmove", keepTouch)
  }

  /** A flick has to cover this many CSS pixels, mostly vertically... */
  const FLICK_PX = 28
  /** ...within this long. Later than that, or sideways, the touch presses. */
  const DECIDE_MS = 100
  let tapping = false
  // Chrome counts a quick drag as a flick even where nothing may scroll, and for
  // seconds after one it swallows a tap on any button. Not for hover effects:
  // there the browser scrolls, and must not wait for this page to be asked.
  const keepTouch = (ev: TouchEvent) => {
    if (touch && ev.cancelable) ev.preventDefault()
  }
  let touch: { id: number; x0: number; y0: number; t0: number; mode: "pending" | "press" | "swipe"; timer: number } | null = null

  applyTouchAction()

  const isHeld = () => canvas.closest("[data-held]") !== null
  const updateFromEvent = (ev: PointerEvent) => {
    // A second finger on a drag effect would teleport the brush.
    if (touch && ev.pointerType === "touch" && ev.pointerId !== touch.id) return
    if (touch?.mode === "swipe") return
    const r = canvas.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return
    entry.mouse = [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height]
    entry.pointer = 1
  }
  /** Where a pointer is, down or not, before anything is decided about it. */
  const track = (ev: PointerEvent, down = false) => {
    const r = canvas.getBoundingClientRect()
    if (r.width === 0 || r.height === 0) return
    const at = { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height }
    const known = entry.fingers.find((f) => f.pointer === ev.pointerId && !f.up)
    if (known) Object.assign(known, at)
    else if (down) entry.fingers.push({ id: ++fingerCount, pointer: ev.pointerId, ...at, up: false, seen: false })
  }
  const lift = (pointer: number) => {
    for (const f of entry.fingers) if (f.pointer === pointer) f.up = true
    // Off screen no frame comes to clear them away.
    entry.fingers = entry.fingers.filter((f) => !(f.up && (f.seen || !entry.active)))
  }
  const beginPress = () => {
    if (!touch || touch.mode !== "pending") return
    window.clearTimeout(touch.timer)
    touch.mode = "press"
    entry.pressed = true
  }
  // By the event's own clock: during a transition the page is busy, handlers run
  // late, and by the wall clock every flick would be too slow to be one.
  const isFlick = (ev: PointerEvent) => {
    if (!touch || touch.mode === "swipe" || isHeld()) return false
    const dx = ev.clientX - touch.x0
    const dy = ev.clientY - touch.y0
    return ev.timeStamp - touch.t0 < DECIDE_MS && Math.abs(dy) > FLICK_PX && Math.abs(dy) > 1.5 * Math.abs(dx)
  }
  const scroller = (): HTMLElement | null => {
    for (let p = canvas.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY
      if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p
    }
    return null
  }
  const swipe = (dy: number) => {
    if (!touch) return
    window.clearTimeout(touch.timer)
    touch.mode = "swipe"
    lift(touch.id)
    entry.pressed = false
    entry.gesture++
    const s = scroller()
    if (!s) return
    // To the next screen's own place, not one screen further than here: if the
    // feed is off a screen, a relative scroll carries that offset along forever.
    const r = canvas.getBoundingClientRect()
    const own = s.scrollTop + r.top - s.getBoundingClientRect().top
    const at = (s.scrollTop - own) / r.height
    const to = dy < 0 ? Math.floor(at + 0.02) + 1 : Math.ceil(at - 0.02) - 1
    s.scrollTo({ top: own + to * r.height, behavior: "smooth" })
  }
  const endTouch = (tap: boolean) => {
    if (!touch) return
    window.clearTimeout(touch.timer)
    const wasPending = touch.mode === "pending"
    touch = null
    if (tap && wasPending) {
      // A tap shorter than the decision window still touches the paper once.
      entry.pressed = true
      tapping = true
      window.setTimeout(() => {
        tapping = false
        if (!touch) entry.pressed = false
      }, 50)
    } else {
      entry.pressed = false
    }
  }

  const onPointerDown = (ev: PointerEvent) => {
    const held = isHeld()
    if (held || ev.pointerType !== "touch" || !canvas.closest("[data-moving]")) track(ev, true)
    if (ev.pointerType === "touch" && (held || entry.effect.touch === "drag")) {
      // Between screens a touch belongs to the feed; see use-landing.ts.
      if (touch || (!held && canvas.closest("[data-moving]"))) return
      canvas.setPointerCapture(ev.pointerId)
      entry.gesture++
      touch = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, t0: ev.timeStamp, mode: "pending", timer: 0 }
      if (held) beginPress()
      else touch.timer = window.setTimeout(beginPress, DECIDE_MS)
      updateFromEvent(ev)
      return
    }
    // Capture keeps the stream when a drag leaves the canvas, and makes a bare
    // tap a poke instead of a no-op.
    canvas.setPointerCapture(ev.pointerId)
    entry.gesture++
    entry.pressed = true
    updateFromEvent(ev)
  }
  const onPointerMove = (ev: PointerEvent) => {
    track(ev)
    if (touch && ev.pointerId === touch.id && isFlick(ev)) {
      swipe(ev.clientY - touch.y0)
    } else if (touch && ev.pointerId === touch.id && touch.mode === "pending") {
      const dx = ev.clientX - touch.x0
      const dy = ev.clientY - touch.y0
      const vertical = Math.abs(dy) > 1.5 * Math.abs(dx)
      if (vertical && Math.abs(dy) > FLICK_PX) {
        beginPress()
      } else if (!vertical && Math.hypot(dx, dy) > 10) {
        beginPress()
      }
    }
    updateFromEvent(ev)
  }
  const onPointerUp = (ev: PointerEvent) => {
    lift(ev.pointerId)
    if (touch && ev.pointerId === touch.id) endTouch(ev.type === "pointerup")
    else if (!touch) entry.pressed = false
    if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId)
  }
  canvas.addEventListener("pointerdown", onPointerDown, { passive: true })
  canvas.addEventListener("pointermove", onPointerMove, { passive: true })
  canvas.addEventListener("pointerup", onPointerUp, { passive: true })
  canvas.addEventListener("pointercancel", onPointerUp, { passive: true })
  // A capture lost any other way (the window losing focus mid-drag) is a release too.
  const onLostCapture = (ev: PointerEvent) => {
    lift(ev.pointerId)
    if (touch) {
      if (ev.pointerId === touch.id) endTouch(false)
      return
    }
    if (!tapping) entry.pressed = false
  }
  canvas.addEventListener("lostpointercapture", onLostCapture, { passive: true })
  // Leaving ends the gesture, so coming back somewhere else starts a new one.
  const onPointerLeave = () => {
    entry.gesture++
  }
  canvas.addEventListener("pointerleave", onPointerLeave, { passive: true })
  entry.detachPointer = () => {
    if (touch) window.clearTimeout(touch.timer)
    canvas.removeEventListener("touchmove", keepTouch)
    canvas.removeEventListener("pointerleave", onPointerLeave)
    canvas.removeEventListener("pointerdown", onPointerDown)
    canvas.removeEventListener("pointermove", onPointerMove)
    canvas.removeEventListener("pointerup", onPointerUp)
    canvas.removeEventListener("pointercancel", onPointerUp)
    canvas.removeEventListener("lostpointercapture", onLostCapture)
  }

  // Coalesce the resize storm a window drag produces: a simulation treats a
  // resize as "start over", so forwarding every event reseeds the sim once per
  // frame for the whole drag. The canvas shows a stretched frame for 150ms,
  // which is the standard tradeoff.
  let resizeTimer = 0
  surf.onResize(({ width, height }) => {
    window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => entry.instance.resize?.(width, height), 150)
  })

  view.entry = entry
  entries.add(entry)
  ensureLoop()

  live = () => {
    window.clearTimeout(resizeTimer)
    entry.detachPointer()
    entry.instance.dispose?.()
    entries.delete(entry)
    surf.dispose()
    maybeStopLoop()
  }

  return {
    setEffect(next) {
      if (next.id === entry.effect.id) return
      entry.instance.dispose?.()
      entry.effect = next
      applyTouchAction()
      entry.instance = next.create({ gpu, target: surf, quality: opts.quality, watched })
      entry.instance.resize?.(surf.size[0], surf.size[1])
      entry.controls = Object.fromEntries(next.controls.map((c) => [c.key, c.value]))
      entry.time = 0
      entry.active = true
    },
    setControls(values) {
      entry.controls = { ...entry.controls, ...values }
    },
    setActive(active) {
      entry.active = active
    },
    setAudible(audible) {
      entry.audible = audible
    },
    prime() {
      entry.priming = PRIME_FRAMES
    },
    get fps() {
      return entry.fps
    },
    get drawn() {
      return entry.hasDrawn && entry.instance.settled !== false
    },
    dispose() {
      teardown()
    },
  }
}

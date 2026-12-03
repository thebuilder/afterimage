import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface GlyphSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the waves that scramble the type: eight slots, reused
 * oldest first. A moving hand drops a soft wave every few cells it covers,
 * so a stroke leaves a wake of scrambling letters; a press drops a strong
 * one and keeps dropping them while held. Left alone the tide sends one now
 * and then from somewhere on the right, so the screen is never still.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const SLOTS = 8

export function createGlyph(setup: EffectSetup, src: GlyphSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const rings: [number, number, number, number][] = Array.from({ length: SLOTS }, () => [0, 0, -99, 0])
  let next = 0
  let last: [number, number] | null = null
  let pressT = -99
  let wasPressed = false
  let idleT = 1.2
  let presence = 0
  let px = 0
  let py = 0.5

  const hash = (a: number) => {
    const x = Math.sin(a * 127.1 + 311.7) * 43758.5453
    return x - Math.floor(x)
  }
  const emit = (x: number, y: number, t: number, s: number) => {
    rings[next] = [x, y, t, s]
    next = (next + 1) % SLOTS
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]

    presence += ((live ? 1 : 0) - presence) * (1 - Math.exp(-dt * 4))
    const k = 1 - Math.exp(-dt * 14)
    px += (mx - px) * k
    py += (my - py) * k

    if (live) {
      // A wake: a soft wave each time the hand has moved far enough.
      if (!last) last = [mx, my]
      if (Math.hypot(mx - last[0], my - last[1]) > 0.07) {
        emit(mx, my, t, 0.75)
        last = [mx, my]
      }
      if (pressed && (!wasPressed || t - pressT > 0.55)) {
        emit(mx, my, t, 1.25)
        pressT = t
      }
    } else {
      last = null
    }
    wasPressed = pressed

    // By itself, a wave every few seconds from somewhere on the right half
    // (or the upper half of a tall screen), clear of the headline.
    if (t > idleT) {
      const n = Math.floor(t * 10)
      const wide = aspect > 1
      const x = wide ? aspect * (0.5 + 0.45 * hash(n)) : aspect * (0.1 + 0.8 * hash(n))
      const y = wide ? 0.25 + 0.65 * hash(n + 3.7) : 0.5 + 0.45 * hash(n + 3.7)
      emit(x, y, t, 1.1)
      idleT = t + (live ? 6 : 3.2) + 1.5 * hash(n + 9.1)
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        // Rows down a wide screen; a tall one keeps about 30 columns.
        cfg: [(inputs.controls.rows ?? 32) * Math.max(1, 0.62 / aspect), inputs.controls.colour ?? 1, 0, 0],
        ptr: [px, py, presence, pressed ? 1 : 0],
        rings,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface SwellSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the three swellings and the springs that move them.
 * The first follows the hand: it rises as the pointer arrives, swells
 * further while pressed, and its centre chases the pointer on a soft spring,
 * so a quick flick overshoots and the bulge wobbles before it settles. The
 * other two wander slowly by themselves and breathe, and they lean away and sink
 * when the hand's swelling comes close, so the bulges never pile up.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
interface Spring {
  x: number
  v: number
}

function spring(s: Spring, target: number, k: number, c: number, h: number) {
  s.v += (k * (target - s.x) - c * s.v) * h
  s.x += s.v * h
}

function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export function createSwell(setup: EffectSetup, src: SwellSources): EffectInstance {
  const { gpu } = setup
  const fx = effect(gpu, src.scene)

  const px: Spring = { x: -1, v: 0 }
  const py: Spring = { x: 0.5, v: 0 }
  const ph: Spring = { x: 0, v: 0 }
  let placed = false
  // The wanderers, eased so the hand's push never jerks them.
  const idle = [
    { x: 0, y: 0, pushX: 0, pushY: 0 },
    { x: 0, y: 0, pushX: 0, pushY: 0 },
  ]

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false

    // Wide screens keep the swellings right of centre, clear of the
    // headline; tall ones set them in the lower half, under it.
    const wide = smooth(0.9, 1.4, aspect)
    const unit = Math.min(1, aspect)
    const homes = [
      [aspect * (0.5 + 0.22 * wide), 0.3 + 0.24 * wide, 0.38 * unit + 0.03 * wide],
      [aspect * (0.3 + 0.58 * wide), 0.16 + 0.12 * wide, 0.22 * unit + 0.02 * wide],
    ]

    // The hand's swelling.
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    if (!placed && live) {
      px.x = mx
      py.x = my
      placed = true
    }
    const wantH = pressed ? 1.0 : live ? 0.72 : 0
    const STEPS = 4
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      spring(px, mx, 60, 8, h)
      spring(py, my, 60, 8, h)
      spring(ph, wantH, 70, pressed ? 5 : 9, h)
    }
    const hh = Math.max(0, Math.min(1.1, ph.x))
    const hr = (0.24 + 0.07 * Math.max(0, hh - 0.72) / 0.28) * unit + 0.02

    const swell: [number, number, number, number][] = [[px.x, py.x, hr, Math.min(1, hh)]]
    for (let i = 0; i < 2; i++) {
      const [hx, hy, r0] = homes[i]
      const w = idle[i]
      const ph0 = i * 2.3
      const wx = hx + 0.06 * Math.sin(t * 0.13 + ph0) + 0.03 * Math.sin(t * 0.29 + ph0 * 2)
      const wy = hy + 0.05 * Math.sin(t * 0.11 + ph0 + 1) + 0.02 * Math.sin(t * 0.37 + ph0)
      // Where the hand's swelling comes close, lean away a little and sink.
      const dx = wx - px.x
      const dy = wy - py.x
      const d = Math.hypot(dx, dy) || 1
      const room = (r0 + hr) * 1.05
      const push = hh > 0.05 ? Math.min(0.1, Math.max(0, room - d) * 0.5) * Math.min(1, hh * 1.5) : 0
      const k = 1 - Math.exp(-dt * 5)
      w.pushX += ((dx / d) * push - w.pushX) * k
      w.pushY += ((dy / d) * push - w.pushY) * k
      w.x = wx + w.pushX
      w.y = wy + w.pushY
      const breathe = 0.82 + 0.12 * Math.sin(t * 0.5 + ph0) + 0.06 * Math.sin(t * 0.83 + ph0 * 1.7)
      // Squeezed by the hand's swelling, a wanderer sinks a little.
      const squeeze = 1 - 0.7 * Math.min(1, Math.max(0, room - d) / Math.max(room, 1e-3)) * Math.min(1, hh * 1.5)
      swell.push([w.x, w.y, r0 * (0.95 + 0.05 * breathe), breathe * Math.max(0.3, squeeze)])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        // Rows count down a wide screen; a tall one keeps about 13 across.
        rows: (inputs.controls.rows ?? 24) * Math.max(1, 0.55 / aspect),
        colour: inputs.controls.colour ?? 1,
        _p0: 0,
        _p1: 0,
        swell,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

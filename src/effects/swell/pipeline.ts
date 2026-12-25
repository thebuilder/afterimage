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
 * other two rise in turns somewhere new, hold, breathe and sink flat again,
 * and they lean aside and sink when the hand's swelling comes close, so the
 * bulges never pile up.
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
  // The wanderers: each has a place of its own, rises there, holds, sinks
  // flat and rests, in turns, and comes up a little elsewhere next time.
  const CYCLE = 17
  const REST = [
    { wide: [0.68, 0.55, 0.40], tall: [0.62, 0.60, 0.42], from: 5.0 },
    { wide: [0.40, 0.80, 0.26], tall: [0.24, 0.86, 0.29], from: 1.6 },
    { wide: [0.90, 0.24, 0.27], tall: [0.84, 0.87, 0.24], from: 9.5 },
    { wide: [0.93, 0.86, 0.24], tall: [0.12, 0.45, 0.25], from: 12.5 },
  ]
  const idle = REST.map(() => ({ pushX: 0, pushY: 0 }))
  const hash = (a: number) => {
    const x = Math.sin(a * 127.1 + 311.7) * 43758.5453
    return x - Math.floor(x)
  }
  const envelope = (s: number) => smooth(0, 3, s) * (1 - smooth(9.5, 13, s))

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false

    // Wide screens keep the swellings right of centre and high, clear of the
    // headline; tall ones set them in the upper part.
    const wide = smooth(0.9, 1.4, aspect)
    const unit = Math.min(1, aspect * 1.15)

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
    for (let i = 0; i < REST.length; i++) {
      const w = idle[i]
      const ph0 = i * 2.3
      const age = t + REST[i].from
      const cycle = Math.floor(age / CYCLE)
      const env = envelope(age - cycle * CYCLE)
      const at = (j: number) => REST[i].tall[j] + (REST[i].wide[j] - REST[i].tall[j]) * wide
      const seed = cycle * 7.3 + i * 31.7
      const r0 = at(2) * unit * (0.9 + 0.2 * hash(seed + 5.3))
      const wx = aspect * at(0) + 0.05 * (hash(seed) - 0.5) + 0.02 * Math.sin(t * 0.21 + ph0)
      const wy = at(1) + 0.05 * (hash(seed + 1.7) - 0.5) + 0.015 * Math.sin(t * 0.17 + ph0 + 1)
      // Where the hand's swelling comes close, lean away a little and sink.
      const dx = wx - px.x
      const dy = wy - py.x
      const d = Math.hypot(dx, dy) || 1
      const room = (r0 + hr) * 1.05
      const push = hh > 0.05 ? Math.min(0.1, Math.max(0, room - d) * 0.5) * Math.min(1, hh * 1.5) : 0
      const k = 1 - Math.exp(-dt * 5)
      w.pushX += ((dx / d) * push - w.pushX) * k
      w.pushY += ((dy / d) * push - w.pushY) * k
      const breathe = 0.82 + 0.12 * Math.sin(t * 0.5 + ph0) + 0.06 * Math.sin(t * 0.83 + ph0 * 1.7)
      // Squeezed by the hand's swelling, a wanderer sinks a little.
      const squeeze = 1 - 0.7 * Math.min(1, Math.max(0, room - d) / Math.max(room, 1e-3)) * Math.min(1, hh * 1.5)
      swell.push([wx + w.pushX, wy + w.pushY, r0 * (0.95 + 0.05 * breathe), env * breathe * Math.max(0.3, squeeze)])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        // Rows count down a wide screen; a tall one keeps about 13 across.
        rows: (inputs.controls.rows ?? 24) * Math.max(1, 0.46 / aspect),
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

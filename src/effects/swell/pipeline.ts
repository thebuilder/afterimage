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
  // The wanderers: each rises somewhere new, holds, sinks flat and rests,
  // in turns. Places are 0..1 within the region kept for them, so a resize
  // never strands one off screen.
  const CYCLE = 16
  const OFFSET = [2, 10]
  const idle = [
    { cycle: -1, u: 0, v: 0, size: 0, pushX: 0, pushY: 0, env: 0 },
    { cycle: -1, u: 0, v: 0, size: 0, pushX: 0, pushY: 0, env: 0 },
  ]
  const hash = (a: number) => {
    const x = Math.sin(a * 127.1 + 311.7) * 43758.5453
    return x - Math.floor(x)
  }
  const envelope = (s: number) => smooth(0, 3, s) * (1 - smooth(6.5, 9.5, s))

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
    // The region the wanderers rise in, as x0, x1, y0, y1 in board units.
    const region = [
      aspect * (0.25 + 0.3 * wide),
      aspect * (0.75 + 0.15 * wide),
      0.16 + 0.06 * wide,
      0.42 + 0.36 * wide,
    ]

    const radius = (size: number) => (0.22 + 0.16 * size) * unit + 0.02 * wide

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
      const w = idle[i]
      const ph0 = i * 2.3
      const age = t + OFFSET[i]
      const cycle = Math.floor(age / CYCLE)
      if (cycle !== w.cycle) {
        // A new place and size, kept clear of the other wanderer if it is up.
        const o = idle[1 - i]
        const rw = region[1] - region[0]
        const rh = region[3] - region[2]
        let best = -1
        for (let tries = 0; tries < 12; tries++) {
          const seed = cycle * 7.3 + i * 31.7 + tries * 3.1
          const u = hash(seed)
          const v = hash(seed + 1.7)
          const size = hash(seed + 5.3)
          const gap = o.env < 0.05 ? 1 : Math.hypot((u - o.u) * rw, (v - o.v) * rh) - radius(size) - radius(o.size)
          if (gap > best) {
            best = gap
            w.u = u
            w.v = v
            w.size = size
          }
          if (gap > 0) break
        }
        w.cycle = cycle
      }
      w.env = envelope(age - cycle * CYCLE)
      const r0 = radius(w.size)
      const wx = region[0] + (region[1] - region[0]) * w.u + 0.02 * Math.sin(t * 0.21 + ph0)
      const wy = region[2] + (region[3] - region[2]) * w.v + 0.015 * Math.sin(t * 0.17 + ph0 + 1)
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
      swell.push([wx + w.pushX, wy + w.pushY, r0 * (0.95 + 0.05 * breathe), w.env * breathe * Math.max(0.3, squeeze)])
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

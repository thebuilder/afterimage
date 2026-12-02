import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface IsobarSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the weather systems: a broad high that sits under the
 * headline and keeps the air there calm, two lows and a smaller high that
 * drift east across the chart and come round again, and a storm that
 * belongs to the hand. The storm fades in where the pointer arrives,
 * follows it on a soft spring and deepens while pressed, so the isobars
 * crowd round it and the wind spins up from teal through yellow to magenta.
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

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createIsobar(setup: EffectSetup, src: IsobarSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const sx: Spring = { x: 0, v: 0 }
  const sy: Spring = { x: 0.5, v: 0 }
  const depth: Spring = { x: 0, v: 0 }
  let placed = false

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const storm = inputs.controls.storm ?? 1
    const wide = smooth(0.9, 1.4, aspect)
    // Systems scale with the shorter side so a phone keeps the same weather.
    const u = Math.min(1, aspect)

    // The drifting systems ride east and wrap, fading at the edges.
    const span = aspect + 0.8
    const drift = (x0: number, speed: number) => {
      const x = (((x0 + speed * t + 0.4) % span) + span) % span - 0.4
      return [x, smooth(-0.4, -0.1, x) * (1 - smooth(aspect + 0.1, aspect + 0.4, x))]
    }
    const [l1x, l1w] = drift(0.62 * aspect, 0.011)
    const [l2x, l2w] = drift(0.05 * aspect, 0.011)
    const [h2x, h2w] = drift(0.35 * aspect, 0.011)

    // The hand's storm.
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    if (!placed && live) {
      sx.x = mx
      sy.x = my
      placed = true
    }
    const want = pressed ? -38 : live ? -20 : 0
    const STEPS = 4
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      spring(sx, mx, 18, 7, h)
      spring(sy, my, 18, 7, h)
      spring(depth, want * storm, 6, 4.5, h)
    }
    const d = Math.min(0, depth.x)
    const stormR = (0.15 - 0.03 * smooth(20, 40, -d)) * u + 0.02

    // The broad calm high under the headline: lower left on a wide screen,
    // low in the middle on a tall one.
    const hx = aspect * (0.5 - 0.15 * wide)
    const hy = 0.3 - 0.06 * wide
    const breathe = Math.sin(t * 0.11)

    const sys: [number, number, number, number][] = [
      [hx + 0.02 * breathe, hy, 15 + 2 * breathe, 0.5 * u + 0.1],
      [l1x, 0.72 + 0.04 * Math.sin(t * 0.07), -21 * l1w, 0.24 * u + 0.03],
      [l2x, 0.52 + 0.05 * Math.sin(t * 0.09 + 2), -16 * l2w, 0.2 * u + 0.02],
      [h2x, 0.95, 9 * h2w, 0.3 * u + 0.05],
      // A shallow trough that wanders round the right of the chart, so even
      // with nothing drifting past the isobars keep changing.
      [aspect * (0.72 + 0.12 * Math.sin(t * 0.05)), 0.38 + 0.1 * Math.sin(t * 0.083 + 1), -9, 0.22 * u + 0.03],
      [sx.x, sy.x, d, stormR],
    ]

    // On a narrow screen the systems are smaller, so they are shallower too,
    // which keeps the winds, and the colours, the same as on a wide one.
    const depthScale = 0.35 + 0.65 * u
    for (const s of sys) s[2] *= depthScale

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        flow: [1.6, Math.min(1, 0.55 * (inputs.controls.density ?? 1)), 1, inputs.controls.colour ?? 1],
        sys,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

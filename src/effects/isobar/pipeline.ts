import { effect, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface IsobarSources {
  readonly ground: Wgsl
  readonly clouds: Wgsl
  readonly scene: Wgsl
}

/**
 * Three passes: the Earth without weather, drawn once per size; the cloud
 * deck at two thirds size; then the two put together with the chart over
 * them. Here live the weather systems: a broad high that sits under the
 * headline and keeps the air there clear, two lows and a smaller high that
 * drift east across the chart and come round again, and a storm that belongs
 * to the hand. The storm fades in where the pointer arrives, follows it on a
 * soft spring and deepens while pressed, so the isobars crowd round it, the
 * clouds wind up and an eye opens.
 * Chart units: x runs 0..aspect, y runs up, and it is wrapped on a globe
 * seen from orbit; `chartAt` is the way back from the screen, and has to
 * match chart.wgsl.
 */
const RADIUS = 2.5
const EYE = [0, -1.02, 1.02]
const LENS = 0.44
const TILT_COS = 0.7311
const TILT_SIN = 0.6823
const HOME_Y = 0.42
const CLOUD_SCALE = 0.66

function chartAt(u: number, v: number, aspect: number): [number, number] {
  const sx = (u * 2 - 1) * aspect * LENS
  const sy = (1 - v * 2) * LENS
  let d = [sx, TILT_SIN + TILT_COS * sy, -TILT_COS + TILT_SIN * sy]
  const l = Math.hypot(d[0], d[1], d[2])
  d = d.map((c) => c / l)
  const oc = [EYE[0], EYE[1], EYE[2] + RADIUS]
  const b = oc[0] * d[0] + oc[1] * d[1] + oc[2] * d[2]
  const near2 = oc[0] ** 2 + oc[1] ** 2 + oc[2] ** 2 - b * b
  // Off the limb, take the closest point on it.
  const k = -b - Math.sqrt(Math.max(RADIUS * RADIUS - near2, 0))
  const x = [oc[0] + d[0] * k, oc[1] + d[1] * k, oc[2] + d[2] * k]
  const r = Math.hypot(x[0], x[1])
  const a = Math.atan2(r, x[2])
  const s = r < 1e-6 ? 1 : (a / r) * RADIUS
  return [aspect / 2 + x[0] * s, HOME_Y + x[1] * s]
}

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
  const { gpu } = setup
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const earthFx = effect(gpu, src.ground)
  const cloudFx = effect(gpu, src.clouds)
  const fx = effect(gpu, src.scene, { set: { samp: linear } })
  const small = (w: number, h: number): [number, number] => [Math.max(8, Math.round(w * CLOUD_SCALE)), Math.max(8, Math.round(h * CLOUD_SCALE))]
  const earth = makeTarget(gpu, { size: [setup.target.size[0], setup.target.size[1]], format: "rgba16float" })
  const clouds = makeTarget(gpu, { size: small(setup.target.size[0], setup.target.size[1]), format: "rgba16float" })
  let drawn = false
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
    const [mx, my] = chartAt(inputs.mouse[0], Math.max(inputs.mouse[1], 0.2), aspect)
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
    const hx = aspect * (0.5 - 0.27 * wide)
    const hy = 0.06
    const breathe = Math.sin(t * 0.11)

    const sys: [number, number, number, number][] = [
      [hx + 0.02 * breathe, hy, 15 + 2 * breathe, 0.5 * u + 0.1],
      [l1x, 0.86 + 0.04 * Math.sin(t * 0.07), -21 * l1w, 0.24 * u + 0.03],
      [l2x, 0.34 + 0.05 * Math.sin(t * 0.09 + 2), -16 * l2w, 0.2 * u + 0.02],
      [h2x, 1.15, 9 * h2w, 0.3 * u + 0.05],
      // A shallow trough that wanders round the right of the chart, so even
      // with nothing drifting past the isobars keep changing.
      [aspect * (0.72 + 0.12 * Math.sin(t * 0.05)), 0.2 + 0.1 * Math.sin(t * 0.083 + 1), -9, 0.22 * u + 0.03],
      [sx.x, sy.x, d, stormR],
    ]

    // On a narrow screen the systems are smaller, so they are shallower too,
    // which keeps the winds, and the colours, the same as on a wide one.
    const depthScale = 0.35 + 0.65 * u
    for (const s of sys) s[2] *= depthScale

    const view = { res: tgt.size, aspect, time: t, sys }
    if (!drawn) {
      earthFx.set({ view: { res: earth.size, aspect, pad: 0 } })
      frame.pass(earth, earthFx)
      drawn = true
    }
    cloudFx.set({ view: { ...view, res: clouds.size } })
    frame.pass(clouds, cloudFx)
    fx.set({
      view: { ...view, flow: [0, Math.min(1, 0.55 * (inputs.controls.density ?? 1)), 0, inputs.controls.chart ?? 1] },
      ground: earth.color,
      clouds: clouds.color,
    })
    frame.pass(tgt, fx)
  }

  return {
    render,
    resize(width, height) {
      earth.resize([width, height])
      clouds.resize(small(width, height))
      drawn = false
    },
    dispose() {
      release(earth, clouds)
    },
  }
}

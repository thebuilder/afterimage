import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { SMOOTH } from "../fullscreen.ts"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface KintsugiSources {
  readonly flow: Wgsl
  readonly present: Wgsl
}

type V3 = [number, number, number]

/** The gold lives on the bowl, not the screen, so its grid never changes. */
const GRID = 640
/** Steps a frame: how fast gold runs. Each is its own instance. */
const STEPS = 3

/** The bowl's shape, as in present.wgsl, and how far its plan runs (cracks.wgsl). */
const BALL = 1.4
const MID = 1.54
const LIP = -0.98
const OPEN = 0.7954
const EDGE = 1.16

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Where the camera stands: over the bowl's shoulder, higher up on a tall screen. */
function camera(aspect: number) {
  const wide = Math.min(1, Math.max(0, (aspect - 0.6) / 0.7))
  const pitch = 1.08 - 0.20 * wide
  const far = 6
  const look: V3 = [0, 0.27, 0]
  const eye: V3 = [0, look[1] + far * Math.sin(pitch), far * Math.cos(pitch)]
  // How much of the screen's height the bowl's radius takes.
  const size = Math.min(0.47, aspect * 0.455)
  return { eye, look, focal: far * size, cx: 0.5 + 0.17 * wide, cy: 0.42 + 0.06 * wide }
}

export function createKintsugi(setup: EffectSetup, src: KintsugiSources): EffectInstance {
  const { gpu, target } = setup
  const state = pingPong(gpu, GRID, GRID, { format: "rgba16float" })
  const nearest = sampler(gpu, {
    minFilter: "nearest",
    magFilter: "nearest",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  })
  const linear = sampler(gpu, {
    minFilter: "linear",
    magFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  })
  const steps = Array.from({ length: STEPS }, () => effect(gpu, src.flow, { set: { samp: nearest } }))
  const present = effect(gpu, src.present, { set: { samp: nearest } })
  const flat = makeTarget(gpu, { size: [target.size[0], target.size[1]], format: "rgba8unorm" })
  const edges = effect(gpu, SMOOTH, { set: { samp: linear } })

  let needInit = true
  let lamp = 0
  let stepCount = 0
  // The bowl pours on its own when left alone: right away, then every few seconds.
  let nextDrip = 0.15
  let dripAt: [number, number] = [0, 0]
  let dripUntil = -1
  let drips = 0
  // It turns slowly, and rocks on its foot when the hand leans on it.
  let turn = 0.4
  let lean: [number, number] = [0, 0]
  let leanV: [number, number] = [0, 0]
  let was = false
  let flood = 0
  let floodAt: [number, number] = [0, 0]
  let floodAge = 99

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const t = inputs.time
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    lamp += ((live ? 1 : 0) - lamp) * (1 - Math.exp(-dt * 6))
    turn += dt * 0.045

    const cam = camera(aspect)
    const fwd = unit(sub(cam.look, cam.eye))
    const right = unit(cross(fwd, [0, 1, 0]))
    const up = cross(right, fwd)
    const sx = (inputs.mouse[0] - cam.cx) * aspect
    const sy = cam.cy - inputs.mouse[1]
    const ray = unit([0, 1, 2].map((i) => fwd[i] * cam.focal + right[i] * sx + up[i] * sy) as V3)

    // Where the hand meets the bowl: the far side of the ball it was cut from,
    // or the level of the rim when it is out over the table.
    const o = sub(cam.eye, [0, MID, 0])
    const b = dot(o, ray)
    const inner = BALL - 0.035
    const disc = b * b - dot(o, o) + inner * inner
    let place: V3 = [0, 0, 0]
    let onBowl = false
    if (disc > 0) {
      const k = -b + Math.sqrt(disc)
      place = [cam.eye[0] + ray[0] * k, cam.eye[1] + ray[1] * k, cam.eye[2] + ray[2] * k]
      onBowl = place[1] < MID + LIP + 0.02
    }
    if (!onBowl) {
      const k = (MID + LIP - cam.eye[1]) / ray[1]
      place = [cam.eye[0] + ray[0] * k, MID + LIP, cam.eye[2] + ray[2] * k]
    }
    const r = Math.max(Math.hypot(place[0], place[2]), 1e-4)
    const s = onBowl ? Math.atan2(r, MID - place[1]) / OPEN : Math.max(1, r)
    // Into the turning bowl's own plan.
    const [ct, st] = [Math.cos(turn), Math.sin(turn)]
    const [dx, dz] = [place[0] / r, place[2] / r]
    const plan: [number, number] = [(dx * ct + dz * st) * s, (-dx * st + dz * ct) * s]

    // A press leans on the bowl and sets off a flood of melt from under the hand.
    if (pressed && !was) {
      floodAt = plan
      flood = 0.12
      floodAge = 0
    }
    was = pressed
    floodAge += dt
    if (floodAge < 0.75 || pressed) flood = Math.min(2.3, flood + dt * 1.15)
    else flood = 0
    const heavy = pressed ? 0.085 : live ? 0.018 : 0
    const near = Math.min(1, r) * Math.max(0, Math.min(1, 1.9 - s))
    for (let k = 0; k < 2; k++) {
      const want = heavy * near * (k === 0 ? dx : dz)
      leanV[k] += ((want - lean[k]) * 90 - leanV[k] * 7) * dt
      lean[k] += leanV[k] * dt
    }

    if (t >= nextDrip) {
      drips++
      const a = hash(drips * 3.1) * Math.PI * 2
      const far = 0.25 + 0.6 * hash(drips * 7.7)
      dripAt = [Math.cos(a) * far, Math.sin(a) * far]
      dripUntil = t + 0.35
      nextDrip = t + (drips < 3 ? 0.8 : live ? 9 : 4.5)
    }
    const dripping = t < dripUntil
    const reach = inputs.controls.reach ?? 1
    const pourR = 0.085 * (inputs.controls.pour ?? 1)

    for (const step of steps) {
      stepCount++
      step.set({
        state: state.read.color,
        flow: {
          pour: [plan[0], plan[1], live ? pourR : 0, live ? Math.min(1, inputs.pointer * 1.5) : 0],
          drip: [dripAt[0], dripAt[1], dripping ? 0.12 : 0, dripping ? 0.85 : 0],
          flood: [floodAt[0], floodAt[1], flood, flood > 0 ? 1 : 0],
          texel: (2 * EDGE) / GRID,
          time: t,
          dt: dt / STEPS,
          init: needInit ? 1 : 0,
          reach,
          seed: (stepCount * 17.31) % 997,
        },
      })
      needInit = false
      frame.pass(state.write, step)
      state.swap()
    }

    // The bowl's axes in the room: turned about its middle, then leaned over.
    const y = unit([lean[0], 1, lean[1]])
    const x = unit(cross(y, [-st, 0, ct]))
    const z = cross(x, y)
    // The light the hand carries hangs a little toward the eye from the clay.
    const glow = [0, 1, 2].map((i) => place[i] + (i === 1 ? 0.28 : 0) - ray[i] * 0.22) as V3

    present.set({
      state: state.read.color,
      view: {
        res: tgt.size,
        eye: [...cam.eye, cam.focal],
        look: [...cam.look, cam.cx],
        ax: [...x, 0],
        ay: [...y, 0],
        az: [...z, 0],
        hand: [...glow, lamp],
        high: cam.cy,
        shine: inputs.controls.shine ?? 1,
      },
    })
    frame.pass(flat, present)
    edges.set({ src: flat.color })
    frame.pass(tgt, edges)
  }

  return {
    render,
    resize(width, height) {
      flat.resize([width, height])
    },
    dispose() {
      release(state.read, state.write, flat)
    },
  }
}

import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface LidoSources {
  readonly sim: Wgsl
  readonly surface: Wgsl
  readonly light: Wgsl
  readonly present: Wgsl
}

type V2 = [number, number]
type V3 = [number, number, number]

/** The water that is simulated: a square patch of this many metres and cells. */
const PATCH = 9.2
const GRID = 512
/** Metres of water over the floor, at Depth 1. */
const DEEP = 1.15
/** Seconds between drops while nobody is touching the water. */
const DROP_EVERY = 2.8

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * The camera stands on the edge and looks down and across. The pool's axes are
 * x out from the wall and z along it. On a wide screen the deck lies on the
 * left, under the title; on a tall one along the bottom.
 */
function camera(aspect: number) {
  const wide = aspect >= 1
  const pitch = wide ? 0.98 : 1.02
  const away: V2 = wide ? [0.10, -0.995] : [1, 0]
  const fwd: V3 = [away[0] * Math.cos(pitch), -Math.sin(pitch), away[1] * Math.cos(pitch)]
  const right: V3 = wide ? [0.995, 0, 0.10] : [0, 0, 1]
  const far = 9
  const focal = wide ? 2.0 : 1.72
  const look: V3 = wide ? [0.62 + (aspect - 1.6) * 1.2, 0, 0] : [1.25, 0, 0]
  const eye: V3 = [look[0] - fwd[0] * far, look[1] - fwd[1] * far, look[2] - fwd[2] * far]
  const middle: V2 = wide ? [look[0] + 1.6, -0.5] : [look[0] + 1.4, 0]
  return { wide, fwd, right, eye, focal, middle }
}

export function createLido(setup: EffectSetup, src: LidoSources): EffectInstance {
  const { gpu } = setup
  const format = "rgba16float" as const
  const state = pingPong(gpu, GRID, GRID, { format })
  const slopes = makeTarget(gpu, { size: [GRID, GRID], format })
  const threads = makeTarget(gpu, { size: [GRID, GRID], format })
  const linear = sampler(gpu, {
    minFilter: "linear",
    magFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  })
  // Two steps a frame so ripples travel at a lively pace. Each step is its own
  // instance: one effect set twice in a frame keeps only the last values.
  const steps = [effect(gpu, src.sim, { set: { samp: linear } }), effect(gpu, src.sim, { set: { samp: linear } })]
  const surface = effect(gpu, src.surface)
  const light = effect(gpu, src.light)
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let prev: V2 | null = null
  let lastGesture = 0
  let idle = 0
  let nextDrop = 0.4
  let dropCount = 0
  let was = false
  let ring: { at: V2; v: V2; turn: number; spin: number; sink: number; sinkV: number; wide: boolean } | null = null

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const t = inputs.time
    const cam = camera(aspect)
    const field = [cam.middle[0], cam.middle[1], PATCH, 0]
    const live = inputs.pointer > 0.05
    const pressed = Boolean(inputs.pressed) && live

    // The pointer, met with the water.
    const up = cross(cam.right, cam.fwd)
    const sx = (inputs.mouse[0] - 0.5) * aspect
    const sy = 0.5 - inputs.mouse[1]
    const ray = [0, 1, 2].map((i) => cam.fwd[i] * cam.focal + cam.right[i] * sx + up[i] * sy) as V3
    const k = -cam.eye[1] / ray[1]
    const hand: V2 = [cam.eye[0] + ray[0] * k, cam.eye[2] + ray[2] * k]

    // The fingertip only drags a wake when it moves, harder the faster it goes,
    // and never joins two separate touches with one long stroke.
    const gesture = inputs.gesture ?? 0
    const jump = !prev || Math.hypot(hand[0] - prev[0], hand[1] - prev[1]) > 1.2 || gesture !== lastGesture
    const from: V2 = jump || !prev ? hand : prev
    const move: V2 = [hand[0] - from[0], hand[1] - from[1]]
    const speed = Math.hypot(move[0], move[1]) / dt
    const wake = inputs.controls.wake ?? 1
    const inWater = hand[0] > 0.02
    const touch = live && inWater ? Math.min(0.36, 0.03 + speed * 0.10) * wake : 0
    prev = hand
    lastGesture = gesture

    // A press slaps the water; left alone, now and then a drop falls on it.
    idle = live ? 0 : idle + inputs.dt
    let drop: [number, number, number, number] = [0, 0, 0.05, 0]
    if (pressed && !was && inWater) drop = [hand[0], hand[1], 0.17, 2.0 * wake]
    else if (!live && idle > nextDrop) {
      dropCount++
      nextDrop = idle + DROP_EVERY * (0.6 + 0.8 * hash(dropCount * 3.1))
      const a = hash(dropCount * 1.7)
      const b = hash(dropCount * 5.3)
      drop = cam.wide ? [0.9 + 2.7 * a, -1.9 + 3.2 * b, 0.1, 0.62] : [0.5 + 3.4 * a, -1.1 + 2.2 * b, 0.1, 0.62]
    }

    // The ring drifts, turns, is carried by the hand's wake and bumps the wall.
    if (!ring || ring.wide !== cam.wide) {
      ring = { at: cam.wide ? [2.05, -0.55] : [2.35, 0.25], v: [0, 0], turn: 0.4, spin: 0.05, sink: 0, sinkV: 0, wide: cam.wide }
    }
    const home: V2 = cam.wide ? [2.1 + 0.35 * Math.sin(t * 0.11), -0.5 + 0.4 * Math.cos(t * 0.083)] : [2.35 + 0.35 * Math.sin(t * 0.11), 0.2 * Math.cos(t * 0.083)]
    const off: V2 = [ring.at[0] - hand[0], ring.at[1] - hand[1]]
    const gap = Math.max(Math.hypot(off[0], off[1]), 0.05)
    const near = live && inWater ? Math.exp(-((gap / 0.75) ** 2)) : 0
    for (const i of [0, 1] as const) {
      const push = near * ((off[i] / gap) * Math.min(speed, 4) * 0.9 + (move[i] / dt) * 1.1 + (pressed && !was ? (off[i] / gap) * 40 : 0))
      ring.v[i] += (push + (home[i] - ring.at[i]) * 0.10 - ring.v[i] * 0.85) * dt
    }
    ring.spin += (near * ((off[0] * move[1] - off[1] * move[0]) / dt) * 3 + 0.05 - ring.spin) * Math.min(1, dt * 0.8)
    ring.turn += ring.spin * dt
    ring.at = [ring.at[0] + ring.v[0] * dt, ring.at[1] + ring.v[1] * dt]
    if (ring.at[0] < 0.62) {
      ring.at[0] = 0.62
      ring.v[0] = Math.abs(ring.v[0]) * 0.5
    }
    // It never leaves the picture: the far side of the pool turns it back.
    const halfW = ((0.5 * 9) / cam.focal) * aspect
    const box: [number, number, number] = cam.wide ? [cam.eye[0] + cam.fwd[0] * 9 + halfW - 0.85, -1.9, 1.35] : [3.7, -halfW + 0.45, halfW - 0.45]
    if (ring.at[0] > box[0]) { ring.at[0] = box[0]; ring.v[0] = -Math.abs(ring.v[0]) * 0.4 }
    if (ring.at[1] < box[1]) { ring.at[1] = box[1]; ring.v[1] = Math.abs(ring.v[1]) * 0.4 }
    if (ring.at[1] > box[2]) { ring.at[1] = box[2]; ring.v[1] = -Math.abs(ring.v[1]) * 0.4 }
    // Pressed on, it goes under and bobs back.
    const over = pressed && gap < 0.62 ? 1 : 0
    ring.sinkV += ((over * 0.10 - ring.sink) * 120 - ring.sinkV * 6) * dt
    ring.sink += ring.sinkV * dt
    was = pressed

    const sim = {
      hand: [hand[0], hand[1], from[0], from[1]],
      ring: [ring.at[0], ring.at[1], ring.v[0], ring.v[1]],
      field,
    }
    for (let i = 0; i < steps.length; i++) {
      // The fingertip and the drop only land once, on the first step.
      const first = i === 0
      steps[i].set({
        state: state.read.color,
        sim: { ...sim, touch: first ? touch : 0, dunk: ring.sinkV * dt * 8 + 0.014 * Math.sin(t * 2.7), drop: first ? drop : [0, 0, 0.05, 0] },
      })
      frame.pass(state.write, steps[i])
      state.swap()
    }

    const deep = DEEP * (inputs.controls.depth ?? 1)
    surface.set({ state: state.read.color, surface: { field, time: t } })
    frame.pass(slopes, surface)
    light.set({ slope: slopes.color, light: { field, throw1: (0.25 * 2.3 * GRID) / PATCH } })
    frame.pass(threads, light)

    present.set({
      slope: slopes.color,
      light: threads.color,
      view: {
        res: tgt.size,
        time: t,
        sun: inputs.controls.sun ?? 1,
        eye: [...cam.eye, cam.focal],
        fwd: [...cam.fwd, 0.5],
        right: [...cam.right, 0.5],
        field,
        ring: [ring.at[0], ring.at[1], 0.052 - ring.sink + 0.006 * Math.sin(t * 1.3), ring.turn],
        tilt: [0.045 * Math.sin(t * 0.9) + ring.v[0] * 0.12, 0.040 * Math.cos(t * 1.1) + ring.v[1] * 0.12, deep, cam.wide ? 0.75 : -0.35],
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize() {},
    dispose() {
      release(state.read, state.write, slopes, threads)
    },
  }
}

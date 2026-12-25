import { compute, draw, effect, pingPongStorage, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface BoidsSources {
  readonly flock: Wgsl
  readonly draw: Wgsl
  readonly present: Wgsl
}

const BIRD_BYTES = 32 // pos and alarm, vel and bank
/** Birds drawn for every one simulated. */
const COMPANY = 16
/** Distance from the eye to the middle of the flock, in screen half-heights. */
const FAR = 3.4
const WORKGROUP = 64

export interface BoidsOptions {
  readonly count?: number
}

export function createBoids(
  setup: EffectSetup,
  src: BoidsSources,
  opts: BoidsOptions = {}
): EffectInstance {
  const { gpu, target, quality } = setup
  // The flock update is O(n²). 1200 birds is 1.4M pair tests a frame, which a
  // modern GPU eats; ten times that would not fit in a frame budget. So 1200
  // birds think, and each is drawn with fifteen more keeping place around it.
  const count = opts.count ?? Math.max(500, Math.round(1200 * Math.min(1, quality)))

  const birds = pingPongStorage(gpu, count * BIRD_BYTES)

  const dims = (w: number, h: number): [number, number] => [
    Math.max(2, Math.round(w * quality)),
    Math.max(2, Math.round(h * quality)),
  ]
  const [w0, h0] = dims(target.size[0], target.size[1])
  // Birds are a few pixels across, so their edges need real multisampling.
  const flockBuffer = makeTarget(gpu, { size: [w0, h0], format: "rgba8unorm", msaa: true })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })

  const flock = compute(gpu, src.flock)
  const darts = draw(gpu, {
    shader: src.draw,
    instances: count * COMPANY,
    vertices: 18,
    blend: "premultiplied",
  })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let reset = 1
  let lastDims: readonly [number, number] = [w0, h0]

  // The falcon: where it is, where it is heading, how close it feels.
  let hawk = [0.9, 0.5]
  let going = [-1, 0]
  let shown = 0
  let threat = 0
  let fold = 0

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(inputs.dt, 1 / 30)
    const t = inputs.time
    // A narrow screen sees the flock from further off.
    const zoom = Math.min(1, 0.52 + aspect * 0.42)

    // The falcon goes where the hand goes. Left alone, it makes a pass of its
    // own every so often, so the flock is never only drifting.
    const active = Math.min(1, inputs.pointer * 2.5)
    const lap = (t % 13) / 13
    const pass = lap < 0.34 ? 1 : 0
    const run = lap / 0.34
    const side = Math.floor(t / 13) % 2 ? -1 : 1
    const own = [
      side * (1.15 - run * 2.3) * aspect,
      0.72 - Math.sin(Math.min(run, 1) * Math.PI) * 0.62,
    ]
    const hand = [(inputs.mouse[0] - 0.5) * 2 * aspect, (0.5 - inputs.mouse[1]) * 2]
    const held = inputs.pressed ?? false
    const led = active > 0.02 || held
    const goal = led ? hand : own
    const pull = 1 - Math.exp(-dt * (led ? 14 : 30))
    const was = hawk
    hawk = hawk.map((v, i) => v + (goal[i] - v) * pull)
    const step = [hawk[0] - was[0], hawk[1] - was[1]]
    const pace = Math.hypot(step[0], step[1]) / Math.max(dt, 1e-3)
    if (pace > 0.05) {
      const turn = 1 - Math.exp(-dt * 12)
      const l = Math.hypot(step[0], step[1])
      const next = going.map((v, i) => v + (step[i] / l - v) * turn)
      const nl = Math.hypot(next[0], next[1]) || 1
      going = next.map((v) => v / nl)
    }
    const present01 = led ? Math.max(active, held ? 1 : 0) : pass
    shown += (present01 - shown) * (1 - Math.exp(-dt * 6))
    fold += ((held || pace > 1.6 ? 1 : 0) - fold) * (1 - Math.exp(-dt * 9))
    threat = shown * (held ? 1.9 : led ? 0.55 + Math.min(0.75, pace * 0.35) : 0.8)

    // The roost the flock keeps returning to wanders over the marsh.
    const room = (aspect * 0.54) / zoom
    const roost = [
      room * (0.02 + 0.32 * Math.sin(t * 0.13 + 0.6)) * Math.min(1, aspect),
      -0.09 + 0.10 * Math.sin(t * 0.19 + 1.0),
      0.3 * Math.sin(t * 0.11),
      room,
    ]

    // The falcon on screen, taken back through sweep() in draw.wgsl.
    const fx = (hawk[0] / zoom - roost[0]) / 1.42
    const girth = 0.6 + 0.3 * Math.sin(fx * 2.2 + t * 0.23)
    const bend =
      0.17 * Math.sin(fx * 1.7 - t * 0.19 + 0.6) + 0.06 * Math.sin(fx * 3.9 + t * 0.31)
    const near = [roost[0] + fx, roost[1] + (hawk[1] / zoom - roost[1] - bend) / girth]

    flock.set({
      src: birds.read,
      dst: birds.write,
      sim: {
        falcon: [near[0], near[1], roost[2], threat],
        roost,
        dt,
        time: t,
        cohesion: inputs.controls.cohesion ?? 1,
        separation: inputs.controls.separation ?? 1,
        speed: inputs.controls.speed ?? 1,
        count,
        reset,
        _pad: 0,
      },
    })
    flock.dispatch(Math.ceil(count / WORKGROUP))
    birds.swap()
    reset = 0

    darts.set({
      birds: birds.read,
      view: { aspect, far: FAR, zoom, time: t, company: COMPANY, size: 0.0084, roost: [roost[0], roost[1]] },
    })
    frame.pass({ target: flockBuffer, clear: [0, 0, 0, 0] }, darts)

    present.set({
      src: flockBuffer.color,
      present: {
        texel: flockBuffer.texelSize,
        aspect,
        time: t,
        falcon: hawk,
        heading: going,
        shown,
        fold,
        _a: 0,
        _b: 0,
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      // Rounding means many surface resizes land on identical buffer dimensions.
      // Re-seeding the flock for those scatters a settled murmuration for nothing.
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      flockBuffer.resize([w, h])
      reset = 1
    },
    dispose() {
      release(flockBuffer, birds.read, birds.write)
    },
  }
}

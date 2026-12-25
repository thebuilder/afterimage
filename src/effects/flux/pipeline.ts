import { compute, draw, effect, sampler, storage, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

/** WGSL sources, passed in so the same pipeline runs under Vite and under Node. */
export interface FluxSources {
  readonly trace: Wgsl
  readonly thread: Wgsl
  readonly present: Wgsl
}

const WORKGROUP = 64
/** Points along one thread. */
const POINTS = 48
/** Strokes of the hand the cloth remembers; the trace shader has the same number. */
const STROKES = 16

export interface FluxOptions {
  readonly count?: number
}

export function createFlux(
  setup: EffectSetup,
  src: FluxSources,
  opts: FluxOptions = {}
): EffectInstance {
  const { gpu, target, quality } = setup
  const count = opts.count ?? (quality < 1 ? 5000 : 7000)

  const nodes = storage(gpu, count * POINTS * 16)

  const dims = (w: number, h: number): [number, number] => [
    Math.max(2, Math.round(w * quality)),
    Math.max(2, Math.round(h * quality)),
  ]
  const [w0, h0] = dims(target.size[0], target.size[1])
  let lastDims: readonly [number, number] = [w0, h0]

  // Threads are a few pixels wide, so their edges need real multisampling.
  // Colour is kept as its square root, which 8 bits hold well; alpha is height.
  const cloth = makeTarget(gpu, { size: [w0, h0], format: "rgba8unorm", depth: true, msaa: true })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })

  const trace = compute(gpu, src.trace)
  const threads = draw(gpu, {
    shader: src.thread,
    instances: count,
    // No buffers: the vertex stage reads the traced points straight from storage.
    geometry: { vertexCount: POINTS * 2, topology: "triangle-strip" },
  })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  // Where the hand has combed lately: place, direction, and what is left of it.
  const strokes = Array.from({ length: STROKES }, () => ({ x: 0, y: 0, dx: 0, dy: 0, left: 0 }))
  let next = 0
  let last: [number, number] | undefined
  let whirl = 0
  let pulse = 1

  function comb(dt: number, hand: [number, number], live: boolean) {
    for (const s of strokes) s.left *= Math.exp(-dt / 1.6)
    if (!live) {
      last = undefined
      return
    }
    if (!last) last = hand
    const dx = hand[0] - last[0]
    const dy = hand[1] - last[1]
    const d = Math.hypot(dx, dy)
    if (d < 0.05) return
    // One stroke every little way along the path, so a fast sweep leaves a
    // whole parting behind it and not a row of dents.
    const n = Math.min(STROKES / 2, Math.ceil(d / 0.14))
    for (let i = 1; i <= n; i++) {
      strokes[next] = {
        x: last[0] + (dx * i) / n,
        y: last[1] + (dy * i) / n,
        dx: dx / d,
        dy: dy / d,
        left: Math.min(1, 0.35 + d * 3),
      }
      next = (next + 1) % STROKES
    }
    last = hand
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(inputs.dt, 1 / 20)
    const hand: [number, number] = [
      (inputs.mouse[0] - 0.5) * 2 * aspect,
      (0.5 - inputs.mouse[1]) * 2,
    ]
    const held = inputs.pressed ?? false
    comb(dt, hand, inputs.pointer > 0.02 || held)
    whirl += ((held ? 1 : 0) - whirl) * (1 - Math.exp(-dt * (held ? 5 : 2.2)))
    pulse += ((held ? 2.4 : 1) - pulse) * (1 - Math.exp(-dt * 4))

    const packed = strokes.map((s) => [s.x, s.y, s.dx * s.left * 4.2, s.dy * s.left * 4.2])

    trace.set({
      points: nodes,
      flow: {
        aspect,
        time: inputs.time,
        bend: inputs.controls.flow ?? 1,
        count,
        points: POINTS,
        step: 0.025 * (inputs.controls.persistence ?? 1),
        whirl,
        _pad: 0,
        hand,
        _pad2: [0, 0],
        strokes: packed,
      },
    })
    trace.dispatch(Math.ceil(count / WORKGROUP))

    threads.set({
      points: nodes,
      view: {
        aspect,
        time: inputs.time,
        points: POINTS,
        width: 0.0085,
        hand,
        pulse,
        sheen: inputs.controls.exposure ?? 1,
      },
    })
    frame.pass({ target: cloth, clear: [0.2, 0.08, 0.14, 0] }, threads)

    present.set({
      src: cloth.color,
      present: { texel: cloth.texelSize, unit: 0.5, aspect },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      cloth.resize([w, h])
    },
    dispose() {
      release(cloth, nodes)
    },
  }
}

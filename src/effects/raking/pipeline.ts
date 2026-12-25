import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { SMOOTH } from "../fullscreen.ts"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface RakingSources {
  readonly bed: Wgsl
  readonly garden: Wgsl
}

type V2 = [number, number]
type V3 = [number, number, number]

const LONG = 1536
const SHORT = 1024
/** Seconds after the last stroke before the old lines begin to come back. */
const REST = 14

const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1
  return [v[0] / l, v[1] / l, v[2] / l]
}

/** The camera leans over the garden, and the patch of gravel it can see. */
function camera(aspect: number) {
  const wide = aspect >= 1
  const pitch = wide ? 0.80 : 0.92
  const far = 5.2
  const focal = wide ? 4.0 : 3.05
  const look: V3 = wide ? [0.14 + (aspect - 1.6) * 0.1, 0, -0.10] : [0, 0, -0.10]
  const fwd: V3 = [0, -Math.sin(pitch), -Math.cos(pitch)]
  const eye: V3 = [look[0] - fwd[0] * far, look[1] - fwd[1] * far, look[2] - fwd[2] * far]
  const h = far / focal
  const halfW = 0.5 * h * Math.max(aspect, 0.4) * 1.16 + 0.06
  const halfD = ((0.5 * h) / Math.sin(pitch)) * 1.22 + 0.06
  return { wide, fwd, eye, focal, size: [halfW * 2, halfD * 2] as V2, middle: [look[0], look[2] - 0.05] as V2 }
}

/**
 * Gravel you can rake. The pointer pulls a rake with seven teeth: its head
 * trails the hand a little and turns like a real one, so lines come out as
 * smooth curves. The sun crosses a corner of the sky by itself, always low.
 */
export function createRaking(setup: EffectSetup, src: RakingSources): EffectInstance {
  const { gpu, target } = setup
  const dims = (w: number, h: number): V2 => (w >= h ? [LONG, SHORT] : [SHORT, LONG])
  let shape = dims(target.size[0], target.size[1])
  const state = pingPong(gpu, shape[0], shape[1], { format: "rgba16float" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const bed = effect(gpu, src.bed)
  const garden = effect(gpu, src.garden, { set: { samp: linear } })
  const flat = makeTarget(gpu, { size: [target.size[0], target.size[1]], format: "rgba8unorm" })
  const edges = effect(gpu, SMOOTH, { set: { samp: linear } })

  let laid = ""
  let head: V2 | null = null
  let way: V2 = [1, 0]
  let lastGesture = -1
  let rest = REST * 2
  let lean: V2 = [0, 0]

  return {
    render(frame: Frame, tgt: Target, inputs: FrameInputs) {
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
      const cam = camera(aspect)
      const rake = inputs.controls.rake ?? 1
      const depth = inputs.controls.depth ?? 1

      // The pointer, met with the ground.
      const up: V3 = [0, -cam.fwd[2], cam.fwd[1]]
      const sx = (inputs.mouse[0] - 0.5) * aspect
      const sy = 0.5 - inputs.mouse[1]
      const ray: V3 = [cam.fwd[0] * cam.focal + sx, cam.fwd[1] * cam.focal + up[1] * sy, cam.fwd[2] * cam.focal + up[2] * sy]
      const k = -cam.eye[1] / ray[1]
      const hand: V2 = [cam.eye[0] + ray[0] * k, cam.eye[2] + ray[2] * k]

      const live = inputs.pointer > 0.05
      const down = Boolean(inputs.pressed) && live
      const gesture = inputs.gesture ?? 0
      let stroke: { from: V2; to: V2; before: V2; after: V2 } | null = null
      if (!down) head = null
      else if (!head || gesture !== lastGesture) head = [hand[0], hand[1]]
      else {
        // The head is dragged on a short pole: it follows along the line to the
        // hand, and only once the pole is taut.
        const pole = 0.030
        const dx = hand[0] - head[0]
        const dy = hand[1] - head[1]
        const gap = Math.hypot(dx, dy)
        if (gap > pole + 0.002) {
          const go: V2 = [dx / gap, dy / gap]
          const to: V2 = [hand[0] - go[0] * pole, hand[1] - go[1] * pole]
          stroke = { from: head, to, before: way, after: go }
          // A sharp turn lifts the rake rather than smearing it round.
          if (way[0] * go[0] + way[1] * go[1] < 0.2) stroke.before = go
          head = to
          way = go
        }
      }
      lastGesture = gesture
      rest = down ? 0 : rest + dt

      // Laid anew whenever the controls or the shape of the screen change it.
      const key = `${rake.toFixed(3)} ${depth.toFixed(3)} ${cam.wide} ${cam.size[0].toFixed(2)}`
      const fresh = key !== laid
      laid = key
      const heal = rest > REST && rest < REST + 26 ? dt * 0.22 : 0
      if (fresh || stroke || heal > 0 || rest < 40) {
        bed.set({
          state: state.read.color,
          bed: {
            stroke: stroke ? [...stroke.from, ...stroke.to] : [0, 0, 0, 0],
            way: stroke ? [...stroke.before, ...stroke.after] : [1, 0, 1, 0],
            size: cam.size,
            middle: cam.middle,
            pull: stroke ? 1 : 0,
            fresh: fresh ? 1 : 0,
            heal,
            dt,
            rake,
            depth,
            wide: cam.wide ? 1 : 0,
          },
        })
        frame.pass(state.write, bed)
        state.swap()
      }

      // The sun keeps to the far left, never high; the hand can coax it a little.
      const pull = 1 - Math.exp(-dt * 3)
      const want: V2 = live ? [inputs.mouse[0] - 0.5, 0.5 - inputs.mouse[1]] : [0, 0]
      lean = [lean[0] + (want[0] - lean[0]) * pull, lean[1] + (want[1] - lean[1]) * pull]
      const drift = inputs.controls.drift ?? 1
      const bearing = -2.42 + 0.42 * Math.sin(t * 0.075 * drift) + lean[0] * 0.75
      const height = 0.44 + 0.09 * Math.sin(t * 0.053 * drift + 0.6) + lean[1] * 0.20
      const sun = unit([Math.cos(bearing) * Math.cos(height), Math.sin(height), Math.sin(bearing) * Math.cos(height)])
      const g = Math.min(1, Math.max(0, (height - 0.18) / 0.45))

      garden.set({
        bed: state.read.color,
        view: {
          res: tgt.size,
          time: t,
          wide: cam.wide ? 1 : 0,
          eye: [...cam.eye, cam.focal],
          fwd: [...cam.fwd, 0.5],
          sun: [...sun, 0.5],
          tone: [1.0, 0.70 + 0.16 * g, 0.42 + 0.26 * g, 1],
          size: cam.size,
          middle: cam.middle,
        },
      })
      frame.pass(flat, garden)
      edges.set({ src: flat.color })
      frame.pass(tgt, edges)
    },
    resize(width, height) {
      flat.resize([width, height])
      const next = dims(width, height)
      if (next[0] !== shape[0]) {
        shape = next
        state.read.resize([next[0], next[1]])
        state.write.resize([next[0], next[1]])
        laid = ""
      }
    },
    dispose() {
      release(state.read, state.write, flat)
    },
  }
}

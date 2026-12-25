import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface MistedSources {
  readonly street: Wgsl
  readonly blur: Wgsl
  readonly step: Wgsl
  readonly present: Wgsl
}

/** The mask of what has been wiped keeps this long edge at most. */
const MAX_EDGE = 1100
/** The street is only seen out of focus, so it is drawn small. */
const STREET_EDGE = 720
/** And its glow through the fog smaller still. */
const HAZE_EDGE = 150

type V2 = [number, number]

/**
 * Before anyone touches it, and again whenever it has been left alone, an
 * unseen finger draws on the breath: a heart, and next time a smile. Points
 * are in screen heights from the drawing's middle; null lifts the finger.
 */
const EVERY = 17
const heart = (k: number): V2 | null => {
  if (k > 1) return null
  const a = Math.PI + (k + 0.004) * Math.PI * 2
  const x = 16 * Math.sin(a) ** 3
  const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)
  return [-x / 62, (y + 2) / 62]
}
const smile = (k: number): V2 | null => {
  if (k < 0.62) {
    const a = Math.PI * 0.5 + (k / 0.6) * Math.PI * 2
    return [0.235 * Math.cos(a), 0.235 * Math.sin(a)]
  }
  if (k > 0.66 && k < 0.7) return [-0.085, 0.09 - (k - 0.66) * 1.3]
  if (k > 0.74 && k < 0.78) return [0.085, 0.09 - (k - 0.74) * 1.3]
  if (k > 0.83 && k <= 1) {
    const a = Math.PI * (1.17 + 0.66 * ((k - 0.83) / 0.17))
    return [0.145 * Math.cos(a), 0.005 + 0.145 * Math.sin(a)]
  }
  return null
}

function drawn(t: number, aspect: number): V2 | null {
  const round = Math.floor(t / EVERY)
  const k = (t - round * EVERY - 0.35) / 3.1
  if (k < 0 || k > 1) return null
  const even = round % 2 === 0
  const at = (even ? heart : smile)(k)
  if (!at) return null
  const wide = Math.min(1, Math.max(0, (aspect - 0.7) / 0.6))
  const size = 0.62 + 0.38 * wide
  const cx = 0.5 + (even ? 0.2 : 0.17) * wide
  const cy = 0.47 - 0.1 * (1 - wide)
  return [cx + (at[0] * size) / aspect, cy - at[1] * size]
}

export function createMisted(setup: EffectSetup, src: MistedSources): EffectInstance {
  const { gpu, target, quality } = setup

  const dims = (w: number, h: number): [number, number] => {
    const scale = Math.min(quality, MAX_EDGE / Math.max(w, h, 1))
    return [Math.max(8, Math.round(w * scale)), Math.max(8, Math.round(h * scale))]
  }

  const [w0, h0] = dims(target.size[0], target.size[1])
  // A slow refog is a tiny change per frame, below what 8 bits can hold.
  const state = pingPong(gpu, w0, h0, { format: "rgba16float" })
  const linear = sampler(gpu, {
    minFilter: "linear",
    magFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  })

  const small = (w: number, h: number, edge: number): [number, number] => {
    const k = edge / Math.max(w, h, 1)
    return [Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k))]
  }
  const street = makeTarget(gpu, { size: small(target.size[0], target.size[1], STREET_EDGE), format: "rgba16float" })
  const across = makeTarget(gpu, { size: small(target.size[0], target.size[1], HAZE_EDGE), format: "rgba16float" })
  const haze = makeTarget(gpu, { size: small(target.size[0], target.size[1], HAZE_EDGE), format: "rgba16float" })
  const scene = effect(gpu, src.street)
  const blurX = effect(gpu, src.blur, { set: { samp: linear } })
  const blurY = effect(gpu, src.blur, { set: { samp: linear } })

  const step = effect(gpu, src.step, { set: { samp: linear } })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let prev: [number, number] | null = null
  let wasAuto = false
  let alone = 0
  let palm = 0
  let lastPointer = 0
  let lastGesture = 0
  let brokenAt: [number, number] | null = null
  let lastDims: readonly [number, number] = [w0, h0]

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    // The finger only draws while nobody else is at the window.
    alone = inputs.pointer > 0.05 ? -6 : alone + inputs.dt
    const auto = alone < 0 ? null : drawn(alone, aspect)
    const hand: [number, number] = auto ?? [inputs.mouse[0], inputs.mouse[1]]
    const wipe = auto ? 1 : Math.min(1, inputs.pointer * 1.5)
    // A press lays the side of the hand on the glass instead of a fingertip.
    palm += ((inputs.pressed && !auto ? 1 : 0) - palm) * (1 - Math.exp(-inputs.dt * 12))
    // A stroke only joins frames that belong to one gesture. The pointer
    // arrives by jumping, not gliding: the first move after idle, after the
    // unseen hand, or on coming back in from outside lands far from the last
    // known position, and joining the two would wipe a long streak at once.
    // So any of those, or a jump too long for one frame, starts a new stroke.
    const jump = prev ? Math.hypot((hand[0] - prev[0]) * aspect, hand[1] - prev[1]) > 0.25 : true
    // A gesture can end while the pointer is outside, frames before it comes
    // back, so remember where it ended and start fresh at the first move after.
    const gesture = inputs.gesture ?? 0
    if (gesture !== lastGesture) brokenAt = hand
    const moved = brokenAt !== null && (hand[0] !== brokenAt[0] || hand[1] !== brokenAt[1])
    const fresh = !auto && (lastPointer < 0.02 || brokenAt !== null)
    if (moved) brokenAt = null
    const from = prev && !fresh && !jump && wasAuto === (auto !== null) ? prev : hand
    prev = hand
    wasAuto = auto !== null
    lastPointer = inputs.pointer
    lastGesture = gesture

    step.set({
      state: state.read.color,
      sim: {
        texel: state.read.texelSize,
        mouse: hand,
        prev: from,
        dt: Math.min(inputs.dt, 1 / 30),
        time: inputs.time,
        brush: (inputs.controls.brush ?? 1) * (auto ? 0.62 : 1 + 1.5 * palm),
        refog: inputs.controls.refog ?? 1,
        drips: inputs.controls.drips ?? 1,
        wipe,
        aspect,
        _pad: 0,
      },
    })
    frame.pass(state.write, step)
    state.swap()

    scene.set({ scene: { res: street.size, time: inputs.time, aspect } })
    frame.pass(street, scene)
    blurX.set({ source: street.color, blur: { step: [1.15 / across.size[0], 0] } })
    frame.pass(across, blurX)
    blurY.set({ source: across.color, blur: { step: [0, 1.15 / across.size[1]] } })
    frame.pass(haze, blurY)

    present.set({
      state: state.read.color,
      street: street.color,
      haze: haze.color,
      view: {
        texel: state.read.texelSize,
        res: tgt.size,
        time: inputs.time,
        drips: inputs.controls.drips ?? 1,
        aspect,
        _pad: 0,
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      state.read.resize([w, h])
      state.write.resize([w, h])
      street.resize(small(width, height, STREET_EDGE))
      across.resize(small(width, height, HAZE_EDGE))
      haze.resize(small(width, height, HAZE_EDGE))
    },
    dispose() {
      release(state.read, state.write, street, across, haze)
    },
  }
}

import { effect, pingPong, sampler } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface ReactionSources {
  readonly seed: Wgsl
  readonly step: Wgsl
  readonly present: Wgsl
}

export interface ReactionOptions {
  /** Simulation steps per displayed frame. More steps means faster growth. */
  readonly substeps?: number
}

export function createReaction(
  setup: EffectSetup,
  src: ReactionSources,
  opts: ReactionOptions = {}
): EffectInstance {
  const { gpu, target, quality } = setup
  const substeps = opts.substeps ?? 12
  // The first moments run faster, so the coral has closed over the frame before
  // anyone has read the title. The grid is small enough to afford it.
  const EAGER = 40
  const EAGER_FOR = 1.6

  // Gray-Scott has no intrinsic scale: its features are a fixed number of
  // texels across, so running it at native resolution on a 4K hero produces
  // hair-fine filigree while the same code on a small canvas produces fat
  // blobs. Capping the long edge fixes the pattern scale on screen, and makes
  // the steps affordable at any canvas size.
  const MAX_EDGE = 640
  const dims = (w: number, h: number): [number, number] => {
    const scale = Math.min(quality, MAX_EDGE / Math.max(w, h, 1))
    return [Math.max(8, Math.round(w * scale)), Math.max(8, Math.round(h * scale))]
  }

  // The chemical field needs more than 8 bits: Gray-Scott increments are ~1e-3
  // per step, and in an 8-bit target every one of them quantises to zero.
  const [w0, h0] = dims(target.size[0], target.size[1])
  const state = pingPong(gpu, w0, h0, { format: "rgba16float" })

  // Nearest sampling: the Laplacian addresses exact texels, and linear filtering
  // would smear the stencil into a blur that damps the pattern out.
  const nearest = sampler(gpu, { minFilter: "nearest", magFilter: "nearest" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })

  const seed = effect(gpu, src.seed)
  // A pair, because the two directions of the ping-pong bind different textures
  // and an effect's uniforms are shared by every pass it is drawn into.
  const stepA = effect(gpu, src.step, { set: { samp: nearest } })
  const stepB = effect(gpu, src.step, { set: { samp: nearest } })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let needsSeed = true
  let lastDims: readonly [number, number] = [w0, h0]
  let grown = 0
  let was: readonly [number, number] | undefined
  // Flesh flinches from a hand at once and forgives it slowly.
  let shy = 0
  let hand: readonly number[] = [0.5, 0.5]

  function reseed(frame: Frame, time: number) {
    seed.set({ seed: { res: state.write.size, time, _pad: 0 } })
    frame.pass(state.write, seed)
    state.swap()
    seed.set({ seed: { res: state.write.size, time, _pad: 0 } })
    frame.pass(state.write, seed)
    state.swap()
    needsSeed = false
    grown = 0
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    if (needsSeed) reseed(frame, inputs.time)

    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const held = inputs.pressed ?? false
    const live = held || inputs.pointer > 0.05
    const want = held ? 1 : Math.min(1, inputs.pointer * 1.6)
    shy += (want - shy) * (1 - Math.exp(-inputs.dt * (want > shy ? 11 : 1.4)))
    const lag = 1 - Math.exp(-inputs.dt * 16)
    hand = hand.map((v, i) => v + (inputs.mouse[i] - v) * lag)

    const uniform = {
      texel: state.read.texelSize,
      from0: live && was ? was : inputs.mouse,
      to: inputs.mouse,
      // Feed and kill are the two numbers that decide which Gray-Scott regime
      // the medium sits in, which makes them the only knobs worth exposing.
      feed: inputs.controls.feed ?? 0.0367,
      kill: inputs.controls.kill ?? 0.0605,
      time: inputs.time,
      // A passing hand thins the ridges under it; a press eats them away.
      graze: held ? 1 : Math.min(1, inputs.pointer * 1.6) * 0.22,
      aspect,
      reach: held ? 0.085 : 0.05,
    }
    was = live ? inputs.mouse : undefined
    stepA.set({ sim: uniform })
    stepB.set({ sim: uniform })
    const steps = grown < EAGER_FOR ? EAGER : substeps
    grown += inputs.dt

    // Alternating effects, so each pass carries its own source binding.
    for (let i = 0; i < steps; i++) {
      const fx = i % 2 === 0 ? stepA : stepB
      fx.set({ state: state.read.color })
      frame.pass(state.write, fx)
      state.swap()
    }

    present.set({
      state: state.read.color,
      present: {
        texel: state.read.texelSize,
        relief: inputs.controls.relief ?? 1,
        time: inputs.time,
        hand,
        shy,
        aspect,
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      // The grid long edge is capped, so many surface resizes land on identical
      // internal dimensions. Reseeding for those throws the grown pattern away
      // and pays two extra passes for nothing.
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      state.read.resize([w, h])
      state.write.resize([w, h])
      needsSeed = true
    },
    dispose() {
      release(state.read, state.write)
    },
  }
}

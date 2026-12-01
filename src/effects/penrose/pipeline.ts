import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface PenroseSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the phason: a two-dimensional shift of the
 * pentagrid's offsets that keeps the tiling Penrose but flips tiles as it
 * moves. Left alone it rests near zero, so the tiling shows its five-fold
 * star, and it breathes a little, so now and then a hexagon of three tiles
 * turns over. The pointer pulls it: moving across the screen moves the
 * shift, and every tile whose hexagon it crosses flips. Pressing stirs it.
 * A lagging copy of the shift marks which tiles flipped in the last moment,
 * so they dissolve from old to new and glow as the lag catches up.
 */
const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createPenrose(setup: EffectSetup, src: PenroseSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const phase: [number, number] = [0, 0]
  const vel: [number, number] = [0, 0]
  const lag: [number, number] = [0, 0]
  let glow = 0

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const reach = inputs.controls.reach ?? 1

    // Where the shift wants to be: under the hand, or resting and breathing.
    let want: [number, number] = [0.025 * Math.sin(t * 0.21), 0.025 * Math.sin(t * 0.17 + 1.3)]
    if (live) want = [(inputs.mouse[0] - 0.5) * 0.4 * reach, (0.5 - inputs.mouse[1]) * 0.4 * reach]
    if (pressed) {
      want[0] += 0.12 * Math.sin(t * 2.3)
      want[1] += 0.12 * Math.cos(t * 1.9)
    }
    // A slow, well damped spring, so the shift glides after the hand and the
    // flips arrive a few at a time rather than all at once.
    for (let i = 0; i < 2; i++) {
      vel[i] += ((want[i] - phase[i]) * 9 - vel[i] * 6) * dt
      phase[i] += vel[i] * dt
      lag[i] += (phase[i] - lag[i]) * (1 - Math.exp(-dt / 0.5))
    }
    glow += ((live || pressed ? 1 : 0.7) - glow) * (1 - Math.exp(-dt * 3))

    // The star at the centre of symmetry sits right of the headline on wide
    // screens and high on tall ones, above it, and the plane turns very slowly.
    const wide = smooth(1.0, 1.6, aspect)
    const tall = 1 - smooth(0.6, 1.0, aspect)
    // Tall screens count tiles across, so a phone keeps about seven.
    const tiles = (inputs.controls.scale ?? 9) * Math.max(1, 0.72 / aspect)
    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        frame: [0.2 * aspect * wide, 0.16 * tall, tiles, t * 0.004],
        phase: [phase[0], phase[1], lag[0], lag[1]],
        glow: [glow, inputs.controls.colour ?? 1, 0, 0],
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface LancetSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the sun and the camera. The pointer is the sun: across
 * the screen swings it from one side of the windows to the other, and up the
 * screen raises it, so the coloured picture on the floor slides, stretches
 * and shortens, and the beams through the dust swing with it. Left alone the
 * sun drifts slowly. Clouds pass over it, as a sum of slow waves, so the
 * light swells and fades the way it does on a broken day.
 */
type V3 = [number, number, number]

function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export function createLancet(setup: EffectSetup, src: LancetSources): EffectInstance {
  const { gpu } = setup
  const fx = effect(gpu, src.scene)
  let az = 0.18
  let el = 0.62

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05

    // Where the sun wants to be: under the hand, or drifting by itself.
    const wantAz = live ? (inputs.mouse[0] - 0.5) * 0.9 : 0.18 * Math.sin(t * 0.045) + 0.06 * Math.sin(t * 0.11)
    const wantEl = live ? 0.42 + (1 - inputs.mouse[1]) * 0.5 : 0.62 + 0.06 * Math.sin(t * 0.031 + 1)
    const k = 1 - Math.exp(-dt * (live ? 2.2 : 0.6))
    az += (wantAz - az) * k
    el += (wantEl - el) * k
    // Toward the sun: up, and out through the wall (negative z).
    const sun: V3 = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]

    // Clouds: a few slow waves; cover sets how often they hide the sun.
    const cover = inputs.controls.clouds ?? 0.4
    const w = 0.5 + 0.5 * (Math.sin(t * 0.13) * 0.5 + Math.sin(t * 0.071 + 2) * 0.3 + Math.sin(t * 0.23 + 4) * 0.2)
    const shade = smooth(1 - cover, 1.15 - cover * 0.6, w)
    const bright = 1.0 - 0.8 * shade

    // Wide screens set the windows right of centre with the floor below;
    // tall ones step back and keep the windows in the upper half.
    const portrait = 1 - smooth(0.8, 1.2, aspect)
    const eye: V3 = [2.0 - 1.4 * portrait, 2.7, 10.0 + 2.5 * portrait]
    const look: V3 = [0.2 - 0.2 * portrait, 1.85, 1.6]
    const focal = Math.min(1.35, Math.max(0.85, aspect * 1.05))
    const shift = [-0.22 * smooth(1.0, 1.6, aspect), 0.0]

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        eye: [eye[0], eye[1], eye[2], focal],
        look: [look[0], look[1], look[2], 0],
        shift: [shift[0], shift[1], inputs.controls.haze ?? 0.6, cover],
        sun: [sun[0], sun[1], sun[2], bright * 3.2],
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

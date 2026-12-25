import { effect, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface LancetSources {
  readonly scene: Wgsl
  readonly bake: Wgsl
  readonly soften: Wgsl
}

/** The window wall held in the light textures is this many metres across. */
const PANE = 5.2
/** How soft each blurred copy of the light is, in metres on the glass. */
const SOFT = [0.0126, 0.027, 0.058]

/**
 * One pass, smoothed at the edges, with the light the glass lets through drawn
 * once at four softnesses before the first frame. Here live the sun and the camera. The
 * pointer is the sun: across the screen swings it from one side of the
 * windows to the other, and up the screen raises it, so the coloured picture
 * on the floor slides, stretches and shortens, and the beams through the dust
 * swing with it. Holding down parts the clouds and the sun bursts through.
 * Left alone the sun drifts slowly and clouds pass over it, as a sum of slow
 * waves, so the light swells and fades the way it does on a broken day.
 */
type V3 = [number, number, number]

function smooth(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

export function createLancet(setup: EffectSetup, src: LancetSources): EffectInstance {
  const { gpu } = setup
  const samp = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const pane = (edge: number) => makeTarget(gpu, { size: [edge, edge], format: "rgba16float" })
  const sharp = pane(1024)
  const bake = effect(gpu, src.bake)
  const blurs = SOFT.map((metres) => {
    const half = pane(512)
    const out = pane(512)
    const sigma = (metres / PANE) * 512
    const across = effect(gpu, src.soften, { set: { samp, src: sharp.color, soft: { step: [1 / 512, 0], sigma } } })
    const down = effect(gpu, src.soften, { set: { samp, src: half.color, soft: { step: [0, 1 / 512], sigma } } })
    return { half, out, across, down }
  })
  let baked = false
  const fx = effect(gpu, src.scene, {
    set: { samp, pane0: sharp.color, pane1: blurs[0].out.color, pane2: blurs[1].out.color, pane3: blurs[2].out.color },
  })
  const edges = smoothEdges(setup)
  let az = -0.3
  let el = 0.62
  let burst = 0

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05

    // Where the sun wants to be: under the hand, or drifting by itself.
    const wantAz = live ? (inputs.mouse[0] - 0.5) * 1.1 : -0.3 + 0.16 * Math.sin(t * 0.05) + 0.05 * Math.sin(t * 0.11)
    const wantEl = live ? 0.46 + (1 - inputs.mouse[1]) * 0.42 : 0.62 + 0.05 * Math.sin(t * 0.031 + 1)
    const k = 1 - Math.exp(-dt * (live ? 4 : 0.6))
    az += (wantAz - az) * k
    el += (wantEl - el) * k
    // Toward the sun: up, and out through the wall (negative z).
    const sun: V3 = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)]

    // Clouds: a few slow waves; cover sets how often they hide the sun.
    const cover = inputs.controls.clouds ?? 0.4
    const w = 0.5 + 0.5 * (Math.sin(t * 0.13) * 0.5 + Math.sin(t * 0.071 + 2) * 0.3 + Math.sin(t * 0.23 + 4) * 0.2)
    const shade = smooth(1 - cover, 1.15 - cover * 0.6, w)
    burst += ((inputs.pressed ? 1 : 0) - burst) * (1 - Math.exp(-dt * (inputs.pressed ? 5 : 1.6)))
    const bright = (1 - 0.62 * shade) * (1 - burst) + 1.55 * burst

    // Wide screens set the windows right of centre with the pillar beside
    // them; tall ones step back and keep the windows in the upper half.
    const wide = smooth(0.8, 1.35, aspect)
    const eye: V3 = [0.3 * wide, 2.0, 7.9 + 1.7 * (1 - wide)]
    const focal = 0.95 * wide + Math.max(0.62, aspect * 1.45) * (1 - wide)
    const shift = [-0.2 * smooth(1.0, 1.7, aspect), 0.022 * wide - 0.02 * (1 - wide)]

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        eye: [eye[0], eye[1], eye[2], focal],
        shift: [shift[0], shift[1], inputs.controls.haze ?? 0.6, 0.06 * wide],
        sun: [sun[0], sun[1], sun[2], bright * 3.4],
        pillar: [3.4 * wide + 2.35 * (1 - wide), 2.3 * wide + 1.6 * (1 - wide), 0.42 * wide + 0.3 * (1 - wide), 0],
      },
    })
    if (!baked) {
      baked = true
      frame.pass(sharp, bake)
      for (const b of blurs) {
        frame.pass(b.half, b.across)
        frame.pass(b.out, b.down)
      }
    }
    frame.pass(edges.flat, fx)
    edges.draw(frame, tgt)
  }

  function dispose() {
    release(sharp, ...blurs.flatMap((b) => [b.half, b.out]))
    edges.dispose()
  }

  return { render, resize: edges.resize, dispose }
}

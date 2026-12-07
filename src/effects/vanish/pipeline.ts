import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface VanishSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the flight. The corridor is a row of frames every
 * half unit along a slowly winding path; the camera travels along it,
 * cruising by itself and speeding up while you hold, and it drifts toward
 * the side of the screen the pointer is on, banking as it turns. Each frame,
 * the 28 frames ahead are placed on screen: their offset from the camera
 * divided by their depth.
 */
const SPACING = 0.5
const COUNT = 28

interface Spring {
  x: number
  v: number
}

function spring(s: Spring, target: number, k: number, c: number, h: number) {
  s.v += (k * (target - s.x) - c * s.v) * h
  s.x += s.v * h
}

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

function path(w: number): [number, number] {
  return [0.9 * Math.sin(w * 0.13) + 0.45 * Math.sin(w * 0.071 + 1.0), 0.5 * Math.sin(w * 0.109 + 2.0) + 0.18 * Math.sin(w * 0.23)]
}

export function createVanish(setup: EffectSetup, src: VanishSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let travel = 0
  const speed: Spring = { x: 1.1, v: 0 }
  const cx: Spring = { x: 0, v: 0 }
  const cy: Spring = { x: 0, v: 0 }
  let roll = 0

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const cruise = 1.1 * (inputs.controls.cruise ?? 1)

    // Steering: lean toward the pointer, or wander a little by itself.
    const tx = live ? (inputs.mouse[0] - 0.5) * 0.7 : 0.12 * Math.sin(t * 0.21)
    const ty = live ? (0.5 - inputs.mouse[1]) * 0.5 : 0.08 * Math.sin(t * 0.17 + 1)
    const STEPS = 4
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      spring(speed, pressed ? 7.5 : cruise, pressed ? 2.2 : 1.4, pressed ? 2.6 : 2.4, h)
      spring(cx, tx, 3, 3.2, h)
      spring(cy, ty, 3, 3.2, h)
    }
    travel += Math.max(0, speed.x) * dt
    // Bank into the turn: the path's own bend ahead plus the steering.
    const ahead = path(travel + 3)
    const here = path(travel)
    const wantRoll = -0.35 * (ahead[0] - here[0]) - 0.5 * cx.v
    roll += (wantRoll - roll) * (1 - Math.exp(-dt * 2.5))

    // Where the corridor vanishes: right of the headline on a wide screen,
    // a little high on a tall one.
    const wide = smooth(0.9, 1.4, aspect)
    const vp: [number, number] = [aspect * (0.5 + 0.14 * wide), 0.6 - 0.05 * wide]
    const scale = Math.min(1, aspect)

    const frames: [number, number, number, number][] = []
    const first = Math.floor(travel / SPACING) + 1
    for (let k = 0; k < COUNT; k++) {
      const idx = first + k
      const w = idx * SPACING
      const z = (w - travel) / scale
      const p = path(w)
      const ox = p[0] - here[0] - cx.x
      const oy = p[1] - here[1] - cy.x
      frames.push([vp[0] + ox / z, vp[1] + oy / z, z, idx])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cam: [vp[0] - cx.x * 0.1, vp[1] - cy.x * 0.1, travel, Math.min(1, Math.max(0, (speed.x - cruise) / 6))],
        look: [cx.x, cy.x, roll, inputs.controls.glow ?? 1],
        frames,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

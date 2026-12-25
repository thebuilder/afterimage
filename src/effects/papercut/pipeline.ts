import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface PapercutSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the viewpoint and the hand. The stack of sheets is
 * seen from a point that sways a little by itself and leans toward the
 * pointer, so the sheets slide over each other in parallax, and the light
 * swings a little the other way so the shadows follow. Where the pointer
 * rests the paper rises into a hill, a few new rings of paper opening round
 * it; pressing lifts it higher, and it sinks back slowly when let go.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
interface Spring {
  x: number
  v: number
}

function spring(s: Spring, target: number, k: number, c: number, h: number) {
  s.v += (k * (target - s.x) - c * s.v) * h
  s.x += s.v * h
}

export function createPapercut(setup: EffectSetup, src: PapercutSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const edges = smoothEdges(setup)
  const tx: Spring = { x: 0, v: 0 }
  const ty: Spring = { x: 0, v: 0 }
  const rise: Spring = { x: 0, v: 0 }
  let hx = 0
  let hy = 0.5
  let placed = false

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const depth = inputs.controls.depth ?? 1

    // Where the viewpoint leans: a slow sway, or toward the pointer.
    let wx = 0.5 * Math.sin(t * 0.23)
    let wy = 0.35 * Math.sin(t * 0.17 + 1.1)
    if (live) {
      wx = (inputs.mouse[0] - 0.5) * 2
      wy = (0.5 - inputs.mouse[1]) * 2
    }
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    if (!placed && live) {
      hx = mx
      hy = my
      placed = true
    }
    const k = 1 - Math.exp(-dt * 6)
    hx += (mx - hx) * k
    hy += (my - hy) * k
    const STEPS = 4
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      spring(tx, wx, 10, 6, h)
      spring(ty, wy, 10, 6, h)
      spring(rise, pressed ? 0.42 : live ? 0.16 : 0, pressed ? 9 : 4, pressed ? 4 : 4.5, h)
    }

    // Each sheet shifts by this much per level, away from where you lean.
    const par = 0.0042 * depth
    const lx = 0.75 - 0.25 * tx.x
    const ly = -0.65 - 0.2 * ty.x
    const ll = Math.hypot(lx, ly) || 1

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        tilt: [-tx.x * par, -ty.x * par, lx / ll, ly / ll],
        hand: [hx, hy, Math.max(0, rise.x), 0.16 * Math.min(1, aspect) + 0.04],
        cfg: [10, inputs.controls.colour ?? 1, 1, 0],
      },
    })
    frame.pass(edges.flat, fx)
    edges.draw(frame, tgt)
  }

  return { render, resize: edges.resize, dispose: edges.dispose }
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface QuarterSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the tiles' angles. Every tile rests at a whole number
 * of quarter turns; a tap turns the tile under it one more quarter, and a
 * drag turns every tile it crosses, so you can rewrite the poster in
 * strokes. Each angle follows its target on a lively spring, so a tile
 * overshoots a hair and settles. Left alone, a wave of turns spreads out
 * from somewhere every few seconds, tile by tile, like falling dominoes.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const MAX = 160
const QUARTER = Math.PI / 2

export function createQuarter(setup: EffectSetup, src: QuarterSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const angle = new Float32Array(MAX)
  const vel = new Float32Array(MAX)
  const target = new Float32Array(MAX)
  // Turns waiting to happen: tile index and when.
  let queue: { k: number; at: number; dir: number }[] = []
  let seed = 2718
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // Start with every tile at its own quarter.
  for (let k = 0; k < MAX; k++) {
    target[k] = Math.floor(rnd() * 4) * QUARTER
    angle[k] = target[k]
  }

  let wasPressed = false
  let lastTile = -1
  let lastTouch = -99
  let nextWave = 1.2

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const size = inputs.controls.size ?? 1

    // The grid: about eight rows on a wide screen, at least four and a half
    // columns on a tall one, and never more tiles than there are slots.
    let cell = Math.min(0.13, aspect / 4.5) * size
    cell = Math.max(cell, Math.sqrt((aspect * 1.05) / MAX) * 1.02)
    const cols = Math.ceil(aspect / cell)
    const rows = Math.ceil(1 / cell)
    const count = cols * rows

    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    const ci = Math.floor(mx / cell)
    const cj = Math.floor(my / cell)
    const here = ci >= 0 && ci < cols && cj >= 0 && cj < rows ? cj * cols + ci : -1

    // A tap turns a tile; a drag turns each new tile it crosses.
    if (pressed && here >= 0 && (!wasPressed || here !== lastTile)) {
      target[here] += QUARTER
      lastTile = here
    }
    if (!pressed) lastTile = -1
    if (pressed) lastTouch = t
    wasPressed = pressed

    // A wave of turns, spreading out from one tile like dominoes.
    if (t > nextWave) {
      if (t - lastTouch > 5) {
        const oi = Math.floor(rnd() * cols)
        const oj = Math.floor(rnd() * rows)
        const dir = rnd() < 0.5 ? 1 : -1
        const reach = 2 + Math.floor(rnd() * 4)
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            const d = Math.hypot(i - oi, j - oj)
            if (d <= reach + 0.5) queue.push({ k: j * cols + i, at: t + d * 0.11, dir })
          }
        }
      }
      nextWave = t + 2.6 + 1.8 * rnd()
    }
    if (queue.length) {
      const due = queue.filter((q) => q.at <= t)
      for (const q of due) target[q.k] += q.dir * QUARTER
      queue = queue.filter((q) => q.at > t)
    }

    // Springs: a quick turn with a small overshoot.
    const STEPS = 3
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      for (let k = 0; k < count; k++) {
        vel[k] += (150 * (target[k] - angle[k]) - 15 * vel[k]) * h
        angle[k] += vel[k] * h
      }
    }
    // Keep the numbers small without changing what they mean.
    for (let k = 0; k < count; k++) {
      if (Math.abs(target[k]) > 40 && Math.abs(target[k] - angle[k]) < 1e-3) {
        const wrap = Math.round(target[k] / (2 * Math.PI)) * 2 * Math.PI
        target[k] -= wrap
        angle[k] -= wrap
      }
    }

    const turn: [number, number, number, number][] = []
    for (let k = 0; k < MAX; k += 4) turn.push([angle[k], angle[k + 1], angle[k + 2], angle[k + 3]])
    const wide = aspect > 1
    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        grid: [cell, cols, rows, inputs.controls.ink ?? 1],
        quiet: wide ? [0.46 * aspect, 0.4, 0, 0] : [aspect + 1, 0.3, 0, 0],
        turn,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

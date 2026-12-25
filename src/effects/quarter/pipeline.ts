import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface QuarterSources {
  readonly scene: Wgsl
}

/**
 * Here live the blocks' turns and heights. Every block rests at a whole
 * number of quarter turns; a tap turns the one under it a quarter more, and a
 * drag turns every block it crosses, so you can rewrite the floor in strokes.
 * A block may only spin once it stands clear of its neighbours: it is pushed
 * up, turns on a lively spring and drops back in with a small bounce. The one
 * under the hand stands a little proud. Left alone, a wave of turns spreads
 * out from somewhere every few seconds, like falling dominoes.
 * World units are blocks: x right, y away, z up, with the tops at z = 0.
 */
const COLS = 22
const ROWS = 14
const MAX = COLS * ROWS
const QUARTER = Math.PI / 2
const PITCH = 0.56
const HALF_FOV = Math.tan(0.29)
const RAISED = 0.62

const wrap = (n: number, m: number) => ((n % m) + m) % m

export function createQuarter(setup: EffectSetup, src: QuarterSources): EffectInstance {
  const edges = smoothEdges(setup)
  const fx = effect(setup.gpu, src.scene)
  const angle = new Float32Array(MAX)
  const vel = new Float32Array(MAX)
  const target = new Float32Array(MAX)
  const lift = new Float32Array(MAX)
  const rise = new Float32Array(MAX)
  // Turns waiting to happen: block index and when.
  let queue: { k: number; at: number; dir: number }[] = []
  let seed = 2718
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  // Start with every block at its own quarter.
  for (let k = 0; k < MAX; k++) {
    target[k] = Math.floor(rnd() * 4) * QUARTER
    angle[k] = target[k]
  }

  let wasPressed = false
  let last: [number, number] | null = null
  let lastTouch = -99
  let nextWave = 0.9

  const right: [number, number, number, number] = [1, 0, 0, 0]
  const up: [number, number, number, number] = [0, Math.cos(PITCH), Math.sin(PITCH), 0]
  const fwd: [number, number, number, number] = [0, Math.sin(PITCH), -Math.cos(PITCH), 0]

  const index = (i: number, j: number) => wrap(j + 7, ROWS) * COLS + wrap(i + 11, COLS)

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const size = inputs.controls.size ?? 1

    // About seven blocks deep on a wide screen, five across on a tall one.
    const away = Math.max(11.2, 5 / (2 * HALF_FOV * aspect)) / size
    const eye: [number, number, number, number] = [0.35, -Math.sin(PITCH) * away, Math.cos(PITCH) * away, HALF_FOV]

    // The point on the floor under a place on the screen.
    const floorAt = (mx: number, my: number): [number, number] => {
      const sx = (mx * 2 - 1) * aspect * HALF_FOV
      const sy = (1 - my * 2) * HALF_FOV
      const dy = fwd[1] + up[1] * sy
      const dz = fwd[2] + up[2] * sy
      const k = -eye[2] / dz
      return [eye[0] + sx * k, eye[1] + dy * k]
    }

    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const [fx0, fy0] = floorAt(inputs.mouse[0], inputs.mouse[1])
    const here: [number, number] = [Math.floor(fx0), Math.floor(fy0)]
    const under = live ? index(here[0], here[1]) : -1

    // A tap turns a block; a drag turns each new one it crosses.
    if (pressed) {
      if (!wasPressed || !last) {
        target[under] += QUARTER
      } else if (here[0] !== last[0] || here[1] !== last[1]) {
        const n = Math.max(Math.abs(here[0] - last[0]), Math.abs(here[1] - last[1]))
        for (let s = 1; s <= Math.min(n, 12); s++) {
          const i = Math.round(last[0] + ((here[0] - last[0]) * s) / n)
          const j = Math.round(last[1] + ((here[1] - last[1]) * s) / n)
          target[index(i, j)] += QUARTER
        }
      }
      last = here
      lastTouch = t
      queue = []
    } else {
      last = null
    }
    wasPressed = pressed

    // A wave of turns, spreading out from one block like dominoes.
    if (t > nextWave) {
      if (t - lastTouch > 4) {
        const [oi, oj] = floorAt(0.3 + 0.6 * rnd(), 0.15 + 0.5 * rnd()).map(Math.floor)
        const dir = rnd() < 0.5 ? 1 : -1
        const reach = 1 + Math.floor(rnd() * 3)
        for (let j = -reach; j <= reach; j++) {
          for (let i = -reach; i <= reach; i++) {
            const d = Math.hypot(i, j)
            if (d <= reach + 0.5) queue.push({ k: index(oi + i, oj + j), at: t + d * 0.16, dir })
          }
        }
      }
      nextWave = t + 2.4 + 1.6 * rnd()
    }
    if (queue.length) {
      for (const q of queue) if (q.at <= t) target[q.k] += q.dir * QUARTER
      queue = queue.filter((q) => q.at > t)
    }

    const STEPS = 3
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      for (let k = 0; k < MAX; k++) {
        const left = Math.abs(target[k] - angle[k])
        const turning = left > 0.05 || Math.abs(vel[k]) > 0.6
        const want = turning ? RAISED : k === under ? 0.07 : 0
        rise[k] += (240 * (want - lift[k]) - (turning ? 24 : 19) * rise[k]) * h
        lift[k] += rise[k] * h
        if (lift[k] < 0) {
          lift[k] = 0
          rise[k] *= -0.28
        }
        // No turning until it stands clear of the blocks round it.
        const free = Math.min(1, Math.max(0, (lift[k] - 0.2) / 0.2))
        vel[k] += (150 * (target[k] - angle[k]) * free - 16 * vel[k]) * h
        angle[k] += vel[k] * h
        if (!turning && lift[k] < 0.12) {
          angle[k] = target[k]
          vel[k] = 0
        }
      }
    }
    // Keep the numbers small without changing what they mean.
    for (let k = 0; k < MAX; k++) {
      if (Math.abs(target[k]) > 40 && target[k] === angle[k]) {
        target[k] -= Math.round(target[k] / (2 * Math.PI)) * 2 * Math.PI
        angle[k] = target[k]
      }
    }

    const tile: [number, number, number, number][] = []
    for (let k = 0; k < MAX; k += 2) tile.push([angle[k], lift[k], angle[k + 1], lift[k + 1]])
    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        eye,
        right,
        up,
        fwd,
        quiet: aspect > 1 ? [0.47, 0.42, 0, inputs.controls.grain ?? 1] : [1.1, 0.3, 0, inputs.controls.grain ?? 1],
        tile,
      },
    })
    frame.pass(edges.flat, fx)
    edges.draw(frame, tgt)
  }

  return { render, resize: edges.resize, dispose: edges.dispose }
}

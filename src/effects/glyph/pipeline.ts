import { effect, pingPong } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface GlyphSources {
  readonly board: Wgsl
  readonly scene: Wgsl
}

/**
 * Two passes. The first keeps the board itself, one texel per disc: how far
 * it has turned and which colour it carries. The second looks at that board
 * from close by and at an angle. Here live the camera and the waves that
 * bring the words: eight slots, reused oldest first. A moving hand drops a
 * soft wave every few discs it covers, so a stroke leaves a wake of letters;
 * a press drops a strong one and keeps dropping them while held. Left alone
 * the tide sends one now and then, so the board is never still.
 * Board units are discs: x to the right, y up, z out of the panel.
 */
const GRID: [number, number] = [288, 162]
const SLOTS = 8

type V3 = [number, number, number]
const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a)
  return [a[0] / l, a[1] / l, a[2] / l]
}
const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}
const hash = (a: number) => {
  const x = Math.sin(a * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

export function createGlyph(setup: EffectSetup, src: GlyphSources): EffectInstance {
  const { gpu } = setup
  const state = pingPong(gpu, GRID[0], GRID[1], { format: "rgba16float" })
  const a = state.read
  const b = state.write
  const board = effect(gpu, src.board)
  const scene = effect(gpu, src.scene)
  const edges = smoothEdges(setup)
  let flip = false

  const rings: [number, number, number, number][] = Array.from({ length: SLOTS }, () => [0, 0, -99, 0])
  let next = 0
  let last: [number, number] | null = null
  let pressT = -99
  let wasPressed = false
  let idleT = 0.5
  let presence = 0
  let sway: [number, number] = [0, 0]

  const emit = (x: number, y: number, t: number, s: number) => {
    rings[next] = [x, y, t, s]
    next = (next + 1) % SLOTS
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    presence += ((live ? 1 : 0) - presence) * (1 - Math.exp(-dt * 10))

    // The camera stands close to the right of the board and looks along it
    // to the left; on a tall screen it stands high and looks down the board.
    const wide = smooth(0.8, 1.25, aspect)
    const lean = 1 - Math.exp(-dt * 2.5)
    sway[0] += ((live ? inputs.mouse[0] - 0.5 : 0.3 * Math.sin(t * 0.13)) - sway[0]) * lean
    sway[1] += ((live ? inputs.mouse[1] - 0.5 : 0.3 * Math.sin(t * 0.17 + 1)) - sway[1]) * lean
    const zoom = 12 / (inputs.controls.rows ?? 12)
    const dist = (56 * wide + 60 * (1 - wide)) / zoom
    const eye: V3 = [210 + sway[0] * 5, 92 + 12 * (1 - wide) - sway[1] * 4, dist]
    const yaw = (0.56 + sway[0] * 0.05) * wide + 0.1 * (1 - wide)
    const pitch = 0.1 * wide + 0.62 * (1 - wide)
    const w = norm([-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)])
    const roll = 0.09 * wide + 0.05 * (1 - wide)
    const flat = norm(cross(w, [Math.sin(roll), Math.cos(roll), 0]))
    const up = cross(flat, w)
    const tan = 0.36
    const reach = (sx: number, sy: number): [number, number] => {
      const d = add(add(w, flat, sx * tan * aspect), up, sy * tan)
      const k = -eye[2] / d[2]
      return [eye[0] + d[0] * k, eye[1] + d[1] * k]
    }

    const [mx, my] = reach(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
    if (live) {
      // A wake: a soft wave each time the hand has moved far enough.
      if (!last) last = [mx, my]
      if (Math.hypot(mx - last[0], my - last[1]) > 7) {
        emit(mx, my, t, 0.55)
        last = [mx, my]
      }
      if (pressed && (!wasPressed || t - pressT > 0.7)) {
        emit(mx, my, t, 2.4)
        pressT = t
      }
    } else {
      last = null
    }
    wasPressed = pressed

    // By itself, a wave every few seconds from somewhere on the right half
    // (or the upper half of a tall screen), clear of the headline.
    if (t > idleT) {
      const n = Math.floor(t * 10)
      const [x, y] = wide > 0.5 ? reach(0.1 + 0.8 * hash(n), -0.3 + 1.1 * hash(n + 3.7)) : reach(-0.8 + 1.6 * hash(n), 0.1 + 0.8 * hash(n + 3.7))
      emit(x, y, t, 2.6)
      idleT = t + (live ? 7 : 3.6) + 1.2 * hash(n + 9.1)
    }

    // The quiet field under the headline.
    const calm = wide > 0.5 ? reach(-0.95, -0.95) : reach(-0.2, -1.0)
    const span = wide > 0.5 ? reach(0.05, 0.35) : reach(1.4, -0.1)
    const colour = inputs.controls.colour ?? 1

    const heart = wide > 0.5 ? reach(0.35, 0.25) : reach(0.0, 0.3)

    const from = flip ? b : a
    const to = flip ? a : b
    flip = !flip
    board.set({
      prev: from.color,
      sim: {
        size: GRID,
        time: t,
        dt,
        calm: [calm[0], calm[1], Math.abs(span[0] - calm[0]), Math.abs(span[1] - calm[1])],
        heart: [heart[0], heart[1], (20 * wide + 13 * (1 - wide)) / zoom, 0],
        ptr: [mx, my, presence, colour],
        rings,
      },
    })
    frame.pass(to, board)

    const pool = wide > 0.5 ? reach(0.42, 0.15) : reach(0.1, 0.35)
    scene.set({
      board: to.color,
      view: {
        eye: [...eye, (2 * tan) / tgt.size[1]],
        u: [...flat, tan * aspect],
        v: [...up, tan],
        w: [...w, 0],
        pool: [pool[0], pool[1], (34 * wide + 30 * (1 - wide)) / zoom, 0],
        size: GRID,
        res: tgt.size,
      },
    })
    frame.pass(edges.flat, scene)
    edges.draw(frame, tgt)
  }

  return {
    render,
    resize: edges.resize,
    dispose() {
      edges.dispose()
      release(a, b)
    },
  }
}

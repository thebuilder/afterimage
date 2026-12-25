import { effect, pingPong } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface ChladniSources {
  readonly step: Wgsl
  readonly present: Wgsl
}

/** The sand lives on a square grid the plate's own shape, whatever the screen. */
const GRID = 512
/**
 * Sand steps per frame, in pairs: a fine grid needs small steps to stay
 * stable. Each half of a pair has its own pass, since one pass keeps one set
 * of bindings for the whole frame.
 */
const PAIRS = 2

/**
 * The plate's resonances, lowest first: (n, m, sign). Between two of them the
 * plate barely moves, so the sand only settles near a whole number.
 */
const MODES: readonly (readonly [number, number, number])[] = [
  [2, 5, -1],
  [3, 5, 1],
  [2, 7, 1],
  [4, 7, -1],
  [3, 8, -1],
  [5, 8, 1],
  [4, 9, -1],
  [6, 9, 1],
  [5, 10, -1],
  [3, 11, 1],
]

/** Where the camera stands, and where the plate's middle lands on the screen. */
function camera(aspect: number, t: number) {
  const wide = Math.min(1, Math.max(0, (aspect - 0.6) / 0.7))
  const pitch = 1.06 - 0.24 * wide
  const far = 6
  const focal = (far * Math.min(0.60, aspect * 0.52)) / 1.36
  return {
    eye: [0, far * Math.sin(pitch), far * Math.cos(pitch)] as const,
    focal,
    cx: 0.5 + 0.17 * wide,
    cy: 0.43 + 0.05 * wide,
    turn: 0.46 + 0.05 * Math.sin(t * 0.13),
  }
}

/** How much the plate rings at note position t: full on a resonance, nothing halfway. */
function resonance(t: number) {
  const off = Math.abs(t - Math.round(t))
  const k = Math.min(1, Math.max(0, (0.3 - off) / 0.22))
  return k * k * (3 - 2 * k)
}

export function createChladni(setup: EffectSetup, src: ChladniSources): EffectInstance {
  const { gpu } = setup
  // Full 32-bit floats: sand piles a hundred times deeper on a line than on
  // the open plate, and with half floats the trickle arriving at a deep pile
  // rounds away to nothing, so the sand would slowly vanish.
  const state = pingPong(gpu, GRID, GRID, { format: "r32float" })
  const a = state.read
  const b = state.write
  const there = effect(gpu, src.step, { set: { state: a.color } })
  const back = effect(gpu, src.step, { set: { state: b.color } })
  const present = effect(gpu, src.present)

  let seeded = false
  let note: number | null = null
  let hold = 0
  let was = false
  let blow: { x: number; y: number; age: number; power: number } = { x: 0, y: 0, age: 99, power: 0 }

  return {
    render(frame: Frame, tgt: Target, inputs: FrameInputs) {
      const t = inputs.time
      const dt = Math.min(inputs.dt, 1 / 20)
      const tempo = inputs.controls.tempo ?? 1
      const top = MODES.length - 1

      // Left alone, the plate is bowed through its notes on its own: it holds
      // each long enough for the figure to form, then glides to the next.
      const dwell = 7 / tempo
      const k = t / dwell
      const i = Math.floor(k)
      const f = Math.min(1, Math.max(0, (k - i - 0.82) / 0.18))
      const walk = (n: number) => {
        const c = n % (2 * top)
        return c <= top ? c : 2 * top - c
      }
      const idle = walk(i + 1) + (walk(i + 2) - walk(i + 1)) * f * f * (3 - 2 * f)
      // The pointer tunes: across the screen from the lowest note to the highest.
      const hand = Math.min(1, Math.max(0, (inputs.mouse[0] - 0.08) / 0.84)) * top

      hold = Math.max(inputs.pointer > 0.02 ? 1 : 0, hold - dt * 0.35)
      const w = hold * hold * (3 - 2 * hold)
      const want = idle + (hand - idle) * w
      note ??= want
      note += (want - note) * (1 - Math.exp(-dt * 7))

      const [n, m, s] = MODES[Math.round(note)]
      const mode: [number, number, number, number] = [n, m, s, resonance(note)]
      const bow = inputs.controls.bow ?? 1

      // A press is a knock on the plate: the sand jumps away from it in a ring.
      const cam = camera(tgt.size[0] / Math.max(tgt.size[1], 1), t)
      const pressed = inputs.pressed ?? false
      blow.age += dt
      if (pressed && (!was || blow.age > 0.9)) {
        const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
        const [, ey, ez] = cam.eye
        const far = Math.hypot(ey, ez)
        const x = (inputs.mouse[0] - cam.cx) * aspect
        const y = cam.cy - inputs.mouse[1]
        // The look through the pointer, met with the plate's level.
        const ry = (-ey / far) * cam.focal + (ez / far) * y
        const rz = (-ez / far) * cam.focal - (ey / far) * y
        const k = -ey / ry
        const [wx, wz] = [x * k, ez + rz * k]
        const [c, s2] = [Math.cos(cam.turn), Math.sin(cam.turn)]
        blow = { x: c * wx + s2 * wz, y: -s2 * wx + c * wz, age: 0, power: 1 }
      }
      was = pressed

      const sim = {
        strike: [blow.x * 0.5 + 0.5, blow.y * 0.5 + 0.5, blow.age, blow.power],
        mode,
        dt: dt / (2 * PAIRS),
        time: t,
        bow,
        seed: seeded ? 0 : 1,
      }
      seeded = true
      there.set({ sim })
      back.set({ sim })
      for (let j = 0; j < PAIRS; j++) {
        frame.pass(b, there)
        frame.pass(a, back)
      }

      present.set({
        state: a.color,
        view: {
          mode,
          eye: [...cam.eye, cam.focal],
          at: [cam.cx, cam.cy, cam.turn, 0],
          strike: [blow.x, blow.y, blow.age, blow.power],
          res: tgt.size,
          time: t,
          sand: inputs.controls.sand ?? 1,
          bow,
        },
      })
      frame.pass(tgt, present)
    },
    resize() {},
    dispose() {
      release(a, b)
    },
  }
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"
import { createRondoSound } from "./sound.ts"

export interface RondoSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the score: a round of 16 steps by 8 notes, a cell
 * either lit or dark. A press on a cell lights it or puts it out, and
 * dragging carries on doing the same to every cell the hand passes over, so
 * a stroke draws or erases a run of notes. A playhead sweeps the round, and
 * every lit cell it reaches flashes, rings and, once the sound is on, plays
 * its note. Left alone for a while the score changes itself a cell at a
 * time, so it keeps evolving without ever losing its shape.
 */
const STEPS = 16
const RINGS = 8
const N = STEPS * RINGS

// A starting phrase: a rising figure that answers itself.
const START: [number, number][] = [
  [0, 0], [0, 4], [2, 2], [3, 5], [4, 4], [6, 3], [6, 7], [7, 5], [8, 0], [8, 5], [10, 4], [11, 6],
  [12, 2], [12, 0], [13, 7], [14, 6], [14, 3], [15, 1], [5, 1], [9, 2],
]

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createRondo(setup: EffectSetup, src: RondoSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const sound = createRondoSound()
  const on = new Float32Array(N)
  const trig = new Float32Array(N).fill(-99)
  for (const [s, r] of START) on[r * STEPS + s] = 1
  let phase = 0
  let lastStep = -1
  let wasPressed = false
  let paint = 1
  let lastCell = -1
  let lastTouch = -99
  let loops = 0
  let armed = false
  let wasMuted: boolean | null = null
  const wash = [0, 0, 0]
  let seed = 12345
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const pressed = inputs.pressed ?? false

    // The round's place: right of the headline on a wide screen, high on a
    // tall one.
    const wide = smooth(0.9, 1.4, aspect)
    const cx = aspect * (0.5 + 0.15 * wide)
    const cy = 0.6 - 0.1 * wide
    const R = wide > 0.5 ? Math.min(0.42, aspect - cx - 0.05) : Math.min(0.48 * aspect, 0.36)
    const r0 = 0.24 * R
    const dr = (R - r0) / RINGS

    // Which cell is under the hand, if any.
    const mx = inputs.mouse[0] * aspect - cx
    const my = 1 - inputs.mouse[1] - cy
    const rr = Math.hypot(mx, my)
    let hover = -1
    if (rr > r0 && rr < R) {
      const u = ((Math.atan2(mx, my) / (2 * Math.PI)) % 1 + 1) % 1
      hover = Math.floor((rr - r0) / dr) * STEPS + Math.min(STEPS - 1, Math.floor(u * STEPS))
    }
    if (pressed && !wasPressed) {
      armed = true
      if (hover >= 0) {
        paint = on[hover] > 0.5 ? 0 : 1
        on[hover] = paint
        if (paint) trig[hover] = t
        lastCell = hover
        lastTouch = t
      } else lastCell = -2
    } else if (pressed && hover >= 0 && hover !== lastCell && lastCell !== -2) {
      on[hover] = paint
      if (paint) trig[hover] = t
      lastCell = hover
      lastTouch = t
    }
    if (!pressed) lastCell = -1
    wasPressed = pressed

    // The playhead, in steps.
    const bpm = inputs.controls.tempo ?? 92
    phase += (dt * bpm * 4) / 60
    if (phase >= STEPS) {
      phase -= STEPS
      loops++
      // Every other loop, if nobody has touched it lately, change one cell.
      if (loops % 2 === 0 && t - lastTouch > 20) {
        let count = 0
        for (let i = 0; i < N; i++) count += on[i]
        const add = count < 8 || (count < 18 && rnd() < 0.55)
        for (let tries = 0; tries < 40; tries++) {
          const i = Math.floor(rnd() * N)
          if ((on[i] > 0.5) !== add) {
            on[i] = add ? 1 : 0
            break
          }
        }
      }
    }

    const muted = (inputs.controls.muted ?? 0) > 0.5
    if (wasMuted === true && !muted) armed = true
    wasMuted = muted
    const volume = armed && !muted ? (inputs.controls.volume ?? 0.6) : 0
    sound.update(volume)

    const step = Math.floor(phase)
    if (step !== lastStep) {
      lastStep = step
      const pan = Math.sin(((step + 0.5) / STEPS) * 2 * Math.PI)
      for (let r = 0; r < RINGS; r++) {
        const i = r * STEPS + step
        if (on[i] > 0.5) {
          trig[i] = t
          sound.pluck(r, pan)
          // The room takes on a little of each note's colour.
          const k = r / (RINGS - 1)
          wash[0] += 0.25 + 0.7 * k
          wash[1] += 0.35 + 0.25 * Math.sin(k * 3)
          wash[2] += 0.9 - 0.6 * k
        }
      }
    }
    const fade = Math.exp(-dt * 3)
    for (let c = 0; c < 3; c++) wash[c] *= fade

    const cells: [number, number, number, number][] = []
    const trigs: [number, number, number, number][] = []
    for (let i = 0; i < N; i += 4) {
      cells.push([on[i], on[i + 1], on[i + 2], on[i + 3]])
      trigs.push([trig[i], trig[i + 1], trig[i + 2], trig[i + 3]])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        round: [cx, cy, r0, R],
        play: [phase, hover, inputs.pointer, Math.min(1, wash[0] * 0.12)],
        wash: [Math.min(1, wash[0] * 0.1), Math.min(1, wash[1] * 0.1), Math.min(1, wash[2] * 0.1), (bpm * 4) / 60],
        cells,
        trigs,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render, dispose: () => sound.dispose() }
}

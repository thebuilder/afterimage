import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface BubblesSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the bubbles and the wand. Pressing on open air blows
 * a bubble in the wand's ring: it swells while you hold, faster if you wave
 * the wand, and follows your hand; let go and it floats off with the speed
 * your hand had. Pressing on a bubble pops it. Bubbles rise a little, ride
 * a slow breeze, wobble, and pop by themselves after a while. Left alone,
 * an unseen wand off to the right keeps a few drifting across.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const MAX = 18

interface Bubble {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  age: number
  life: number
  phase: number
  seed: number
  pop: number
  held: boolean
}

export function createBubbles(setup: EffectSetup, src: BubblesSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let seed = 3141
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  const bubbles: Bubble[] = []
  let started = false
  let wasPressed = false
  let held: Bubble | null = null
  let lastTouch = -99
  let nextSpawn = 0.5
  let lastX = 0
  let lastY = 0
  let hvx = 0
  let hvy = 0
  let wand = 0

  function add(b: Omit<Bubble, "age" | "phase" | "seed" | "pop" | "held"> & Partial<Bubble>) {
    if (bubbles.length >= MAX) {
      // Pop the oldest free bubble to make room.
      const free = bubbles.filter((k) => !k.held && k.pop === 0)
      if (free.length) free.sort((a, c) => c.age - a.age)[0].pop = 0.001
      else return null
      const gone = bubbles.findIndex((k) => k.pop > 0.9)
      if (gone >= 0) bubbles.splice(gone, 1)
    }
    const nb: Bubble = { age: 0, phase: rnd() * 6.28, seed: rnd(), pop: 0, held: false, ...b }
    bubbles.push(nb)
    return nb
  }

  function drift(aspect: number, u: number, age: number) {
    add({
      x: aspect * (0.72 + 0.32 * rnd()),
      y: 0.12 + 0.5 * rnd(),
      vx: -(0.025 + 0.035 * rnd()),
      vy: 0.008 + 0.025 * rnd(),
      r: (0.025 + 0.07 * rnd() * rnd() + 0.02 * rnd()) * (0.55 + 0.45 * u),
      life: 9 + 8 * rnd(),
      age,
    })
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const u = Math.min(1, aspect)
    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]

    if (!started) {
      // A few already in the air, spread across the right of the frame.
      for (let i = 0; i < 7; i++) {
        drift(aspect, u, 2 + rnd() * 6)
        const b = bubbles[bubbles.length - 1]
        b.x -= (b.age * 0.045 + rnd() * 0.2) * aspect * 0.6
        b.y += b.age * 0.02
      }
      started = true
    }

    // The hand's speed, smoothed.
    const k = 1 - Math.exp(-dt * 12)
    hvx += ((mx - lastX) / dt - hvx) * k
    hvy += ((my - lastY) / dt - hvy) * k
    lastX = mx
    lastY = my

    if (pressed && !wasPressed) {
      lastTouch = t
      // Press on a bubble: pop the topmost one under the hand.
      let hit: Bubble | null = null
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]
        if (b.pop === 0 && Math.hypot(b.x - mx, b.y - my) < b.r) {
          hit = b
          break
        }
      }
      if (hit) hit.pop = 0.001
      else held = add({ x: mx, y: my, vx: 0, vy: 0, r: 0.012, life: 10 + 8 * rnd(), held: true })
    }
    if (pressed) lastTouch = t
    if (held) {
      if (pressed) {
        // Blowing: it swells while held, faster as the wand moves.
        const rmax = 0.14 * (0.55 + 0.45 * u)
        const speed = Math.hypot(hvx, hvy)
        held.r = Math.min(rmax, held.r + dt * (0.03 + 0.25 * Math.min(speed, 0.6)) * (1 - held.r / rmax * 0.6))
        held.x = mx
        held.y = my
        held.age = 0
      } else {
        // Let go: it floats off with the hand's speed.
        held.held = false
        held.vx = hvx * 0.5
        held.vy = hvy * 0.5 + 0.02
        if (held.r < 0.02) held.pop = 0.001
        held = null
      }
    }
    wasPressed = pressed
    wand += ((live ? 1 : 0) - wand) * (1 - Math.exp(-dt * 6))

    // By itself: a bubble every second or so from the right.
    if (t > nextSpawn) {
      const free = bubbles.filter((b) => b.pop === 0).length
      if (t - lastTouch > 3 && free < 11) drift(aspect, u, 0)
      nextSpawn = t + 0.9 + 1.2 * rnd()
    }

    const breeze = inputs.controls.breeze ?? 1
    for (const b of bubbles) {
      if (b.pop > 0) {
        b.pop += dt / 0.28
        continue
      }
      if (b.held) continue
      b.age += dt
      // A slow breeze from the right, a little lift, drag, and a wander.
      const wx = (-0.02 + 0.012 * Math.sin(t * 0.3 + b.seed * 9)) * breeze
      const wy = 0.006 + 0.01 * Math.sin(t * 0.7 + b.phase)
      b.vx += (wx - b.vx) * (1 - Math.exp(-dt * 0.9))
      b.vy += (wy - b.vy) * (1 - Math.exp(-dt * 0.9))
      b.x += b.vx * dt
      b.y += b.vy * dt
      if (b.age > b.life) b.pop = 0.001
      if (b.x < -0.3 || b.x > aspect + 0.4 || b.y > 1.3 || b.y < -0.3) b.pop = 1
    }
    for (let i = bubbles.length - 1; i >= 0; i--) if (bubbles[i].pop >= 1) bubbles.splice(i, 1)

    const bb: [number, number, number, number][] = []
    const cc: [number, number, number, number][] = []
    for (let i = 0; i < MAX; i++) {
      const b = bubbles[i]
      if (!b) {
        bb.push([0, 0, 0.001, 0])
        cc.push([0, 0, 0, 0])
        continue
      }
      bb.push([b.x, b.y, Math.max(0.004, b.r), b.age])
      cc.push([b.phase, b.seed, b.pop, 0])
    }
    const wr = held ? held.r + 0.006 : 0.03 * (0.6 + 0.4 * u)

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cfg: [bubbles.length, inputs.controls.film ?? 1, mx, my],
        wand: [wand, wr, 0, 0],
        b: bb,
        c: cc,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

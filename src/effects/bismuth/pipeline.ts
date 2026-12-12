import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface BismuthSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives time. Every crystal has a birth time and grows
 * toward its full size, so the whole slate is a function of one clock, T.
 * Dragging sideways scrubs T: right grows the crystals and deepens their
 * oxide colours, left takes them back down terrace by terrace until they
 * vanish. A tap seeds a new crystal there, born now. Left alone, time runs
 * forward until the crystals are grown, then winds back, and the crystals
 * not yet born when it turns are replaced by new ones somewhere else.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const MAX = 12
const TOP = 34
const LOW = 5

type V4 = [number, number, number, number]

interface Crystal {
  x: number
  y: number
  born: number
  turn: number
  size: number
  tau: number
  twist: number
  height: number
}

export function createBismuth(setup: EffectSetup, src: BismuthSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let seed = 8128
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  let crystals: Crystal[] = []
  let laidFor = -1
  let T = 9
  let back = false
  let vT = 0
  let wasPressed = false
  let pressT = 0
  let pressX = 0
  let pressY = 0
  let moved = 0
  let lastX = 0
  let lastTouch = -99

  function spot(aspect: number): [number, number] {
    for (let n = 0; n < 40; n++) {
      const x = 0.05 * aspect + rnd() * 0.9 * aspect
      const y = 0.06 + rnd() * 0.88
      const quiet = aspect > 1 ? x < 0.48 * aspect && y < 0.42 : y < 0.3
      if (quiet) continue
      // Bismuth grows in clusters: half the time, right against a neighbour.
      let gap = 9
      for (const c of crystals) gap = Math.min(gap, Math.hypot(c.x - x, c.y - y) - c.size * 0.9)
      if (crystals.length && rnd() < 0.5 && gap > 0.0 && gap < 0.05) return [x, y]
      if (gap > 0.06) return [x, y]
    }
    return [0.75 * aspect, 0.6]
  }

  function crystal(x: number, y: number, born: number, u: number): Crystal {
    return {
      x,
      y,
      born,
      turn: rnd() * Math.PI * 2,
      size: (0.09 + 0.16 * rnd() * rnd() + 0.05 * rnd()) * (0.45 + 0.55 * u),
      tau: 5 + 5 * rnd(),
      twist: (rnd() - 0.5) * 0.5,
      height: 0.6 + 0.35 * rnd(),
    }
  }

  function layout(aspect: number) {
    crystals = []
    const u = Math.min(1, aspect)
    const count = Math.round(9 * (0.6 + 0.4 * u))
    for (let i = 0; i < count; i++) {
      const [x, y] = spot(aspect)
      crystals.push(crystal(x, y, rnd() * 18, u))
    }
    laidFor = aspect
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    if (laidFor < 0 || Math.abs(Math.log(aspect / laidFor)) > 0.35) layout(aspect)
    const u = Math.min(1, aspect)
    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]

    if (pressed && !wasPressed) {
      pressT = t
      pressX = mx
      pressY = my
      moved = 0
      lastX = mx
    }
    if (pressed) {
      // Scrub: the width of the screen is about thirty seconds of growth.
      const dx = mx - lastX
      const want = (dx / Math.max(aspect, 0.6)) * 30 / dt
      vT += (want - vT) * (1 - Math.exp(-dt * 20))
      moved = Math.max(moved, Math.hypot(mx - pressX, my - pressY))
      lastX = mx
      lastTouch = t
    } else {
      if (wasPressed && moved < 0.015 && t - pressT < 0.35) {
        // A tap seeds a crystal here, born now.
        if (crystals.length >= MAX) {
          let oldest = 0
          for (let i = 1; i < crystals.length; i++) if (crystals[i].born < crystals[oldest].born) oldest = i
          crystals.splice(oldest, 1)
        }
        crystals.push(crystal(pressX, pressY, T, u))
        lastTouch = t
      }
      // Let go, the scrub coasts to a stop; then time runs on by itself.
      vT *= Math.exp(-dt * 4)
      if (t - lastTouch > 4) {
        const rate = back ? -4.5 : 1.1 * (inputs.controls.pace ?? 1)
        vT += (rate - vT) * (1 - Math.exp(-dt * 1.5))
        if (!back && T > TOP) back = true
        if (back && T < LOW + 1) {
          back = false
          // The crystals not yet born are replaced by new ones elsewhere.
          for (let i = 0; i < crystals.length; i++) {
            if (crystals[i].born > T) {
              const old = crystals.splice(i, 1)[0]
              const [x, y] = spot(aspect)
              crystals.splice(i, 0, crystal(x, y, old.born, u))
            }
          }
        }
      }
    }
    wasPressed = pressed
    T = Math.min(48, Math.max(0, T + vT * dt))

    const a: V4[] = []
    const b: V4[] = []
    for (let i = 0; i < MAX; i++) {
      const c = crystals[i]
      if (!c) {
        a.push([0, 0, 1e6, 0])
        b.push([0, 1, 0, 0])
        continue
      }
      a.push([c.x, c.y, c.born, c.turn])
      b.push([c.size, c.tau, c.twist, c.height])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cfg: [T, 9, 0.032 * (inputs.controls.tarnish ?? 1), crystals.length],
        a,
        b,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface DecoupeSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the pieces of cut paper: where each lies, how it is
 * turned, how high it is lifted and its place in the stack. Pressing on a
 * piece picks it up: it rises to the top, lifts off the sheet so its shadow
 * grows, swings a little as it is dragged, and settles where you let go. A
 * tap on bare paper cuts a new piece there. Left alone, an unseen hand moves
 * one piece every few seconds, so the composition keeps rearranging itself.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const MAX = 16
const START = 13

interface Piece {
  x: number
  y: number
  size: number
  turn: number
  lobes: number
  depth: number
  stretch: number
  colour: number
  seed: number
  sharp: number
  lift: number
  liftV: number
  scale: number
  scaleV: number
  tilt: number
  tiltV: number
  born: number
}

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

function spring(x: number, v: number, target: number, k: number, c: number, h: number): [number, number] {
  v += (k * (target - x) - c * v) * h
  return [x + v * h, v]
}

export function createDecoupe(setup: EffectSetup, src: DecoupeSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let seed = 7331
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  const pieces: Piece[] = []
  let colourTurn = 0
  let born = 0

  function cut(x: number, y: number, size: number, grown: boolean): Piece {
    const kind = rnd()
    // Stars and suns, round flowers, long fronds like seaweed, and leaves.
    const frond = kind < 0.25
    const star = kind >= 0.25 && kind < 0.5
    const leaf = kind >= 0.75
    const p: Piece = {
      x,
      y,
      size,
      turn: rnd() * Math.PI * 2,
      lobes: leaf ? 2 : frond ? 6 + Math.floor(rnd() * 5) : star ? 5 + Math.floor(rnd() * 4) : 3 + Math.floor(rnd() * 5),
      depth: leaf ? 0.35 + 0.2 * rnd() : frond ? 0.5 + 0.2 * rnd() : star ? 0.75 + 0.2 * rnd() : 0.22 + 0.3 * rnd(),
      stretch: leaf ? 1.5 + 0.8 * rnd() : frond ? 1.8 + 0.6 * rnd() : 0.85 + 0.3 * rnd(),
      colour: [0, 1, 2, 3, 4, 7, 6, 0, 1, 5, 4, 3][colourTurn++ % 12],
      seed: rnd(),
      sharp: leaf ? 0.7 : star ? 2.5 + rnd() : frond ? 1.2 + rnd() : 0.5 + 0.5 * rnd(),
      lift: 0,
      liftV: 0,
      scale: grown ? 1 : 0,
      scaleV: 0,
      tilt: 0,
      tiltV: 0,
      born: born++,
    }
    return p
  }

  // Where pieces may be laid: anywhere but the headline's corner.
  function spot(aspect: number, room = 0): [number, number] {
    let best: [number, number] = [0.75 * aspect, 0.7]
    let bestGap = -1
    for (let n = 0; n < 40; n++) {
      const x = 0.06 * aspect + rnd() * 0.88 * aspect
      const y = 0.08 + rnd() * 0.84
      const wide = aspect > 1
      const clear = wide ? x < 0.5 * aspect && y < 0.42 : y < 0.34
      if (clear) continue
      // Prefer a spot with room round it, so pieces overlap a little, not pile up.
      let gap = 9
      for (const p of pieces) gap = Math.min(gap, Math.hypot(p.x - x, p.y - y) - p.size)
      if (gap > room) return [x, y]
      if (gap > bestGap) {
        bestGap = gap
        best = [x, y]
      }
    }
    return best
  }

  let laidFor = -1
  function layout(aspect: number) {
    pieces.length = 0
    const u = Math.min(1, aspect)
    const count = Math.round(START * (0.55 + 0.45 * u))
    for (let i = 0; i < count; i++) {
      const size = (0.06 + 0.09 * rnd() * rnd() + 0.03 * rnd()) * (0.3 + 0.7 * u)
      const [x, y] = spot(aspect, size)
      pieces.push(cut(x, y, size, true))
    }
    laidFor = aspect
  }

  // Signed distance to a piece's outline, without the ragged edge.
  function dist(p: Piece, x: number, y: number): number {
    const s = p.size * p.scale * (1 + 0.06 * p.lift)
    const dx = x - p.x
    const dy = y - p.y
    const a = p.turn + p.tilt
    const c = Math.cos(a)
    const n = Math.sin(a)
    const qx = (c * dx + n * dy) / s
    const qy = (-n * dx + c * dy) / s / p.stretch
    const th = Math.atan2(qy, qx)
    const r = 0.62 + p.depth * (Math.pow(Math.abs(Math.cos(p.lobes * th * 0.5)), p.sharp) - 0.5)
    return (Math.hypot(qx, qy) - r) * s * Math.min(1, p.stretch) * 0.7
  }

  let held: Piece | null = null
  let grab: [number, number] = [0, 0]
  let wasPressed = false
  let pressAt: [number, number] = [0, 0]
  let moved = 0
  let lastTouch = -99
  let lastX = 0
  // The unseen hand.
  let hand: { p: Piece; from: [number, number]; to: [number, number]; turn0: number; turn1: number; t0: number } | null = null
  let nextHand = 2.2

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    if (laidFor < 0 || Math.abs(Math.log(aspect / laidFor)) > 0.35) layout(aspect)
    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    const vx = (mx - lastX) / dt
    lastX = mx

    // The top piece under the pointer.
    let over: Piece | null = null
    if (live) {
      for (let i = pieces.length - 1; i >= 0; i--) {
        if (dist(pieces[i], mx, my) < 0.004) {
          over = pieces[i]
          break
        }
      }
    }

    if (pressed && !wasPressed) {
      pressAt = [mx, my]
      moved = 0
      lastTouch = t
      if (over) {
        held = over
        if (hand?.p === over) hand = null
        grab = [over.x - mx, over.y - my]
        // Picked up: to the top of the stack.
        pieces.splice(pieces.indexOf(over), 1)
        pieces.push(over)
      }
    }
    if (pressed) {
      moved = Math.max(moved, Math.hypot(mx - pressAt[0], my - pressAt[1]))
      lastTouch = t
    }
    if (!pressed && wasPressed) {
      if (held) {
        // Settle at the angle it swung to.
        held.turn += held.tilt
        held.tilt = 0
        held.tiltV = 0
        held = null
      } else if (moved < 0.02) {
        // A tap on bare paper cuts a new piece there.
        const u = Math.min(1, aspect)
        const p = cut(mx, my, (0.06 + 0.05 * rnd()) * (0.3 + 0.7 * u), false)
        p.lift = 0.6
        if (pieces.length >= MAX) {
          let oldest = 0
          for (let i = 1; i < pieces.length; i++) if (pieces[i].born < pieces[oldest].born) oldest = i
          pieces.splice(oldest, 1)
        }
        pieces.push(p)
      }
    }
    wasPressed = pressed

    if (held) {
      const k = 1 - Math.exp(-dt * 28)
      held.x += (mx + grab[0] - held.x) * k
      held.y += (my + grab[1] - held.y) * k
    }

    // The unseen hand moves a piece now and then while nobody is here.
    if (!hand && t > nextHand && t - lastTouch > 6) {
      const choices = pieces.filter((p) => p !== held)
      if (choices.length) {
        const p = choices[Math.floor(rnd() * choices.length)]
        pieces.splice(pieces.indexOf(p), 1)
        pieces.push(p)
        hand = { p, from: [p.x, p.y], to: spot(aspect, p.size * 0.6), turn0: p.turn, turn1: p.turn + (rnd() - 0.5) * 1.6, t0: t }
      }
      nextHand = t + 3.2 + 1.5 * rnd()
    }
    if (hand) {
      const u = Math.min(1, (t - hand.t0) / 2.2)
      const e = smooth(0.15, 0.85, u)
      hand.p.x = hand.from[0] + (hand.to[0] - hand.from[0]) * e
      hand.p.y = hand.from[1] + (hand.to[1] - hand.from[1]) * e + 0.03 * Math.sin(Math.PI * e)
      hand.p.turn = hand.turn0 + (hand.turn1 - hand.turn0) * e
      if (u >= 1 || t - lastTouch < 0.1) hand = null
    }

    const STEPS = 3
    const h = dt / STEPS
    for (const p of pieces) {
      const handLift = hand && hand.p === p ? Math.sin(Math.PI * Math.min(1, (t - hand.t0) / 2.2)) * 0.8 : 0
      const want = p === held ? 1 : p === over && !pressed ? 0.18 : handLift
      const swing = p === held ? Math.max(-0.35, Math.min(0.35, -vx * 0.25)) : 0
      for (let s = 0; s < STEPS; s++) {
        ;[p.lift, p.liftV] = spring(p.lift, p.liftV, want, p === held ? 120 : 70, p === held ? 16 : 9, h)
        ;[p.scale, p.scaleV] = spring(p.scale, p.scaleV, 1, 90, 11, h)
        ;[p.tilt, p.tiltV] = spring(p.tilt, p.tiltV, swing, 60, 7, h)
      }
      p.lift = Math.max(0, p.lift)
    }

    const a: [number, number, number, number][] = []
    const b: [number, number, number, number][] = []
    const c: [number, number, number, number][] = []
    for (let i = 0; i < MAX; i++) {
      const p = pieces[i]
      if (!p) {
        a.push([0, 0, 0, 0])
        b.push([1, 0, 1, 0])
        c.push([0, 0, 0, 1])
        continue
      }
      a.push([p.x, p.y, p.size, p.turn + p.tilt])
      b.push([p.lobes, p.depth, p.stretch, p.colour])
      c.push([Math.min(1.2, p.lift), p.seed, Math.max(0, p.scale), p.sharp])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cfg: [pieces.length, inputs.controls.shadow ?? 1, inputs.controls.grain ?? 1, 0],
        a,
        b,
        c,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

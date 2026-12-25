import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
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
const MAX = 20
const START = 15
const SHEETS = 9

// The patchwork under the pieces, in parts of the screen: left, right,
// bottom, top, colour. The corner under the headline is left bare.
const WIDE: number[][] = [
  [-0.02, 0.24, 0.6, 1.03, 8],
  [0.225, 0.47, 0.52, 1.03, 11],
  [0.73, 1.03, 0.6, 1.03, 0],
  [0.455, 0.745, 0.66, 1.03, 12],
  [0.79, 1.03, -0.03, 0.27, 2],
  [0.53, 0.8, -0.03, 0.33, 9],
  [0.75, 1.03, 0.25, 0.62, 1],
  [0.52, 0.765, 0.31, 0.68, 10],
]
const TALL: number[][] = [
  [-0.03, 0.46, 0.78, 1.03, 8],
  [0.44, 1.03, 0.82, 1.03, 11],
  [-0.03, 0.4, 0.55, 0.795, 1],
  [0.7, 1.03, 0.58, 0.83, 0],
  [0.38, 0.72, 0.56, 0.835, 12],
  [-0.03, 0.52, 0.34, 0.56, 9],
  [0.5, 1.03, 0.34, 0.59, 10],
]
// Inks for the pieces, and the grounds each would vanish into.
const INKS = [7, 0, 2, 1, 7, 5, 3, 4, 7, 6, 0, 2]
const CLASH: Record<number, number[]> = {
  0: [0, 9],
  1: [1, 12],
  2: [2, 11],
  3: [1, 12, 9],
  4: [10, 0],
  5: [0],
  6: [1, 11, 12],
  7: [13],
}

interface Piece {
  x: number
  y: number
  size: number
  turn: number
  kind: number
  lobes: number
  body: number
  reach: number
  colour: number
  seed: number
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

function limb(x: number, y: number, ax: number, ay: number, bx: number, by: number, r0: number, r1: number): number {
  const px = x - ax
  const py = y - ay
  const dx = bx - ax
  const dy = by - ay
  const h = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy)))
  return Math.hypot(px - dx * h, py - dy * h) - (r0 + (r1 - r0) * h)
}

/** The same drawn-out finger as the shader's: full past its middle, a point at its tip. */
function finger(x: number, y: number, ax: number, ay: number, bx: number, by: number, w: number): number {
  const dx = bx - ax
  const dy = by - ay
  const h = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - ax - dx * h, y - ay - dy * h) - w * (0.62 + 1.05 * h - 1.42 * h * h * h)
}

export function createDecoupe(setup: EffectSetup, src: DecoupeSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const edges = smoothEdges(setup)
  let seed = 7331
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  const pieces: Piece[] = []
  let colourTurn = 0
  let born = 0

  // The colour of the sheet lying at a place.
  const sheets: { x: number; y: number; w: number; h: number; turn: number; colour: number; seed: number }[] = []
  function under(x: number, y: number): number {
    for (let i = sheets.length - 1; i >= 0; i--) {
      const q = sheets[i]
      if (Math.abs(x - q.x) < q.w && Math.abs(y - q.y) < q.h) return q.colour
    }
    return 13
  }

  function cut(x: number, y: number, size: number, grown: boolean): Piece {
    // Branching weeds, oak leaves, flowers and many-rayed suns.
    const pick = [0, 2, 0, 1, 3, 0, 1, 2][born % 8]
    const weed = pick < 2
    const ground = under(x, y)
    while (CLASH[INKS[colourTurn % INKS.length]].includes(ground)) colourTurn++
    return {
      x,
      y,
      size: size * (weed ? 1.25 : 0.95),
      turn: weed ? (rnd() - 0.5) * 2.2 : rnd() * Math.PI * 2,
      kind: weed ? 0 : 1,
      lobes: pick === 0 ? 5 + Math.floor(rnd() * 3) : pick === 1 ? 3 + Math.floor(rnd() * 2) : pick === 2 ? 5 + Math.floor(rnd() * 3) : 9 + Math.floor(rnd() * 4),
      body: pick === 0 ? 0.075 : pick === 1 ? 0.2 + 0.05 * rnd() : pick === 2 ? 0.26 + 0.1 * rnd() : 0.4,
      reach: pick === 0 ? 0.085 + 0.02 * rnd() : pick === 1 ? 0.15 : pick === 2 ? 0.62 : 0.5,
      colour: INKS[colourTurn++ % INKS.length],
      seed: rnd(),
      lift: 0,
      liftV: 0,
      scale: grown ? 1 : 0,
      scaleV: 0,
      tilt: 0,
      tiltV: 0,
      born: born++,
    }
  }

  // Where pieces may be laid: anywhere but the headline's corner.
  function spot(aspect: number, room = 0): [number, number] {
    let best: [number, number] = [0.75 * aspect, 0.7]
    let bestGap = -1
    for (let n = 0; n < 40; n++) {
      const x = 0.06 * aspect + rnd() * 0.88 * aspect
      const y = 0.08 + rnd() * 0.84
      const wide = aspect > 1
      const clear = wide ? x < 0.56 * aspect && y < 0.5 : y < 0.38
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
    sheets.length = 0
    for (const [l, r, b, t, colour] of aspect > 1 ? WIDE : TALL) {
      sheets.push({ x: ((l + r) / 2) * aspect, y: (b + t) / 2, w: ((r - l) / 2) * aspect, h: (t - b) / 2, turn: (rnd() - 0.5) * 0.03, colour, seed: rnd() })
    }
    const u = Math.min(1, aspect)
    const count = Math.round(START * (0.7 + 0.3 * u))
    for (let i = 0; i < count; i++) {
      const size = (0.085 + 0.055 * rnd()) * (0.42 + 0.58 * u)
      const [x, y] = spot(aspect, size)
      pieces.push(cut(x, y, size, true))
    }
    laidFor = aspect
  }

  // Signed distance to a piece's outline, without the ragged edge.
  function dist(p: Piece, x: number, y: number): number {
    const s = p.size * p.scale * (1 + 0.085 * p.lift)
    const dx = x - p.x
    const dy = y - p.y
    const a = p.turn + p.tilt
    const c = Math.cos(a)
    const n = Math.sin(a)
    const qx = (c * dx + n * dy) / s
    const qy = (-n * dx + c * dy) / s
    if (p.kind === 1) {
      const th = Math.atan2(qy, qx)
      const wob = Math.sin(th * 2 + p.seed * 31) * 0.5 + Math.sin(th * 3 - p.seed * 17) * 0.35
      const r = p.body + p.reach * Math.pow(Math.sqrt(Math.cos(p.lobes * th * 0.5) ** 2 + 0.012), 0.75) * (1 + 0.22 * wob)
      return (Math.hypot(qx, qy) - r) * s * 0.62
    }
    const px = qx - 0.1 * Math.sin(qy * 2.2 + p.seed * 20)
    let d = Math.min(limb(px, qy, 0, -0.95, 0, 0.62, p.body * 0.5, p.body * 0.9), finger(px, qy, 0, 0.4, 0, 1.02, Math.max(p.body, p.reach)))
    const sg = px > 0 ? 1 : -1
    const gap = 1.45 / p.lobes
    for (let i = 0; i < p.lobes; i++) {
      const y0 = -0.72 + (i + 0.5 + 0.18 * sg) * gap
      const wave = 0.5 + 0.5 * Math.sin(i * 2.4 + sg * 1.7 + p.seed * 37)
      const long = (0.3 + 0.42 * Math.sin(Math.PI * Math.min(1, Math.max(0, (y0 + 0.95) / 1.75)))) * (0.72 + 0.4 * wave)
      d = Math.min(d, finger(px, qy, 0, y0, sg * long, y0 + long * (0.5 + 0.25 * wave), p.reach * (0.95 + 0.25 * wave)))
    }
    return d * s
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
      const reach = pressed ? 0.05 : 0.008
      let near = 9
      for (let i = pieces.length - 1; i >= 0; i--) {
        const d = dist(pieces[i], mx, my)
        if (d < Math.min(reach, near)) {
          over = pieces[i]
          near = d
          if (d < 0.008) break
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
        const p = cut(mx, my, (0.085 + 0.04 * rnd()) * (0.42 + 0.58 * u), false)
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
      // A hand passing close stirs the air: loose paper near it lifts and turns.
      const air = live && p !== held ? 1 - smooth(0.12, 0.42, Math.hypot(p.x - mx, p.y - my)) : 0
      const want = p === held ? 1 : p === over && !pressed ? 0.6 : Math.max(handLift, air * 0.26)
      const swing = p === held ? Math.max(-0.35, Math.min(0.35, -vx * 0.25)) : air * Math.max(-0.16, Math.min(0.16, -vx * 0.2))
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
        b.push([1, 1, 0, 0])
        c.push([0, 0, 0, 1])
        continue
      }
      a.push([p.x, p.y, p.size, p.turn + p.tilt])
      b.push([p.kind, p.lobes, p.body, p.colour])
      c.push([Math.min(1.2, p.lift), p.seed, Math.max(0, p.scale), p.reach])
    }

    const s: [number, number, number, number][] = []
    const k: [number, number, number, number][] = []
    for (let i = 0; i < SHEETS; i++) {
      const q = sheets[i]
      s.push(q ? [q.x, q.y, q.w, q.h] : [0, 0, 0, 0])
      k.push(q ? [q.turn, q.colour, q.seed, 0] : [0, 0, 0, 0])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cfg: [pieces.length, inputs.controls.shadow ?? 1, inputs.controls.grain ?? 1, sheets.length],
        a,
        b,
        c,
        s,
        k,
      },
    })
    frame.pass(edges.flat, fx)
    edges.draw(frame, tgt)
  }

  return { render, resize: edges.resize, dispose: edges.dispose }
}

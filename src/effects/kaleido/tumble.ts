import * as THREE from "three"
import { MIRRORS } from "./symmetry"

/**
 * Glass sliding about between two panes, in oil, so it falls slowly. Each piece
 * is a few discs held together, pushed apart where they meet and turned by it.
 */
export interface Piece {
  /** Where it is now, between the last two steps, or its pace would stutter with the count of steps in a frame. */
  readonly at: THREE.Vector3
  readonly x: number
  readonly y: number
  readonly turn: number
  /** How far it has jumped off its layer. */
  readonly lift: number
  /** How far it leans out of its layer, about each axis. */
  readonly lean: THREE.Vector2
}

interface Body extends Piece {
  x: number
  y: number
  turn: number
  lift: number
  rise: number
  px: number
  py: number
  pt: number
  vx: number
  vy: number
  vt: number
  readonly layer: number
  readonly discs: readonly (readonly [x: number, y: number, r: number])[]
  readonly reach: number
  /** One over its mass, and one over how hard it is to turn. */
  readonly w: number
  readonly wi: number
}

const STEP = 1 / 240
/** How much of a push also holds pieces from sliding past each other. */
const RUB = 0.12
/** Pieces may sit this far into each other. Without it they part and meet again, every step. */
const SLACK = 0.0006

export function createTumble(heights: readonly number[]) {
  const bodies: Body[] = []
  const walls = heights.map((h) => MIRRORS.map((m) => {
    const l = Math.hypot(m.x, m.y)
    return [m.x / l, m.y / l, (m.z * h) / l] as const
  }))
  /** The hardest knock since last asked. */
  let knocks: { v: number; r: number; x: number }[] = []
  let owed = 0

  const hit = (v: number, b: Body) => {
    if (v > 0.12 && knocks.length < 12) knocks.push({ v, r: b.reach, x: b.x })
  }

  /**
   * Two touching pieces, or a piece and a wall (b null), at points given from
   * their middles. Their approach is stopped, with some rubbing. Being pushed out
   * of each other is a separate move that never becomes speed: when it did, a
   * tight handful shook for ever.
   */
  function touch(a: Body, ax: number, ay: number, b: Body | null, bx: number, by: number, nx: number, ny: number, deep: number, heard: boolean) {
    const ca = ax * ny - ay * nx
    const cb = bx * ny - by * nx
    const wa = a.w + ca * ca * a.wi
    const wb = b ? b.w + cb * cb * b.wi : 0
    let rx = a.vx - a.vt * ay
    let ry = a.vy + a.vt * ax
    if (b) {
      rx -= b.vx - b.vt * by
      ry -= b.vy + b.vt * bx
    }
    const into = -(rx * nx + ry * ny)
    if (into > 0) {
      if (heard) hit(into, a)
      const j = into / (wa + wb)
      const along = rx * -ny + ry * nx
      const ta = ax * nx + ay * ny
      const tb = bx * nx + by * ny
      const wt = a.w + ta * ta * a.wi + (b ? b.w + tb * tb * b.wi : 0)
      const f = THREE.MathUtils.clamp(-along / wt, -RUB * j, RUB * j)
      const jx = nx * j - ny * f
      const jy = ny * j + nx * f
      a.vx += jx * a.w
      a.vy += jy * a.w
      a.vt += (ax * jy - ay * jx) * a.wi
      if (b) {
        b.vx -= jx * b.w
        b.vy -= jy * b.w
        b.vt -= (bx * jy - by * jx) * b.wi
      }
    }
    const k = (Math.max(0, deep - SLACK) * 0.25) / (wa + wb)
    if (k <= 0) return
    a.x += nx * k * a.w
    a.y += ny * k * a.w
    a.turn += ca * k * a.wi
    if (!b) return
    b.x -= nx * k * b.w
    b.y -= ny * k * b.w
    b.turn -= cb * k * b.wi
  }

  function step(gx: number, gy: number, spin: number) {
    const drag = Math.exp(-3.2 * STEP)
    for (const b of bodies) {
      b.px = b.x
      b.py = b.y
      b.pt = b.turn
      b.vx = (b.vx + (gx + spin * b.y) * STEP) * drag
      b.vy = (b.vy + (gy - spin * b.x) * STEP) * drag
      b.vt *= Math.exp(-3.6 * STEP)
    }
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i]
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j]
          if (a.layer !== b.layer || Math.hypot(a.x - b.x, a.y - b.y) > a.reach + b.reach) continue
          for (const [dx, dy, r] of a.discs)
            for (const [ex, ey, s] of b.discs) {
              const ca = Math.cos(a.turn), sa = Math.sin(a.turn), cb = Math.cos(b.turn), sb = Math.sin(b.turn)
              const ax = dx * ca - dy * sa, ay = dx * sa + dy * ca, bx = ex * cb - ey * sb, by = ex * sb + ey * cb
              const nx = a.x + ax - b.x - bx, ny = a.y + ay - b.y - by
              const d = Math.hypot(nx, ny)
              if (d >= r + s || d < 1e-6) continue
              const ux = nx / d, uy = ny / d
              touch(a, ax - ux * r, ay - uy * r, b, bx + ux * s, by + uy * s, ux, uy, r + s - d, pass === 0)
            }
        }
        for (const [nx, ny, c] of walls[a.layer])
          for (const [dx, dy, r] of a.discs) {
            const ca = Math.cos(a.turn), sa = Math.sin(a.turn)
            const ax = dx * ca - dy * sa, ay = dx * sa + dy * ca
            const deep = r - ((a.x + ax) * nx + (a.y + ay) * ny + c)
            if (deep > 0) touch(a, ax - nx * r, ay - ny * r, null, 0, 0, nx, ny, deep, pass === 0)
          }
      }
    }
    for (const b of bodies) {
      b.x += b.vx * STEP
      b.y += b.vy * STEP
      b.turn += b.vt * STEP
    }
  }

  return {
    pieces: bodies as readonly Piece[],
    /** `outline` is convex, at the size it has in the cell. */
    add(layer: number, outline: readonly THREE.Vector2[], x: number, y: number, turn: number) {
      const reach = Math.max(...outline.map((p) => p.length()))
      const inner = Math.min(
        ...outline.map((p, i) => {
          const q = outline[(i + 1) % outline.length]
          return Math.abs(p.x * q.y - p.y * q.x) / Math.max(1e-6, p.distanceTo(q))
        })
      )
      const discs: [number, number, number][] = [[0, 0, inner]]
      const r = reach * 0.16
      if (outline.length < 12)
        for (const p of outline) {
          const l = p.length()
          discs.push([(p.x * (l - r)) / l, (p.y * (l - r)) / l, r * 1.02])
        }
      const area = Math.PI * reach * inner
      bodies.push({ at: new THREE.Vector3(x, y, turn), x, y, turn, lift: 0, rise: 0, px: x, py: y, pt: turn, vx: 0, vy: 0, vt: 0, layer, discs, reach, w: 1 / area, wi: 1 / (area * reach * reach * 0.42), lean: new THREE.Vector2() })
    },
    /** Everything within reach of a place is thrown away from it. */
    burst(x: number, y: number, how: number) {
      for (const b of bodies) {
        const dx = b.x - x, dy = b.y - y
        const d = Math.hypot(dx, dy) + 0.03
        const k = (how * Math.exp(-d * 2.2)) / d
        b.vx += dx * k
        b.vy += dy * k
        // What lies on top goes first and highest, so nothing comes up through it.
        b.rise = how * 0.33 * (0.55 + 0.3 * b.layer + 0.12 * Math.abs(Math.sin(b.turn * 7 + b.reach * 90))) * Math.exp(-d * 1.2)
        b.vt += (dx * b.vy - dy * b.vx > 0 ? 1 : -1) * how * 5
      }
    },
    /** g: how things fall, in the cell's plane. spin: how hard the globe is being swung about this cell's axis. */
    advance(dt: number, gx: number, gy: number, spin: number) {
      owed = Math.min(owed + dt, 0.05)
      while (owed >= STEP) {
        owed -= STEP
        step(gx, gy, spin)
      }
      const part = owed / STEP
      const k = 1 - Math.exp(-dt * 7)
      for (const b of bodies) {
        b.at.set(b.px + (b.x - b.px) * part, b.py + (b.y - b.py) * part, b.pt + (b.turn - b.pt) * part)
        if (b.lift > 0 || b.rise > 0) {
          b.rise -= 4.4 * dt
          b.lift += b.rise * dt
          if (b.lift <= 0) {
            hit(-b.rise, b)
            b.lift = 0
            b.rise = b.rise < -0.25 ? -b.rise * 0.32 : 0
          }
        }
        b.lean.x += (THREE.MathUtils.clamp(-b.vy * 0.75, -0.4, 0.4) - b.lean.x) * k
        b.lean.y += (THREE.MathUtils.clamp(b.vx * 0.75, -0.4, 0.4) - b.lean.y) * k
      }
    },
    heard() {
      const k = knocks
      knocks = []
      return k.sort((a, b) => b.v - a.v)
    },
  }
}

import * as THREE from "three"
import { along, stepOf, TALL, type Shape } from "./balloons"
import { type Digit, outline } from "./foil"

/** How the numerals float, tug and bump. Everything is soft: foil and gas have no hard knocks. */
export interface Body {
  readonly digit: Digit
  readonly shape: Shape
  readonly p: THREE.Vector3
  readonly v: THREE.Vector3
  /** Turned about z, y and x, and how fast. */
  readonly a: THREE.Vector3
  readonly w: THREE.Vector3
  fill: number
  /** What it is being filled to by itself, or 0. */
  goal: number
  since: number
  hiss: number
  readonly home: THREE.Vector2
  length: number
  readonly m: THREE.Matrix4
  readonly back: THREE.Matrix4
  readonly hang: THREE.Vector2
  readonly swing: THREE.Vector2
  bump: number
  quiet: number
}

const e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), u = new THREE.Vector3(), g = new THREE.Vector3(), f = new THREE.Vector3()

/** How far up the gas has not reached. */
export const limpFrom = (fill: number) => THREE.MathUtils.lerp(0.25, -0.75, THREE.MathUtils.smoothstep(fill, 0.2, 0.9))

/** How each is turned when nothing touches it. */
const REST = [0.22, -0.12, 0.1, -0.34]

export function createBodies(shapes: { digit: Digit; shape: Shape }[]) {
  const bodies: Body[] = shapes.map(({ digit, shape }, i) => ({
    digit, shape, p: new THREE.Vector3(), v: new THREE.Vector3(), a: new THREE.Vector3(0, REST[i], 0), w: new THREE.Vector3(),
    fill: [1, 0.97, 0.91, 0.34][i], goal: 0, since: i * 3, hiss: 0, home: new THREE.Vector2(), length: 1, m: new THREE.Matrix4(), back: new THREE.Matrix4(), hang: new THREE.Vector2(), swing: new THREE.Vector2(), bump: 0, quiet: 0,
  }))
  let held: { b: Body; at: THREE.Vector3 } | null = null
  const place = (b: Body) => {
    b.m.compose(b.p, q.setFromEuler(e.set(b.a.z, b.a.y, b.a.x, "YXZ")), one)
    b.back.copy(b.m).invert()
  }
  const lowest = (b: Body) => along(b.shape.low, stepOf(b.fill))
  const tie = (b: Body, out: THREE.Vector3) => {
    const s = stepOf(b.fill)
    const x = along(b.shape.tie.map((t) => t[0]), s), y = along(b.shape.tie.map((t) => t[1]), s) - 0.01
    // The limp end is folded up; see BODY in balloons.ts.
    const slack = 1 - THREE.MathUtils.smoothstep(b.fill, 0.45, 1), k = Math.max(0, limpFrom(b.fill) - y)
    out.set(x + slack * 0.05 * Math.sin(k * 5), y + slack * 0.26 * k, slack * (0.075 * (1 - Math.cos(k * 10.5)) + (b.hang.y + 0.12) * k * k)).applyMatrix4(b.m)
    const under = Math.max(0, 0.03 - out.y)
    out.z += under * 0.9
    out.y += under * 1.1
    return out
  }
  // Where each shape is thick enough to knock against another.
  const thick: Record<Digit, number[][]> = {
    "0": [[0, 0.33], [0.19, 0.17], [0.19, -0.17], [0, -0.33], [-0.19, -0.17], [-0.19, 0.17]],
    "2": [[-0.2, 0.2], [0, 0.34], [0.2, 0.2], [0.02, -0.08], [-0.3, -0.33], [0, -0.33], [0.3, -0.33]],
    "7": [[-0.3, 0.33], [0, 0.33], [0.24, 0.33], [0.1, 0], [-0.08, -0.36]],
  }
  const spots = {} as Record<Digit, THREE.Vector3[]>
  for (const d of Object.keys(thick) as Digit[]) spots[d] = thick[d].map(([x, y]) => new THREE.Vector3(x * TALL, y * TALL, 0))

  return {
    bodies,
    tie,
    /** Set them out in a row, or two rows on a tall screen. */
    arrange(tall: number, first: boolean) {
      if (first) held = null
      bodies.forEach((b, i) => {
        const wide = [(i - 1.5) * 1.13 + [0, 0, 0, 0.03][i], 0.04 * ((i % 2) * 2 - 1)], up = [((i % 2) - 0.5) * 1.12 - (i === 3 ? 0.08 : 0.02), i < 2 ? -0.62 : 0.42]
        b.home.set(THREE.MathUtils.lerp(wide[0], up[0], tall), THREE.MathUtils.lerp(wide[1], up[1], tall))
        b.length = THREE.MathUtils.lerp([0.86, 0.97, 0.82, 0.93][i], i < 2 ? 2.2 : 0.40, tall)
        if (!first) return
        b.v.set(0, 0, 0)
        b.w.set(0, 0, 0)
        b.hang.set(0, 0)
        b.swing.set(0, 0)
        b.a.set(0, REST[i], 0)
        b.p.set(b.home.x, b.fill > 0.6 ? b.length - lowest(b) : -lowest(b) * 0.56, b.home.y)
        place(b)
      })
    },
    /** What the hand's ray meets, if anything. */
    pick(from: THREE.Vector3, d: THREE.Vector3) {
      let best: Body | null = null, near = 0.09
      for (const b of bodies) {
        const o = u.copy(from).applyMatrix4(b.back), r = g.copy(d).transformDirection(b.back)
        const t = -o.z / r.z
        const s = outline(b.digit, (o.x + r.x * t) / TALL, (o.y + r.y * t) / TALL)
        if (s < near) {
          near = s
          best = b
        }
      }
      return best
    },
    grab(b: Body, from: THREE.Vector3, d: THREE.Vector3) {
      const t = (b.p.z - from.z) / d.z
      held = { b, at: new THREE.Vector3().copy(from).addScaledVector(d, t).applyMatrix4(b.back) }
      held.at.z = 0
    },
    drop() {
      held = null
    },
    get held() {
      return held?.b ?? null
    },
    /** A push of air from a place. */
    blow(x: number, y: number, power: number) {
      for (const b of bodies) {
        const dx = b.p.x - x, dy = b.p.y - y, r = Math.hypot(dx, dy) + 0.25
        const k = power / (r * r + 0.3)
        b.v.x += (dx / r) * k
        b.v.y += (dy / r) * k * 0.6
        b.v.z -= k * 0.35
        b.w.x -= (dx / r) * k * 0.5
        b.w.y += k * (dx > 0 ? 0.8 : -0.8)
      }
    },
    step(dt: number, time: number, wind: number, from: THREE.Vector3, d: THREE.Vector3) {
      bodies.forEach((b, i) => {
        const s = stepOf(b.fill), tight = THREE.MathUtils.smoothstep(b.fill, 0.25, 1)
        f.set(0, (b.fill - 0.47) * 7.2, 0)
        // The room's own draught, slow and never the same for two of them.
        const n = i * 2.4
        f.x += wind * 0.20 * (Math.sin(time * 0.43 + n) + 0.6 * Math.sin(time * 0.71 + n * 2.1))
        f.z += wind * 0.13 * Math.sin(time * 0.37 + n * 1.7)
        // The ribbon.
        // Where it would be tied if it were full. The way the limp end swings must not pull on the rest.
        u.set(along(b.shape.tie.map((t) => t[0]), s), along(b.shape.tie.map((t) => t[1]), s), 0).applyMatrix4(b.m)
        const rx = u.x - b.home.x, ry = Math.max(u.y - 0.05, 0), rz = (u.z - b.home.y) * tight, l = Math.hypot(rx, ry, rz)
        if (l > b.length) {
          const pull = (l - b.length) * 55 + Math.max(0, (rx * b.v.x + ry * b.v.y + rz * b.v.z) / l) * 7
          f.x -= (rx / l) * pull
          f.y -= (ry / l) * pull
          f.z -= (rz / l) * pull
        }
        f.x -= (b.p.x - b.home.x) * 0.9
        // A limp one leans in front of its weight, not through it.
        f.z -= (b.p.z - b.home.y - (held?.b === b ? 0 : 0.42 * (1 - tight))) * 2.2
        // The floor. A limp one stands on its foot.
        const under = 0.02 - (b.p.y + along(b.shape.low, s) * (0.54 + 0.46 * tight))
        if (under > 0) f.y += under * 60 - b.v.y * 6
        const rest = [0, 0, 0, 0.10][i] * tight + 0.06 * (1 - tight) + 0.025 * Math.sin(time * 0.5 + n)
        const turn = new THREE.Vector3((rest - b.a.x) * 11, (REST[i] + wind * 0.13 * Math.sin(time * 0.29 + n) - b.a.y) * 3.2, (-0.16 * (1 - tight) - b.a.z) * 9)
        turn.x -= b.v.x * 1.5
        turn.y += b.v.x * 0.9
        turn.z += b.v.z * 1.2
        if (held?.b === b) {
          const t = (b.p.z - from.z) / d.z
          u.copy(from).addScaledVector(d, t)
          g.copy(held.at).applyMatrix4(b.m)
          const hx = THREE.MathUtils.clamp(u.x - g.x, -0.7, 0.7) * 46, hy = THREE.MathUtils.clamp(u.y - g.y, -0.7, 0.7) * 46
          f.x += hx - b.v.x * 7
          f.y += hy - b.v.y * 7
          const ax = g.x - b.p.x, ay = g.y - b.p.y
          turn.x += (ax * hy - ay * hx) * 1.1 - b.w.x * 3
          turn.y += hx * ax * 0.5
        }
        // Filling makes it shiver.
        if (b.hiss > 0.01) {
          turn.x += Math.sin(time * 31 + n) * 2.2 * b.hiss
          turn.y += Math.sin(time * 23 + n) * 3 * b.hiss
        }
        b.v.addScaledVector(f, dt).multiplyScalar(Math.exp(-dt * 1.5))
        b.w.addScaledVector(turn, dt).multiplyScalar(Math.exp(-dt * 1.7))
        b.bump *= Math.exp(-dt * 6)
        // What hangs down is dragged along behind.
        b.swing.x += ((-b.v.x * 0.5 - b.hang.x) * 34 - b.swing.x * 5) * dt
        b.swing.y += ((-b.v.z * 0.5 - b.w.z * 0.2 - b.hang.y) * 34 - b.swing.y * 5) * dt
        b.hang.addScaledVector(b.swing, dt)
      })
      // Shoulder to shoulder.
      for (let i = 0; i < 4; i++)
        for (let j = i + 1; j < 4; j++) {
          const a = bodies[i], b = bodies[j]
          if (Math.abs(a.p.x - b.p.x) > 1.4 || Math.abs(a.p.y - b.p.y) > 1.6) continue
          const ra = 0.165 + 0.065 * a.fill, rb = 0.165 + 0.065 * b.fill
          for (const sa of spots[a.digit])
            for (const sb of spots[b.digit]) {
              u.copy(sa).applyMatrix4(a.m)
              g.copy(sb).applyMatrix4(b.m)
              const dx = g.x - u.x, dy = g.y - u.y, dz = g.z - u.z, l = Math.hypot(dx, dy, dz) + 1e-6, over = ra + rb - l
              if (over <= 0) continue
              const near = ((b.v.x - a.v.x) * dx + (b.v.y - a.v.y) * dy + (b.v.z - a.v.z) * dz) / l
              const push = (over * 52 - Math.min(near, 0) * 2.4) * dt
              for (const [o, s, at] of [[a, -1, u], [b, 1, g]] as const) {
                const ix = (dx / l) * push * s, iy = (dy / l) * push * s
                o.v.x += ix
                o.v.y += iy
                o.v.z += (dz / l) * push * s
                o.w.x += ((at.x - o.p.x) * iy - (at.y - o.p.y) * ix) * 0.7
                o.w.y += -(at.x - o.p.x) * (dz / l) * push * s * 0.8 + ix * 0.3
                // Foil on foil drags.
                o.w.multiplyScalar(1 - 2.5 * dt)
                if (near < -0.25) o.bump = Math.max(o.bump, Math.min(1, -near))
              }
            }
        }
      for (const b of bodies) {
        b.v.clampLength(0, 5)
        b.w.clampLength(0, 5)
        b.p.addScaledVector(b.v, dt)
        b.a.addScaledVector(b.w, dt)
        b.a.x = THREE.MathUtils.clamp(b.a.x, -1.1, 1.1)
        b.a.y = THREE.MathUtils.clamp(b.a.y, -1.2, 1.2)
        b.a.z = THREE.MathUtils.clamp(b.a.z, -0.6, 0.6)
        b.p.z = THREE.MathUtils.clamp(b.p.z, -1.2, 1.4)
        place(b)
      }
    },
  }
}

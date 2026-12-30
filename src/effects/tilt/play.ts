import { ARCH, BALL, BUMPERS, FIELD, FLIP, layout, LETTERS, LOLLIES, LOLLY_TURN, PULL, RAMP, REST, SLINGS, type Stuff } from "./table"

/**
 * One steel ball on a slope. Real sizes and real speeds (scene.ts slows the whole of it down): a flipper's tip moves
 * at more than three metres a second and a ball at four, so a step is a
 * fraction of a millisecond and nothing gets past anything.
 */
const G = 118
const STEP = 1 / 1500
const BOUNCE: Record<Stuff, number> = { wood: 0.42, steel: 0.45, rubber: 0.72 }

export type Event =
  | { kind: "flip" | "drop"; side: number }
  | { kind: "bumper" | "sling" | "cherry" | "lolly" | "letter"; i: number; x: number; hard: number }
  | { kind: "knock"; stuff: Stuff; x: number; hard: number }
  | { kind: "ramp" | "off" | "shoot" | "drain" | "bank" | "word" | "tilt" | "shove"; x: number; hard: number }

/** The ramp as a line one can go along: place, height and slope at any distance. */
function track() {
  const P = RAMP.path, out: number[][] = []
  const at = (k: number, i: number) => P[Math.max(0, Math.min(P.length - 1, i))][k]
  for (let i = 0; i < P.length - 1; i++)
    for (let j = 0; j < 14; j++) {
      const t = j / 14
      out.push([0, 1, 2].map((k) => {
        const [a, b, c, d] = [at(k, i - 1), at(k, i), at(k, i + 1), at(k, i + 2)]
        return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))
      }))
    }
  out.push([...P[P.length - 1]])
  const s = [0]
  for (let i = 1; i < out.length; i++) s.push(s[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1], out[i][2] - out[i - 1][2]))
  const long = s[s.length - 1]
  let last = 0
  return {
    points: out,
    long,
    at(d: number) {
      if (s[last] > d) last = 0
      while (last < s.length - 2 && s[last + 1] < d) last++
      const k = Math.max(0, Math.min(1, (d - s[last]) / (s[last + 1] - s[last]))), a = out[last], b = out[last + 1], l = s[last + 1] - s[last]
      return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, z: a[2] + (b[2] - a[2]) * k, dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l, dz: (b[2] - a[2]) / l }
    },
  }
}

export function createPlay(random: () => number) {
  const { walls, posts } = layout()
  const ramp = track()
  const ball = { x: 27.4, y: REST as number, z: BALL, vx: 0, vy: 0, vz: 0, rail: -1, lane: true, gone: 0 }
  const flippers = [-1, 1].map((side) => ({ side, angle: FLIP.down as number, spin: 0, want: false }))
  const lollies = LOLLIES.map((l) => ({ ...l, up: true, gone: 0 }))
  const letters = LETTERS.map((l) => ({ ...l, lit: false }))
  const plunger = { pull: 0, held: false }
  const shove = { x: 0, v: 0, upset: 0, dead: 0 }
  let score = 0
  let still = 0
  let events: Event[] = []
  let bankAt = 0
  let quietAt = 0
  let clock = 0
  const say = (e: Event) => events.push(e)
  /** Lollies as walls, turned with the bank. */
  const c = Math.cos(LOLLY_TURN), s = Math.sin(LOLLY_TURN)

  /** Out along (nx, ny) from something moving at (ux, uy). Returns how hard it was. */
  const bounce = (nx: number, ny: number, deep: number, e: number, ux = 0, uy = 0) => {
    ball.x += nx * deep
    ball.y += ny * deep
    const vn = (ball.vx - ux) * nx + (ball.vy - uy) * ny
    if (vn >= 0) return 0
    // A slow ball does not bounce, it lies down.
    const k = vn > -9 ? 0 : e * (1 - 0.18 * Math.min(1, -vn / 400))
    ball.vx -= (1 + k) * vn * nx
    ball.vy -= (1 + k) * vn * ny
    return -vn
  }
  const kick = (nx: number, ny: number, speed: number) => {
    const vn = ball.vx * nx + ball.vy * ny
    if (vn < speed) {
      ball.vx += (speed - vn) * nx
      ball.vy += (speed - vn) * ny
    }
  }
  const knock = (stuff: Stuff, hard: number) => {
    if (hard > 22 && clock > quietAt) {
      quietAt = clock + 0.03
      say({ kind: "knock", stuff, x: ball.x, hard: Math.min(1, hard / 300) })
    }
  }

  const against = (ax: number, ay: number, bx: number, by: number, r: number) => {
    const ex = bx - ax, ey = by - ay, t = Math.max(0, Math.min(1, ((ball.x - ax) * ex + (ball.y - ay) * ey) / (ex * ex + ey * ey)))
    const dx = ball.x - ax - ex * t, dy = ball.y - ay - ey * t, d2 = dx * dx + dy * dy, far = r + BALL
    if (d2 >= far * far || d2 < 1e-9) return null
    const d = Math.sqrt(d2)
    return { nx: dx / d, ny: dy / d, deep: far - d, t }
  }

  function flipper(f: (typeof flippers)[number], dt: number) {
    const goal = f.want && shove.dead <= 0 ? FLIP.up : FLIP.down, before = f.angle
    // Up in about 30 ms, and well on its way after the first few. Down on a spring.
    f.spin += Math.sign(goal - f.angle) * (goal > f.angle ? 9000 : 2200) * dt
    f.spin = Math.max(-26, Math.min(42, f.spin))
    f.angle += f.spin * dt
    if ((goal === FLIP.up && f.angle >= goal) || (goal === FLIP.down && f.angle <= goal)) f.angle = goal
    f.spin = (f.angle - before) / dt
    const px = f.side * FLIP.x, dx = -f.side * Math.cos(f.angle), dy = Math.sin(f.angle)
    const ex = dx * FLIP.len, ey = dy * FLIP.len
    const rx = ball.x - px, ry = ball.y - FLIP.y
    if (rx * rx + ry * ry > 144) return
    // A capsule that gets thinner: lean the closest point by the taper.
    const lean = (FLIP.r0 - FLIP.r1) / FLIP.len
    const along = rx * dx + ry * dy, off = Math.abs(rx * dy - ry * dx)
    const t = Math.max(0, Math.min(1, (along + off * lean) / FLIP.len)), r = FLIP.r0 + (FLIP.r1 - FLIP.r0) * t
    const cx = rx - ex * t, cy = ry - ey * t, d = Math.hypot(cx, cy)
    if (d >= r + BALL || d < 1e-6) return
    const nx = cx / d, ny = cy / d
    // How fast the rubber moves there. The left one turns with its angle, the right one against it.
    const w = -f.side * f.spin, hx = ex * t + nx * r, hy = ey * t + ny * r
    const hard = bounce(nx, ny, r + BALL - d, 0.52 - 0.22 * Math.min(1, Math.abs(f.spin) / 40), -w * hy, w * hx)
    if (hard > 0) {
      // Rubber drags the ball along a little, by how hard they meet: one that only lies on it rolls.
      const tx = -ny, ty = nx, slip = (ball.vx + w * hy) * tx + (ball.vy - w * hx) * ty
      const grip = Math.max(-0.06 * hard, Math.min(0.06 * hard, slip * 0.05))
      ball.vx -= tx * grip
      ball.vy -= ty * grip
      knock("rubber", hard)
    }
  }

  function roll(dt: number) {
    const drag = Math.exp(-dt * 0.11)
    ball.vx = ball.vx * drag
    ball.vy = ball.vy * drag - G * dt
    ball.vx += shove.v * 0.5 * dt * 60 * 0.04
    if (ball.z > BALL) {
      ball.vz -= 900 * dt
      ball.z += ball.vz * dt
      if (ball.z <= BALL) {
        ball.z = BALL
        if (ball.vz < -30) say({ kind: "knock", stuff: "wood", x: ball.x, hard: Math.min(1, -ball.vz / 200) })
        ball.vz = ball.vz < -30 ? -ball.vz * 0.28 : 0
        if (ball.vz > 0) ball.z += 0.001
      }
    }
    const fast = Math.hypot(ball.vx, ball.vy)
    if (fast > 520) {
      ball.vx *= 520 / fast
      ball.vy *= 520 / fast
    }
    const y0 = ball.y
    ball.x += ball.vx * dt
    ball.y += ball.vy * dt

    // Up the ramp, if it comes in at the mouth fast enough.
    const [mx, my] = RAMP.mouth
    if (y0 < my && ball.y >= my && Math.abs(ball.x - mx) < RAMP.half - 0.9 && ball.vy > 60) {
      ball.rail = 0
      ball.vx = Math.hypot(ball.vx * 0.5, ball.vy)
      say({ kind: "ramp", x: ball.x, hard: 1 })
      return
    }
    // The chute has walls.
    if (ball.y > my - 0.5 && ball.y < my + 14)
      for (const k of [-1, 1]) {
        const h = against(mx + k * RAMP.half, my, mx + k * RAMP.half + 1.3, my + 14, 0.2)
        if (h) knock("wood", bounce(h.nx, h.ny, h.deep, BOUNCE.wood))
      }
    if (ball.y > my + 1 && ball.y < my + 13 && Math.abs(ball.x - mx - (ball.y - my) * 0.09) < RAMP.half) {
      const h = against(mx - RAMP.half + 1, my + 13, mx + RAMP.half + 1, my + 13, 0.3)
      if (h) bounce(h.nx, h.ny, h.deep, 0.4)
    }

    for (const w of walls) {
      if (Math.abs(ball.x - (w.a[0] + w.b[0]) / 2) > Math.abs(w.a[0] - w.b[0]) / 2 + 3 || Math.abs(ball.y - (w.a[1] + w.b[1]) / 2) > Math.abs(w.a[1] - w.b[1]) / 2 + 3) continue
      if (w.gate && ball.vx * w.gate[0] + ball.vy * w.gate[1] > -1) continue
      const h = against(w.a[0], w.a[1], w.b[0], w.b[1], w.r)
      if (!h) continue
      const hard = bounce(h.nx, h.ny, h.deep, BOUNCE[w.stuff])
      if (w.part?.startsWith("sling") && hard > 45 && h.t > 0.08 && h.t < 0.92 && shove.dead <= 0) {
        kick(h.nx, h.ny, 190 + random() * 40)
        score += 10
        say({ kind: "sling", i: +w.part.slice(5), x: ball.x, hard: 1 })
      } else knock(w.stuff, hard)
    }
    for (const p of posts) {
      const dx = ball.x - p.at[0], dy = ball.y - p.at[1], far = p.r + BALL, d2 = dx * dx + dy * dy
      if (d2 >= far * far) continue
      const d = Math.sqrt(d2) || 1e-6, nx = dx / d, ny = dy / d
      const hard = bounce(nx, ny, far - d, BOUNCE[p.stuff])
      if (p.part?.startsWith("bumper") && hard > 8 && shove.dead <= 0) {
        // Never twice quite the same.
        const a = (random() - 0.5) * 0.16
        kick(nx * Math.cos(a) - ny * Math.sin(a), nx * Math.sin(a) + ny * Math.cos(a), 235 + random() * 45)
        score += 100
        say({ kind: "bumper", i: +p.part.slice(6), x: ball.x, hard: 1 })
      } else if (p.part?.startsWith("cherry") && hard > 25) {
        score += 50
        say({ kind: "cherry", i: +p.part.slice(6), x: ball.x, hard: Math.min(1, hard / 250) })
      } else knock(p.stuff, hard)
    }
    lollies.forEach((l, i) => {
      if (!l.up || Math.abs(ball.y - l.y) > 5) return
      const h = against(l.x - (s * l.w) / 2, l.y + (c * l.w) / 2, l.x + (s * l.w) / 2, l.y - (c * l.w) / 2, 0.35)
      if (!h) return
      const hard = bounce(h.nx, h.ny, h.deep, 0.35)
      if (hard < 30) return
      l.up = false
      score += 300
      say({ kind: "lolly", i, x: ball.x, hard: 1 })
      if (lollies.every((o) => !o.up)) {
        score += 2000
        bankAt = clock + 1.1
      }
    })
    letters.forEach((l, i) => {
      if (l.lit || Math.abs(ball.x - l.x) > 1.6 || Math.abs(ball.y - l.y) > 1.2) return
      l.lit = true
      score += 200
      say({ kind: "letter", i, x: ball.x, hard: 1 })
      if (letters.every((o) => o.lit)) {
        score += 5000
        say({ kind: "word", x: 0, hard: 1 })
        for (const o of letters) o.lit = false
      }
    })
    // The arch.
    if (ball.y > ARCH.y) {
      const dx = ball.x - ARCH.x, dy = ball.y - ARCH.y, d = Math.hypot(dx, dy), far = ARCH.r - BALL - 0.2
      if (d > far) knock("steel", bounce(-dx / d, -dy / d, d - far, 0.3))
    }
    // The plunger's end is the floor of its lane.
    if (ball.x > FIELD.right && ball.y < 40) {
      const floor = REST - plunger.pull * PULL
      if (ball.y < floor) {
        ball.y = floor
        if (ball.vy < -40) knock("steel", -ball.vy)
        ball.vy = Math.max(0, -ball.vy * 0.2)
      }
      // It may trail a plunger that is pulled away under it.
      ball.lane = ball.y < REST + 1.5 && ball.vy < 30 && ball.vy > -70
    } else ball.lane = false
    if (ball.y < 2 && ball.x < FIELD.right) {
      ball.gone = 0.7
      say({ kind: "drain", x: ball.x, hard: 1 })
    }
  }

  function ride(dt: number) {
    // Along the rail `vx` is the speed.
    const p = ramp.at(ball.rail)
    ball.vx += (-p.dy * G - p.dz * 420) * dt
    ball.vx *= Math.exp(-dt * 0.12)
    ball.rail += ball.vx * dt
    if (ball.rail < 0) {
      ball.rail = -1
      const v = ball.vx
      ;[ball.x, ball.y] = RAMP.mouth
      ball.y -= 0.02
      ball.vx = v * RAMP.dir[0]
      ball.vy = v * RAMP.dir[1]
      return
    }
    if (ball.rail >= ramp.long) {
      const e = ramp.at(ramp.long)
      ball.rail = -1
      ball.vy = -Math.min(110, ball.vx * 0.5)
      ball.vx = 0
      ball.vz = -20
      ball.x = e.x
      ball.y = e.y
      ball.z = e.z
      score += 1000
      say({ kind: "off", x: ball.x, hard: 1 })
      return
    }
    ball.x = p.x
    ball.y = p.y
    ball.z = p.z
  }

  return {
    ball,
    flippers,
    lollies,
    letters,
    plunger,
    shove,
    ramp,
    get score() {
      return score
    },
    /** Everything that happened since the last time this was asked. */
    take() {
      const e = events
      events = []
      return e
    },
    flip(side: 0 | 1, on: boolean) {
      const f = flippers[side]
      if (f.want === on) return
      f.want = on
      if (shove.dead <= 0) say({ kind: on ? "flip" : "drop", side: f.side })
    },
    pull(on: boolean) {
      if (plunger.held && !on && plunger.pull > 0.03) {
        if (ball.lane) {
          ball.vy = 90 + 330 * Math.sqrt(plunger.pull)
          ball.lane = false
        }
        say({ kind: "shoot", x: 27, hard: plunger.pull })
      }
      plunger.held = on
    },
    /** A shoulder against the cabinet. */
    push(v: number) {
      if (shove.dead > 0) return
      shove.v += v * 34
      if (!ball.lane && ball.rail < 0) {
        ball.vx += v * 62
        ball.vy += Math.abs(v) * 26
      }
      shove.upset += Math.abs(v)
      say({ kind: "shove", x: 0, hard: Math.min(1, Math.abs(v)) })
      if (shove.upset > 2.5) {
        shove.dead = 3.2
        shove.upset = 0
        say({ kind: "tilt", x: 0, hard: 1 })
      }
    },
    step(time: number) {
      // The first frame takes no time, and no time divides by nothing.
      if (!(time > 0)) return
      const n = Math.max(1, Math.round(time / STEP)), dt = time / n
      for (let i = 0; i < n; i++) {
        clock += dt
        for (const f of flippers) if (ball.rail >= 0 || ball.gone > 0) flipper(f, dt)
        if (ball.gone > 0) {
          ball.gone -= dt
          if (ball.gone <= 0) Object.assign(ball, { x: 27.4, y: REST - plunger.pull * PULL, z: BALL, vx: 0, vy: 0, vz: 0, rail: -1, lane: true, gone: 0 })
          continue
        }
        if (ball.rail >= 0) ride(dt)
        else {
          for (const f of flippers) flipper(f, dt)
          roll(dt)
        }
      }
      plunger.pull += plunger.held ? (1 - plunger.pull) * (1 - Math.exp(-time * 5)) : -plunger.pull * (1 - Math.exp(-time * 60))
      // They come up again once the ball is out of their way.
      if (bankAt && clock > bankAt && !(ball.x < -16.5 && ball.y > 38 && ball.y < 64 && ball.rail < 0)) {
        bankAt = 0
        for (const l of lollies) l.up = true
        say({ kind: "bank", x: -20, hard: 1 })
      }
      for (const l of lollies) l.gone += ((l.up ? 0 : 1) - l.gone) * (1 - Math.exp(-time * (l.up ? 14 : 30)))
      shove.v += (-shove.x * 900 - shove.v * 16) * time
      shove.x += shove.v * time
      shove.upset = Math.max(0, shove.upset - time * 0.9)
      shove.dead = Math.max(0, shove.dead - time)
      // Balanced on something for ever? Somebody bumps the table.
      still = !ball.lane && ball.gone <= 0 && Math.hypot(ball.vx, ball.vy) < 6 ? still + time : 0
      if (still > 1.6 && !flippers.some((f) => f.want)) {
        ball.vx += (random() - 0.5) * 60
        ball.vy += 40 + 40 * random()
        still = 0
      }
    },
    /** What a decent player would do right now. Slightly late now and then. */
    think: (() => {
      const hold = [0, 0]
      let nerve = 0
      return (dt: number) => {
        const out = [false, false]
        for (const k of [0, 1]) {
          const side = k ? 1 : -1, f = flippers[k]
          hold[k] -= dt
          if (ball.rail < 0 && ball.gone <= 0 && ball.z < 2 && hold[k] < -0.12) {
            // Where along the flipper it will be when that gets there.
            const x = ball.x + ball.vx * 0.022, y = ball.y + ball.vy * 0.022
            const rx = -side * (x - side * FLIP.x), ry = y - FLIP.y
            const along = rx * Math.cos(f.angle) + ry * Math.sin(f.angle), off = -rx * Math.sin(f.angle) + ry * Math.cos(f.angle)
            if (along > 3.6 + nerve && along < 9.4 && off > -1 && off < 3.6 && ball.vy < 60) {
              hold[k] = 0.16
              nerve = random() * 3.2
            }
          }
          out[k] = hold[k] > 0
        }
        return out
      }
    })(),
    parts: { walls, posts, bumpers: BUMPERS, slings: SLINGS },
  }
}

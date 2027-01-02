import { BACK, KIOSK, ROUND } from "./square"

/**
 * Who is on the square, where they are going, and what they do about the rain.
 * Everybody has a goal at one of its edges, a pace, and elbow room.
 */
export const PEOPLE = 216, BIRDS = 46
/** x, z, heading, step; how much it strides, arm up, umbrella open, bag over the head. */
export const MOVES = 8
interface Person {
  x: number
  z: number
  vx: number
  vz: number
  /** The way it has been going lately. */
  fx: number
  fz: number
  turn: number
  step: number
  stride: number
  pace: number
  goal: readonly [number, number]
  /** Standing for a chat until then. */
  still: number
  /** Comes along with somebody, this far to the side. */
  with: Person | null
  /** Brings somebody, so keeps to the open: two do not fit behind a pillar. */
  pair: boolean
  /** How long it has been getting nowhere, which makes one slip past closer. */
  jam: number
  has: boolean
  raise: number
  open: number
  push: number
  cover: number
  wet: number
  dry: number
  /** How quick they are to notice, and how long they wait to be sure it is over. */
  react: number
  wary: number
}
interface Bird {
  x: number
  y: number
  z: number
  turn: number
  beat: number
  fly: number
  to: [number, number]
  from: [number, number]
  t: number
  long: number
  peck: number
  next: number
}
export interface Shower {
  x: number
  z: number
  r: number
  k: number
}
const WIDE = 23, FAR = BACK + 0.4, NEAR = 11.5, BEHIND = BACK - 1.55, arch = (x: number) => Math.round(x / 3.6) * 3.6
const mod = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export function createCrowd(random: () => number) {
  const rnd = (a: number, b: number) => a + random() * (b - a)
  const edge = (): [number, number] => {
    const k = random()
    // Behind a pillar of the arcade, or off to either side, or out below us.
    return k < 0.2 ? [Math.floor(rnd(-5, 5)) * 3.6 + 1.8, BEHIND] : k < 0.5 ? [-WIDE - 1, rnd(-11, 10)] : k < 0.8 ? [WIDE + 1, rnd(-11, 10)] : [rnd(-15, 15), NEAR + 2]
  }
  const people: Person[] = []
  const clear = (x: number, z: number, room: number) => ROUND.every(([a, b, r]) => Math.hypot(x - a, z - b) > r + room) && people.every((p) => Math.hypot(x - p.x, z - p.z) > room)
  const place = (): [number, number] => {
    for (let i = 0; i < 60; i++) {
      const x = rnd(-WIDE, WIDE), z = rnd(FAR + 1, NEAR)
      // The near left corner is left quiet, for a headline.
      if (clear(x, z, 0.8) && !(x < -3 && z > 2.5)) return [x, z]
    }
    return [rnd(-WIDE, WIDE), rnd(FAR, NEAR)]
  }
  const make = (x: number, z: number, more: Partial<Person> = {}) => {
    const p: Person = { x, z, vx: 0, vz: 0, fx: 0, fz: 0, turn: rnd(-3, 3), step: rnd(0, 6.28), stride: 0, pace: rnd(0.95, 1.5), goal: edge(), still: 0, with: null, pair: false, jam: 0, has: random() < 0.86, raise: 0, open: 0, push: 0, cover: 0, wet: 0, dry: 9, react: rnd(0.02, 0.34), wary: rnd(1.2, 3.8), ...more }
    people.push(p)
    return p
  }
  // Little knots of people talking.
  for (let i = 0; i < 9; i++) {
    const [x, z] = place(), n = 2 + Math.floor(random() * 2.6), a0 = rnd(0, 6)
    for (let k = 0; k < n; k++) {
      const a = a0 + (k / n) * 6.283 + rnd(-0.2, 0.2), px = x + Math.sin(a) * 0.62, pz = z + Math.cos(a) * 0.62
      make(px, pz, { still: rnd(20, 120), turn: a + Math.PI + rnd(-0.3, 0.3) })
    }
  }
  // A short queue at the kiosk.
  for (let i = 0; i < 4; i++) make(KIOSK.x + 1.9 + i * 0.85, KIOSK.z + 1.1 + i * 0.18, { still: 60 + i * 9, turn: -Math.PI / 2 + rnd(-0.4, 0.4) })
  while (people.length < PEOPLE) {
    const [x, z] = place(), p = make(x, z)
    if (random() < 0.3 && people.length < PEOPLE) {
      make(x + 0.6, z, { with: p, has: random() < 0.55, pace: p.pace })
      p.pair = true
      while (p.goal[1] < BACK) p.goal = edge()
    }
  }
  for (const p of people) if (!p.still) {
    p.turn = Math.atan2(p.goal[0] - p.x, p.goal[1] - p.z)
    p.vx = Math.sin(p.turn) * p.pace
    p.vz = Math.cos(p.turn) * p.pace
    p.fx = p.vx
    p.fz = p.vz
  }
  const birds: Bird[] = Array.from({ length: BIRDS }, (_, i) => {
    const [cx, cz] = [[4.2, 1.2], [-4.5, -2.6], [-1.5, 3.4]][i % 3], x = cx + rnd(-1.6, 1.6), z = cz + rnd(-1, 1)
    return { x, y: 0, z, turn: rnd(-3, 3), beat: rnd(0, 6), fly: 0, to: [x, z], from: [x, z], t: 1, long: 1, peck: rnd(0, 6), next: rnd(0, 3) }
  })

  const moves = new Float32Array(PEOPLE * MOVES), wings = new Float32Array(BIRDS * 8)
  const cells = new Map<number, number[]>(), key = (x: number, z: number) => Math.floor((x + 40) / 1.5) * 64 + Math.floor((z + 30) / 1.5)
  const hit = (list: readonly Shower[], x: number, z: number, room = 0) => {
    if (z < BACK) return 0 // Dry under the arches.
    let m = 0
    for (const s of list) m = Math.max(m, s.k * Math.min(1, Math.max(0, (s.r * 0.92 + room - Math.hypot(x - s.x, z - s.z)) / 0.5)))
    return m
  }
  const step = (dt: number, showers: readonly Shower[], bustle: number) => {
    cells.clear()
    people.forEach((p, i) => {
      const k = key(p.x, p.z), c = cells.get(k)
      if (c) c.push(i)
      else cells.set(k, [i])
    })
    people.forEach((p, i) => {
      const rain = hit(showers, p.x, p.z), lead = p.with
      if (rain > 0.25) {
        p.wet += dt
        p.dry = 0
      } else {
        p.dry += dt
        if (p.dry > 0.3) p.wet = 0
      }
      const shared = !p.has && !!lead && lead.has, up = p.wet > p.react || (p.raise > 0.5 && p.dry < (p.z < BACK - 0.3 ? 0.5 : p.wary))
      if (p.has) {
        // Arm up, and then it jumps open on a spring.
        p.raise = Math.min(1, Math.max(0, p.raise + (up || p.open > 0.25 ? dt * 6.5 : -dt * 3.4)))
        const want = up && p.raise > 0.55 ? 1 : 0
        p.push += ((want - p.open) * (want ? 420 : 60) - p.push * (want ? 21 : 15)) * dt
        p.open = Math.max(0, p.open + p.push * dt)
      } else if (!shared) p.cover += ((up ? 1 : 0) - p.cover) * Math.min(1, dt * 7)
      const run = !p.has && !shared && up

      let wx = 0, wz = 0
      if (p.still > 0 && !run) {
        p.still -= dt * bustle
        if (p.still <= 0) p.goal = edge()
      } else {
        const [gx, gz] = lead ? [lead.x + Math.cos(lead.turn) * (shared && lead.open > 0.3 ? 0.42 : 0.62), lead.z - Math.sin(lead.turn) * (shared && lead.open > 0.3 ? 0.42 : 0.62)] : run ? [arch(p.x), BEHIND] : through(p)
        const dx = gx - p.x, dz = gz - p.z, far = Math.hypot(dx, dz) || 1, pace = lead ? Math.min(far * 3, 2.4) : p.pace * (run ? 2.3 : 1 + 0.3 * p.raise)
        wx = (dx / far) * pace
        wz = (dz / far) * pace
        if (run && far < 0.5) wx = wz = 0
        if (!lead && !run && far < 0.45 && gx === p.goal[0] && gz === p.goal[1]) leave(p)
      }
      const hurry = Math.hypot(wx, wz) || 1, hx = wx / hurry, hz = wz / hurry
      // Elbow room, more of it under an umbrella.
      const cx = Math.floor((p.x + 40) / 1.5), cz = Math.floor((p.z + 30) / 1.5)
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const j of cells.get((cx + a) * 64 + cz + b) ?? []) {
        if (j === i) continue
        const q = people[j], dx = p.x - q.x, dz = p.z - q.z, d = Math.hypot(dx, dz) || 0.01, pair = q.with === p || lead === q || (p.still > 0 && q.still > 0), room = pair ? 0.42 + 0.8 * Math.min(p.open, q.open, 1) : 0.70 + 0.75 * Math.min(1, (p.open + q.open) * 0.6) * (1 - 0.5 * Math.min(1, Math.max(p.jam, q.jam)))
        if (d < room) {
          const k = ((room - d) / room) * (p.still > 0 ? 0.5 + 1.8 * Math.min(p.open, q.open, 1) : 3.2)
          wx += (dx / d) * k
          wz += (dz / d) * k
          // Nobody walks through anybody.
          if (d < 0.46 && d > 0.02 && p.still <= 0) {
            const out = Math.min(0.46 - d, dt * 1.4)
            p.x += (dx / d) * out
            p.z += (dz / d) * out
          }
          // Chest to chest: both give way to their right.
          if (!pair && hx * dx + hz * dz < 0) {
            wx -= hz * k * 0.9
            wz += hx * k * 0.9
          }
        } else if (!pair && p.still <= 0 && d < 1.5) {
          // Sees somebody coming, and steps to the right.
          const ahead = -(dx * p.vx + dz * p.vz) / d
          if (ahead > 0.3) {
            const k = (1.5 - d) * (0.8 + 1.2 * Math.min(1, p.jam))
            wx += (-p.vz / (Math.hypot(p.vx, p.vz) || 1)) * k
            wz += (p.vx / (Math.hypot(p.vx, p.vz) || 1)) * k
          }
        }
      }
      for (const [ox, oz, r] of ROUND) {
        const dx = p.x - ox, dz = p.z - oz, d = Math.hypot(dx, dz) || 0.01, near = r + 1.3
        if (d > near) continue
        const k = (near - d) / 1.3, side = Math.sign(p.vx * dz - p.vz * dx) || 1
        // Round it, and never through it.
        wx += (dx / d) * k * 1.6 - (dz / d) * -side * k * 1.4
        wz += (dz / d) * k * 1.6 + (dx / d) * -side * k * 1.4
        if (d < r + 0.2) {
          p.x = ox + (dx / d) * (r + 0.2)
          p.z = oz + (dz / d) * (r + 0.2)
        }
      }
      // The pillars between the arches.
      if (p.z < BACK + 0.35 && p.z > BACK - 1.1 && p.still <= 0) {
        const off = p.x - arch(p.x)
        if (Math.abs(off) > 0.95 && p.z > BACK - 1) {
          wx -= Math.sign(off) * 2.4
          p.x -= Math.sign(off) * Math.min(Math.abs(off) - 0.95, dt * 2)
        }
      }
      const give = Math.min(1, dt * 5)
      p.vx += (wx - p.vx) * give
      p.vz += (wz - p.vz) * give
      const speed = Math.hypot(p.vx, p.vz)
      p.jam = p.still <= 0 && !run && speed < 0.3 ? Math.min(1.5, p.jam + dt) : Math.max(0, p.jam - dt * 0.7)
      const go = p.still > 0 && !run ? 1 : bustle
      p.x += p.vx * dt * go
      p.z += p.vz * dt * go
      if (speed > 0.25 && !(p.still > 0 && !run)) {
        // Bodies face where they are going on the whole, not every sidestep.
        p.fx += (p.vx - p.fx) * Math.min(1, dt * 3)
        p.fz += (p.vz - p.fz) * Math.min(1, dt * 3)
        p.turn += mod(Math.atan2(p.fx, p.fz) - p.turn) * Math.min(1, dt * 5 * Math.min(1, speed))
      }
      p.stride += (Math.min(1.5, speed / 1.35) * (p.still > 0 && !run ? 0 : 1) - p.stride) * Math.min(1, dt * 6)
      p.step += (speed * 2.35 + (speed > 0.2 ? 1.6 : 0)) * dt * go
      moves.set([p.x, p.z, p.turn, p.step, p.stride, p.has ? p.raise : 0, p.open, p.cover], i * MOVES)
    })

    birds.forEach((b, i) => {
      const scare = hit(showers, b.x, b.z, 0.6) > 0.2 || (cells.get(key(b.x, b.z)) ?? []).some((j) => Math.hypot(people[j].x - b.x, people[j].z - b.z) < 0.55)
      if (b.t >= 1 && scare) {
        // Up, round, and down where it is dry.
        for (let n = 0; n < 12; n++) {
          b.to = [rnd(-13, 13), rnd(-8, 6)]
          if (hit(showers, ...b.to, 3) < 0.05 && ROUND.every(([x, z, r]) => Math.hypot(b.to[0] - x, b.to[1] - z) > r + 0.4)) break
        }
        b.from = [b.x, b.z]
        b.t = 0
        b.long = 1.3 + Math.hypot(b.to[0] - b.x, b.to[1] - b.z) / rnd(6, 8)
      }
      if (b.t < 1) {
        b.t = Math.min(1, b.t + dt / b.long)
        const e = b.t * b.t * (3 - 2 * b.t), px = b.x, pz = b.z, bow = Math.sin(b.t * Math.PI), s = i % 2 ? 1 : -1, dx = b.to[0] - b.from[0], dz = b.to[1] - b.from[1]
        b.x = b.from[0] + dx * e - dz * 0.28 * bow * s
        b.z = b.from[1] + dz * e + dx * 0.28 * bow * s
        b.y = (2.6 + (i % 7) * 0.35) * Math.sin(Math.min(1, b.t * 4.5) * 1.5708) * Math.min(1, (1 - b.t) * 5)
        if (Math.hypot(b.x - px, b.z - pz) > 1e-4) b.turn += mod(Math.atan2(b.x - px, b.z - pz) - b.turn) * Math.min(1, dt * 12)
        b.beat += dt * (b.t > 0.75 ? 34 : 44)
        b.fly = Math.min(1, b.fly + dt * 9)
      } else {
        b.y = 0
        b.fly = Math.max(0, b.fly - dt * 6)
        b.peck += dt * 5
        b.next -= dt
        if (b.next < 0) {
          b.next = rnd(0.5, 2.6)
          b.turn += rnd(-1.2, 1.2)
        }
        if (b.next > 1.4) {
          b.x += Math.sin(b.turn) * dt * 0.25
          b.z += Math.cos(b.turn) * dt * 0.25
        }
      }
      wings.set([b.x, b.y, b.z, b.turn, b.beat, b.fly, b.next < 1.4 ? Math.max(0, Math.sin(b.peck)) : 0, i / BIRDS], i * 8)
    })
  }
  /** In by one arch and out by the next, so nobody meets in the middle of one. */
  const gate = (x: number, odd: number) => (Math.round((x / 3.6 - odd) / 2) * 2 + odd) * 3.6
  const through = (p: Person): readonly [number, number] => {
    const [gx, gz] = p.goal
    if (gz < BACK && p.z > BACK - 0.95) {
      const g = gate(gx, 0), off = p.x - g
      return [g + Math.max(-0.5, Math.min(0.5, off)), Math.abs(off) > 0.9 ? BACK + 1.1 : BACK - 1.6]
    }
    if (gz > BACK && p.z < BACK + 0.4) return [gate(p.x, 1) + (gx > p.x ? 0.3 : -0.3), p.z < BACK - 1 && Math.abs(p.x - gate(p.x, 1)) > 0.9 ? BACK - 1.55 : BACK + 1]
    return p.goal
  }
  /** Reached the edge: gone, and somebody else comes in. */
  const leave = (p: Person) => {
    let from = edge()
    while (p.pair && from[1] < BACK) from = edge()
    p.x = from[0]
    p.z = from[1]
    do p.goal = edge()
    while (Math.hypot(p.goal[0] - p.x, p.goal[1] - p.z) < 12 || (p.goal[1] < BACK && (p.pair || p.z < BACK)))
    p.turn = Math.atan2(p.goal[0] - p.x, p.goal[1] - p.z)
    p.vx = Math.sin(p.turn)
    p.vz = Math.cos(p.turn)
    p.fx = p.vx
    p.fz = p.vz
    p.raise = p.open = p.push = p.cover = p.wet = 0
    for (const q of people) if (q.with === p) {
      q.x = p.x + 0.5
      q.z = p.z
      q.raise = q.open = q.push = q.cover = q.wet = 0
    }
  }
  return { people, birds, moves, wings, step }
}
export type Crowd = ReturnType<typeof createCrowd>

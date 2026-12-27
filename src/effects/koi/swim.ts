import { JOINTS } from "./light"

/**
 * How the koi behave. Each is a head that steers (wandering, keeping to the
 * pond, giving the others room, drawn to food or a quiet hand, startled by a
 * quick one) and a spine that is drawn along behind it.
 */
type V2 = [number, number]

export interface Koi {
  p: V2
  y: number
  yWant: number
  heading: number
  turning: number
  speed: number
  len: number
  /** x, y, z of every joint, nose first. */
  spine: Float64Array
  /** The same with the swimming wave on it, and how far it rolls: what is drawn. */
  drawn: Float32Array
  wander: number
  stroke: number
  scull: number
  /** 0 folded against the body, 1 held wide. */
  spread: number
  scared: number
  /** How far it means to go over (or under) someone in its way. */
  pass: number
  gulp: number
  /** How far its mouth is open. */
  gape: number
  coat: number
}

export interface Pellet {
  p: V2
  born: number
}
/** A dent in the water: x, z, how hard, how wide. */
type Dent = [number, number, number, number]

/** What the pond looks like from above: how wide it is in view at any z. */
export interface Shore {
  near: number
  far: number
  half(z: number): number
  readonly tall: boolean
}

const MOST_PELLETS = 14
const GAP = 0.1
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const wrap = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI))
const near = (rate: number, dt: number) => 1 - Math.exp(-dt * rate)

/** Where each starts: across and down the view (-1 to 1), heading in degrees, length, depth, coat. */
const WIDE: readonly (readonly [number, number, number, number, number, number])[] = [
  [0.1, -0.02, 205, 0.7, -0.24, 0],
  [0.52, 0.3, 150, 0.66, -0.3, 2],
  [-0.24, -0.62, 345, 0.62, -0.3, 3],
  [0.42, -0.5, 215, 0.64, -0.24, 1],
  [-0.46, 0.02, 40, 0.66, -0.36, 7],
  [0.12, 0.62, 175, 0.6, -0.27, 6],
  [0.82, 0.62, 215, 0.56, -0.34, 4],
  [-0.62, -0.62, 15, 0.52, -0.42, 5],
]
const TALL: typeof WIDE = [
  [0.1, 0.02, 250, 0.62, -0.24, 0],
  [-0.5, -0.42, 80, 0.58, -0.28, 3],
  [0.45, 0.34, 100, 0.56, -0.22, 2],
  [0.4, -0.5, 215, 0.56, -0.3, 1],
  [-0.4, 0.4, 60, 0.54, -0.34, 7],
  [-0.2, -0.72, 20, 0.5, -0.4, 4],
]

export function createSchool(random: () => number) {
  const koi: Koi[] = []
  let food: Pellet[] = []
  let dents: Dent[] = []
  let nextGulp = 2.4
  let nextFeed = 7.5
  let lastHand = -100
  let echo: { x: number; z: number; t: number } | null = null
  let was: V2 | null = null
  let handSpeed = 0

  const dent = (x: number, z: number, hard: number, wide: number) => {
    if (dents.length < 12) dents.push([x, z, hard, wide])
  }

  const at = (shore: Shore, u: number, v: number): V2 => {
    const z = shore.far + (shore.near - shore.far) * (v * 0.5 + 0.5)
    return [u * shore.half(z), z]
  }

  const settle = (shore: Shore) => {
    koi.length = 0
    food = []
    for (const [u, v, deg, len, y, coat] of shore.tall ? TALL : WIDE) {
      const p = at(shore, u, v)
      const heading = (deg * Math.PI) / 180
      const bend = (random() - 0.5) * 0.14
      const spine = new Float64Array(JOINTS * 3)
      let [x, z] = p
      for (let k = 0; k < JOINTS; k++) {
        spine.set([x, y, z], k * 3)
        const a = heading + bend * k
        x -= Math.cos(a) * GAP * len
        z -= Math.sin(a) * GAP * len
      }
      koi.push({
        p, y, yWant: y, heading, turning: 0, speed: 0.1, len, spine, coat,
        drawn: new Float32Array(JOINTS * 4),
        wander: random() * 100, stroke: random() * 6, scull: random() * 6, spread: 0.7, scared: 0, pass: 0, gulp: -10, gape: 0,
      })
    }
  }

  const feed = (x: number, z: number, n: number, t: number) => {
    for (let i = 0; i < n; i++) {
      if (food.length >= MOST_PELLETS) food.shift()
      const a = random() * 6.283
      const r = 0.02 + 0.19 * Math.sqrt(random())
      food.push({ p: [x + Math.cos(a) * r, z + Math.sin(a) * r], born: t + 0.05 + random() * 0.35 })
    }
  }

  /** The nearest pellet this one has a chance at. */
  const smell = (f: Koi, t: number) => {
    let best: Pellet | null = null
    let far = 1.7
    for (const c of food) {
      if (c.born > t) continue
      const d = Math.hypot(c.p[0] - f.p[0], c.p[1] - f.p[1])
      const ahead = Math.abs(wrap(Math.atan2(c.p[1] - f.p[1], c.p[0] - f.p[0]) - f.heading))
      const worth = d + ahead * 0.09
      if (worth < far && !koi.some((o) => o !== f && Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < d * 0.7)) {
        far = worth
        best = c
      }
    }
    return best
  }

  const steer = (f: Koi, rank: number, t: number, dt: number, shore: Shore, hand: V2 | null) => {
    let want = f.heading + Math.sin(t * 0.21 + f.wander) * 0.55 + Math.sin(t * 0.47 + f.wander * 2.3) * 0.35
    // Glide, a few strokes, glide.
    let pace = 0.075 + 0.075 * Math.max(0, Math.sin(t * 0.33 + f.wander * 1.7))
    let agile = 0.75
    let hold = false
    const meal = smell(f, t)
    const quiet = hand && handSpeed < 1.4 ? Math.hypot(hand[0] - f.p[0], hand[1] - f.p[1]) : 9
    if (meal) {
      const d = Math.hypot(meal.p[0] - f.p[0], meal.p[1] - f.p[1])
      want = Math.atan2(meal.p[1] - f.p[1], meal.p[0] - f.p[0])
      const off = Math.abs(wrap(want - f.heading))
      pace = (0.13 + 0.5 * Math.min(1, d / 0.6)) * (off > 1.2 ? 0.45 : 1)
      agile = 2.7
      f.yWant = d < 0.35 ? -0.035 : -0.12
      if (d < 0.035) {
        food = food.filter((c) => c !== meal)
        dent(f.p[0], f.p[1], 1.7, 0.022)
        f.gulp = t
      }
    } else if (hand && quiet < 1.5 && rank < 4) {
      // A quiet hand: the nearest come to see if it holds food, and wait round it.
      want = Math.atan2(hand[1] - f.p[1], hand[0] - f.p[0])
      hold = quiet < 0.2
      // Nose in, each with a side of the hand to itself.
      if (quiet < 0.5) {
        const own = Math.atan2(f.p[1] - hand[1], f.p[0] - hand[0])
        let round = 0
        for (const o of koi) {
          if (o === f || Math.hypot(o.p[0] - hand[0], o.p[1] - hand[1]) > 0.6) continue
          const apart = wrap(own - Math.atan2(o.p[1] - hand[1], o.p[0] - hand[0]))
          if (Math.abs(apart) < 1.5) round += (Math.sign(apart) || 1) * (1.5 - Math.abs(apart))
        }
        const slide = clamp(round * 0.16, -0.16, 0.16) * dt
        const back = quiet < 0.13 ? (0.13 - quiet) * 1.5 * dt : 0
        f.p = [f.p[0] - Math.sin(own) * slide + Math.cos(own) * back, f.p[1] + Math.cos(own) * slide + Math.sin(own) * back]
      }
      pace = hold ? 0.012 : 0.09 + 0.2 * Math.min(1, quiet / 0.8)
      agile = 1.7
      f.yWant = -0.075
    }
    if (hand && handSpeed > 2.6 && Math.hypot(hand[0] - f.p[0], hand[1] - f.p[1]) < 0.5) f.scared = 0.8
    if (f.scared > 0) {
      if (hand) want = Math.atan2(f.p[1] - hand[1], f.p[0] - hand[0])
      pace = 0.95
      agile = 4.2
      f.yWant = -0.42
      f.scared -= dt
      hold = false
    }
    // Room for the others: round them if there is time, over or under if not.
    f.pass = 0
    const [ax, az] = [Math.cos(f.heading), Math.sin(f.heading)]
    for (const o of koi) {
      if (o === f) continue
      let d = 9
      let side = 0
      let gap = 9
      for (let k = 0; k < 10; k++) {
        const [ox, oz] = [o.spine[k * 3] - f.p[0], o.spine[k * 3 + 2] - f.p[1]]
        gap = Math.min(gap, Math.hypot(ox, oz))
        const e = Math.hypot(ox - ax * 0.24, oz - az * 0.24)
        if (e < d) {
          d = e
          side = ax * oz - az * ox
        }
      }
      const above = f.y - o.y || (koi.indexOf(f) > koi.indexOf(o) ? 1e-3 : -1e-3)
      if (gap < 0.5 && Math.abs(above) < 0.24) f.pass += Math.sign(above) * (0.24 - Math.abs(above)) * 1.2 * (1 - gap / 0.5)
      const room = meal || hold ? 0.24 : 0.46
      if (d < room) {
        want -= (Math.sign(side) || 1) * (meal ? 0.7 : 1.5) * (1 - d / room)
        if (!meal) pace *= 1 - 0.35 * (1 - d / room)
      }
    }
    // Keep to the pond, and out of the lower left where the name stands.
    const half = shore.half(f.p[1])
    const m = 0.34
    const out = Math.max(0, Math.abs(f.p[0]) - (half - m), f.p[1] - (shore.near - m), shore.far + m * 0.6 - f.p[1]) / m
    const deep = shore.near - shore.far
    const corner = shore.tall ? 0 : Math.max(0, 1 - Math.hypot((f.p[0] + half) / (half * 0.85), (shore.near - f.p[1]) / (deep * 0.4)))
    const home = clamp(out * 1.3 + corner * 2.2, 0, 1)
    if (home > 0 && !meal) {
      const back = Math.atan2((shore.near * 0.45 + shore.far * 0.55) - f.p[1], half * 0.12 - f.p[0])
      want += wrap(back - want) * home
      agile += home * 0.6
    }

    const turn = clamp(wrap(want - f.heading) * 2.2, -agile, agile)
    f.turning += (turn - f.turning) * near(f.scared > 0 ? 14 : 5, dt)
    f.heading += f.turning * dt
    f.speed += (pace - f.speed) * near(f.scared > 0 ? 9 : 1.9, dt)
    if (!meal && !hold && f.scared <= 0 && t > f.gulp + 1.5 && quiet > 1.5) f.yWant += (-0.31 - 0.12 * Math.sin(t * 0.07 + f.wander) - f.yWant) * near(0.3, dt)
    // It opens just before it gets there and shuts on the food.
    const bite = meal ? clamp(1.5 - Math.hypot(meal.p[0] - f.p[0], meal.p[1] - f.p[1]) / 0.12, 0, 1) : 0
    f.gape += (Math.max(bite, t - f.gulp > 0 && t - f.gulp < 0.25 ? 1 : 0) - f.gape) * near(16, dt)
    f.spread += ((hold ? 1 : clamp(1.15 - f.speed * 2.6, 0.08, 0.95)) - f.spread) * near(3.5, dt)
    f.stroke += dt * (2.0 + f.speed * 19)
    f.scull += dt * (hold ? 5 : 1.4 + f.speed * 2)
  }

  /** Bodies do not pass through each other: pushed apart along the water and up or down. */
  const shove = (dt: number) => {
    for (let i = 0; i < koi.length; i++)
      for (let j = i + 1; j < koi.length; j++) {
        const [a, b] = [koi[i], koi[j]]
        if (Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]) > a.len + b.len) continue
        let deepest = 0
        let way: V2 = [0, 0]
        for (let k = 0; k < 9; k++)
          for (let l = 0; l < 9; l++) {
            const dx = a.spine[k * 3] - b.spine[l * 3]
            const dy = a.spine[k * 3 + 1] - b.spine[l * 3 + 1]
            const dz = a.spine[k * 3 + 2] - b.spine[l * 3 + 2]
            const over = (a.len + b.len) * 0.105 - Math.hypot(dx, dy * 0.85, dz)
            if (over > deepest) {
              deepest = over
              const d = Math.hypot(dx, dz) || 1
              way = [dx / d, dz / d]
            }
          }
        // Seen from above two of them must not merge into one, however deep the lower one is.
        let stacked = 0
        const [ex, ez] = [Math.sin(a.heading), -Math.cos(a.heading)]
        let lean = 0
        for (let k = 1; k < 9; k++) {
          let d = 9
          let to = 0
          for (let l = 0; l < 10; l++) {
            const [dx, dz] = [a.spine[k * 3] - b.spine[l * 3], a.spine[k * 3 + 2] - b.spine[l * 3 + 2]]
            const e = Math.hypot(dx, dz)
            if (e < d) {
              d = e
              to = dx * ex + dz * ez
            }
          }
          if (d < (a.len + b.len) * 0.085) stacked++
          lean += to
        }
        if (stacked > 1) {
          const way = Math.sign(lean) || 1
          const s = 0.045 * (stacked - 1) * dt * way
          a.turning += Math.min(stacked - 1, 4) * 0.9 * dt * way
          b.turning += Math.min(stacked - 1, 4) * 0.9 * dt * -way * (Math.cos(a.heading - b.heading) < 0 ? -1 : 1)
          a.p = [a.p[0] + ex * s, a.p[1] + ez * s]
          b.p = [b.p[0] - ex * s, b.p[1] - ez * s]
        }
        if (deepest <= 0) continue
        const s = Math.min(deepest * 4, 0.24) * dt
        a.p = [a.p[0] + way[0] * s, a.p[1] + way[1] * s]
        b.p = [b.p[0] - way[0] * s, b.p[1] - way[1] * s]
        const [high, low] = a.y > b.y ? [a, b] : [b, a]
        low.y = Math.max(low.y - Math.min(deepest * 5, 0.3) * dt, -0.52)
        high.y = Math.min(high.y + Math.min(deepest * 3, 0.2) * dt, -0.03)
        low.yWant = Math.min(low.yWant, high.y - 0.14)
      }
  }

  const trail = (f: Koi, dt: number) => {
    f.y += clamp((clamp(f.yWant + f.pass, -0.5, -0.03) - f.y) * 2.4, -0.4, 0.28) * dt
    f.p = [f.p[0] + Math.cos(f.heading) * f.speed * dt, f.p[1] + Math.sin(f.heading) * f.speed * dt]
    const gap = GAP * f.len
    const s = f.spine
    s.set([f.p[0], f.y, f.p[1]], 0)
    let last = f.heading + Math.PI
    for (let k = 1; k < JOINTS; k++) {
      const o = k * 3
      let dir = Math.atan2(s[o + 2] - s[o - 1], s[o] - s[o - 3])
      // The head and shoulders hardly bend, the tail does.
      const most = k < 4 ? 0.07 : 0.15
      const bend = wrap(dir - last)
      if (Math.abs(bend) > most) dir = last + Math.sign(bend) * most
      s[o] = s[o - 3] + Math.cos(dir) * gap
      s[o + 2] = s[o - 1] + Math.sin(dir) * gap
      s[o + 1] += (s[o - 2] - s[o + 1]) * near(2.5 + f.speed / gap, dt)
      s[o + 1] = clamp(s[o + 1], s[o - 2] - gap * 0.22, s[o - 2] + gap * 0.22)
      last = dir
    }
    const amp = f.len * clamp(0.012 + f.speed * 0.16, 0.014, 0.082)
    for (let k = 0; k < JOINTS; k++) {
      const [a, b] = [Math.max(0, k - 1) * 3, Math.min(JOINTS - 1, k + 1) * 3]
      const [tx, tz] = [s[b] - s[a], s[b + 2] - s[a + 2]]
      const l = Math.hypot(tx, tz) || 1
      const u = k / (JOINTS - 1)
      const w = amp * (0.10 + 1.25 * u * u) * Math.sin(f.stroke - u * 5.0)
      f.drawn.set([s[k * 3] - (tz / l) * w, s[k * 3 + 1], s[k * 3 + 2] + (tx / l) * w, clamp(f.turning * 0.16, -0.4, 0.4) * (1 - u * 0.4)], k * 4)
    }
  }

  return {
    koi,
    get food() {
      return food
    },
    settle,
    step(t: number, dt: number, shore: Shore, hand: V2 | null, pressed: boolean): readonly Dent[] {
      dents = []
      if (hand && was) {
        const step = Math.hypot(hand[0] - was[0], hand[1] - was[1])
        const v = step < 0.8 ? step / dt : 0
        handSpeed += (v - handSpeed) * near(12, dt)
        if (step > 0.0008 && step < 0.8) dent(hand[0], hand[1], Math.min(0.55, v * 0.22), 0.026)
      } else handSpeed = 0
      was = hand
      if (hand) lastHand = t
      if (pressed && hand) {
        dent(hand[0], hand[1], 1.5, 0.028)
        echo = { x: hand[0], z: hand[1], t: t + 0.16 }
        feed(hand[0], hand[1], 5, t)
      }
      // The water closes over the place and springs back: a second ring inside the first.
      if (echo && t > echo.t) {
        dent(echo.x, echo.z, 0.9, 0.024)
        echo = null
      }
      for (const c of food) if (c.born <= t && c.born > t - dt) dent(c.p[0], c.p[1], 1.3, 0.016)
      if (t > nextFeed) {
        if (t - lastHand > 5) {
          const [x, z] = at(shore, shore.tall ? random() * 0.8 - 0.4 : random() * 0.7 - 0.05, random() * 0.7 - 0.4)
          feed(x, z, 6, t)
        }
        nextFeed = t + 15 + 8 * random()
      }
      // Now and then one comes up for air.
      if (t > nextGulp) {
        const f = koi[Math.floor(random() * koi.length)]
        f.yWant = -0.03
        f.gulp = t + 1.4
        nextGulp = t + 4 + 5 * random()
      }
      for (const f of koi) if (f.y > -0.05 && Math.abs(t - f.gulp) < dt) dent(f.p[0], f.p[1], 0.55, 0.018)

      const by = hand ? [...koi].sort((a, b) => Math.hypot(a.p[0] - hand[0], a.p[1] - hand[1]) - Math.hypot(b.p[0] - hand[0], b.p[1] - hand[1])) : koi
      by.forEach((f, i) => steer(f, i, t, dt, shore, hand))
      shove(dt)
      for (const f of koi) {
        trail(f, dt)
        // A back near the surface pushes it up, a tail beats it.
        const lift = clamp((f.y + 0.13) / 0.1, 0, 1)
        if (lift > 0 && f.speed > 0.16) dent(f.drawn[36], f.drawn[38], 0.10 * lift * f.speed * 3, 0.03)
      }
      for (const c of food) c.p = [c.p[0] + Math.sin(t * 0.7 + c.born * 9) * 0.004 * dt, c.p[1] + Math.cos(t * 0.5 + c.born * 7) * 0.004 * dt]
      food = food.filter((c) => t - c.born < 40)
      return dents
    },
  }
}

import { away, gap, FRONT, LOW, TOP, WIN, type Vec } from "./court"

/**
 * How the plant finds its way. A shoot is a point that crawls over the walls;
 * every few centimetres it leaves a piece of stem, a leaf, now and then a bud.
 * Each is written down once, with the moment it was born, and the graphics card
 * does all the opening and unrolling from there.
 */
export const SHOOTS = 190
export const SEGS = 64, LEAVES = 72, BLOOMS = 14
const STEP = 0.038
export type Kind = "stem" | "leaf" | "bloom"
export const PER: Record<Kind, number> = { stem: SEGS, leaf: LEAVES, bloom: BLOOMS }
/** Numbers a piece takes: see the attributes in plant.ts. */
export const WIDE: Record<Kind, number> = { stem: 16, leaf: 14, bloom: 14 }

interface Shoot {
  slot: number
  at: Vec
  way: Vec
  out: Vec
  to: Vec
  /** Metres grown and metres it may grow. */
  done: number
  most: number
  sinceNode: number
  lastAt: Vec
  lastWay: Vec
  lastWhen: number
  n: Record<Kind, number>
  nodes: Vec[]
  outs: Vec[]
  /** Where its next side shoot leaves it, in metres grown. */
  fork: number
  lift: number
  wander: number
  seed: number
  side: number
  /** Hangs in the air instead of clinging. */
  free: boolean
  blooms: number
  mine: boolean
  /** Not before this may it be taken back. */
  born: number
  alive: boolean
  /** What it grew out of: that one may not fall before it. */
  from: Shoot | null
  stout: number
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const len = (a: Vec) => Math.hypot(a[0], a[1], a[2])
const unit = (a: Vec): Vec => {
  const l = len(a) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

export function createGrowth(random: () => number) {
  const data = {
    stem: new Float32Array(SHOOTS * SEGS * WIDE.stem),
    leaf: new Float32Array(SHOOTS * LEAVES * WIDE.leaf),
    bloom: new Float32Array(SHOOTS * BLOOMS * WIDE.bloom),
  }
  /** Places that were written or wiped since anyone asked. */
  const touched: Record<Kind, Set<number>> = { stem: new Set(), leaf: new Set(), bloom: new Set() }
  /** Places are handed out one after the other, and those of a shoot that fell are used again. */
  const spare: Record<Kind, number[]> = { stem: [], leaf: [], bloom: [] }, used: Record<Kind, number> = { stem: 0, leaf: 0, bloom: 0 }
  const owned = Array.from({ length: SHOOTS }, (): Record<Kind, number[]> => ({ stem: [], leaf: [], bloom: [] }))
  /** When a shoot was cut, by slot; 0 while it lives. */
  const cut = new Float32Array(SHOOTS)
  const shoots: (Shoot | null)[] = Array.from({ length: SHOOTS }, () => null)
  let now = 0
  const rnd = (a: number, b: number) => a + random() * (b - a)

  /** Flowers come in drifts, and some of the wall stays bare. */
  const drift = (p: Vec) => 0.5 + 0.5 * Math.sin(p[0] * 3.1 + 1.3 * Math.sin(p[1] * 2.3)) * Math.sin(p[1] * 3.7 + p[0] * 1.1 + 0.6)

  const write = (s: Shoot, kind: Kind, values: number[]) => {
    if (s.n[kind] >= PER[kind]) return
    s.n[kind]++
    const i = spare[kind].pop() ?? used[kind]++
    owned[s.slot][kind].push(i)
    data[kind].set(values, i * WIDE[kind])
    touched[kind].add(i)
  }
  const open = (at: Vec, to: Vec, most: number, more: Partial<Shoot> = {}) => {
    let slot = shoots.findIndex((s, i) => !s && (cut[i] === 0 || now - cut[i] > 5))
    if (slot < 0) return null
    for (const kind of ["stem", "leaf", "bloom"] as const) {
      for (const i of owned[slot][kind]) {
        data[kind].fill(0, i * WIDE[kind], (i + 1) * WIDE[kind])
        touched[kind].add(i)
        spare[kind].push(i)
      }
      owned[slot][kind] = []
    }
    cut[slot] = 0
    const out = away(...at), way = unit(sub(to, at))
    const s: Shoot = { slot, at: [...at], way, out, to: [...to], done: 0, most, sinceNode: 0, lastAt: [...at], lastWay: way, lastWhen: now, n: { stem: 0, leaf: 0, bloom: 0 }, nodes: [[...at]], outs: [out], lift: rnd(0.004, 0.03), wander: rnd(0, 99), seed: random(), side: random() < 0.5 ? -1 : 1, free: false, blooms: 0.10, mine: false, born: now, alive: true, stout: 1, fork: 99, from: null, ...more }
    shoots[slot] = s
    return s
  }
  const flowers: Vec[] = []
  const node = (s: Shoot, when: number) => {
    const age = s.done
    // Nothing behind the corner, where one would only see it edge on, and nothing that lies down on the bench.
    if ((s.at[0] > 1.05 && s.at[1] > LOW + 0.02 && s.at[2] < 0.02) || (s.mine && s.at[1] < 0.50 && s.at[2] > 0.04 && s.at[0] < 1.05)) {
      s.alive = false
      return
    }
    const took = Math.max(0.02, Math.min(0.5, when - s.lastWhen)), r = ((s.mine ? 0.0056 : 0.0044) - 0.0019 * Math.min(1, age / 1.6)) * s.stout * (s.mine || s.stout < 1.2 ? 1 : 1 + 1.6 * Math.exp(-age * 5))
    write(s, "stem", [...s.lastAt, when - took, ...s.at, took, ...s.lastWay, r, ...s.way, s.slot + 1])
    s.side = -s.side
    const side = unit(cross(s.out, s.way)), seed = random(), young = Math.min(1, Math.max(0.2, (s.most - s.done) / 0.42))
    const size = (0.046 + 0.088 * random() ** 1.5) * (s.free ? 0.8 : 1) * (0.30 + 0.70 * young)
    const from: Vec = [(s.at[0] + s.lastAt[0]) / 2, (s.at[1] + s.lastAt[1]) / 2, (s.at[2] + s.lastAt[2]) / 2]
    const leaf = (k: number, big: number, late: number) => write(s, "leaf", [...from, when + late, ...s.out, big, side[0] * k, side[1] * k, side[2] * k, random(), s.slot + 1, s.lift])
    // Behind the can and the pots there is no room for much.
    const tight = s.at[2] < 0.3 && s.at[1] < 0.88 && s.at[1] > 0.4 && ((s.at[0] > -0.38 && s.at[0] < 0.31) || (s.at[0] > 0.5 && s.at[0] < 0.98))
    // The very end is bare and feels about.
    const bare = (!s.mine && s.at[2] > 0.5 && s.at[1] < 0.44 && random() < 0.6) || s.most - s.done < (s.free ? 0.0 : 0.075) || (s.mine && random() < 0.10 + 0.75 * Math.max(0, Math.sin(s.done * 13 + s.seed * 60)) ** 2)
    if (!bare && !(tight && random() < 0.5)) leaf(s.side, size * (tight ? 0.5 : 1), 0)
    if (!bare && !tight && random() < 0.34) leaf(-s.side, size * rnd(0.6, 0.95), rnd(0.1, 0.5))
    // And over the next seconds it fills out.
    if (s.mine && !bare && !tight && random() < 0.30) leaf(random() < 0.5 ? 1 : -1, size * rnd(0.7, 1.1), rnd(1.5, 6))
    // A flower that opens in front of the window has nothing behind it to belong to.
    const airy = !s.free && from[0] > WIN.x0 - 0.08 && from[0] < WIN.x1 + 0.08 && from[1] > WIN.y0 - 0.17 && from[1] < WIN.y1 + 0.02
    if (!bare && !tight && !airy && (!s.free || s.most - s.done > 0.12) && young > 0.42 && !flowers.some((f) => len(sub(f, from)) < 0.088) && seed < s.blooms * (s.mine ? 1 : 0.25 + 3.4 * drift(s.at) ** 1.6)) {
      const k = random() < 0.5 ? -1 : 1
      flowers.push(from)
      if (flowers.length > 420) flowers.shift()
      write(s, "bloom", [...from, when + (s.mine ? rnd(0.15, 0.7) : rnd(0.6, 2.4)), ...s.out, rnd(0.66, 1.24), side[0] * k, side[1] * k, side[2] * k, random(), s.slot + 1, s.lift])
    }
    s.lastAt = [...s.at]
    s.lastWay = [...s.way]
    s.lastWhen = when
    s.nodes.push([...s.at])
    s.outs.push([...s.out])
  }
  /** One shoot, so many metres on. */
  const crawl = (s: Shoot, metres: number, from: number, until: number) => {
    const h = 0.0095, steps = Math.max(1, Math.round(metres / h))
    for (let i = 0; i < steps && s.alive; i++) {
      const gone = sub(s.to, s.at), far = len(gone), when = from + ((until - from) * (i + 1)) / steps
      s.wander += h
      let want: Vec
      if (s.free) {
        want = unit([Math.sin(s.wander * 7 + s.seed * 40) * 0.35, -1, Math.cos(s.wander * 5 + s.seed * 20) * 0.25 + 0.06])
      } else {
        const t = dot(gone, s.out), flat: Vec = [gone[0] - s.out[0] * t, gone[1] - s.out[1] * t, gone[2] - s.out[2] * t], side = cross(s.out, unit(flat))
        // It never goes quite straight, and near its aim it coils.
        const sway = far < 0.07 || s.most - s.done < 0.09 ? 2.6 : 0.62 * Math.sin(s.wander * 11 + s.seed * 50) + 0.34 * Math.sin(s.wander * 27 + s.seed * 90)
        const f = unit(flat)
        want = unit([f[0] + side[0] * sway, f[1] + side[1] * sway, f[2] + side[2] * sway])
      }
      const k = s.free ? 0.12 : 0.17
      s.way = unit([s.way[0] * (1 - k) + want[0] * k, s.way[1] * (1 - k) + want[1] * k, s.way[2] * (1 - k) + want[2] * k])
      for (let j = 0; j < 3; j++) s.at[j] += s.way[j] * h
      if (!s.free) {
        const g = gap(...s.at) - s.lift, o = away(...s.at)
        for (let j = 0; j < 3; j++) s.at[j] -= o[j] * Math.max(-0.02, Math.min(0.02, g * 0.6))
        s.out = unit([s.out[0] * 0.7 + o[0] * 0.3, s.out[1] * 0.7 + o[1] * 0.3, s.out[2] * 0.7 + o[2] * 0.3])
        const lean = dot(s.way, s.out)
        s.way = unit([s.way[0] - s.out[0] * lean, s.way[1] - s.out[1] * lean, s.way[2] - s.out[2] * lean])
      }
      s.done += h
      s.sinceNode += h
      if (s.sinceNode >= STEP) {
        s.sinceNode -= STEP
        node(s, when)
      }
      if (s.done > s.most || s.n.stem >= SEGS - 1) {
        // The last bit is drawn too, or whatever grows on from here would start in the air.
        if (s.alive && s.sinceNode > 0.002) node(s, when)
        s.alive = false
      }
    }
  }
  /** The nearest stem to a place, to branch from. */
  const near = (p: Vec) => {
    let best = 1e9, at: Vec = [1.6, 0.31, 0.62], from: Shoot | null = null
    for (const s of shoots) if (s && !s.free) for (let i = 0; i < s.nodes.length; i += 2) {
      const d = len(sub(s.nodes[i], p))
      if (d < best) {
        best = d
        at = s.nodes[i]
        from = s
      }
    }
    return { at: [...at] as Vec, far: best, from }
  }
  const release = (n: number) => {
    // The oldest thing drawn by hand or grown in idle hours makes room; what was there at first stays.
    // Places that are still falling count too, or a quick hand would strip the wall.
    const free = shoots.filter((s) => !s).length
    for (let i = 0; i < n - free; i++) {
      const bears = new Set(shoots.map((s) => s?.from))
      let old: Shoot | null = null
      for (const s of shoots) if (s && !s.alive && s.born > 0 && !bears.has(s) && (!old || s.born < old.born)) old = s
      if (!old) return
      cut[old.slot] = now
      shoots[old.slot] = null
    }
  }

  return {
    data,
    cut,
    shoots,
    open,
    near,
    release,
    crawl,
    get now() {
      return now
    },
    tick(dt: number) {
      now += dt
    },
    take() {
      const runs: { kind: Kind; from: number; to: number }[] = []
      for (const kind of ["stem", "leaf", "bloom"] as const) {
        let last: (typeof runs)[number] | null = null
        for (const i of [...touched[kind]].sort((a, b) => a - b)) {
          if (last && i - last.to < 24) last.to = i
          else runs.push((last = { kind, from: i, to: i }))
        }
        touched[kind].clear()
      }
      return runs
    },
    /** What was already there when you came in. */
    settle() {
      now = -14
      const grow = (from: Vec, to: Vec, most: number, more: Partial<Shoot> = {}) => {
        const s = open(from, to, most, more)
        if (!s) return
        const start = rnd(-14, -8)
        crawl(s, most + 0.1, start, start + 2)
        s.alive = false
        s.born = 0
      }
      const bed = (x: number): Vec => [x, 0.31, rnd(0.56, 0.66)]
      // Up the red wall from the bed, thick at the foot and looser higher up.
      for (let i = 0; i < 19; i++) {
        const x = 1.42 + 1.9 * (i / 19) + 0.16 * Math.sin(i * 1.45) + rnd(-0.03, 0.03), lean = rnd(-0.5, 0.16)
        grow(bed(x), [Math.max(1.1, x + lean), LOW + rnd(-0.55, 0.3), FRONT], rnd(1.3, 2.3), { stout: 1.25 })
      }
      // Along the coping and over it.
      for (let i = 0; i < 13; i++) {
        const x = rnd(1.1, 2.9)
        grow([x, LOW - 0.03, FRONT + 0.01], [x + rnd(-1.0, 0.7), LOW + 0.03, FRONT - rnd(0.02, 0.16)], rnd(0.7, 1.4))
      }
      for (let i = 0; i < 6; i++) {
        const x = 1.12 + 0.3 * i + rnd(-0.05, 0.05)
        grow([x, LOW - 0.05, FRONT + 0.01], [x + 0.9, LOW - 0.02, FRONT], rnd(0.4, 0.6), { blooms: 0.05 })
      }
      // Round the corner, up the orange wall, and along the top of the window.
      for (let i = 0; i < 15; i++) {
        const y = rnd(0.9, 2.0)
        grow([1.05, y, FRONT - rnd(0, 0.3)], [rnd(0.3, 1.0), y + rnd(0.5, 1.5), 0], rnd(0.9, 2.0))
      }
      for (let i = 0; i < 10; i++) grow([rnd(0.35, 0.8), rnd(2.3, 2.75), 0.01], [rnd(-1.15, 0.3), rnd(2.46, 2.95), 0], rnd(0.8, 1.9))
      for (let i = 0; i < 2; i++) grow([rnd(0.3, 0.6), rnd(1.5, 2.2), 0.01], [WIN.x1 - rnd(-0.06, 0.05), rnd(1.1, 2.2), 0], rnd(0.5, 0.9))
      // Some let go of the lintel and hang in the window.
      for (let i = 0; i < 7; i++) grow([rnd(-0.55, 0.16), WIN.y1 + rnd(0.06, 0.16), rnd(0.02, 0.05)], [0, 0, 0], rnd(0.3, 0.72), { free: true, blooms: 0.1 })
      for (let i = 0; i < 5; i++) grow([rnd(1.2, 2.9), LOW - 0.01, FRONT + 0.03], [0, 0, 0], rnd(0.2, 0.5), { free: true, blooms: 0.2 })
      now = 0
    },
    TOP,
  }
}
export type Growth = ReturnType<typeof createGrowth>

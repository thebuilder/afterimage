import { breathe } from "@/lib/breathe"

/**
 * A whitewashed harbour town on a hill, in metres. x to the right, y up, the
 * sea in front at y = 0. It never moves, so all of it is one list of triangles.
 */
export type Vec = readonly [number, number, number]

/** Where the water begins, seen from above: two arms round a harbour. */
export const shore = (x: number) => -26 + 0.0036 * (x - 38) ** 2
/** The brightest a lamp or window can be. */
export const GLOW = 10
/** Where the pyrotechnists have moored, and how far out. */
export const RAFTS = [-44, 14, 72] as const
export const OUT = 8
const ROW = 7.6, RISE = 4.5
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
const noise = (x: number, y: number) => {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v)
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b
}
const fbm = (x: number, y: number) => noise(x, y) * 0.55 + noise(x * 2.1 + 7, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 3) * 0.17

/** Metres inland. */
const inland = (x: number, z: number) => Math.min(shore(x) - z, (x + 111) * 1.2 - 0.2 * Math.max(0, -z - 20))
/** How many rows of houses climb the hill there. */
const rows = (x: number) => 2.5 + 16.5 * smooth(-105, 78, x) - 5 * smooth(110, 250, x) + 1.6 * Math.sin(x * 0.055)

export function ground(x: number, z: number) {
  const d = inland(x, z)
  if (d < 0) return -7
  const top = rows(x), k = (d - 9) / ROW
  if (k < 0) return 1.7
  const step = Math.min(k, top), whole = Math.floor(step), part = step - whole
  const over = d - 9 - top * ROW, edge = smooth(-1.4 * ROW, -0.2 * ROW, over)
  let y = 1.7 + RISE * ((whole + smooth(0.78, 1, part)) * (1 - edge) + step * edge)
  y += smooth(-96, -103, x) * (fbm(x * 0.3, z * 0.3) - 0.25) * 4.5
  if (over > 0) {
    // Rock and scrub above the last houses, then down the far side.
    y += 13 * (1 - Math.exp(-over / 16)) * (0.55 + 0.9 * fbm(x * 0.05, z * 0.05)) + (fbm(x * 0.16, z * 0.16) - 0.4) * Math.min(5, over * 0.4)
    y -= Math.max(0, over - 46) * 0.8
  }
  return Math.max(-7, y)
}

export interface Lamp {
  at: Vec
  /** Reach in metres, and brightness. */
  reach: number
  power: number
}

export async function buildTown(random: () => number) {
  // Straight into the shape the graphics card takes: about a quarter of a million triangles.
  let room = 270000 * 3, used = 0
  let pos = new Float32Array(room * 3), nor = new Int8Array(room * 4), col = new Uint8Array(room * 4), glow = new Uint8Array(room * 4)
  const more = () => {
    room = Math.ceil(room * 1.3)
    const grown = <T extends Float32Array | Int8Array | Uint8Array>(to: T, from: T) => (to.set(from), to)
    pos = grown(new Float32Array(room * 3), pos)
    nor = grown(new Int8Array(room * 4), nor)
    col = grown(new Uint8Array(room * 4), col)
    glow = grown(new Uint8Array(room * 4), glow)
  }
  const lamps: Lamp[] = []
  const rnd = (a: number, b: number) => a + random() * (b - a)
  type Ink = readonly [number, number, number]
  const DARK: Ink = [0, 0, 0]
  /** What the shader makes of it: 0 limewash, 128 laid stone, 255 bare ground. */
  let kind = 0
  const tri = (a: Vec, b: Vec, c: Vec, na: Vec, nb: Vec, nc: Vec, ink: Ink, lit: Ink, inks?: readonly Ink[]) => {
    if (used + 3 > room) more()
    for (let i = 0; i < 3; i++) {
      const p = i === 0 ? a : i === 1 ? b : c, n = i === 0 ? na : i === 1 ? nb : nc, k = used++, own = inks ? inks[i] : ink
      for (let j = 0; j < 3; j++) {
        pos[k * 3 + j] = p[j]
        nor[k * 4 + j] = n[j] * 127
        col[k * 4 + j] = own[j] < 1 ? own[j] * 255 : 255
        glow[k * 4 + j] = lit[j] < GLOW ? (lit[j] / GLOW) * 255 : 255
      }
      col[k * 4 + 3] = inks ? 255 : kind
    }
  }
  const face = (a: Vec, b: Vec, c: Vec, d: Vec, ink: Ink, lit: Ink = DARK) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2])
    if (l < 1e-9) return
    const m: Vec = [n[0] / l, n[1] / l, n[2] / l]
    tri(a, b, c, m, m, m, ink, lit)
    tri(a, c, d, m, m, m, ink, lit)
  }

  /** A place to build from: right, up and out of the front. */
  const plot = (x: number, y: number, z: number, turn: number) => {
    const c = Math.cos(turn), s = Math.sin(turn)
    const at = (r: number, u: number, o: number): Vec => [x + r * c + o * s, y + u, z - r * s + o * c]
    const dir = (r: number, u: number, o: number): Vec => [r * c + o * s, u, -r * s + o * c]
    const block = (r0: number, r1: number, u0: number, u1: number, o0: number, o1: number, ink: Ink, top: Ink = ink) => {
      face(at(r0, u0, o1), at(r1, u0, o1), at(r1, u1, o1), at(r0, u1, o1), ink)
      face(at(r1, u0, o1), at(r1, u0, o0), at(r1, u1, o0), at(r1, u1, o1), ink)
      face(at(r0, u0, o0), at(r0, u0, o1), at(r0, u1, o1), at(r0, u1, o0), ink)
      face(at(r1, u0, o0), at(r0, u0, o0), at(r0, u1, o0), at(r1, u1, o0), ink)
      face(at(r0, u1, o1), at(r1, u1, o1), at(r1, u1, o0), at(r0, u1, o0), top)
    }
    /** Something round standing up: rings of radius and height. */
    const turned = (r: number, o: number, rings: readonly (readonly [number, number])[], ink: Ink, n = 14, from = 0, to = Math.PI * 2, lit: Ink = DARK) => {
      for (let j = 0; j < rings.length - 1; j++) {
        const [ra, ua] = rings[j], [rb, ub] = rings[j + 1]
        // Smooth along the profile, except where it breaks sharply.
        const tilt = (p: number) => {
          const [r0, u0] = rings[Math.max(0, p)], [r1, u1] = rings[Math.min(rings.length - 1, p + 1)]
          const dr = r1 - r0, du = u1 - u0, l = Math.hypot(dr, du) || 1
          return [du / l, -dr / l]
        }
        const own = tilt(j), low = tilt(j - 1), high = tilt(j + 1)
        const mix = (m: number[]) => (m[0] * own[0] + m[1] * own[1] > 0.75 ? [(m[0] + own[0]) / 2, (m[1] + own[1]) / 2] : own)
        const nl = mix(low), nh = mix(high)
        for (let i = 0; i < n; i++) {
          const a = from + ((to - from) * i) / n, b = from + ((to - from) * (i + 1)) / n
          const p = (t: number, rad: number, u: number) => at(r + Math.cos(t) * rad, u, o - Math.sin(t) * rad)
          const q = (t: number, m: number[]) => dir(Math.cos(t) * m[0], m[1], -Math.sin(t) * m[0])
          tri(p(a, ra, ua), p(b, ra, ua), p(b, rb, ub), q(a, nl), q(b, nl), q(b, nh), ink, lit)
          tri(p(a, ra, ua), p(b, rb, ub), p(a, rb, ub), q(a, nl), q(b, nh), q(a, nh), ink, lit)
        }
      }
    }
    /** An opening in a wall that looks out of the front: straight, or round at the top. */
    const hole = (r: number, u: number, w: number, h: number, o: number, ink: Ink, lit: Ink, round = false) => {
      if (!round) return face(at(r - w / 2, u, o), at(r + w / 2, u, o), at(r + w / 2, u + h, o), at(r - w / 2, u + h, o), ink, lit)
      const e = u + h - w / 2
      face(at(r - w / 2, u, o), at(r + w / 2, u, o), at(r + w / 2, e, o), at(r - w / 2, e, o), ink, lit)
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * i) / 8, b = (Math.PI * (i + 1)) / 8, m = dir(0, 0, 1)
        tri(at(r, e, o), at(r + (Math.cos(a) * w) / 2, e + (Math.sin(a) * w) / 2, o), at(r + (Math.cos(b) * w) / 2, e + (Math.sin(b) * w) / 2, o), m, m, m, ink, lit.map((x) => x * 0.8) as unknown as Ink)
      }
    }
    return { at, dir, block, turned, hole }
  }
  const dome = (r: number, u: number, high = 1, n = 7) => Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * Math.PI * 0.5) * r + (i === n ? 0.001 : 0), u + Math.sin((i / n) * Math.PI * 0.5) * r * high] as const)

  const WHITE: Ink[] = [[0.80, 0.79, 0.76], [0.84, 0.84, 0.83], [0.76, 0.77, 0.79], [0.82, 0.78, 0.71]]
  const TINTS: Ink[] = [[0.74, 0.56, 0.36], [0.76, 0.52, 0.44], [0.55, 0.65, 0.72], [0.78, 0.68, 0.46]]
  const BLUE: Ink = [0.045, 0.16, 0.42], WOOD: Ink = [0.16, 0.09, 0.05], STONE: Ink = [0.42, 0.39, 0.34], PANE: Ink = [0.03, 0.04, 0.05]
  const GREEN: Ink = [0.17, 0.25, 0.13], CORAL: Ink = [0.58, 0.16, 0.36]
  const warm = (k: number): Ink => [k * 1.0, k * rnd(0.40, 0.62), k * rnd(0.09, 0.28)]

  const lamp = (at: Vec, reach = 9, power = 1) => {
    lamps.push({ at, reach, power })
    const p = plot(...at, 0)
    p.turned(0, 0, [[0.05, -0.22], [0.2, -0.1], [0.24, 0.05], [0.16, 0.2], [0.02, 0.25]], [0.5, 0.4, 0.3], 6, 0, Math.PI * 2, [9 * power, 5.0 * power, 1.7 * power])
  }
  /** Leaves: a lump with an uneven skin. */
  const bush = (x: number, y: number, z: number, r: number, high: number, ink: Ink) => {
    const n = 9, m = 6, seed = random() * 99
    const p = (i: number, j: number): Vec => {
      const a = ((i % n) / n) * Math.PI * 2, b = (j / m) * Math.PI
      const k = r * (0.72 + 0.56 * hash((i % n) + seed, j === 0 || j === m ? 0 : j))
      return [x + Math.cos(a) * Math.sin(b) * k, y + r * high - Math.cos(b) * k * high, z + Math.sin(a) * Math.sin(b) * k]
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
      const shade = 0.7 + 0.6 * random()
      face(p(i, j), p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), ink.map((c) => c * shade) as unknown as Ink)
    }
  }
  const cypress = (x: number, z: number, h: number) => bush(x, ground(x, z) - 0.3, z, h * 0.13, 3.9, [0.12, 0.19, 0.13])

  interface House { x: number; y: number; z: number; turn: number; w: number; deep: number; high: number; row: number }
  function house({ x, y, z, turn, w, deep, high, row }: House) {
    const p = plot(x, y, z, turn), a = w / 2
    // Whole corners of the town have gone out to watch.
    const home = smooth(0.34, 0.62, noise(x * 0.045 + 3, y * 0.09))
    const ink = random() < 0.13 ? TINTS[Math.floor(random() * TINTS.length)] : WHITE[Math.floor(random() * WHITE.length)]
    const trim = random() < 0.62 ? BLUE : random() < 0.5 ? WOOD : ([0.08, 0.24, 0.22] as Ink)
    const roof = random(), lip = 0.42
    if (row > 0) {
      // It stands on a terrace wall of its own, limewashed or left as stone.
      const pale = hash(x, row) < 0.3, k = 0.8 + 0.4 * hash(row, x)
      kind = 128
      // As wide as it can go without closing the steps.
      const room = (s: number) => {
        const free = Math.min(...lanes.map((l) => (l.at(row) - x) * s).filter((d) => d > 0), 99)
        return Math.max(0.3, Math.min(2.4, free - a - 1.9))
      }
      p.block(-a - room(-1), a + room(1), -6.5, 0.06, -1, 1.85, pale ? [0.70, 0.69, 0.66] : ([0.50 * k, 0.46 * k, 0.40 * k] as Ink), [0.56, 0.54, 0.50])
      kind = 0
    }
    p.block(-a, a, -6, high, -deep, 0, ink, [0.62, 0.60, 0.57])
    if (roof < 0.16) {
      // A barrel vault with its round end to the sea.
      const n = 10, r = a - 0.15, m = dirs(p, n, r)
      for (let i = 0; i < n; i++) {
        const [r0, u0, n0] = m[i], [r1, u1, n1] = m[i + 1]
        tri(p.at(r0, high + u0, 0), p.at(r0, high + u0, -deep), p.at(r1, high + u1, -deep), n0, n0, n1, ink, DARK)
        tri(p.at(r0, high + u0, 0), p.at(r1, high + u1, -deep), p.at(r1, high + u1, 0), n0, n1, n1, ink, DARK)
        const f = p.dir(0, 0, 1)
        tri(p.at(0, high, 0), p.at(r0, high + u0, 0), p.at(r1, high + u1, 0), f, f, f, ink, DARK)
      }
    } else {
      for (const [r0, r1, o0, o1] of [[-a, a, -0.28, 0.04], [-a, a, -deep, -deep + 0.28], [-a, -a + 0.28, -deep, 0], [a - 0.28, a, -deep, 0]]) p.block(r0, r1, high, high + lip, o0, o1, ink)
      if (roof > 0.62 && w > 5) {
        // A room on the roof, set back, with a door to the terrace.
        const r = rnd(1.4, 2.2) * (random() < 0.5 ? -1 : 1), ww = rnd(1.4, 2.0), h = rnd(2.3, 2.8)
        p.block(r - ww, r + ww, high, high + h, -deep + 0.1, -deep * 0.45, ink)
        const on = random() < 0.45
        p.hole(r, high + 0.1, 0.95, 2.0, -deep * 0.45 + 0.05, on ? WOOD : trim, on ? warm(rnd(1, 2.4)) : DARK)
      }
      if (random() < 0.4) {
        const r = rnd(-a + 0.8, a - 0.8)
        p.block(r - 0.3, r + 0.3, high, high + rnd(1.0, 1.5), -deep * 0.7, -deep * 0.7 + 0.55, ink)
        p.block(r - 0.42, r + 0.42, high + 1.4, high + 1.55, -deep * 0.7 - 0.12, -deep * 0.7 + 0.67, ink)
      }
      if (random() < 0.14) p.turned(rnd(-a + 1, a - 1), -deep * 0.4, dome(rnd(1.0, 1.5), high, 0.95), random() < 0.7 ? BLUE : ink, 12)
    }
    // Front: floors of windows with shutters, a door, now and then a balcony.
    const floors = Math.max(1, Math.round(high / 3.1)), step = high / floors, n = Math.max(1, Math.floor(w / 2.5))
    for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
      if (random() < 0.12) continue
      const r = (i + 0.5 - n / 2) * (w / n) + rnd(-0.15, 0.15), u = f * step
      const on = random() < (row < 2 ? 0.6 : 0.05 + 0.5 * home), lit = on ? warm(0.45 + 3.4 * random() ** 1.7) : DARK
      if (f === 0 && i === Math.floor(n / 2)) {
        p.hole(r, 0.05, 1.5, 2.5, 0.03, [0.7, 0.69, 0.66], DARK, true)
        p.hole(r, 0.05, 1.05, 2.2, 0.06, on ? WOOD : trim, on ? lit : DARK, true)
        if (random() < 0.3) lamp(p.at(r + 1.1, 2.5, 0.35), 7, 0.55)
        continue
      }
      const ww = rnd(0.85, 1.1), hh = rnd(1.15, 1.45), v = u + 0.95
      p.hole(r, v, ww, hh, 0.05, PANE, lit)
      if (on) {
        // Bars, or it is a hole with light in it.
        p.block(r - 0.04, r + 0.04, v, v + hh, 0.05, 0.09, trim)
        p.block(r - ww / 2, r + ww / 2, v + hh * 0.55, v + hh * 0.55 + 0.07, 0.05, 0.09, trim)
      }
      if (random() < 0.7) for (const s of [-1, 1]) p.block(r + s * (ww / 2 + 0.24) - 0.23, r + s * (ww / 2 + 0.24) + 0.23, v - 0.04, v + hh + 0.04, 0, 0.09, trim)
      p.block(r - ww / 2 - 0.1, r + ww / 2 + 0.1, v - 0.16, v - 0.03, 0, 0.2, [0.7, 0.69, 0.66])
      if (f > 0 && random() < 0.26) {
        p.block(r - 1.0, r + 1.0, u + 0.02, u + 0.18, 0, 1.05, ink)
        for (let b = 0; b <= 8; b++) p.block(r - 1 + b * 0.25 - 0.02, r - 1 + b * 0.25 + 0.02, u + 0.18, u + 1.05, 0.98, 1.03, trim)
        p.block(r - 1.02, r + 1.02, u + 1.03, u + 1.11, 0.95, 1.05, trim)
      }
    }
    // Sides get a window each.
    for (const s of [-1, 1]) if (random() < 0.7) {
      const side = plot(...p.at(s * a, 0, -deep / 2), turn + (s * Math.PI) / 2), on = random() < 0.4
      side.hole(rnd(-1, 1), (floors - 1) * step + 0.95, 0.9, 1.25, 0.04, PANE, on ? warm(rnd(0.8, 2.6)) : DARK)
    }
    if (random() < 0.22) {
      // Steps up the front to the roof or the next lane.
      const s = random() < 0.5 ? -1 : 1, k = 9
      for (let i = 0; i < k; i++) p.block(s * (a - 0.3 - i * 0.42) - 0.24, s * (a - 0.3 - i * 0.42) + 0.24, -1, ((i + 1) / k) * step, 0, 1.0, WHITE[1])
    }
    if (random() < 0.2) {
      const r = rnd(-a, a), [bx, by, bz] = p.at(r, rnd(-0.2, 0.4), 0.5)
      // A creeper over the corner of the wall: a few lumps that hang together.
      const flower = random() < 0.6
      for (let i = 0; i < 4; i++) bush(bx + rnd(-1.3, 1.3), by + rnd(-0.4, 1.4), bz - 0.5, rnd(0.45, 0.9), rnd(0.7, 1.1), flower && i < 3 ? CORAL : GREEN)
    }
    if (random() < 0.12) {
      // A pergola.
      for (const r of [-a + 0.3, a - 0.3]) p.block(r - 0.07, r + 0.07, -0.5, 2.7, 2.1, 2.24, WOOD)
      for (let i = 0; i < 7; i++) p.block(-a + 0.2 + (i * (w - 0.4)) / 6 - 0.05, -a + 0.2 + (i * (w - 0.4)) / 6 + 0.05, 2.7, 2.8, 0, 2.5, WOOD)
    }
  }
  function dirs(p: ReturnType<typeof plot>, n: number, r: number) {
    return Array.from({ length: n + 1 }, (_, i) => {
      const t = (Math.PI * i) / n
      return [Math.cos(t) * r, Math.sin(t) * r * 0.62, p.dir(Math.cos(t) * 0.62, Math.sin(t), 0)] as const
    })
  }

  function church(x: number, z: number, y: number, k: number) {
    const p = plot(x, y, z, 0.12), w = WHITE[1]
    const s = (v: number) => v * k
    kind = 128
    p.block(s(-10), s(12.8), -9, s(0.5), s(-13), s(7.5), [0.50, 0.46, 0.40], [0.58, 0.55, 0.50])
    p.block(s(-10), s(12.8), s(0.5), s(1.1), s(7.1), s(7.5), [0.70, 0.69, 0.66])
    kind = 0
    p.block(s(-7), s(7), 0, s(7.5), s(-12), s(0), w)
    p.block(s(-7.3), s(7.3), s(7.5), s(8.0), s(-12.3), s(0.3), w)
    for (const e of [-1, 1]) p.turned(s(e * 4.8), s(-2.6), dome(s(1.7), s(8), 0.95), BLUE, 14)
    p.turned(0, s(-6), [[s(5.0), s(8)], [s(5.0), s(11)], [s(5.35), s(11.05)], [s(5.35), s(11.5)], [s(4.9), s(11.55)]], w, 26)
    p.turned(0, s(-6), dome(s(4.9), s(11.5), 0.98, 10), BLUE, 26)
    p.turned(0, s(-6), [[s(0.5), s(16.2)], [s(0.5), s(17.4)], [s(0.02), s(17.9)]], w, 8)
    p.block(s(-0.07), s(0.07), s(17.7), s(19.6), s(-6.07), s(-5.93), [0.6, 0.45, 0.15])
    p.block(s(-0.5), s(0.5), s(18.7), s(18.85), s(-6.07), s(-5.93), [0.6, 0.45, 0.15])
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.08 + (i / 8) * 0.84), q = plot(...p.at(Math.cos(a) * s(5.02), s(8.5), s(-6) + Math.sin(a) * s(5.02)), 0.12 + Math.PI / 2 - a)
      q.hole(0, 0, s(0.8), s(2.0), 0.06, PANE, warm(2.2), true)
    }
    p.hole(0, s(0.8), s(2.6), s(4.4), 0.06, w, DARK, true)
    p.hole(0, s(0.8), s(1.9), s(3.8), 0.1, BLUE, [0.5, 0.25, 0.07], true)
    for (const e of [-1, 1]) p.hole(e * s(4.4), s(2.2), s(1.1), s(2.8), 0.08, PANE, warm(2.6), true)
    // The bell tower, open at the top in two tiers.
    const t = plot(...p.at(s(10.4), 0, s(-3)), 0.12)
    t.block(s(-1.9), s(1.9), -9, s(10), s(-1.9), s(1.9), w)
    t.block(s(-2.2), s(2.2), s(10), s(10.4), s(-2.2), s(2.2), w)
    let u = 10.4, r = 1.7
    for (const h of [4.0, 3.2]) {
      t.block(s(-r), s(r), s(u), s(u + h), s(-r), s(r), w)
      for (let q = 0; q < 4; q++) {
        const f = plot(...t.at(Math.sin((q * Math.PI) / 2) * s(r), 0, Math.cos((q * Math.PI) / 2) * s(r)), 0.12 + (q * Math.PI) / 2)
        f.hole(0, s(u + 0.4), s(r * 0.95), s(h - 0.9), 0.05, PANE, [1.5, 0.75, 0.24], true)
      }
      t.block(s(-r - 0.25), s(r + 0.25), s(u + h), s(u + h + 0.3), s(-r - 0.25), s(r + 0.25), w)
      u += h + 0.3
      r *= 0.76
    }
    t.turned(0, 0, dome(s(1.25), s(u), 1.15), BLUE, 14)
    // Floodlights on the ground.
    for (const [r2, o, pw] of [[-6, 3.4, 2.4], [0, 4.4, 1.7], [6, 3.4, 2.4], [10.4, 2, 2.2]]) lamps.push({ at: p.at(s(r2), 1.2, s(o)), reach: 17 * k, power: pw })
    lamps.push({ at: p.at(s(-6.4), s(9.4), s(1.0)), reach: 11 * k, power: 1.3 }, { at: p.at(s(6.4), s(9.4), s(1.0)), reach: 11 * k, power: 1.3 })
  }

  function mill(x: number, z: number, turn: number) {
    const y = ground(x, z) - 0.4, p = plot(x, y, z, turn), w = WHITE[1]
    p.turned(0, 0, [[3.4, -2], [3.2, 0], [2.7, 7], [2.95, 7.05], [2.95, 7.5], [0.05, 10.6]], w, 18)
    p.turned(0, 0, [[3.1, 7.4], [1.4, 9.4], [0.02, 10.8]], [0.17, 0.12, 0.08], 18)
    p.hole(0, 0.2, 1.1, 2.2, 3.2, WOOD, warm(2), true)
    p.hole(0.2, 4.4, 0.7, 0.9, 2.95, PANE, warm(3))
    const hub = [0, 8.1, 4.0] as const
    p.block(-0.15, 0.15, 7.95, 8.25, 1.5, 4.1, WOOD)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2, c = Math.cos(a), s = Math.sin(a)
      const q = (l: number, k: number, o = 0): Vec => p.at(hub[0] + c * l - s * k, hub[1] + s * l + c * k, hub[2] + o)
      face(q(0, -0.07), q(5.6, -0.07), q(5.6, 0.07), q(0, 0.07), WOOD)
      // Half-furled canvas.
      face(q(1.6, 0.05, 0.02), q(5.4, 0.05, 0.02), q(5.3, 1.25, 0.2), q(2.2, 0.8, 0.2), [0.66, 0.60, 0.50])
      face(q(2.2, 0.8, 0.19), q(5.3, 1.25, 0.19), q(5.4, 0.05, 0.01), q(1.6, 0.05, 0.01), [0.66, 0.60, 0.50])
    }
    lamps.push({ at: p.at(-2, 0.8, 5.5), reach: 13, power: 2.0 })
  }

  /** A caique: a fat little wooden boat with a cabin and a mast. */
  function boat(x: number, z: number, turn: number, k: number, ink: Ink, band: Ink) {
    const p = plot(x, 0, z, turn), n = 12, rim: Vec[][] = []
    const half = (t: number) => 1.45 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.6)), 0.62)
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * 2 - 1, sheer = 0.85 + 0.75 * t * t * (t > 0 ? 1.15 : 0.7), b = half(t), l = t * 4.4
      rim.push([[l, -0.5, b * 0.55], [l * 1.01, 0.32, b * 0.9], [l * 1.03, sheer - 0.18, b], [l * 1.035, sheer, b * 1.03]].map(([r, u, o]) => [r * k, u * k, o * k] as Vec))
    }
    for (const s of [-1, 1]) for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) {
      const v = (q: Vec) => p.at(q[0], q[1], q[2] * s), a = v(rim[i][j]), b = v(rim[i + 1][j]), c = v(rim[i + 1][j + 1]), d = v(rim[i][j + 1])
      if (s > 0) face(a, b, c, d, j === 2 ? band : ink)
      else face(b, a, d, c, j === 2 ? band : ink)
    }
    for (let i = 0; i < n; i++) {
      const a = rim[i][3], b = rim[i + 1][3]
      face(p.at(a[0], a[1] - 0.25 * k, a[2] * 0.95), p.at(b[0], b[1] - 0.25 * k, b[2] * 0.95), p.at(b[0], b[1] - 0.25 * k, -b[2] * 0.95), p.at(a[0], a[1] - 0.25 * k, -a[2] * 0.95), [0.36, 0.23, 0.12])
    }
    p.block(-2.5 * k, -0.5 * k, 0.6 * k, 2.3 * k, -0.75 * k, 0.75 * k, WHITE[1], band)
    p.block(-2.7 * k, -0.3 * k, 2.3 * k, 2.42 * k, -0.95 * k, 0.95 * k, band)
    const on = random() < 0.6
    p.hole(-1.9 * k, 1.35 * k, 0.6 * k, 0.55 * k, 0.77 * k, PANE, on ? warm(3) : DARK)
    p.hole(-1.1 * k, 1.35 * k, 0.6 * k, 0.55 * k, 0.77 * k, PANE, on ? warm(3) : DARK)
    p.block(0.55 * k, 0.67 * k, 0.6 * k, 5.6 * k, -0.06 * k, 0.06 * k, WOOD)
    p.block(-1.7 * k, 0.6 * k, 3.5 * k, 3.6 * k, -0.04 * k, 0.04 * k, WOOD)
    if (on) lamp(p.at(0.6 * k, 5.6 * k, 0.1), 7, 0.6)
  }

  // The hill itself.
  {
    const x0 = -150, x1 = 290, z0 = -260, z1 = 150, step = 2.3, nx = Math.round((x1 - x0) / step), nz = Math.round((z1 - z0) / step)
    const h = new Float32Array((nx + 1) * (nz + 1))
    // The mesh bends with the shore, or every terrace edge comes out as teeth.
    const bend = (x: number) => shore(x) - shore(38)
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) h[j * (nx + 1) + i] = ground(x0 + i * step, z0 + j * step + bend(x0 + i * step))
      if (j % 12 === 0) await breathe()
    }
    const H = (i: number, j: number) => h[clamp(j, 0, nz) * (nx + 1) + clamp(i, 0, nx)]
    const N = (i: number, j: number): Vec => {
      const b = H(i, j - 1) - H(i, j + 1), a = H(i - 1, j) - H(i + 1, j) - b * 0.0072 * (x0 + i * step - 38), l = Math.hypot(a, 2 * step, b)
      return [a / l, (2 * step) / l, b / l]
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const ys = [H(i, j), H(i + 1, j), H(i + 1, j + 1), H(i, j + 1)]
        if (Math.max(...ys) < -4) continue
        const paint = (a: number, b: number): Ink => {
          const x = x0 + a * step, z = z0 + b * step + bend(x), wild = Math.max(smooth(-95, -101, x), smooth(-2, 6, inland(x, z) - 9 - rows(x) * ROW)), g = smooth(0.42, 0.56, fbm(x * 0.09, z * 0.09))
          const paved: Ink = [0.50, 0.47, 0.42], bare: Ink = [0.44, 0.38, 0.31], scrub: Ink = [0.21, 0.225, 0.135]
          return paved.map((c, k) => c * (1 - wild) + (bare[k] * (1 - g) + scrub[k] * g) * wild) as unknown as Ink
        }
        const [i0, i1, i2, i3] = [paint(i, j), paint(i, j + 1), paint(i + 1, j + 1), paint(i + 1, j)]
        const P = (a: number, b: number): Vec => [x0 + a * step, H(a, b), z0 + b * step + bend(x0 + a * step)]
        tri(P(i, j), P(i, j + 1), P(i + 1, j + 1), N(i, j), N(i, j + 1), N(i + 1, j + 1), i0, DARK, [i0, i1, i2])
        tri(P(i, j), P(i + 1, j + 1), P(i + 1, j), N(i, j), N(i + 1, j + 1), N(i + 1, j), i0, DARK, [i0, i2, i3])
      }
      if (j % 6 === 0) await breathe()
    }
  }

  // The quay: a wall that stands in the water, with a coping.
  for (let x = -100; x < 270; x += 4) {
    const a: Vec = [x, 0, shore(x) + 0.6], b: Vec = [x + 4, 0, shore(x + 4) + 0.6]
    const up = (v: Vec, y: number, o = 0): Vec => [v[0], y, v[2] + o]
    face(up(a, -3), up(b, -3), up(b, 1.45), up(a, 1.45), STONE)
    face(up(a, 1.45, 0.25), up(b, 1.45, 0.25), up(b, 1.8, 0.25), up(a, 1.8, 0.25), [0.6, 0.57, 0.52])
    face(up(a, 1.8, 0.25), up(b, 1.8, 0.25), up(b, 1.8, -3), up(a, 1.8, -3), [0.6, 0.57, 0.52])
  }

  const CHURCH = { x: 62, row: 9 }, CHAPEL = { x: -38, row: 6 }
  const turnAt = (x: number) => Math.atan(-0.0072 * (x - 38))
  const spot = (x: number, d: number) => ({ x, z: shore(x) - d })
  const keep: [number, number, number][] = []
  for (const [c, k] of [[CHURCH, 1.25], [CHAPEL, 0.62]] as const) {
    const d = 9 + ROW * (c.row + 0.7), { x, z } = spot(c.x, d)
    church(x, z, 1.7 + RISE * c.row, k)
    keep.push([x, z, 13 * k])
  }

  // Lanes of steps that climb between the houses, with a lamp at every other turn.
  const lanes = [{ x: -22, lean: 1.5 }, { x: 34, lean: -0.9 }, { x: 103, lean: 1.1 }, { x: 160, lean: -1.6 }].map((l) => ({ ...l, at: (row: number) => l.x + l.lean * row + 2.6 * Math.sin(row * 0.9 + l.x) }))
  for (const l of lanes) for (let row = 0; row < rows(l.at(row)) - 1; row++) {
    const x = l.at(row), z = shore(x) - 9 - (row + 0.78) * ROW, p = plot(x, 1.7 + RISE * row, z, turnAt(x))
    for (let i = 0; i < 10; i++) p.block(-1.5, 1.5, -1, ((i + 1) / 10) * RISE, -2.2, 1.4 - i * 0.36, [0.72, 0.70, 0.66])
    for (const s of [-1, 1]) p.block(s * 1.7 - 0.2, s * 1.7 + 0.2, -1, RISE * 0.62, -2.2, 1.6, WHITE[0])
    if (row % 2 === 0) {
      p.turned(2.0, 1.9, [[0.1, -1], [0.06, 3.1]], [0.05, 0.05, 0.05], 5)
      lamp(p.at(2.0, 3.2, 1.9), 11, 1.35)
    }
  }
  // Two small squares where nothing was built, and the odd big house.
  keep.push([14, shore(14) - 9 - 4.4 * ROW, 7], [128, shore(128) - 9 - 7.4 * ROW, 8])
  for (const [kx, kz] of keep.slice(-2)) {
    for (let i = 0; i < 5; i++) bush(kx + rnd(-6, 6), ground(kx, kz) + rnd(0.6, 1.6), kz + rnd(-3, 3), rnd(1.2, 2.1), 0.85, GREEN)
    lamp([kx - 2, ground(kx, kz) + 3.6, kz + 3.5], 14, 1.6)
  }
  for (let row = 0; row < 21; row++) {
    let x = -100 + random() * 4
    while (x < 262) {
      const w = row === 0 ? rnd(6, 9.5) : random() < 0.1 ? rnd(9.5, 12.5) : rnd(4.3, 8.4), mid = x + w / 2
      const lean = Math.cos(turnAt(mid))
      x += (w + (random() < 0.16 ? rnd(2, 5) : rnd(0, 0.7))) * lean
      const top = rows(mid)
      if (row > top - 0.9 || inland(mid, shore(mid) - 12 - row * ROW) < 11 + row * ROW) continue
      if (random() < 0.05 + 0.35 * smooth(top - 5, top, row) + 0.3 * smooth(-60, -100, mid)) {
        if (random() < 0.5) cypress(mid, shore(mid) - 9 - (row + 0.4) * ROW, rnd(4, 7.5))
        continue
      }
      if (lanes.some((l) => Math.abs(mid - l.at(row)) < w / 2 + 1.7)) continue
      const deep = rnd(4.6, 5.8), front = 9 + row * ROW + rnd(-0.2, 0.7), { z } = spot(mid, front)
      if (keep.some(([kx, kz, r]) => Math.hypot(mid - kx, z - 3 - kz) < r + 1.5)) continue
      house({ x: mid, y: 1.7 + RISE * row, z, turn: turnAt(mid), w, deep, high: row === 0 ? rnd(5.6, 8.2) : random() < 0.42 ? rnd(5.4, 6.8) : rnd(3.1, 4.2), row })
      if (random() < 0.09) {
        const q = plot(mid, 1.7 + RISE * row, z, turnAt(mid))
        lamp(q.at(w / 2 + 0.2, 3.1, 1.0), 9, 0.9)
      }
      await breathe()
    }
  }
  // Life on the quay: lamps in a row, awnings, small trees.
  for (let x = -92; x < 250; x += 11.5) {
    const z = shore(x) - 1.4, p = plot(x, 1.8, z, 0)
    p.turned(0, 0, [[0.16, 0], [0.09, 0.5], [0.07, 4.2]], [0.05, 0.05, 0.05], 6)
    lamp([x, 6.2, z], 12, 1.15)
    if (random() < 0.6) {
      const q = plot(x + 5, 1.8, shore(x + 5) - 5.6, turnAt(x + 5)), awning: Ink = random() < 0.5 ? [0.62, 0.60, 0.55] : random() < 0.5 ? BLUE : [0.5, 0.14, 0.08]
      face(q.at(-3, 2.5, 1.6), q.at(3, 2.5, 1.6), q.at(3, 3.4, -3), q.at(-3, 3.4, -3), awning)
      face(q.at(-3, 2.2, 1.6), q.at(3, 2.2, 1.6), q.at(3, 2.5, 1.6), q.at(-3, 2.5, 1.6), awning)
      lamps.push({ at: q.at(0, 2.0, -0.5), reach: 7, power: 1.2 })
      for (let i = 0; i < 4; i++) q.turned(-2.3 + i * 1.5, 0.5, [[0.5, 0.7], [0.5, 0.78], [0.01, 0.79]], WHITE[0], 7)
    }
  }
  // The town has come down to watch.
  for (let i = 0; i < 150; i++) {
    const near = -88 + 330 * hash(i >> 2, 7), x = near + 3.2 * hash(i, 8), z = shore(x) - 0.4 - 2.6 * hash(i, 9), tall = 0.86 + 0.2 * hash(i, 10), p = plot(x, 1.8, z, 0)
    const coats: Ink[] = [[0.09, 0.10, 0.14], [0.30, 0.07, 0.06], [0.42, 0.40, 0.36], [0.10, 0.16, 0.26], [0.34, 0.24, 0.12]]
    p.turned(0, 0, [[0.14, 0], [0.2, 0.75 * tall], [0.27, 1.15 * tall], [0.24, 1.42 * tall], [0.07, 1.5 * tall]], coats[Math.floor(hash(i, 11) * 5)], 6)
    p.turned(0, 0, [[0.05, 1.46 * tall], [0.14, 1.6 * tall], [0.12, 1.74 * tall], [0.01, 1.8 * tall]], [0.42, 0.29, 0.22], 6)
    // A few have a sparkler.
    if (hash(i, 12) < 0.09) p.turned(0.35, 0.1, [[0.01, 1.5], [0.11, 1.62], [0.01, 1.74]], [0.6, 0.5, 0.4], 5, 0, Math.PI * 2, [9, 7, 4])
  }
  mill(-83, shore(-83) - 24, 0.35)
  mill(-66, shore(-66) - 41, 0.2)
  mill(116, shore(116) - 9 - ROW * rows(116) - 9, -0.25)
  for (let i = 0; i < 150; i++) {
    const x = rnd(-95, 250), d = 9 + ROW * rows(x) + rnd(2, 40), z = shore(x) - d
    if (random() < 0.16) cypress(x, z, rnd(4, 8))
    else bush(x, ground(x, z) - 0.6, z, rnd(0.9, 2.2), 0.7, GREEN)
  }

  // Where the quay stops, the point goes on as broken rock.
  kind = 255
  for (let i = 0; i < 120; i++) {
    const t = i / 120, front = i % 2 === 0, x = front ? -113 + 15 * hash(i, 1) : -112 + 3 * hash(i, 2), z = front ? shore(x) + 1.5 - 5 * hash(i, 3) : 54 - 60 * t, k = 0.7 + 0.5 * hash(i, 5)
    bush(x, (front ? -0.6 : -0.9) + 1.2 * hash(i, 6), z, 0.7 + 1.9 * hash(i, 4) ** 2, 0.62, [0.42 * k, 0.37 * k, 0.32 * k])
  }
  kind = 0

  // The mole, with a light at its end.
  {
    const p = plot(150, 0, 34, 0.62)
    // Laid in blocks, no two quite level or the same stone.
    for (let i = 0; i < 26; i++) {
      const r = -78 + i * 3, k = rnd(0.82, 1.12), s = STONE.map((c) => c * k) as unknown as Ink, t = [0.56, 0.53, 0.48].map((c) => c * rnd(0.88, 1.08)) as unknown as Ink
      p.block(r + 0.05, r + 2.95, 0.75, 1.9 + rnd(-0.05, 0.05), -2.6, 2.6, s, t)
      p.block(r - 1.4, r + 1.5, -4, 0.7, -2.75, 2.75, s)
      p.block(r + 0.05, r + 2.95, 1.9, 2.9 + rnd(-0.06, 0.06), -2.6, -2.0, s, t)
      if (i % 4 === 1) p.turned(r, 2.1, [[0.22, 1.9], [0.18, 2.3], [0.3, 2.35], [0.3, 2.5], [0.01, 2.55]], [0.1, 0.1, 0.1], 8)
    }
    const e = plot(...p.at(-76, 1.9, 0), 0)
    e.turned(0, 0, [[2.4, 0], [2.4, 0.9], [1.5, 1.0], [1.15, 7.0], [1.7, 7.05], [1.7, 7.4], [0.8, 7.45], [0.8, 8.7]], WHITE[1], 16)
    e.turned(0, 0, [[0.82, 7.5], [0.82, 8.7]], [0.2, 0.2, 0.2], 12, 0, Math.PI * 2, [6, 1.0, 0.5])
    e.turned(0, 0, dome(1.05, 8.7, 0.9), [0.35, 0.05, 0.04], 12)
    lamps.push({ at: e.at(0, 9, 3), reach: 10, power: 0.8 })
    for (let i = 0; i < 4; i++) {
      p.turned(-14 - i * 17, -1.9, [[0.14, 1.9], [0.07, 2.6], [0.06, 5.5]], [0.05, 0.05, 0.05], 6)
      lamp(p.at(-14 - i * 17, 5.6, -1.9), 11, 0.9)
    }
  }
  // Rafts with racks of mortars on them.
  for (const x of RAFTS) {
    const p = plot(x, 0, OUT, 0.08)
    p.block(-6, 6, -0.4, 0.75, -2.6, 2.6, [0.33, 0.27, 0.22], [0.42, 0.33, 0.24])
    for (let i = 0; i < 9; i++) for (const o of [-1.2, 0.2]) p.turned(-4.4 + i * 1.1, o, [[0.3, 0.75], [0.3, 2.0], [0.2, 2.0], [0.2, 1.2]], [0.26, 0.27, 0.28], 7)
    for (const o of [-1.6, 0.6]) p.block(-5, 5, 1.2, 1.32, o - 0.05, o + 0.05, WOOD)
    p.block(5.3, 5.4, 0.75, 3.4, 1.9, 2.0, WOOD)
    lamp(p.at(5.35, 3.5, 1.95), 8, 0.7)
  }
  const paints: [Ink, Ink][] = [[[0.75, 0.75, 0.73], BLUE], [[0.10, 0.30, 0.48], [0.8, 0.8, 0.78]], [[0.70, 0.70, 0.66], [0.55, 0.08, 0.05]], [[0.12, 0.38, 0.34], [0.78, 0.62, 0.2]], [[0.62, 0.12, 0.07], [0.8, 0.8, 0.76]]]
  for (const [x, o, t, k] of [[-62, 6, 1.35, 1], [-50, 7, 1.62, 1.15], [-37, 6.5, 1.5, 0.95], [-17, 6, 1.7, 1.1], [-6, 6.2, 1.5, 0.9], [14, 6, 1.62, 1.2], [25, 6, 1.5, 0.95], [44, 6.4, 1.66, 1.1], [57, 6, 1.42, 1], [73, 6.4, 1.6, 1.15], [-28, 34, 0.25, 1.25], [36, 25, -0.3, 1.1], [66, 40, 0.15, 1.3], [-70, 45, -0.2, 1.05]] as const) {
    const [ink, band] = paints[Math.floor(random() * paints.length)]
    boat(x, shore(x) + o + 1.5, t, k, ink, band)
  }
  await breathe()
  return {
    position: pos.subarray(0, used * 3),
    normal: nor.subarray(0, used * 4),
    color: col.subarray(0, used * 4),
    glow: glow.subarray(0, used * 4),
    lamps,
  }
}

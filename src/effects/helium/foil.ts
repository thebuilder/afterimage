/**
 * Foil balloons, blown up for real. Two flat sheets of the same outline are
 * welded at the rim. Foil does not stretch, so as gas pushes them apart the
 * outline has to shrink, and what is left over gathers into creases along the
 * seam. The two sides mirror each other, so only the front one is worked out.
 */
export const DIGITS = ["2", "0", "7"] as const
export type Digit = (typeof DIGITS)[number]
/** Share of the full volume at each kept step. */
export const FILLS = [0.22, 0.38, 0.55, 0.72, 0.87, 1]
const H = 0.0122

type P = [number, number]
const box = (x: number, y: number, a: P, b: P, r: number) => {
  // A bar from a to b with flat ends.
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy)
  const ux = dx / l, uy = dy / l
  const px = x - (a[0] + b[0]) / 2, py = y - (a[1] + b[1]) / 2
  const qx = Math.abs(px * ux + py * uy) - l / 2 + 0.03, qy = Math.abs(-px * uy + py * ux) - r + 0.03
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.03
}
const least = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** Below nothing inside the outline. One unit is the height of a numeral, laid flat. */
export function outline(d: Digit, x: number, y: number) {
  const w = 0.175
  if (d === "0") {
    // A ring drawn round an ellipse, so the seam bends everywhere and creases evenly.
    const [ax, ay] = [0.205, 0.34]
    const k = Math.hypot(x / ax, y / ay), g = Math.hypot(x / (ax * ax), y / (ay * ay))
    return Math.abs(g < 1e-6 ? -ax : (k * (k - 1)) / g) - w * 0.94
  }
  if (d === "7") {
    const bar = box(x, y, [-0.37, 0.325], [0.37, 0.325], w)
    const leg = box(x, y, [0.222, 0.52], [-0.142, -0.49], 0.152)
    // The corner runs straight on into the leg: a step there makes it a T.
    const back = (x - 0.38) * 0.941 - (y - 0.47) * 0.339
    return -least(-Math.max(least(bar, leg, 0.05), y - 0.5), -back, 0.04)
  }
  // 2: an arc over the top, a slope down, a bar.
  const cx = x - 0.0, cy = y - 0.15
  const a = Math.atan2(cy, cx)
  let arc: number
  const w2 = 0.160
  const from = -0.62, to = Math.PI - 0.12
  const r = Math.hypot(cx, cy)
  const inside = (a > from && a < to) || a > Math.PI
  // The end of the hook, cut square with its corners rounded off.
  const end = (across: number) => {
    const u = -cx * Math.sin(to) + cy * Math.cos(to) + 0.03, v = across + 0.03
    return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - 0.03
  }
  if (inside) arc = a > Math.PI / 2 ? end(Math.abs(r - 0.2) - w2) : Math.abs(r - 0.2) - w2
  else {
    const ex = 0.2 * Math.cos(from), ey = 0.2 * Math.sin(from)
    const u = (cx - ex) * Math.sin(from) - (cy - ey) * Math.cos(from), v = Math.abs((cx - ex) * Math.cos(from) + (cy - ey) * Math.sin(from)) - w2
    const start = Math.max(u, v) < 0 ? Math.max(u, v) : Math.hypot(Math.max(u, 0), Math.max(v, 0))
    arc = Math.min(start, end(Math.abs(cx * Math.cos(to) + cy * Math.sin(to) - 0.2) - w2))
  }
  const slope = box(x, y, [0.2 * Math.cos(from) + 0.02, 0.15 + 0.2 * Math.sin(from) + 0.03], [-0.2, -0.38], w2)
  const bar = box(x, y, [-0.37, -0.325], [0.37, -0.325], w)
  return least(least(arc, slope, 0.03), Math.max(bar, -0.5 - y), 0.05)
}

export interface Sheet {
  /** x, y laid flat, and how far in from the seam. */
  flat: Float32Array
  index: Uint16Array
  n: number
}

/** The cut sheet: a triangle lattice, its rim pulled onto the outline. */
export function cut(d: Digit): Sheet {
  const pts: number[] = []
  const id = new Map<number, number>()
  const row = H * Math.sqrt(0.75)
  const J = Math.ceil(0.56 / row), I = Math.ceil(0.5 / H)
  const at = (i: number, j: number): P => [i * H + (j & 1 ? H / 2 : 0), j * row]
  for (let j = -J; j <= J; j++)
    for (let i = -I; i <= I; i++) {
      let [x, y] = at(i, j)
      const s0 = outline(d, x, y)
      if (s0 > H * 0.5) continue
      let s = s0
      if (s0 > -H * 0.42) {
        for (let k = 0; k < 6; k++) {
          s = outline(d, x, y)
          const e = 1e-4, gx = (outline(d, x + e, y) - s) / e, gy = (outline(d, x, y + e) - s) / e, g = Math.max(gx * gx + gy * gy, 0.2)
          x -= (s * gx) / g
          y -= (s * gy) / g
        }
        s = 0
      }
      id.set((j + J) * 4096 + i + I, pts.length / 3)
      pts.push(x, y, -s)
    }
  const index: number[] = []
  const get = (i: number, j: number) => id.get((j + J) * 4096 + i + I)
  const tri = (a?: number, b?: number, c?: number) => {
    if (a === undefined || b === undefined || c === undefined) return
    const area = (pts[b * 3] - pts[a * 3]) * (pts[c * 3 + 1] - pts[a * 3 + 1]) - (pts[c * 3] - pts[a * 3]) * (pts[b * 3 + 1] - pts[a * 3 + 1])
    if (area < H * H * 0.12) return
    if (outline(d, (pts[a * 3] + pts[b * 3] + pts[c * 3]) / 3, (pts[a * 3 + 1] + pts[b * 3 + 1] + pts[c * 3 + 1]) / 3) > 0) return
    index.push(a, b, c)
  }
  for (let j = -J; j < J; j++)
    for (let i = -I; i < I; i++) {
      const o = j & 1
      tri(get(i, j), get(i + 1, j), get(i + o, j + 1))
      tri(get(i + 1, j), get(i + 1 + o, j + 1), get(i + o, j + 1))
    }
  return { flat: new Float32Array(pts), index: new Uint16Array(index), n: pts.length / 3 }
}

/** Gas in, step by step. Returns the front sheet at each of FILLS. */
export function blow(sheet: Sheet, steps = 130, tight = 9): Float32Array[] {
  const { flat, index, n } = sheet
  const p = new Float32Array(n * 3), q = new Float32Array(n * 3), f = new Float32Array(n * 3)
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < n; i++) {
    p[i * 3] = flat[i * 3]
    p[i * 3 + 1] = flat[i * 3 + 1]
    // It has been folded in a packet, so it is not quite flat to begin with.
    p[i * 3 + 2] = flat[i * 3 + 2] > 0 ? 0.004 + random() * 0.004 : 0
  }
  q.set(p)
  const edges = new Map<number, number[]>()
  for (let t = 0; t < index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = index[t + k], b = index[t + ((k + 1) % 3)], c = index[t + ((k + 2) % 3)]
      const key = Math.min(a, b) * 65536 + Math.max(a, b)
      const e = edges.get(key)
      if (e) e.push(c)
      else edges.set(key, [c])
    }
  const ea: number[] = [], eb: number[] = [], el: number[] = [], kind: number[] = []
  const len = (a: number, b: number) => Math.hypot(flat[a * 3] - flat[b * 3], flat[a * 3 + 1] - flat[b * 3 + 1])
  const list: [number, number, number, number][] = []
  const rim = new Uint8Array(n)
  for (const [key, over] of edges) {
    const a = Math.floor(key / 65536), b = key % 65536
    list.push([a, b, len(a, b), 0])
    if (over.length === 2) list.push([over[0], over[1], len(over[0], over[1]), 1])
    else rim[a] = rim[b] = 1
  }
  // Shuffled, or the lattice's own directions show in the creases.
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[list[i], list[j]] = [list[j], list[i]]
  }
  for (const [a, b, l, k] of list) {
    ea.push(a)
    eb.push(b)
    el.push(l)
    kind.push(k)
  }
  const A = Uint16Array.from(ea), B = Uint16Array.from(eb), L = Float32Array.from(el), K = Uint8Array.from(kind)

  const volume = () => {
    let v = 0
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3
      v += (((p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[c] - p[a]) * (p[b + 1] - p[a + 1])) * (p[a + 2] + p[b + 2] + p[c + 2])) / 6
    }
    return v
  }
  let press = 0
  const step = (target: number | null) => {
    const v = volume()
    if (target === null) press = 1
    else press = Math.max(-1.2, Math.min(1.4, press + (target - v) * 6))
    f.fill(0)
    for (let t = 0; t < index.length; t += 3) {
      const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2]
      // Gas is light: it presses hardest at the top, and hardly at all lower down until there is enough of it.
      const y = (p[a + 1] + p[b + 1] + p[c + 1]) / 3
      const w = Math.max(-0.05, press + y * 0.9) * 0.9
      const fx = (uy * vz - uz * vy) * w, fy = (uz * vx - ux * vz) * w, fz = (ux * vy - uy * vx) * w
      for (const i of [a, b, c]) {
        f[i] += fx
        f[i + 1] += fy
        f[i + 2] += fz
      }
    }
    for (let i = 0; i < n * 3; i++) {
      const o = p[i]
      p[i] += (p[i] - q[i]) * 0.93 + f[i] * 0.55
      q[i] = o
    }
    for (let k = 0; k < tight; k++) {
      for (let e = 0; e < A.length; e++) {
        const a = A[e] * 3, b = B[e] * 3
        const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2]
        const l = Math.sqrt(x * x + y * y + z * z) + 1e-9
        const over = l - L[e]
        // Foil will not stretch at all. Pushed together it gives way and folds.
        const g = (over > 0 ? (K[e] ? 0.10 : 0.5) : K[e] ? 0.06 : 0.22) * (over / l)
        p[a] += x * g
        p[a + 1] += y * g
        p[a + 2] += z * g
        p[b] -= x * g
        p[b + 1] -= y * g
        p[b + 2] -= z * g
      }
      for (let i = 0; i < n; i++) {
        if (rim[i]) p[i * 3 + 2] = 0
        else if (p[i * 3 + 2] < 0.0015) p[i * 3 + 2] = 0.0015
      }
    }
  }
  const start = p.slice()
  for (let i = 0; i < steps * 2; i++) step(null)
  const full = volume()
  p.set(start)
  q.set(start)
  press = 0
  return FILLS.map((share) => {
    for (let i = 0; i < steps; i++) step(share >= 1 ? null : full * share)
    // Stand it straight again: its middle where the flat one had it.
    let mx = 0, my = 0
    for (let i = 0; i < n; i++) {
      mx += p[i * 3] - flat[i * 3]
      my += p[i * 3 + 1] - flat[i * 3 + 1]
    }
    const out = p.slice()
    for (let i = 0; i < n; i++) {
      out[i * 3] -= mx / n
      out[i * 3 + 1] -= my / n
    }
    return out
  })
}

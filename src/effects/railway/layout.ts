/**
 * The plan of the line. Two junctions, three stretches of track: `back` runs
 * from the left junction round behind the mountain to the right one, then
 * `lake` and `viaduct` are two ways home.
 */
export type Stretch = "back" | "lake" | "viaduct"
export type Way = "lake" | "viaduct"

export const HALF_X = 17
export const FRONT_Z = 10
export const BACK_Z = -10
export const WATER_Y = 0.12

/** The land's grid: steps across and back, and its size. */
export const NX = 380
export const NZ = 230
export const W = HALF_X * 2
export const D = FRONT_Z - BACK_Z

/** What carries the track. */
export const GROUND = 0
export const BRIDGE = 1
export const TUNNEL = 2

type P3 = [number, number, number]
// x, height, z. The first and last two of each are in line, so the joints are smooth.
const PLAN: Record<Stretch, P3[]> = {
  back: [[-14, 1.9, 0.6], [-14, 1.9, -0.5], [-14, 1.92, -1.6], [-12.9, 2.0, -4.5], [-9.6, 2.15, -6.9], [-4, 2.3, -7.7], [2, 2.35, -7.6], [7, 2.3, -7.4], [11, 2.15, -6.3], [13.5, 2.0, -3.9], [14, 1.92, -1.6], [14, 1.9, -0.5], [14, 1.9, 0.6]],
  lake: [[14, 1.9, -1.6], [14, 1.9, -0.5], [14, 1.9, 0.6], [13.75, 1.84, 3.4], [12.1, 1.72, 6.2], [8.8, 1.6, 7.6], [4, 1.55, 7.75], [0, 1.55, 7.7], [-4, 1.55, 7.65], [-9, 1.62, 7.5], [-12.2, 1.72, 6.1], [-13.75, 1.84, 3.4], [-14, 1.9, 0.6], [-14, 1.9, -0.5], [-14, 1.9, -1.6]],
  viaduct: [[14, 1.9, -1.6], [14, 1.9, -0.5], [14, 1.9, 0.6], [13.0, 2.1, 2.5], [10.6, 2.35, 3.2], [7.4, 2.6, 2.4], [3.6, 2.8, 1.2], [0, 2.85, 0.75], [-3.6, 2.8, 1.2], [-7.4, 2.6, 2.4], [-10.6, 2.35, 3.2], [-13.0, 2.1, 2.5], [-14, 1.9, 0.6], [-14, 1.9, -0.5], [-14, 1.9, -1.6]],
}

export interface Line {
  length: number
  /** Points every STEP along the line, x y z. */
  pts: Float32Array
  count: number
}
export const STEP = 0.05

/** Centripetal Catmull-Rom, then points at even distances. */
function lay(p: P3[]): Line {
  const fine: P3[] = []
  for (let i = 1; i < p.length - 2; i++) {
    const q = [p[i - 1], p[i], p[i + 1], p[i + 2]]
    const t = [0]
    for (let k = 0; k < 3; k++) t.push(t[k] + Math.sqrt(Math.hypot(q[k + 1][0] - q[k][0], q[k + 1][1] - q[k][1], q[k + 1][2] - q[k][2])))
    for (let j = 0; j < 80; j++) {
      const u = t[1] + ((t[2] - t[1]) * j) / 80
      const mix = (a: P3, b: P3, ta: number, tb: number): P3 => {
        const w = (u - ta) / (tb - ta)
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w, a[2] + (b[2] - a[2]) * w]
      }
      const a1 = mix(q[0], q[1], t[0], t[1])
      const a2 = mix(q[1], q[2], t[1], t[2])
      const a3 = mix(q[2], q[3], t[2], t[3])
      fine.push(mix(mix(a1, a2, t[0], t[2]), mix(a2, a3, t[1], t[3]), t[1], t[2]))
    }
  }
  fine.push(p[p.length - 2])
  const run = [0]
  for (let i = 1; i < fine.length; i++) run.push(run[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1], fine[i][2] - fine[i - 1][2]))
  const length = run[run.length - 1]
  const count = Math.round(length / STEP) + 1
  const pts = new Float32Array(count * 3)
  let k = 0
  for (let i = 0; i < count; i++) {
    const s = (i / (count - 1)) * length
    while (k < run.length - 2 && run[k + 1] < s) k++
    const w = (s - run[k]) / Math.max(run[k + 1] - run[k], 1e-6)
    for (let c = 0; c < 3; c++) pts[i * 3 + c] = fine[k][c] + (fine[k + 1][c] - fine[k][c]) * w
  }
  return { length, pts, count }
}

export const LINES: Record<Stretch, Line> = { back: lay(PLAN.back), lake: lay(PLAN.lake), viaduct: lay(PLAN.viaduct) }

export function pointOn(line: Line, s: number, out: { set(x: number, y: number, z: number): unknown }) {
  const f = Math.min(Math.max(s / line.length, 0), 1) * (line.count - 1)
  const i = Math.min(Math.floor(f), line.count - 2)
  const w = f - i
  const a = i * 3
  const p = line.pts
  out.set(p[a] + (p[a + 3] - p[a]) * w, p[a + 1] + (p[a + 4] - p[a + 1]) * w, p[a + 2] + (p[a + 5] - p[a + 2]) * w)
}

export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1)
  return t * t * (3 - 2 * t)
}
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}
export function noise(x: number, y: number) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const u = x - i
  const v = y - j
  const a = u * u * (3 - 2 * u)
  const b = v * v * (3 - 2 * v)
  return (hash(i, j) * (1 - a) + hash(i + 1, j) * a) * (1 - b) + (hash(i, j + 1) * (1 - a) + hash(i + 1, j + 1) * a) * b
}
export function seeded(seed: number) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

/** A value kept on the land's grid, at any place on it. */
export function readGrid(f: Float32Array, x: number, z: number) {
  const u = Math.min(Math.max(((x + HALF_X) / W) * NX, 0), NX - 1e-3)
  const v = Math.min(Math.max(((z - BACK_Z) / D) * NZ, 0), NZ - 1e-3)
  const i = Math.floor(u)
  const j = Math.floor(v)
  const a = u - i
  const b = v - j
  const k = j * (NX + 1) + i
  return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + NX + 1] * (1 - a) + f[k + NX + 2] * a) * b
}

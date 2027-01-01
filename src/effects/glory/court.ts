/**
 * The courtyard, in metres: x to the right, y up, z towards us. All of it is
 * boxes, known three ways: as triangles, as a distance for the plant to cling to,
 * and as the same distance in the shader for the light that bounces about.
 */
export type Vec = [number, number, number]
export interface Box {
  lo: Vec
  hi: Vec
  /** 0 orange plaster, 1 red plaster, 2 paving, 3 saffron plaster far off, 4 soil. */
  skin: number
  /** Can something climb it? */
  hold?: boolean
}
/** The window, and the walls round it. */
export const WIN = { x0: -0.98, x1: 0.22, y0: 1.18, y1: 2.38 } as const
export const TOP = 3.3, LOW = 2.02, FRONT = 0.52
const DEEP = -0.5
export const BOXES: readonly Box[] = [
  { lo: [-7, -0.5, DEEP], hi: [WIN.x0, TOP, 0], skin: 0, hold: true },
  { lo: [WIN.x1, -0.5, DEEP], hi: [1.06, TOP, 0], skin: 0, hold: true },
  { lo: [WIN.x0 - 0.07, -0.5, DEEP], hi: [WIN.x1 + 0.07, WIN.y0, 0], skin: 0, hold: true },
  { lo: [WIN.x0 - 0.07, WIN.y1, DEEP], hi: [WIN.x1 + 0.07, TOP, 0], skin: 0, hold: true },
  { lo: [1.04, -0.5, DEEP], hi: [7, LOW, FRONT], skin: 1, hold: true },
  // A bench to sit on, and a bed for the roots.
  { lo: [-0.55, -0.5, -0.02], hi: [1.05, 0.44, 0.46], skin: 0, hold: true },
  { lo: [1.34, -0.5, 0.5], hi: [7, 0.30, 0.94], skin: 1, hold: true },
  { lo: [-9, -1, -0.1], hi: [9, 0, 9], skin: 2 },
  { lo: [-6, -1, -4.2], hi: [1.9, 1.72, -3.9], skin: 3 },
  { lo: [-6, 1.70, -4.27], hi: [1.97, 1.79, -3.83], skin: 1 },
  { lo: [-9, -1, -9], hi: [9, -0.2, -0.3], skin: 2 },
]

const solid = BOXES.filter((b) => b.hold)
/** Distance to the nearest thing that can be climbed. */
export function gap(x: number, y: number, z: number) {
  let d = 99
  for (const { lo, hi } of solid) {
    const qx = Math.abs(x - (lo[0] + hi[0]) / 2) - (hi[0] - lo[0]) / 2, qy = Math.abs(y - (lo[1] + hi[1]) / 2) - (hi[1] - lo[1]) / 2, qz = Math.abs(z - (lo[2] + hi[2]) / 2) - (hi[2] - lo[2]) / 2
    const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0)
    if (out < d) d = out
  }
  return d
}
export function away(x: number, y: number, z: number): Vec {
  // Wide apart, so that a corner is rounded for whatever crawls over it.
  const e = 0.03, a = gap(x + e, y, z) - gap(x - e, y, z), b = gap(x, y + e, z) - gap(x, y - e, z), c = gap(x, y, z + e) - gap(x, y, z - e), l = Math.hypot(a, b, c) || 1
  return [a / l, b / l, c / l]
}
/** Where a line of sight meets something to climb, or null. */
export function look(o: Vec, d: Vec): Vec | null {
  let t = 2
  for (let i = 0; i < 90 && t < 14; i++) {
    const g = gap(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t)
    if (g < 0.002) return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]
    t += g
  }
  return null
}

/** Pots and a watering can: what somebody left on the bench. Radius and height, from the foot up. */
type Ring = readonly [number, number]
const POT: readonly Ring[] = [[0, 0], [0.062, 0], [0.066, 0.004], [0.088, 0.128], [0.089, 0.130], [0.101, 0.131], [0.104, 0.135], [0.106, 0.168], [0.103, 0.172], [0.092, 0.172], [0.089, 0.168], [0.084, 0.10], [0, 0.10]]
const CAN: readonly Ring[] = [[0, 0.006], [0.098, 0.006], [0.104, 0], [0.109, 0.004], [0.107, 0.014], [0.105, 0.018], [0.105, 0.095], [0.107, 0.099], [0.107, 0.105], [0.105, 0.109], [0.104, 0.200], [0.108, 0.203], [0.108, 0.212], [0.103, 0.214], [0.101, 0.208], [0.100, 0.05], [0, 0.05]]
export const BENCH = 0.44
const THINGS = { pots: [[0.62, 0.20], [0.86, 0.285]], can: [0.10, 0.20] } as const

/** All of it as triangles. Edges are softened later, by the distance. */
export function courtMesh() {
  const pos: number[] = [], nor: number[] = [], skin: number[] = [], index: number[] = []
  for (const b of BOXES) for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    const u = (axis + 1) % 3, v = (axis + 2) % 3, a = pos.length / 3
    for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      const p = [0, 0, 0], n = [0, 0, 0]
      p[u] = i ? b.hi[u] : b.lo[u]
      p[v] = j ? b.hi[v] : b.lo[v]
      p[axis] = s < 0 ? b.lo[axis] : b.hi[axis]
      n[axis] = s
      pos.push(...p)
      nor.push(...n)
      skin.push(b.skin)
    }
    index.push(...(s > 0 ? [a, a + 1, a + 2, a, a + 2, a + 3] : [a, a + 2, a + 1, a, a + 3, a + 2]))
  }
  const grid = (w: number, h: number, kind: number, at: (i: number, j: number) => [Vec, Vec]) => {
    const a = pos.length / 3
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const [p, n] = at(i, j), l = Math.hypot(...n) || 1
      pos.push(...p)
      nor.push(n[0] / l, n[1] / l, n[2] / l)
      skin.push(kind)
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const q = a + j * (w + 1) + i, t = q + w + 1
      index.push(q, t, t + 1, q, t + 1, q + 1)
    }
  }
  const turned = (x: number, y: number, z: number, k: number, rings: readonly Ring[], kind: number) => {
    // Each band keeps its own slope, so a rim stays a rim.
    for (let b = 0; b < rings.length - 1; b++) {
      const [r0, h0] = rings[b], [r1, h1] = rings[b + 1]
      grid(40, 1, kind, (i, j) => {
        const t = (i / 40) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), q = j ? r1 : r0
        return [[x + c * q * k, y + (j ? h1 : h0) * k, z + s * q * k], [c * (h1 - h0), r0 - r1, s * (h1 - h0)]]
      })
    }
  }
  /** A pipe along a line of points. */
  const pipe = (way: readonly Vec[], thick: readonly number[], kind: number, flat = 1) => {
    grid(12, way.length - 1, kind, (i, j) => {
      const a = way[Math.max(0, j - 1)], b = way[Math.min(way.length - 1, j + 1)], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d), t = (i / 12) * Math.PI * 2
      // All pipes lie in an upright plane, so one way across is simply z.
      const n: Vec = [(-d[1] / l) * Math.cos(t), (d[0] / l) * Math.cos(t), -Math.sin(t) * flat], r = thick[j]
      return [[way[j][0] + n[0] * r, way[j][1] + n[1] * r, way[j][2] + n[2] * r], n]
    })
  }
  const [[px, pz], [qx, qz]] = THINGS.pots, [cx, cz] = THINGS.can
  turned(px, BENCH, pz, 1, POT, 5)
  turned(px + 0.006, BENCH + 0.062, pz, 0.985, POT, 5)
  turned(qx, BENCH, qz, 0.8, POT, 5)
  turned(cx, BENCH, cz, 1.12, CAN, 6)
  const k = 1.12, at = (x: number, y: number): Vec => [cx + x * k, BENCH + y * k, cz]
  pipe([at(-0.095, 0.05), at(-0.16, 0.10), at(-0.25, 0.20), at(-0.295, 0.252)], [0.026, 0.020, 0.014, 0.012], 6)
  // The rose, tipped back.
  pipe([at(-0.285, 0.240), at(-0.312, 0.272), at(-0.326, 0.288), at(-0.330, 0.293), at(-0.3301, 0.2931)], [0.013, 0.036, 0.043, 0.041, 0.0], 6)
  pipe([at(-0.10, 0.17), at(-0.17, 0.165), at(-0.22, 0.185)], [0.004, 0.004, 0.004], 6)
  // One hoop, from the back of the can over the top to its front rim.
  const through = [[0.07, 0.03], [0.105, 0.045], [0.185, 0.115], [0.190, 0.225], [0.115, 0.315], [0.005, 0.325], [-0.068, 0.265], [-0.095, 0.195], [-0.097, 0.16]]
  const bow = Array.from({ length: 31 }, (_, i) => {
    const f = (i / 30) * (through.length - 3), j = Math.min(through.length - 4, Math.floor(f)), t = f - j, q = (a: number) => {
      const [p0, p1, p2, p3] = [0, 1, 2, 3].map((k) => through[j + k][a])
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t)
    }
    return at(q(0), q(1))
  })
  pipe(bow, bow.map(() => 0.009), 6, 1.5)
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), skin: new Float32Array(skin), index }
}

/** The same boxes for a shader: distance, and what they are made of. */
export const COURT = /* glsl */ `
float box(vec3 p, vec3 a, vec3 b) { vec3 q = abs(p - 0.5 * (a + b)) - 0.5 * (b - a); return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float skin;
float court(vec3 p) {
  float d = 99.0, e; skin = 0.0;
${BOXES.map((b) => `  e = box(p, vec3(${b.lo.map((v) => v.toFixed(3))}), vec3(${b.hi.map((v) => v.toFixed(3))})); if (e < d) { d = e; skin = ${b.skin.toFixed(1)}; }`).join("\n")}
  // The pots and the can, roughly: enough for them to darken the bench they stand on.
${([...THINGS.pots, THINGS.can] as readonly (readonly [number, number])[]).map(([x, z], i) => `  { vec2 q = vec2(length(p.xz - vec2(${x.toFixed(3)}, ${z.toFixed(3)})) - ${[0.07, 0.058, 0.108][i]}, abs(p.y - ${(0.44 + [0.117, 0.069, 0.118][i]).toFixed(3)}) - ${[0.117, 0.069, 0.118][i]}); e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); if (e < d) { d = e; skin = ${i < 2 ? "5.0" : "6.0"}; } }`).join("\n")}
  return d;
}`

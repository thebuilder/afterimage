import * as THREE from "three"

/**
 * The shape of a koi, in lengths of the whole fish: `a` runs from the nose to
 * the tip of the tail, then up, then out to its side. The vertex shader lays
 * this along the spine.
 */

type Curve = (x: number) => number

/** A smooth curve through the points that never overshoots them. */
function through(points: readonly (readonly [number, number])[]): Curve {
  const n = points.length
  const slope = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]))
  const m = points.map((_, i) => {
    if (i === 0) return slope[0]
    if (i === n - 1) return slope[n - 2]
    const [a, b] = [slope[i - 1], slope[i]]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return (x) => {
    let i = 0
    while (i < n - 2 && x > points[i + 1][0]) i++
    const h = points[i + 1][0] - points[i][0]
    const t = Math.min(1, Math.max(0, (x - points[i][0]) / h))
    const [t2, t3] = [t * t, t * t * t]
    return points[i][1] * (2 * t3 - 3 * t2 + 1) + m[i] * h * (t3 - 2 * t2 + t) + points[i + 1][1] * (3 * t2 - 2 * t3) + m[i + 1] * h * (t3 - t2)
  }
}

const WIDTH = through([[0, 0.02], [0.012, 0.031], [0.035, 0.0435], [0.07, 0.0575], [0.12, 0.0715], [0.18, 0.084], [0.235, 0.0875], [0.34, 0.083], [0.46, 0.070], [0.56, 0.0555], [0.66, 0.040], [0.74, 0.0285], [0.785, 0.0225], [0.81, 0.0175], [0.83, 0.003]])
const BACK = through([[0, 0.006], [0.012, 0.014], [0.035, 0.027], [0.07, 0.041], [0.12, 0.056], [0.18, 0.069], [0.26, 0.08], [0.36, 0.083], [0.46, 0.077], [0.56, 0.066], [0.66, 0.052], [0.74, 0.042], [0.785, 0.037], [0.81, 0.027], [0.83, 0.005]])
const BELLY = through([[0, 0.012], [0.012, 0.022], [0.035, 0.034], [0.07, 0.046], [0.12, 0.058], [0.2, 0.072], [0.32, 0.08], [0.44, 0.075], [0.56, 0.06], [0.66, 0.046], [0.74, 0.038], [0.785, 0.034], [0.81, 0.025], [0.83, 0.005]])
/** Where the skin ends and the tail fin takes over. */
export const SKIN_END = 0.83

const RINGS = 60
const ROUND = 36

/** Loose triangles in lists, turned into a geometry at the end. */
function shell() {
  const lists: Record<string, number[]> = { position: [], normal: [], uv: [], aKind: [] }
  const index: number[] = []
  return {
    lists,
    index,
    get count() {
      return lists.position.length / 3
    },
    build() {
      const g = new THREE.BufferGeometry()
      for (const [name, data] of Object.entries(lists)) g.setAttribute(name, new THREE.Float32BufferAttribute(data, name === "uv" ? 2 : name === "aKind" ? 4 : 3))
      g.setIndex(index)
      return g
    },
  }
}

/** Skin, eyes and whiskers. `aKind` is 0 for skin, 1 for an eye (with which way it looks), 2 for a whisker. */
export function bodyGeometry() {
  const s = shell()
  const { position, normal, uv, aKind } = s.lists
  const skin = (a: number, phi: number): [number, number, number] => {
    const [c, n] = [Math.cos(phi), Math.sin(phi)]
    // Broad across the shoulders, a little keeled towards the tail.
    const flat = 0.82 + 0.25 * THREE.MathUtils.smoothstep(a, 0.1, 0.6)
    const side = Math.sign(n) * Math.pow(Math.abs(n), flat) * WIDTH(a)
    const up = c > 0 ? c * BACK(a) : c * BELLY(a)
    // The brow stands out round the eye, the gill cover behind it.
    const brow = 0.006 * Math.exp(-(((a - 0.082) / 0.022) ** 2) - ((Math.abs(phi) - 1.05) / 0.32) ** 2)
    const gill = 0.0075 * THREE.MathUtils.smoothstep(a, 0.11, 0.172) * (1 - THREE.MathUtils.smoothstep(a, 0.176, 0.19)) * Math.exp(-(((Math.abs(phi) - 1.5) / 0.75) ** 2))
    // A shallow hollow across the cheek, between eye and gill.
    const cheek = -0.004 * Math.exp(-(((a - 0.118) / 0.016) ** 2) - ((Math.abs(phi) - 1.0) / 0.4) ** 2)
    const lip = 0.0045 * Math.exp(-(((a - 0.006) / 0.006) ** 2)) * Math.exp(-((phi / 1.4) ** 2))
    return [a, up + (brow + cheek) * 0.7 + lip, side * 1.13 + Math.sign(n) * (brow + gill + cheek)]
  }
  for (let i = 0; i <= RINGS; i++) {
    const a = SKIN_END * Math.pow(i / RINGS, 1.35)
    for (let j = 0; j <= ROUND; j++) {
      const phi = (j / ROUND - 0.5) * 2 * Math.PI
      const p = i === 0 ? [0.0, -0.003 + 0.4 * BACK(0) * Math.cos(phi), 0.5 * WIDTH(0) * Math.sin(phi)] : skin(a, phi)
      position.push(...p)
      const e = 1e-3
      const [p0, p1] = [skin(Math.max(a - e, 0.001), phi), skin(a + e, phi)]
      const [q0, q1] = [skin(Math.max(a, 0.001), phi - e), skin(Math.max(a, 0.001), phi + e)]
      const n = new THREE.Vector3(q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]).cross(new THREE.Vector3(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2])).normalize()
      if (n.y * Math.cos(phi) * 1 + n.z * Math.sin(phi) < 0) n.negate()
      if (i === 0) n.set(-1, 0.1 * Math.cos(phi), 0).normalize()
      normal.push(n.x, n.y, n.z)
      uv.push(a / SKIN_END, phi / (2 * Math.PI) + 0.5)
      aKind.push(0, 0, 0, 0)
    }
  }
  const row = ROUND + 1
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < ROUND; j++) {
      const k = i * row + j
      s.index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row)
    }
  // Eyes: set wide and a little forward, more dome than ball.
  for (const side of [-1, 1]) {
    const c = new THREE.Vector3(0.08, 0.0215, side * 0.0605)
    const look = new THREE.Vector3(-0.25, 0.52, side).normalize()
    const ball = new THREE.SphereGeometry(0.0132, 14, 10)
    const from = s.count
    const [bp, bn] = [ball.attributes.position, ball.attributes.normal]
    for (let i = 0; i < bp.count; i++) {
      position.push(c.x + bp.getX(i), c.y + bp.getY(i), c.z + bp.getZ(i))
      normal.push(bn.getX(i), bn.getY(i), bn.getZ(i))
      uv.push(0.1, 0.5 + side * 0.16)
      aKind.push(1, look.x, look.y, look.z)
    }
    for (const i of ball.index!.array) s.index.push(from + i)
    ball.dispose()
  }
  // Two whiskers each side of the mouth.
  for (const side of [-1, 1])
    for (const [long, down] of [[0.043, 0.012], [0.026, 0.009]]) {
      const root = new THREE.Vector3(long > 0.03 ? 0.022 : 0.012, -0.006, side * (long > 0.03 ? 0.035 : 0.026))
      const path = new THREE.QuadraticBezierCurve3(root, root.clone().add(new THREE.Vector3(-long * 0.35, -down * 0.2, side * long * 0.55)), root.clone().add(new THREE.Vector3(-long * 0.2, -down, side * long)))
      const from = s.count
      const steps = 8
      for (let i = 0; i <= steps; i++) {
        const p = path.getPoint(i / steps)
        const r = 0.0024 * (1 - 0.75 * (i / steps))
        for (let j = 0; j < 5; j++) {
          const b = (j / 5) * 2 * Math.PI
          position.push(p.x + Math.cos(b) * r, p.y + Math.sin(b) * r, p.z)
          normal.push(Math.cos(b), Math.sin(b), 0)
          uv.push(0.04, 0.5 + side * 0.2)
          aKind.push(2, i / steps, 0, 0)
          if (i < steps) {
            const k = from + i * 5
            s.index.push(k + j, k + ((j + 1) % 5), k + 5 + j, k + ((j + 1) % 5), k + 5 + ((j + 1) % 5), k + 5 + j)
          }
        }
      }
    }
  return s.build()
}

/** What a fin does: 0 sculls from the shoulder, 1 trails under the belly, 2 stands on the back, 3 is the tail, 4 hangs behind the vent. */
type FinKind = 0 | 1 | 2 | 3 | 4

/**
 * All the fins as one geometry. `position` is where a point rests, from its
 * hinge; `aHinge` the hinge and what kind it is; `uv` runs across the rays and
 * out along them.
 */
export function finGeometry() {
  const position: number[] = []
  const hinge: number[] = []
  const uv: number[] = []
  const side: number[] = []
  const index: number[] = []
  const sheet = (kind: FinKind, sgn: number, nu: number, nv: number, at: (u: number, v: number) => { p: THREE.Vector3; h: THREE.Vector3 }) => {
    const from = position.length / 3
    for (let i = 0; i <= nu; i++)
      for (let j = 0; j <= nv; j++) {
        const { p, h } = at(i / nu, j / nv)
        position.push(p.x, p.y, p.z)
        hinge.push(h.x, h.y, h.z, kind)
        uv.push(i / nu, j / nv)
        side.push(sgn)
        if (i < nu && j < nv) {
          const k = from + i * (nv + 1) + j
          index.push(k, k + 1, k + nv + 1, k + 1, k + nv + 2, k + nv + 1)
        }
      }
  }
  const mix = THREE.MathUtils.lerp
  for (const sgn of [-1, 1]) {
    // Breast fins: rounded paddles, longest a third of the way back from the leading edge.
    const shoulder = new THREE.Vector3(0.196, -0.03, sgn * 0.075)
    sheet(0, sgn, 18, 12, (u, v) => {
      const turn = mix(1.36, 0.16, Math.pow(u, 0.92))
      const long = 0.182 * (0.66 + 0.34 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.22 + u * 0.72)), 0.8)) * (1 - 0.34 * u * u)
      const r = long * v
      // Rays bow back towards their tips.
      const b = turn - 0.20 * v * v
      return { p: new THREE.Vector3(u * 0.018 + Math.cos(b) * r, -0.012 * v + 0.022 * Math.sin(Math.PI * u) * v, sgn * Math.sin(b) * r), h: shoulder }
    })
    const hip = new THREE.Vector3(0.415, -0.062, sgn * 0.04)
    sheet(1, sgn, 10, 8, (u, v) => {
      const b = mix(0.95, 0.1, u) - 0.15 * v * v
      const r = 0.108 * (0.75 + 0.25 * Math.sin(Math.PI * Math.min(1, 0.25 + u * 0.7))) * (1 - 0.3 * u) * v
      return { p: new THREE.Vector3(u * 0.012 + Math.cos(b) * r, -0.03 * v, sgn * Math.sin(b) * r), h: hip }
    })
  }
  // The back fin: tall at the front, a long low sail behind.
  sheet(2, 1, 30, 7, (u, v) => {
    const a = 0.318 + 0.29 * u
    const tall = 0.082 * (0.38 + 0.62 * Math.pow(1 - u, 1.5)) * THREE.MathUtils.smoothstep(u, -0.09, 0.06)
    return { p: new THREE.Vector3(0.62 * tall * v, tall * v, 0), h: new THREE.Vector3(a, BACK(a) - 0.004, 0) }
  })
  sheet(4, 1, 10, 6, (u, v) => {
    const a = 0.655 + 0.05 * u
    const tall = 0.075 * (1 - 0.5 * u)
    return { p: new THREE.Vector3(0.7 * tall * v, -tall * v, 0), h: new THREE.Vector3(a, -BELLY(a) + 0.004, 0) }
  })
  // The tail: two long lobes and a soft notch.
  sheet(3, 1, 30, 14, (u, v) => {
    const f = u * 2 - 1
    const turn = f * 0.74 * (1 - 0.12 * v)
    const long = mix(0.142, 0.226, Math.pow(Math.abs(f), 1.4)) * (1 - 0.16 * Math.pow(Math.abs(f), 8))
    const root = 0.762 - 0.012 * (1 - f * f)
    return { p: new THREE.Vector3(root + Math.cos(turn) * long * v, f * 0.036 + Math.sin(turn) * long * v, 0), h: new THREE.Vector3(0, 0, 0) }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute("aHinge", new THREE.Float32BufferAttribute(hinge, 4))
  g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

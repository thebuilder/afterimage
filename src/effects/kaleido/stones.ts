import * as THREE from "three"

/** Cut glass, each piece the space left between a handful of planes. */

/** xyz the way the plane faces, w how far it stands from the middle. */
type Plane = THREE.Vector4

export interface Cut {
  readonly planes: readonly Plane[]
  readonly geometry: THREE.BufferGeometry
  /** Its outline seen from above, for the tumbling. */
  readonly outline: readonly THREE.Vector2[]
}

/** As many planes as the shader has room for. */
export const MOST_PLANES = 26

export function solid(planes: Plane[]): Cut {
  const n = (p: Plane) => new THREE.Vector3(p.x, p.y, p.z)
  const corners: { at: THREE.Vector3; on: Set<number> }[] = []
  const m = new THREE.Matrix3()
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]]
        m.set(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
        if (Math.abs(m.determinant()) < 1e-4) continue
        const v = new THREE.Vector3(a.w, b.w, c.w).applyMatrix3(m.invert())
        if (planes.some((q) => n(q).dot(v) > q.w + 1e-4)) continue
        let hit = corners.find((o) => o.at.distanceToSquared(v) < 1e-7)
        if (!hit) corners.push((hit = { at: v, on: new Set() }))
        planes.forEach((q, x) => {
          if (Math.abs(n(q).dot(v) - q.w) < 2e-4) hit.on.add(x)
        })
      }
  const pos: number[] = []
  const nor: number[] = []
  planes.forEach((q, x) => {
    const face = corners.filter((c) => c.on.has(x)).map((c) => c.at)
    if (face.length < 3) return
    const z = n(q)
    const mid = face.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(face.length)
    const u = face[0].clone().sub(mid).normalize()
    const w = new THREE.Vector3().crossVectors(z, u)
    const turn = (v: THREE.Vector3) => Math.atan2(v.clone().sub(mid).dot(w), v.clone().sub(mid).dot(u))
    face.sort((a, b) => turn(a) - turn(b))
    for (let i = 1; i + 1 < face.length; i++)
      for (const v of [face[0], face[i], face[i + 1]]) {
        pos.push(v.x, v.y, v.z)
        nor.push(z.x, z.y, z.z)
      }
  })
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
  return { planes, geometry, outline: hull(corners.map((c) => new THREE.Vector2(c.at.x, c.at.y))) }
}

function hull(pts: THREE.Vector2[]) {
  const s = [...pts].sort((a, b) => a.x - b.x || a.y - b.y)
  const half = (list: THREE.Vector2[]) => {
    const h: THREE.Vector2[] = []
    for (const p of list) {
      while (h.length > 1 && (h[h.length - 1].x - h[h.length - 2].x) * (p.y - h[h.length - 2].y) - (h[h.length - 1].y - h[h.length - 2].y) * (p.x - h[h.length - 2].x) <= 1e-6) h.pop()
      h.push(p)
    }
    h.pop()
    return h
  }
  return [...half(s), ...half(s.reverse())]
}

const plane = (x: number, y: number, z: number, w: number): Plane => {
  const l = Math.hypot(x, y, z)
  return new THREE.Vector4(x / l, y / l, z / l, w / l)
}

/**
 * A stone cut from an outline: walls, one or two rows of slopes above and one
 * below. `sides` are the ways the walls face and how far out they stand.
 */
function cut(sides: readonly (readonly [angle: number, out: number])[], o: { wall: number; crown: number; top: number; under: number; deep: number; star?: boolean }): Cut {
  const planes: Plane[] = [plane(0, 0, 1, o.top), plane(0, 0, -1, o.deep)]
  sides.forEach(([a, d], i) => {
    const [c, s] = [Math.cos(a), Math.sin(a)]
    if (o.wall > 0) planes.push(plane(c, s, 0, d))
    // Each slope starts at the wall's edge.
    planes.push(plane(c, s, o.crown, d + o.crown * o.wall))
    if (o.under > 0) planes.push(plane(c, s, -o.under, d + o.under * o.wall))
    if (o.star) {
      const [b, e] = sides[(i + 1) % sides.length]
      const mid = a + (((b - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / 2
      const lean = o.crown * 1.75
      planes.push(plane(Math.cos(mid), Math.sin(mid), lean, ((d + e) / 2) * 0.93 + lean * o.wall * 1.35))
    }
  })
  return solid(planes)
}

const ring = (n: number, out = 1, turn = 0) => Array.from({ length: n }, (_, i) => [turn + (i / n) * Math.PI * 2, out] as const)

export const CUTS = {
  /** Eight sides and a point below, like a small diamond. */
  round: () => cut(ring(6), { wall: 0, crown: 1.25, top: 0.42, under: 1.35, deep: 0.62, star: true }),
  /** Long, with cut corners. */
  baguette: () =>
    cut(
      [
        [0, 1.45],
        [Math.PI / 4, 1.42],
        [Math.PI / 2, 0.78],
        [(3 * Math.PI) / 4, 1.42],
        [Math.PI, 1.45],
        [(5 * Math.PI) / 4, 1.42],
        [(3 * Math.PI) / 2, 0.78],
        [(7 * Math.PI) / 4, 1.42],
      ],
      { wall: 0, crown: 0.95, top: 0.36, under: 1.1, deep: 0.5 }
    ),
  triangle: () =>
    cut(
      ring(3, 0.72, Math.PI / 2).flatMap(([a, d]) => [
        [a, d] as const,
        [a + Math.PI / 3, 1.16] as const,
      ]),
      { wall: 0, crown: 1.1, top: 0.36, under: 1.2, deep: 0.5, star: true }
    ),
  kite: () =>
    cut(
      [
        [0.62, 0.86],
        [Math.PI - 0.62, 0.86],
        [Math.PI + 0.34, 0.8],
        [-0.34, 0.8],
      ],
      { wall: 0, crown: 1.1, top: 0.36, under: 1.25, deep: 0.5, star: true }
    ),
  square: () => cut(ring(4, 0.86, Math.PI / 4), { wall: 0, crown: 1.05, top: 0.38, under: 1.2, deep: 0.52, star: true }),
  /** A flat splinter of sheet glass, ground along its edges. */
  shard: (seed: number) => {
    const r = (i: number) => ((Math.sin(seed * 12.9 + i * 78.2) * 43758.5) % 1 + 1) % 1
    const n = 5
    return cut(
      Array.from({ length: n }, (_, i) => [((i + r(i) * 0.55) / n) * Math.PI * 2, 0.72 + r(i + 9) * 0.38] as const),
      { wall: 0, crown: 1.25, top: 0.32, under: 0, deep: 0.1, star: true }
    )
  },
}

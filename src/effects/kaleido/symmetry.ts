import * as THREE from "three"

/**
 * Three mirrors that lean together, square, sixty and thirty-six degrees apart.
 * What stands between them is seen a hundred and twenty times, and the pictures
 * close into a globe without a gap.
 */
const TURNS = 5

const M = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3()]
M[2].set(-0.5, -Math.cos(Math.PI / TURNS), 0)
M[2].z = Math.sqrt(1 - M[2].lengthSq())

const facing = M.map((m) => new THREE.Vector4(m.x, m.y, m.z, 1))
/** Where the three planes are equally far away: the middle of the cell. */
const middle = (() => {
  const [, b, c] = facing
  const z = (1 - b.x - c.x - c.y) / c.z
  return new THREE.Vector3(1, 1, z).normalize()
})()

const across = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), middle).normalize()
const up = new THREE.Vector3().crossVectors(middle, across)
/** From the cell's own axes, z pointing out of the globe, to the globe's. */
export const CELL = new THREE.Matrix4().makeBasis(across, up, middle)

/** The mirrors as seen from the cell, their normals pointing in. */
export const MIRRORS = M.map((m) => m.clone().applyMatrix4(CELL.clone().transpose()))

/** Corners of the cell's floor, at height 1. */
export const CORNERS = [
  [0, 1],
  [1, 2],
  [2, 0],
].map(([i, j]) => {
  const v = new THREE.Vector3().crossVectors(MIRRORS[i], MIRRORS[j])
  return new THREE.Vector2(v.x / v.z, v.y / v.z)
})

/** How far the cell's floor reaches from its middle at height 1, to the nearest mirror and to the furthest corner. */
export const INNER = Math.min(...MIRRORS.map((m) => m.z / Math.hypot(m.x, m.y)))
export const OUTER = Math.max(...CORNERS.map((c) => c.length()))

/** Every picture of the cell: the cell itself, then all that the mirrors make of it. */
export const IMAGES: THREE.Matrix4[] = (() => {
  const flips = M.map((m) => new THREE.Matrix4().set(1 - 2 * m.x * m.x, -2 * m.x * m.y, -2 * m.x * m.z, 0, -2 * m.y * m.x, 1 - 2 * m.y * m.y, -2 * m.y * m.z, 0, -2 * m.z * m.x, -2 * m.z * m.y, 1 - 2 * m.z * m.z, 0, 0, 0, 0, 1))
  const key = (m: THREE.Matrix4) => m.elements.map((x) => Math.round(x * 100) + 0).join()
  const all = [new THREE.Matrix4()]
  const seen = new Set([key(all[0])])
  for (let i = 0; i < all.length; i++)
    for (const f of flips) {
      const g = all[i].clone().multiply(f)
      const k = key(g)
      if (seen.has(k)) continue
      seen.add(k)
      all.push(g)
    }
  return all.map((g) => g.multiply(CELL))
})()

const p = new THREE.Vector3()
/** Follows a direction in the globe's axes back through the mirrors, to the cell's floor at height 1. */
export function fold(dir: THREE.Vector3, out: THREE.Vector2) {
  p.copy(dir)
  for (let i = 0; i < 24; i++) {
    const m = M[i % 3]
    const d = p.dot(m)
    if (d < 0) p.addScaledVector(m, -2 * d)
  }
  p.applyMatrix4(CELL_BACK)
  return out.set(p.x / p.z, p.y / p.z)
}
const CELL_BACK = CELL.clone().transpose()

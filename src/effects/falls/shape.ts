import * as THREE from "three"
import { fbm3, noise3 } from "./noise"

/** The shape of the cave: its wall, an arch with rock hung on it, and its floor. */

/** The plain arch: a from 0 (right foot) to 1 (left foot) over the roof, z back from the mouth. Point, then cosine and sine. */
function arch(a: number, z: number): [number, number, number, number] {
  const th = -0.12 + a * (Math.PI + 0.24)
  const c = Math.cos(th)
  const s = Math.sin(th)
  const W = 5.7 + Math.max(z, 0) * 0.12
  const H = 5.3 + Math.max(z, 0) * 0.05
  const p = 0.8
  const x = c * Math.pow(c * c + 0.02, (p - 1) / 2) * W
  const y = Math.sign(s) * Math.pow(Math.abs(s), p) * H - 0.3
  return [x, y, c, s]
}

/** How far the rock stands in from the plain arch at a point of it. */
export function relief(a: number, z: number) {
  const [bx, by, , s] = arch(a, z)
  // Big shoulders of rock, then beds that step in and out, then lumps.
  const big = (fbm3(bx * 0.33 + 4, by * 0.4, z * 0.36, 3) - 0.42) * 3.4 * (s > 0 ? 0.3 + 0.7 * THREE.MathUtils.smoothstep(Math.abs(bx + 0.2), 0.3, 2.2) : 1)
  const w = by * 2.1 + noise3(bx * 0.5, by * 0.3, z * 0.5) * 2.5
  const fr = w - Math.floor(w)
  const step = (Math.floor(w) + THREE.MathUtils.smoothstep(fr, 0, 0.6)) * 0.35 - w * 0.35
  const lump = (fbm3(bx * 1.5, by * 1.9, z * 1.5 + 8, 5) - 0.5) * 1.1
  // Rock hangs lower here and there along the roof.
  const hang = Math.pow(Math.max(0, fbm3(bx * 0.9 + 9, 2, z * 0.8, 4) - 0.42), 1.5) * 4.2 * (0.25 + 0.75 * THREE.MathUtils.smoothstep(Math.abs(bx + 0.2), 0.4, 2.4)) * Math.max(0, s - 0.55)
  const rough = (fbm3(bx * 5, by * 5, z * 5, 3) - 0.5) * 0.24
  return Math.max(-0.7, big) + step * 0.8 + lump * 0.7 + hang + rough
}

/** Point on the cave wall, given how far the rock stands in there. */
function wallPoint(a: number, z: number, d: number, out = new THREE.Vector3()) {
  const [x, y, c, s] = arch(a, z)
  return out.set(x - c * d, y - s * d, z)
}

export const wall = (a: number, z: number, out?: THREE.Vector3) => wallPoint(a, z, relief(a, z), out)

/** Steps across and back in the two meshes. */
export const WALL_GRID = [520, 190] as const
export const FLOOR_GRID = [260, 200] as const
/** The wall's points stand closer together near the mouth. */
export const wallZ = (v: number) => -1.1 + Math.pow(v, 1.35) * 11.5

/** The floor's heights on a square grid, shared by the mesh and by the pool that has to know where the stones are. */
export const FLOOR_N = 288

function sampleFloor(a: Float32Array, x: number, z: number) {
  const N = FLOOR_N
  const u = Math.min(N - 1.001, Math.max(0, (x / 15 + 0.5) * N - 0.5))
  const v = Math.min(N - 1.001, Math.max(0, ((z + 0.5) / 11) * N - 0.5))
  const i = Math.floor(u)
  const j = Math.floor(v)
  const k = j * N + i
  const top = a[k] + (a[k + 1] - a[k]) * (u - i)
  const low = a[k + N] + (a[k + N + 1] - a[k + N]) * (u - i)
  return top + (low - top) * (v - j)
}

/** Point on the floor, more of them near the mouth. */
function floorPoint(floor: Float32Array, u: number, v: number, out: THREE.Vector3) {
  const x = (u - 0.5) * 15
  const z = -0.5 + Math.pow(v, 1.3) * 11
  return out.set(x, sampleFloor(floor, x, z), z)
}

/** A sheet of (nu + 1) x (nv + 1) points, without its normals. */
function sheet([nu, nv]: readonly [number, number], at: (u: number, v: number, k: number, out: THREE.Vector3) => THREE.Vector3, flip: boolean) {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3)
  const p = new THREE.Vector3()
  for (let j = 0, k = 0; j <= nv; j++) for (let i = 0; i <= nu; i++, k++) at(i / nu, j / nv, k, p).toArray(pos, k * 3)
  const idx = new Uint32Array(nu * nv * 6)
  for (let j = 0, n = 0; j < nv; j++)
    for (let i = 0; i < nu; i++, n += 6) {
      const a = j * (nu + 1) + i
      const b = a + 1
      const c = a + nu + 1
      const d = c + 1
      idx.set(flip ? [a, b, c, b, d, c] : [a, c, b, b, c, d], n)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  return g
}

export const wallSheet = (d: Float32Array) => sheet(WALL_GRID, (u, v, k, o) => wallPoint(u, wallZ(v), d[k], o), true)
export const floorSheet = (heights: Float32Array) => sheet(FLOOR_GRID, (u, v, _k, o) => floorPoint(heights, u, v, o), false)

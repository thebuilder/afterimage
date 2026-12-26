import * as THREE from "three"
import type { Bake } from "@/lib/baked"
import { fbm3, noise3 } from "./noise"
import { FLOOR_GRID, FLOOR_N, floorSheet, relief, WALL_GRID, wallSheet, wallZ } from "./shape"

/** The cave's stones and hollows: a second of noise that is the same every time. */

/** One stone set by hand, for the near corners. */
function stone(x: number, z: number, cx: number, cz: number, r: number, h: number, a: number) {
  const wx = x + (noise3(x * 1.6, 3, z * 1.6) - 0.5) * r * 0.7 + (noise3(x * 4.5, 5, z * 4.5) - 0.5) * r * 0.26 - cx
  const wz = z + (noise3(x * 1.6, 8, z * 1.6) - 0.5) * r * 0.7 + (noise3(x * 4.5, 11, z * 4.5) - 0.5) * r * 0.26 - cz
  const u = (wx * Math.cos(a) + wz * Math.sin(a)) / r
  const v = (wz * Math.cos(a) - wx * Math.sin(a)) / (r * 0.75)
  const e = Math.pow(Math.abs(u), 2.1) + Math.pow(Math.abs(v), 2.1)
  return e < 1 ? Math.pow(1 - e, 0.62) * (h + 0.3) * (1 + u * 0.2) : 0
}

// Rounded stones, one to a cell where there is one at all: worn domes, squashed and turned.
function boulders(x: number, z: number, cell: number, k: number, chance: number) {
  const wx = x + (noise3(x * 1.1, k, z * 1.1) - 0.5) * cell * 0.5 + (noise3((x * 6) / cell, k + 3, (z * 6) / cell) - 0.5) * cell * 0.16
  const wz = z + (noise3(x * 1.1, k + 9, z * 1.1) - 0.5) * cell * 0.5 + (noise3((x * 6) / cell, k + 13, (z * 6) / cell) - 0.5) * cell * 0.16
  const cx = Math.floor(wx / cell)
  const cz = Math.floor(wz / cell)
  let best = 0
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const gx = cx + i
      const gz = cz + j
      const h = (n: number) => noise3(gx * 7 + n * 13, k * 5, gz * 7 + n * 3)
      if (h(1) > chance) continue
      const a = h(2) * 3.1
      const dx = wx - (gx + 0.25 + 0.5 * h(3)) * cell
      const dz = wz - (gz + 0.25 + 0.5 * h(4)) * cell
      const r = cell * (0.42 + 0.24 * h(5))
      // None that would only just break the surface, and none cut by the falling water.
      if (k < 3 && r * (0.7 + 0.5 * h(7)) < 0.66) continue
      if ((gz + 0.25 + 0.5 * h(4)) * cell - (k === 3 ? 5 : 0) < r + 0.35) continue
      const u = (dx * Math.cos(a) + dz * Math.sin(a)) / r
      const v = (dz * Math.cos(a) - dx * Math.sin(a)) / (r * (0.62 + 0.3 * h(6)))
      const e = Math.pow(Math.abs(u), 2.1) + Math.pow(Math.abs(v), 2.1)
      if (e < 1) best = Math.max(best, Math.pow(1 - e, 0.58) * r * (0.7 + 0.5 * h(7)) * (1 + u * 0.22))
    }
  return best
}

function rawFloor(x: number, z: number) {
  const side = Math.pow(Math.abs(x) / 5.4, 3) * 1.1
  // Fallen boulders, three sizes, thick along the walls and few in the open water.
  const edge = THREE.MathUtils.smoothstep(Math.abs(x + 0.6), 1.6, 4.6)
  const right = THREE.MathUtils.smoothstep(x, 0.8, 3.4)
  const b = Math.max(
    boulders(x, z, 1.9, 1, 0.85 * edge * edge + 0.15 * right),
    boulders(x + 3, z, 0.95, 2, 0.62 * edge),
    boulders(x, z + 5, 0.42, 3, side > 0.42 ? 0.7 : 0),
    stone(x, z, -4.35, 1.75, 1.0, 1.05, 0.5),
    stone(x, z, -3.55, 2.7, 0.62, 0.5, 1.3),
    stone(x, z, -4.75, 3.35, 0.95, 0.95, 2.2),
    stone(x, z, -3.45, 1.15, 0.45, 0.3, 0.2),
    stone(x, z, -2.35, 6.9, 0.85, 0.7, 0.4),
    stone(x, z, -3.2, 5.7, 0.8, 0.85, 1.9),
    stone(x, z, -0.95, 7.0, 0.6, 0.5, 2.3),
    stone(x, z, 1.15, 7.5, 0.55, 0.45, 0.4),
    stone(x, z, 2.75, 6.7, 0.8, 0.85, 0.9)
  )
  return -0.42 + side + b + (fbm3(x * 2.2, 9, z * 2.2, 3) - 0.5) * 0.22
}

/** The floor on a grid, worn smooth. */
function floorGrid() {
  const N = FLOOR_N
  let a = new Float32Array(N * N)
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) a[j * N + i] = rawFloor(((i + 0.5) / N - 0.5) * 15, ((j + 0.5) / N) * 11 - 0.5)
  for (let pass = 0; pass < 3; pass++) {
    const b = new Float32Array(N * N)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const at = (di: number, dj: number) => a[Math.min(N - 1, Math.max(0, j + dj)) * N + Math.min(N - 1, Math.max(0, i + di))]
        b[j * N + i] = 0.25 * at(0, 0) + 0.125 * (at(1, 0) + at(-1, 0) + at(0, 1) + at(0, -1)) + 0.0625 * (at(1, 1) + at(-1, 1) + at(1, -1) + at(-1, -1))
      }
    a = b
  }
  return a
}

/** Hollows darken: compare each point with its neighbours along the normal. */
function openness(g: THREE.BufferGeometry, [nu, nv]: readonly [number, number]) {
  g.computeVertexNormals()
  const p = g.attributes.position
  const n = g.attributes.normal
  const ao = new Float32Array(p.count)
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const k = j * (nu + 1) + i
      let s = 0
      let c = 0
      for (const r of [3, 7])
        for (const [di, dj] of [[r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, -r], [r, -r], [-r, r]]) {
          const ii = Math.min(nu, Math.max(0, i + di))
          const jj = Math.min(nv, Math.max(0, j + dj))
          const q = jj * (nu + 1) + ii
          const dx = p.getX(q) - p.getX(k)
          const dy = p.getY(q) - p.getY(k)
          const dz = p.getZ(q) - p.getZ(k)
          const l = Math.hypot(dx, dy, dz) || 1
          s += Math.max(0, (dx * n.getX(k) + dy * n.getY(k) + dz * n.getZ(k)) / l)
          c++
        }
      ao[k] = Math.max(0.12, 1 - (s / c) * 2.1)
    }
  return ao
}

export default function bake(): Record<string, Bake> {
  const [nu, nv] = WALL_GRID
  const rock = new Float32Array((nu + 1) * (nv + 1))
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) rock[j * (nu + 1) + i] = relief(i / nu, wallZ(j / nv))
  const floor = floorGrid()
  return {
    floor: { data: floor, bits: 13, row: FLOOR_N },
    floorAo: { data: openness(floorSheet(floor), FLOOR_GRID), bits: 7, row: FLOOR_GRID[0] + 1 },
    wall: { data: rock, bits: 13, row: nu + 1 },
    wallAo: { data: openness(wallSheet(rock), WALL_GRID), bits: 7, row: nu + 1 },
  }
}

import * as THREE from "three"

/** The silks: grids of particles held by distance constraints, and the air that moves them. */

export type Wind = (x: number, y: number, z: number, t: number, out: Float32Array) => void

/** How long the cloth has hung in the draught when the scene opens. `settled.bake.ts` lets it. */
export const SETTLED_S = 1.5

/**
 * A draught from the windows: a steady push toward the room with slow gusts
 * that roll along the row, and small eddies so no two panels move alike.
 */
export function draught(x: number, y: number, t: number, k: number, out: Float32Array) {
  const g = 0.55 + 0.45 * Math.sin(t * 0.37 - x * 0.35) * Math.sin(t * 0.13 + 1.7) + 0.25 * Math.sin(t * 1.1 - x * 0.9 + y * 0.4)
  out[0] = 0.1 * Math.sin(t * 0.29 + y * 0.6 + x)
  out[1] = 0.05 * Math.sin(t * 0.5 + x * 2.0)
  out[2] = (0.22 + 0.5 * Math.max(0, g)) * k
}

export const C = 28 // particles across
const R = 58 // particles down
export const PANEL_W = 1.12
const PANEL_L = 3.75
export const RAIL_Y = 4.75
export const SPACING = 1.36
const PLEAT = 0.22
export const RING_COLS = [0, 9, 18, 27]

export class Cloth {
  n = C * R
  pos = new Float32Array(C * R * 3)
  prev = new Float32Array(C * R * 3)
  rest = new Float32Array(C * R * 3)
  inv = new Float32Array(C * R)
  nrm = new Float32Array(C * R * 3)
  cons: Int32Array
  len: Float32Array
  stiff: Float32Array
  share: Float32Array
  tetherPin: Int32Array
  tetherLen: Float32Array
  geo: THREE.BufferGeometry

  constructor(x0: number, z0: number, col: number) {
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        // The top is gathered over the pole in deep pleats that open downward.
        const x = x0 + (i / (C - 1) - 0.5) * PANEL_W * (0.86 + 0.14 * Math.min(1, j / 10))
        const y = RAIL_Y - (j / (R - 1)) * PANEL_L
        const u = i / (C - 1)
        const fold = Math.sin(u * Math.PI * (8 + (col % 2)) + col * 2 + 0.7 * Math.sin(u * 5 + col)) + 0.35 * Math.sin(u * Math.PI * 3 + col)
        const z = z0 + fold * (j === 0 ? 0.045 : 0.062 + 0.030 * Math.min(1, j / 20))
        this.pos.set([x, y, z], k * 3)
        this.prev.set([x, y, z], k * 3)
        this.rest.set([x, y, z0], k * 3)
        this.inv[k] = j === 0 ? 0 : 1
      }
    const c: number[] = []
    const s: number[] = []
    const add = (a: number, b: number, k: number) => {
      c.push(a, b)
      s.push(k)
    }
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        if (i + 1 < C) add(k, k + 1, 1)
        if (j + 1 < R) add(k, k + C, 1)
        if (i + 1 < C && j + 1 < R) add(k, k + C + 1, 0.6)
        if (i > 0 && j + 1 < R) add(k, k + C - 1, 0.6)
        if (i + 2 < C) add(k, k + 2, PLEAT)
        if (j + 2 < R) add(k, k + 2 * C, 0.12)
      }
    // Long-range tethers: no point may fall further from its nearest ring than the cloth allows.
    this.tetherPin = new Int32Array(this.n)
    this.tetherLen = new Float32Array(this.n)
    for (let k = 0; k < this.n; k++) {
      let best = 0
      let bd = Infinity
      for (const i of RING_COLS) {
        const d = Math.hypot(this.rest[k * 3] - this.rest[i * 3], this.rest[k * 3 + 1] - this.rest[i * 3 + 1])
        if (d < bd) {
          bd = d
          best = i
        }
      }
      this.tetherPin[k] = best
      this.tetherLen[k] = bd * 1.02 + 0.01
    }
    // Kept as places in `pos`, three numbers to a point.
    this.cons = new Int32Array(c.map((k) => k * 3))
    this.stiff = new Float32Array(s)
    this.len = new Float32Array(s.length)
    // How the correction is shared: none for a pinned end, all of it for the other.
    this.share = new Float32Array(c.map((k, i) => (this.inv[k] * s[i >> 1]) / Math.max(1, this.inv[k] + this.inv[c[i ^ 1]])))
    for (let q = 0; q < s.length; q++) {
      const a = this.cons[q * 2]
      const b = this.cons[q * 2 + 1]
      this.len[q] = Math.hypot(this.pos[a] - this.pos[b], this.pos[a + 1] - this.pos[b + 1], this.pos[a + 2] - this.pos[b + 2])
    }
    // Geometry.
    const uv = new Float32Array(C * R * 2)
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        uv[k * 2] = i / (C - 1)
        uv[k * 2 + 1] = 1 - j / (R - 1)
      }
    const idx: number[] = []
    for (let j = 0; j < R - 1; j++)
      for (let i = 0; i < C - 1; i++) {
        const k = j * C + i
        idx.push(k, k + C, k + 1, k + 1, k + C, k + C + 1)
      }
    this.geo = new THREE.BufferGeometry()
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute("normal", new THREE.BufferAttribute(this.nrm, 3).setUsage(THREE.DynamicDrawUsage))
    this.geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2))
    this.geo.setIndex(idx)
    this.updateNormals()
  }

  /** Take up a shape worked out before, moving as it was. */
  settle(pos: Float32Array, move: Float32Array, from: number) {
    this.pos.set(pos.subarray(from, from + this.pos.length))
    for (let i = 0; i < this.pos.length; i++) this.prev[i] = this.pos[i] - move[from + i]
    this.updateNormals()
  }

  updateNormals() {
    this.geo.computeVertexNormals()
    ;(this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  step(dt: number, t: number, wind: Wind, gust: { p: THREE.Vector3; v: THREE.Vector3; k: number }) {
    const p = this.pos
    const o = this.prev
    const nr = this.geo.attributes.normal.array as Float32Array
    const w = new Float32Array(3)
    const damp = 0.985
    for (let k = 0; k < this.n; k++) {
      if (this.inv[k] === 0) continue
      const a = k * 3
      const vx = (p[a] - o[a]) / dt
      const vy = (p[a + 1] - o[a + 1]) / dt
      const vz = (p[a + 2] - o[a + 2]) / dt
      wind(p[a], p[a + 1], p[a + 2], t, w)
      if (gust.k > 0) {
        const dx = p[a] - gust.p.x
        const dy = p[a + 1] - gust.p.y
        const f = gust.k * Math.exp(-(dx * dx + dy * dy) / 0.5)
        w[0] += gust.v.x * f
        w[1] += gust.v.y * f
        w[2] += gust.v.z * f
      }
      // Air pushes along the normal, in proportion to how fast it meets the cloth.
      const nx = nr[a]
      const ny = nr[a + 1]
      const nz = nr[a + 2]
      const rel = (w[0] - vx) * nx + (w[1] - vy) * ny + (w[2] - vz) * nz
      const ax = nx * rel * 7 + (w[0] - vx) * 0.25
      const ay = ny * rel * 7 + (w[1] - vy) * 0.25 - 9.8
      const az = nz * rel * 7 + (w[2] - vz) * 0.25
      const x = p[a]
      const y = p[a + 1]
      const z = p[a + 2]
      p[a] = x + (x - o[a]) * damp + ax * dt * dt
      p[a + 1] = y + (y - o[a + 1]) * damp + ay * dt * dt
      p[a + 2] = z + (z - o[a + 2]) * damp + az * dt * dt
      o[a] = x
      o[a + 1] = y
      o[a + 2] = z
    }
  }

  solve(iters: number) {
    const p = this.pos
    const cons = this.cons
    const len = this.len
    const stiff = this.stiff
    const share = this.share
    const inv = this.inv
    const m = len.length
    for (let it = 0; it < iters; it++) {
      for (let q = 0; q < m; q++) {
        const wa = share[q * 2]
        const wb = share[q * 2 + 1]
        const a = cons[q * 2]
        const b = cons[q * 2 + 1]
        const ax = p[a]
        const ay = p[a + 1]
        const az = p[a + 2]
        const bx = p[b]
        const by = p[b + 1]
        const bz = p[b + 2]
        const dx = bx - ax
        const dy = by - ay
        const dz = bz - az
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9
        // Silk barely stretches but folds freely: stretch is corrected, squash only softly.
        let diff = (d - len[q]) / d
        // The pleats are pressed in, so the skip-one ones push back too.
        if (diff < 0 && stiff[q] !== PLEAT) diff *= 0.12
        const ka = diff * wa
        const kb = diff * wb
        p[a] = ax + dx * ka
        p[a + 1] = ay + dy * ka
        p[a + 2] = az + dz * ka
        p[b] = bx - dx * kb
        p[b + 1] = by - dy * kb
        p[b + 2] = bz - dz * kb
      }
    }
    // Tethers, then the floor.
    for (let k = 0; k < this.n; k++) {
      if (inv[k] === 0) continue
      const a = k * 3
      const b = this.tetherPin[k] * 3
      const dx = p[a] - p[b]
      const dy = p[a + 1] - p[b + 1]
      const dz = p[a + 2] - p[b + 2]
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const lim = this.tetherLen[k]
      if (d > lim) {
        const s = lim / d
        p[a] = p[b] + dx * s
        p[a + 1] = p[b + 1] + dy * s
        p[a + 2] = p[b + 2] + dz * s
      }
      if (p[a + 1] < 0.01) p[a + 1] = 0.01
    }
  }
}

/** The row as it is hung, before the air gets to it. */
export function hang(): Cloth[] {
  return Array.from({ length: 5 }, (_, i) => new Cloth((i - 2) * SPACING, (i % 2 === 0 ? 0.08 : -0.08) + (i === 2 ? 0.05 : 0), i))
}

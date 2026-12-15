/**
 * The water and the snow inside the globe, in the globe's own frame (origin at
 * the centre of the glass, radius 1). Shaking the globe does not move the
 * water with it: the change in the globe's velocity goes into the water as a
 * slosh, a slow lingering swirl and some turbulence, and each flake is carried
 * toward the water's velocity while it sinks. Flakes settle on the snowy mound
 * and on the roofs, and lift again when the water moving past them is quick
 * enough.
 */

export const R_IN = 0.955

/** A box in the village that snow can land on: centre x, z, half sizes, top height. */
export interface Roof {
  x: number
  z: number
  hx: number
  hz: number
  top: number
  /** Ridge rise above `top` at the middle, along x. */
  ridge: number
  /** Rotation about y. */
  rot: number
}

export function groundY(x: number, z: number) {
  const r2 = (x * x + z * z) / (0.8 * 0.8)
  return -0.6 + 0.13 * Math.max(0, 1 - r2) + 0.012 * Math.sin(x * 9.1 + 1.3) * Math.sin(z * 7.7 + 0.4)
}

export class Snow {
  readonly n: number
  readonly p: Float32Array
  readonly v: Float32Array
  /** 1 while resting on the ground or a roof. */
  readonly rest: Uint8Array
  readonly sink: Float32Array
  readonly lift: Float32Array
  readonly axis: Float32Array
  readonly ang: Float32Array
  readonly spin: Float32Array
  /** Each flake reads the eddies at its own offset, so settling flakes never gather into columns. */
  readonly eddy: Float32Array
  /** Slosh velocity, swirl (angular velocity), turbulence energy. */
  readonly slosh = [0, 0, 0]
  readonly swirl = [0, 0, 0]
  energy = 0
  private roofs: Roof[]
  private seed = 1

  constructor(n: number, roofs: Roof[]) {
    this.n = n
    this.roofs = roofs
    this.p = new Float32Array(n * 3)
    this.v = new Float32Array(n * 3)
    this.rest = new Uint8Array(n)
    this.sink = new Float32Array(n)
    this.lift = new Float32Array(n)
    this.axis = new Float32Array(n * 3)
    this.ang = new Float32Array(n)
    this.spin = new Float32Array(n)
    this.eddy = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      // Somewhere in the water above the ground.
      let x = 0, y = 0, z = 0
      do {
        x = this.rnd() * 2 - 1
        y = this.rnd() * 2 - 1
        z = this.rnd() * 2 - 1
      } while (x * x + y * y + z * z > R_IN * R_IN * 0.92 || y < this.floor(x, z) + 0.02)
      this.p.set([x, y, z], i * 3)
      // Most flakes drift down slowly; the glitter, last in the list, a little quicker.
      const glitter = i > n * 0.84
      this.sink[i] = (glitter ? 0.085 : 0.05) * (0.6 + 0.8 * this.rnd())
      this.lift[i] = 0.12 + 0.2 * this.rnd()
      let ax = this.rnd() - 0.5, ay = this.rnd() - 0.5, az = this.rnd() - 0.5
      const l = Math.hypot(ax, ay, az) || 1
      ax /= l; ay /= l; az /= l
      this.axis.set([ax, ay, az], i * 3)
      this.ang[i] = this.rnd() * 6.28
      this.spin[i] = (this.rnd() - 0.5) * 7
      this.eddy.set([this.rnd() * 2.4, this.rnd() * 2.4, this.rnd() * 2.4], i * 3)
    }
  }

  rnd() {
    // Mulberry32: the same snow every time.
    let t = (this.seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Height a flake comes to rest at: the mound, or a roof it is over. */
  floor(x: number, z: number) {
    let h = groundY(x, z)
    for (const b of this.roofs) {
      const c = Math.cos(b.rot), s = Math.sin(b.rot)
      const dx = x - b.x, dz = z - b.z
      const lx = c * dx - s * dz
      const lz = s * dx + c * dz
      if (Math.abs(lx) < b.hx && Math.abs(lz) < b.hz) {
        const top = b.top + b.ridge * (1 - Math.abs(lz) / b.hz)
        if (top > h) h = top
      }
    }
    return h
  }

  /** Water velocity at a point. */
  flow(x: number, y: number, z: number, t: number, out: number[], ex = 0, ey = 0, ez = 0) {
    const r2 = x * x + y * y + z * z
    const s = Math.max(0, 1 - r2)
    const [sx, sy, sz] = this.slosh
    const [wx, wy, wz] = this.swirl
    let ux = sx * s + (wy * z - wz * y)
    let uy = sy * s + (wz * x - wx * z)
    let uz = sz * s + (wx * y - wy * x)
    // Two octaves of a divergence-free (curl of sines) eddy field.
    const e = this.energy
    if (e > 0.002) {
      x += ex
      y += ey
      z += ez
      for (let o = 0; o < 2; o++) {
        const a = o ? 5.3 : 2.6
        const b = o ? 4.7 : 2.2
        const k = (o ? 0.35 : 0.65) * e
        const t1 = t * 1.3 + o * 1.7, t2 = t * 0.93 + 0.4, t3 = t * 1.11 + 2.1 + o, t4 = t * 0.87 + 1.3, t5 = t * 1.21 + 3.3, t6 = t * 1.03 + 0.9 + o
        const sAy = Math.sin(a * y + t1), cAy = Math.cos(a * y + t1)
        const sBz = Math.sin(b * z + t2), cBz = Math.cos(b * z + t2)
        const sAz = Math.sin(a * z + t3), cAz = Math.cos(a * z + t3)
        const sBx = Math.sin(b * x + t4), cBx = Math.cos(b * x + t4)
        const sAx = Math.sin(a * x + t5), cAx = Math.cos(a * x + t5)
        const sBy = Math.sin(b * y + t6), cBy = Math.cos(b * y + t6)
        ux += k * (-b * sAx * sBy - a * cAz * cBx)
        uy += k * (-b * sAy * sBz - a * cAx * cBy)
        uz += k * (-b * sAz * sBx - a * cAy * cBz)
      }
    }
    out[0] = ux
    out[1] = uy
    out[2] = uz
    return out
  }

  /**
   * `dv` is the change in the globe's velocity this step, in the globe frame;
   * `gx, gy, gz` the way down in the globe frame (it tilts as you shake).
   */
  step(dt: number, t: number, dv: number[], gx: number, gy: number, gz: number) {
    const dvl = Math.hypot(dv[0], dv[1], dv[2])
    const ks = Math.exp(-dt * 1.6)
    const kw = Math.exp(-dt * 0.32)
    const ke = Math.exp(-dt * 0.55)
    for (let a = 0; a < 3; a++) this.slosh[a] = this.slosh[a] * ks - dv[a] * 0.85
    // The slosh hits the glass and rolls over: a swirl about the axis across
    // the shake, and some spin about the vertical.
    this.swirl[0] = this.swirl[0] * kw + dv[2] * 1.1
    this.swirl[1] = this.swirl[1] * kw + dvl * 0.55 * (this.swirl[1] >= 0 ? 1 : -1)
    this.swirl[2] = this.swirl[2] * kw - dv[0] * 1.1
    const wl = Math.hypot(this.swirl[0], this.swirl[1], this.swirl[2])
    if (wl > 2.4) for (let a = 0; a < 3; a++) this.swirl[a] *= 2.4 / wl
    const sl = Math.hypot(this.slosh[0], this.slosh[1], this.slosh[2])
    if (sl > 1.6) for (let a = 0; a < 3; a++) this.slosh[a] *= 1.6 / sl
    this.energy = Math.min(1.4, this.energy * ke + dvl * 0.8)

    const u = [0, 0, 0]
    const { p, v, rest, n } = this
    for (let i = 0; i < n; i++) {
      const o = i * 3
      let x = p[o], y = p[o + 1], z = p[o + 2]
      this.flow(x, y, z, t, u, this.eddy[o], this.eddy[o + 1], this.eddy[o + 2])
      if (rest[i]) {
        const sp = Math.hypot(u[0], u[1], u[2])
        if (sp < this.lift[i]) continue
        rest[i] = 0
        y += 0.012
        v[o] = u[0]
        v[o + 1] = u[1] + 0.05
        v[o + 2] = u[2]
      }
      const sk = this.sink[i]
      // Close to a tracer, with a little flutter of its own so flakes never
      // line up along the eddies.
      const kd = 1 - Math.exp(-dt * (9 + 30 * sk))
      const jit = 0.05 * Math.sqrt(dt)
      v[o] += (this.rnd() - 0.5) * jit
      v[o + 2] += (this.rnd() - 0.5) * jit
      v[o] += (u[0] + gx * sk - v[o]) * kd
      v[o + 1] += (u[1] + gy * sk - v[o + 1]) * kd
      v[o + 2] += (u[2] + gz * sk - v[o + 2]) * kd
      x += v[o] * dt
      y += v[o + 1] * dt
      z += v[o + 2] * dt
      // The glass: slide along it.
      const r = Math.hypot(x, y, z)
      if (r > R_IN) {
        const nx = x / r, ny = y / r, nz = z / r
        x = nx * R_IN
        y = ny * R_IN
        z = nz * R_IN
        const vn = v[o] * nx + v[o + 1] * ny + v[o + 2] * nz
        if (vn > 0) {
          v[o] -= vn * nx
          v[o + 1] -= vn * ny
          v[o + 2] -= vn * nz
        }
      }
      const f = this.floor(x, z) + 0.004
      if (y < f) {
        y = f
        // Settle if it is drifting down slowly; a fast one skids along.
        if (v[o + 1] > -0.4 && Math.hypot(u[0], u[1], u[2]) < this.lift[i]) {
          rest[i] = 1
          v[o] = v[o + 1] = v[o + 2] = 0
        } else v[o + 1] = Math.max(v[o + 1], 0)
      }
      p[o] = x
      p[o + 1] = y
      p[o + 2] = z
      this.ang[i] += this.spin[i] * dt * Math.min(1, 0.25 + Math.hypot(v[o], v[o + 1], v[o + 2]) * 6)
    }
  }

  /** Share of flakes still in the water. */
  airborne() {
    let c = 0
    for (let i = 0; i < this.n; i++) c += this.rest[i] ? 0 : 1
    return c / this.n
  }
}

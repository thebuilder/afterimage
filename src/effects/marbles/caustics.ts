import * as THREE from "three"
import { breathe } from "@/lib/breathe"

/**
 * The light a glass ball throws on the table, traced once at load.
 *
 * Parallel sun rays enter a unit sphere, refract in and out (three indices,
 * so the edge splits into colour) and land on the floor. The hits are binned
 * into a small irradiance map per ball height, measured against plain sun on
 * the floor (1 = as bright as the sunlit wood). The frame: the sun lies in
 * the +z half, light travels toward -z and down; floor coordinates are in
 * ball radii from the point where the ray through the centre lands.
 *
 * A second map keeps, per texel, the mean middle of the rays' paths through
 * the glass and how tightly they agree, so the shader can test the cat's eye
 * vanes along that path and let them cut moving shadows into the spot.
 */

/** Ball centre heights above the floor, in radii: resting, then hopping. */
export const CAUSTIC_HEIGHTS = [1, 1.35, 1.8, 2.6, 4.4]
const CAUSTIC_RES = 128
const IORS = [1.508, 1.52, 1.536]

interface CausticMaps {
  light: THREE.DataArrayTexture
  path: THREE.DataArrayTexture
  /** Half extents (x, z) of each slice's square, in radii. */
  extent: THREE.Vector2[]
}

function refract(ix: number, iy: number, iz: number, nx: number, ny: number, nz: number, eta: number, out: number[]): boolean {
  const ci = -(ix * nx + iy * ny + iz * nz)
  const k = 1 - eta * eta * (1 - ci * ci)
  if (k < 0) return false
  const a = eta * ci - Math.sqrt(k)
  out[0] = eta * ix + a * nx
  out[1] = eta * iy + a * ny
  out[2] = eta * iz + a * nz
  return true
}

function fresnelT(cos: number, n: number): number {
  const f0 = ((n - 1) / (n + 1)) ** 2
  return 1 - (f0 + (1 - f0) * (1 - cos) ** 5)
}

/** Repeated [1 2 1] passes over a square map of `n`-float texels. */
async function blur(A: Float32Array, n: number, passes: number) {
  const R = CAUSTIC_RES
  const tmp = new Float32Array(A.length)
  for (let p = 0; p < passes; p++) {
    await breathe()
    for (let y = 0; y < R; y++)
      for (let x = 0; x < R; x++)
        for (let c = 0; c < n; c++) {
          const l = A[(y * R + Math.max(x - 1, 0)) * n + c]
          const r = A[(y * R + Math.min(x + 1, R - 1)) * n + c]
          tmp[(y * R + x) * n + c] = (l + 2 * A[(y * R + x) * n + c] + r) / 4
        }
    for (let y = 0; y < R; y++)
      for (let x = 0; x < R; x++)
        for (let c = 0; c < n; c++) {
          const u = tmp[(Math.max(y - 1, 0) * R + x) * n + c]
          const d = tmp[(Math.min(y + 1, R - 1) * R + x) * n + c]
          A[(y * R + x) * n + c] = (u + 2 * tmp[(y * R + x) * n + c] + d) / 4
        }
  }
}

export async function traceCaustics(sinE: number, cosE: number): Promise<CausticMaps> {
  const R = CAUSTIC_RES
  const S = CAUSTIC_HEIGHTS.length
  const light = new Uint16Array(R * R * S * 4)
  const path = new Uint16Array(R * R * S * 4)
  const extent: THREE.Vector2[] = []
  const G = 280
  const cell = (2 / G) ** 2
  // Light direction and the pupil's two axes.
  const dx = 0
  const dy = -sinE
  const dz = -cosE
  const t1 = [0, 0, 0]
  const t2 = [0, 0, 0]
  let seed = 12345
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }

  for (let s = 0; s < S; s++) {
    const h = CAUSTIC_HEIGHTS[s]
    const az = (-cosE * h) / sinE
    const hits: number[][] = [[], [], []]
    for (let c = 0; c < 3; c++) {
      const n = IORS[c]
      const H = hits[c]
      seed = 999 + s * 7
      for (let i = 0; i < G; i++) {
        if (i % 20 === 0) await breathe()
        for (let j = 0; j < G; j++) {
          const px = ((i + rnd()) / G) * 2 - 1
          const py = ((j + rnd()) / G) * 2 - 1
          const p2 = px * px + py * py
          if (p2 >= 1) continue
          const back = Math.sqrt(1 - p2)
          // Entry point on the sunward side (relative to the centre), which is also its normal.
          const ex = px - dx * back
          const ey = py * cosE - dy * back
          const ez = -py * sinE - dz * back
          const cosI = -(dx * ex + dy * ey + dz * ez)
          if (!refract(dx, dy, dz, ex, ey, ez, 1 / n, t1)) continue
          const sLen = -2 * (ex * t1[0] + ey * t1[1] + ez * t1[2])
          const xx = ex + t1[0] * sLen
          const xy = ey + t1[1] * sLen
          const xz = ez + t1[2] * sLen
          const cosX = t1[0] * xx + t1[1] * xy + t1[2] * xz
          if (!refract(t1[0], t1[1], t1[2], -xx, -xy, -xz, n, t2)) continue
          if (t2[1] > -1e-4) continue
          const wy = xy + h
          const tf = -wy / t2[1]
          const fx = xx + t2[0] * tf
          const fz = xz + t2[2] * tf - az
          const w = fresnelT(cosI, n) * fresnelT(cosX, n) * cell
          // Middle of the path inside, for the vane test.
          H.push(fx, fz, w, (ex + xx) / 2, (ey + xy) / 2, (ez + xz) / 2)
        }
      }
    }
    // Square: what holds 90% of the green rays, plus a margin. The rest is a
    // faint wide halo from rays near the rim, not worth the texels.
    const G1 = hits[1]
    const ax: number[] = []
    const azs: number[] = []
    for (let k = 0; k < G1.length; k += 6) {
      ax.push(Math.abs(G1[k]))
      azs.push(Math.abs(G1[k + 1]))
    }
    await breathe()
    ax.sort((a, b) => a - b)
    azs.sort((a, b) => a - b)
    const q = Math.floor(ax.length * 0.9)
    const ex = ax[q] * 1.15 + 0.05
    const ez = azs[q] * 1.15 + 0.05
    extent.push(new THREE.Vector2(ex, ez))
    const texel = ((2 * ex) / R) * ((2 * ez) / R)

    const acc = [new Float32Array(R * R), new Float32Array(R * R), new Float32Array(R * R)]
    const mid = new Float32Array(R * R * 5)
    for (let c = 0; c < 3; c++) {
      await breathe()
      const Hc = hits[c]
      const A = acc[c]
      for (let k = 0; k < Hc.length; k += 6) {
        const u = (Hc[k] / ex) * 0.5 * R + R / 2 - 0.5
        const v = (Hc[k + 1] / ez) * 0.5 * R + R / 2 - 0.5
        const i0 = Math.floor(u)
        const j0 = Math.floor(v)
        if (i0 < 0 || j0 < 0 || i0 >= R - 1 || j0 >= R - 1) continue
        const fu = u - i0
        const fv = v - j0
        const w = Hc[k + 2]
        A[j0 * R + i0] += w * (1 - fu) * (1 - fv)
        A[j0 * R + i0 + 1] += w * fu * (1 - fv)
        A[(j0 + 1) * R + i0] += w * (1 - fu) * fv
        A[(j0 + 1) * R + i0 + 1] += w * fu * fv
        if (c === 1) {
          const o = (j0 * R + i0) * 5
          const mx = Hc[k + 3]
          const my = Hc[k + 4]
          const mz = Hc[k + 5]
          mid[o] += w
          mid[o + 1] += w * mx
          mid[o + 2] += w * my
          mid[o + 3] += w * mz
          mid[o + 4] += w * (mx * mx + my * my + mz * mz)
        }
      }
    }
    // Binomial blurs take out the splat noise. The bright core keeps a light
    // one; the thin halo, where few rays land, gets a wide one, or it shows
    // as glitter. The vanes' path map is smoothed too, so their cuts run clean.
    for (let c = 0; c < 3; c++) {
      const wide = acc[c].slice()
      await blur(wide, 1, 10)
      await blur(acc[c], 1, 2)
      const A = acc[c]
      for (let id = 0; id < R * R; id++) {
        const k = Math.min(1, A[id] / (texel * sinE * 3))
        A[id] = wide[id] + (A[id] - wide[id]) * k * k
      }
    }
    await blur(mid, 5, 3)
    await breathe()
    const base = s * R * R * 4
    for (let y = 0; y < R; y++)
      for (let x = 0; x < R; x++) {
        const e = Math.min(x, y, R - 1 - x, R - 1 - y)
        const win = Math.min(1, e / 4)
        const o = base + (y * R + x) * 4
        const id = y * R + x
        for (let c = 0; c < 3; c++) light[o + c] = THREE.DataUtils.toHalfFloat((acc[c][id] / texel / sinE) * win)
        light[o + 3] = THREE.DataUtils.toHalfFloat(1)
        const m = mid[id * 5]
        if (m > 0) {
          const mx = mid[id * 5 + 1] / m
          const my = mid[id * 5 + 2] / m
          const mz = mid[id * 5 + 3] / m
          const spread = Math.max(0, mid[id * 5 + 4] / m - (mx * mx + my * my + mz * mz))
          path[o] = THREE.DataUtils.toHalfFloat(mx)
          path[o + 1] = THREE.DataUtils.toHalfFloat(my)
          path[o + 2] = THREE.DataUtils.toHalfFloat(mz)
          path[o + 3] = THREE.DataUtils.toHalfFloat(Math.exp(-spread / 0.03))
        }
      }
  }
  const make = (data: Uint16Array) => {
    const t = new THREE.DataArrayTexture(data, R, R, S)
    t.type = THREE.HalfFloatType
    t.format = THREE.RGBAFormat
    t.minFilter = THREE.LinearFilter
    t.magFilter = THREE.LinearFilter
    t.wrapS = THREE.ClampToEdgeWrapping
    t.wrapT = THREE.ClampToEdgeWrapping
    t.generateMipmaps = false
    t.needsUpdate = true
    return t
  }
  return { light: make(light), path: make(path), extent }
}

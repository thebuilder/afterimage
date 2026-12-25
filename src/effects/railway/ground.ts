import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { BACK_Z, FRONT_Z, HALF_X, LINES, noise, smooth, WATER_Y, type Line, type Stretch } from "./layout"

/** The shape of the land: a meadow, a mountain, a river, and what the railway cut and filled. */

/** How far along each axis the river has strayed at a given z. */
const riverX = (z: number) => 1.6 + 0.9 * Math.sin(z * 0.42 + 0.6) - 0.12 * z
const riverHalf = (z: number) => 0.55 + 4.6 * smooth(-1.5, 3.4, z) * smooth(8.6, 5.4, z) + 0.9 * smooth(5.5, 8.5, z)

const ridge = (x: number, z: number) => {
  let a = 0
  let w = 0.5
  let k = 1
  for (let i = 0; i < 6; i++) {
    const n = 1 - Math.abs(noise(x * k + i * 17.3, z * k - i * 9.1) * 2 - 1)
    a += w * n * n
    w *= 0.5
    k *= 2.07
  }
  return a
}

/** Broken rock: blocks, each with its own tilt, and a step down to the next. */
function blocks(x: number, z: number, size: number, seed: number) {
  const u = x / size
  const v = z / size
  const [i, j] = [Math.floor(u), Math.floor(v)]
  let best = 9
  let out = 0
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++) {
      const r = (k: number) => {
        const s = Math.sin((i + a) * 127.1 + (j + b) * 311.7 + k * 74.7 + seed) * 43758.5453
        return s - Math.floor(s)
      }
      const dx = u - i - a - r(1)
      const dz = v - j - b - r(2)
      const d = dx * dx + dz * dz
      if (d < best) {
        best = d
        out = r(3) - 0.5 + dx * (r(4) - 0.5) * 1.6 + dz * (r(5) - 0.5) * 1.6
      }
    }
  return out
}

/** A horn of rock: a few flat faces leaning on one another. */
function horn(x: number, z: number, cx: number, cz: number, top: number, steep: number, seed: number) {
  let far = 0
  for (let k = 0; k < 7; k++) {
    const r = (n: number) => {
      const s = Math.sin(k * 91.7 + n * 47.3 + seed * 13.1) * 43758.5453
      return s - Math.floor(s)
    }
    const a = ((k + r(1) * 0.7) / 7) * Math.PI * 2
    far = Math.max(far, ((x - cx) * Math.cos(a) + (z - cz) * Math.sin(a)) * steep * (0.75 + 0.6 * r(2)) - r(3) * 0.35)
  }
  return top - far
}
const HORNS = [
  [-5.8, -6.0, 9.5, 2.05], [-3.9, -5.5, 6.7, 1.9], [-7.9, -6.2, 6.5, 1.75], [-5.0, -4.1, 4.9, 1.5], [-6.6, -7.6, 7.9, 2.2], [-8.9, -4.6, 4.3, 1.4],
  [6.9, -9.3, 8.9, 2.75], [8.5, -9.5, 6.7, 2.6], [10.7, -9.3, 5.7, 2.3], [5.6, -9.5, 5.2, 2.3], [12.6, -9.5, 4.2, 1.9],
]

/** Before the railway came. */
function wild(x: number, z: number) {
  let h = 1.5 + 0.55 * (noise(x * 0.23 + 4, z * 0.23) - 0.5) + 0.16 * (noise(x * 0.8, z * 0.8 + 9) - 0.5)
  // The village stands on a rise, the pasture on the left rolls.
  h += 0.9 * Math.exp(-((x - 9.4) ** 2) / 9 - ((z + 2.2) ** 2) / 6)
  h += 0.5 * Math.exp(-((x + 9) ** 2) / 8 - ((z - 5.3) ** 2) / 1.6)
  const crag = ridge(x * 0.21 + 3.1, z * 0.21 + 7.7)
  const wx = x + 0.9 * (noise(x * 0.8 + 3, z * 0.8) - 0.5) + 0.34 * (noise(x * 2.1, z * 2.1 + 8) - 0.5)
  const wz = z + 0.9 * (noise(x * 0.8 + 30, z * 0.8 + 5) - 0.5) + 0.34 * (noise(x * 2.1 + 50, z * 2.1) - 0.5)
  const cut = 1 - Math.abs(noise(x * 1.25 + 0.4 * z + 60, z * 1.25 - 0.4 * x) * 2 - 1)
  const gully = 0.8 * cut * cut * cut
  for (let i = 0; i < HORNS.length; i++) {
    const [cx, cz, top, steep] = HORNS[i]
    if (Math.abs(x - cx) > 5.5 || Math.abs(z - cz) > 5.5) continue
    // Water has cut gullies down the faces. Scree gathers where a face meets the meadow.
    let t = horn(wx, wz, cx, cz, top, steep, i)
    t -= gully * smooth(3.2, 5.6, t)
    const d = Math.max(0, 0.7 - Math.abs(t - h)) / 0.7
    h = Math.max(h, t) + (t < 4.2 ? d * d * 0.16 : 0)
  }
  h += smooth(-7.4, -10, z) * (0.7 + 1.6 * crag) * smooth(16, 8, Math.abs(x))
  // The gorge the river has cut, and the lake it fills.
  const off = Math.abs(x - riverX(z))
  const half = riverHalf(z)
  const head = smooth(-9.4, -8.85, z)
  const bank = smooth(half + 1.3 + 1.6 * smooth(4, -3, z), half - 0.2, off)
  const bed = WATER_Y - 0.55 + 0.25 * noise(x * 1.4, z * 1.4)
  h += (bed - h) * bank * head
  // Where it is steep the rock shows, in beds and blocks.
  const cliff = Math.min(1, smooth(2.9, 4.6, h) + Math.sin(Math.PI * Math.min(Math.max(bank * head, 0), 1)) * smooth(WATER_Y + 0.02, WATER_Y + 0.4, h))
  if (cliff > 0.01 && z < 9.9) {
    const b = h + 0.35 * noise(x * 0.7, z * 0.7 + 40) + 0.09 * x
    const bed2 = 0.62
    const f = b / bed2 - Math.floor(b / bed2)
    h += cliff * smooth(9.2, 8.0, z) * ((smooth(0.45, 0.95, f) - f) * bed2 * 0.7 + blocks(x, z, 0.95, 3) * (h < 2.6 ? 0.62 : 0.4) + blocks(x, z, 0.4, 8) * (h < 2.6 ? 0.34 : 0.1))
  }
  return h
}

/** What carries the track at each of a line's points. */
const BEDS: Record<Stretch, Uint8Array> = { back: survey("back"), lake: survey("lake"), viaduct: survey("viaduct") }
export const GROUND = 0
export const BRIDGE = 1
export const TUNNEL = 2

function survey(name: Stretch) {
  const line = LINES[name]
  const beds = new Uint8Array(line.count)
  for (let i = 0; i < line.count; i++) {
    const [x, y, z] = [line.pts[i * 3], line.pts[i * 3 + 1], line.pts[i * 3 + 2]]
    const h = wild(x, z)
    beds[i] = h > y + 1.7 ? 2 : h < y - 1.0 ? 1 : 0
  }
  // No gaps shorter than a coach, no stubs either.
  for (const kind of [0, 1, 2]) {
    let from = 0
    for (let i = 1; i <= line.count; i++) {
      if (i < line.count && beds[i] === beds[from]) continue
      if (beds[from] === kind && i - from < 30 && from > 0) beds.fill(beds[from - 1], from, i)
      from = i
    }
  }
  return beds
}

/** Runs of one kind of bed, as [from, to] in points. */
export function runs(name: Stretch, kind: number) {
  const beds = BEDS[name]
  const out: [number, number][] = []
  let from = -1
  for (let i = 0; i <= beds.length; i++) {
    const on = i < beds.length && beds[i] === kind
    if (on && from < 0) from = i
    if (!on && from >= 0) {
      out.push([from, i - 1])
      from = -1
    }
  }
  return out
}

const NX = 380
const NZ = 230
const W = HALF_X * 2
const D = FRONT_Z - BACK_Z

export interface Ground {
  height(x: number, z: number): number
  /** Distance to the nearest track lying on the ground. */
  track(x: number, z: number): number
  slope(x: number, z: number): number
  geometry: THREE.BufferGeometry
}

function nearest(line: Line, beds: Uint8Array, x: number, z: number) {
  let best = 1e9
  let at = 0
  const p = line.pts
  for (let i = 0; i < line.count; i += 4) {
    const d = (p[i * 3] - x) ** 2 + (p[i * 3 + 2] - z) ** 2
    if (d < best) {
      best = d
      at = i
    }
  }
  for (let i = Math.max(0, at - 4); i < Math.min(line.count, at + 5); i++) {
    const d = (p[i * 3] - x) ** 2 + (p[i * 3 + 2] - z) ** 2
    if (d < best) {
      best = d
      at = i
    }
  }
  return { d: Math.sqrt(best), y: p[at * 3 + 1], bed: beds[at] }
}

export async function buildGround(): Promise<Ground> {
  const n = (NX + 1) * (NZ + 1)
  const h = new Float32Array(n)
  const near = new Float32Array(n).fill(9)
  await breathe()
  for (let j = 0; j <= NZ; j++) {
    await breathe()
    for (let i = 0; i <= NX; i++) {
      const x = -HALF_X + (W * i) / NX
      const z = BACK_Z + (D * j) / NZ
      let y = wild(x, z)
      for (const name of ["back", "lake", "viaduct"] as const) {
        const t = nearest(LINES[name], BEDS[name], x, z)
        if (t.bed === BRIDGE && t.d < 1.1) y = Math.min(y, t.y - 0.42 + Math.max(t.d - 0.6, 0) * 1.6)
        if (t.bed !== GROUND || t.d > 6) continue
        const bed = t.y - 0.14
        const out = Math.max(t.d - 0.52, 0)
        y = Math.min(Math.max(y, bed - out * 0.95), bed + out * (1.5 + 0.9 * out))
        near[j * (NX + 1) + i] = Math.min(near[j * (NX + 1) + i], t.d)
      }
      h[j * (NX + 1) + i] = y
    }
  }
  const read = (f: Float32Array, x: number, z: number) => {
    const u = Math.min(Math.max(((x + HALF_X) / W) * NX, 0), NX - 1e-3)
    const v = Math.min(Math.max(((z - BACK_Z) / D) * NZ, 0), NZ - 1e-3)
    const i = Math.floor(u)
    const j = Math.floor(v)
    const a = u - i
    const b = v - j
    const k = j * (NX + 1) + i
    return (f[k] * (1 - a) + f[k + 1] * a) * (1 - b) + (f[k + NX + 1] * (1 - a) + f[k + NX + 2] * a) * b
  }
  const height = (x: number, z: number) => read(h, x, z)

  await breathe()
  const g = new THREE.PlaneGeometry(W, D, NX, NZ).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  const ao = new Float32Array(n)
  await breathe()
  for (let k = 0; k < n; k++) {
    if (k % 1500 === 0) await breathe()
    p.setY(k, h[k])
    const x = p.getX(k)
    const z = p.getZ(k)
    // How much of the sky each spot sees.
    let open = 0
    for (let a = 0; a < 10; a++) {
      const c = Math.cos(a * 0.6283)
      const s = Math.sin(a * 0.6283)
      let top = 0
      for (const r of [0.22, 0.5, 1.0, 1.9, 3.2]) top = Math.max(top, (height(x + c * r, z + s * r) - h[k]) / r)
      open += 1 - top / Math.sqrt(1 + top * top)
    }
    ao[k] = open / 10
  }
  await breathe()
  g.setAttribute("aOpen", new THREE.BufferAttribute(ao, 1))
  g.setAttribute("aNear", new THREE.BufferAttribute(near, 1))
  await breathe()
  g.computeVertexNormals()
  await breathe()
  return {
    height,
    track: (x, z) => read(near, x, z),
    slope: (x, z) => Math.hypot(height(x + 0.15, z) - height(x - 0.15, z), height(x, z + 0.15) - height(x, z - 0.15)) / 0.3,
    geometry: g,
  }
}

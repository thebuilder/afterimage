import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { Ground } from "./ground"
import { BACK_Z, BRIDGE, FRONT_Z, GROUND, HALF_X, LINES, noise, seeded, smooth, STEP, TUNNEL, WATER_Y, type Stretch } from "./layout"
import { dress, LEAVES, MASONRY, OAK, PAINTED, TABLE } from "./look"
import { pen } from "../three/ahead"

type RGB = string | THREE.Color

/** Small painted parts, gathered into one mesh. */
export class Kit {
  private parts: THREE.BufferGeometry[] = []
  /** Everything added is placed by this first. */
  at = new THREE.Matrix4()
  add(geo: THREE.BufferGeometry, color: RGB, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k)
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")).setPosition(x, y, z))
    g.applyMatrix4(this.at)
    const c = new THREE.Color(color)
    const n = g.attributes.position.count
    const a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
    g.setAttribute("color", new THREE.BufferAttribute(a, 3))
    this.parts.push(g)
    return this
  }
  box(w: number, h: number, d: number, color: RGB, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, ry, rx, rz)
  }
  build() {
    const g = mergeGeometries(this.parts)
    for (const p of this.parts) p.dispose()
    this.parts = []
    return g
  }
}

/** Walk a line: position, heading and point index at each step. */
function* walk(name: Stretch, from: number, to: number, every: number) {
  const { pts, count } = LINES[name]
  for (let i = from; i <= to; i += every) {
    const a = Math.max(i - 2, 0) * 3
    const b = Math.min(i + 2, count - 1) * 3
    const dx = pts[b] - pts[a]
    const dz = pts[b + 2] - pts[a + 2]
    const l = Math.hypot(dx, dz)
    yield { i, x: pts[i * 3], y: pts[i * 3 + 1], z: pts[i * 3 + 2], tx: dx / l, tz: dz / l }
  }
}

/** A cross-section [sideways, up] drawn along a line. */
function sweep(name: Stretch, from: number, to: number, section: [number, number][], every = 3) {
  const pos: number[] = []
  const idx: number[] = []
  let rows = 0
  for (const p of walk(name, from, to, every)) {
    for (const [o, u] of section) pos.push(p.x - p.tz * o, p.y + u, p.z + p.tx * o)
    rows++
  }
  const n = section.length
  for (let r = 0; r < rows - 1; r++)
    for (let k = 0; k < n - 1; k++) {
      const a = r * n + k
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setIndex(idx)
  const flat = g.toNonIndexed()
  flat.computeVertexNormals()
  g.dispose()
  return flat
}

/** Arches of stone from one bank to the other. */
function arches(name: Stretch, from: number, to: number, ground: Ground, rings: Kit) {
  const span = 1.62
  const pier = 0.4
  const wide = 0.4
  const pos: number[] = []
  const uv: number[] = []
  const quad = (a: number[], b: number[], c: number[], d: number[], ua: number[], ub: number[], uc: number[], ud: number[]) => {
    pos.push(...a, ...b, ...c, ...b, ...d, ...c)
    uv.push(...ua, ...ub, ...uc, ...ub, ...ud, ...uc)
  }
  const cols: { l: number[]; r: number[]; top: number; low: number; s: number }[] = []
  const half = ((to - from) * STEP) / 2
  const bays = Math.max(1, Math.round((half * 2) / span))
  const bay = (half * 2) / bays
  for (const p of walk(name, from, to, 1)) {
    const s = (p.i - from) * STEP
    const u = Math.abs((s % bay) / bay - 0.5) * bay // from the middle of the bay
    const r = (bay - pier) / 2
    const top = p.y - 0.12
    const base = Math.min(ground.height(p.x, p.z), ground.height(p.x - p.tz * wide, p.z + p.tx * wide), ground.height(p.x + p.tz * wide, p.z - p.tx * wide)) - 0.25
    const crown = top - 0.26
    const low = u < r ? Math.max(crown - r + Math.sqrt(r * r - u * u), base) : base
    const o = wide
    cols.push({ l: [p.x + p.tz * o, p.z - p.tx * o], r: [p.x - p.tz * o, p.z + p.tx * o], top, low: Math.min(low, top - 0.05), s })
  }
  // Each arch is turned in wedge stones, with a keystone and a course where it springs.
  const { pts, count } = LINES[name]
  const r = (bay - pier) / 2
  for (let b = 0; b < bays; b++) {
    const mid = (b + 0.5) * bay
    const crown = cols[Math.round(mid / STEP)].top - 0.26
    const wedges = 13
    for (let w = -1; w <= wedges; w++) {
      const spring = w < 0 || w === wedges
      const a = spring ? (w < 0 ? Math.PI : 0) : Math.PI * (1 - (w + 0.5) / wedges)
      const key = w === (wedges - 1) / 2
      const deep = key ? 0.2 : 0.14
      const out = spring ? r + 0.05 : r + deep / 2 - 0.012
      const s = mid + Math.cos(a) * out
      const y = crown - r + Math.sin(a) * out - (spring ? 0.04 : 0)
      const i = Math.min(Math.max(Math.round(s / STEP) + from, 2), count - 3)
      const e = [pts[i * 3 + 6] - pts[i * 3 - 6], pts[i * 3 + 8] - pts[i * 3 - 4]]
      const l = Math.hypot(e[0], e[1])
      const [tx, tz] = [e[0] / l, e[1] / l]
      if (y < ground.height(pts[i * 3], pts[i * 3 + 2]) - 0.1) continue
      const tone = 0.8 + 0.3 * noise(b * 7.1 + w * 3.3, 4.7)
      const c = new THREE.Color(0.52 * tone, 0.45 * tone, 0.33 * tone)
      for (const side of [-1, 1]) {
        const o = side * (wide + 0.008)
        const long = ((Math.PI * (r + deep / 2)) / wedges) * 0.93
        rings.box(spring ? 0.16 : deep, spring ? 0.07 : long, key ? 0.075 : 0.05, c, pts[i * 3] - tz * o, y, pts[i * 3 + 2] + tx * o, Math.atan2(-tz, tx), 0, spring ? 0 : a)
      }
    }
  }
  let arc = 0
  for (let i = 0; i < cols.length - 1; i++) {
    const a = cols[i]
    const b = cols[i + 1]
    const at = (c: (typeof cols)[0], side: "l" | "r", y: number) => [c[side][0], y, c[side][1]]
    // A side face is cut in heights so a pier's edge stays upright where the arch springs.
    const step = Math.abs(a.low - b.low) > 0.45
    const la = step ? Math.max(a.low, b.low) : a.low
    const lb = step ? la : b.low
    quad(at(a, "r", la), at(b, "r", lb), at(a, "r", a.top), at(b, "r", b.top), [a.s, la], [b.s, lb], [a.s, a.top], [b.s, b.top])
    quad(at(b, "l", lb), at(a, "l", la), at(b, "l", b.top), at(a, "l", a.top), [b.s, lb], [a.s, la], [b.s, b.top], [a.s, a.top])
    // Under the arch: courses climb the pier and go on round.
    const rise = Math.hypot(STEP, b.low - a.low)
    quad(at(a, "l", a.low), at(b, "l", b.low), at(a, "r", a.low), at(b, "r", b.low), [0, arc], [0, arc + rise], [wide * 2, arc], [wide * 2, arc + rise])
    arc += rise
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/** A conifer: tiers of drooping boughs, dark inside and light at the tips. */
function conifer(rnd: () => number) {
  const pos: number[] = []
  const col: number[] = []
  const nor: number[] = []
  const tiers = 11
  for (let t = 0; t < tiers; t++) {
    const k = t / (tiers - 1)
    const y = 0.13 + 0.80 * Math.pow(k, 0.92)
    const r = (0.255 * Math.pow(1 - k, 0.85) + 0.022) * (0.9 + rnd() * 0.2)
    const n = 7
    const turn = rnd() * 6.28
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + rnd() * 0.35) / n) * Math.PI * 2
      const w = (Math.PI / n) * 0.95
      const len = r * (0.78 + rnd() * 0.42)
      const droop = 0.05 + 0.10 * (1 - k)
      const tip = [Math.cos(a) * len, y - droop, Math.sin(a) * len]
      const s1 = [Math.cos(a - w) * len * 0.62, y - droop * 0.35, Math.sin(a - w) * len * 0.62]
      const s2 = [Math.cos(a + w) * len * 0.62, y - droop * 0.35, Math.sin(a + w) * len * 0.62]
      const top = [0, y + 0.10 + 0.04 * (1 - k), 0]
      pos.push(...top, ...s2, ...s1, ...s1, ...s2, ...tip)
      const nn = (p: number[], up: number) => {
        const l = Math.hypot(p[0], p[2]) || 1
        const v = new THREE.Vector3(p[0] / l, up, p[2] / l).normalize()
        return [v.x, v.y, v.z]
      }
      nor.push(...nn(tip, 1.6), ...nn(s2, 0.8), ...nn(s1, 0.8), ...nn(s1, 0.8), ...nn(s2, 0.8), ...nn(tip, 0.5))
      const dark = [0.20, 0.24, 0.24]
      const mid = [0.72, 0.78, 0.7]
      const lit = [1.5, 1.55, 1.15]
      col.push(...dark, ...mid, ...mid, ...mid, ...mid, ...lit)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
  return g
}

/** A round tree: a few lumpy crowns on a stem. */
function broadleaf(rnd: () => number, lobes: number) {
  const parts: THREE.BufferGeometry[] = []
  for (let l = 0; l < lobes; l++) {
    const g = new THREE.IcosahedronGeometry(1, 1)
    const a = (l / lobes) * 6.28 + rnd()
    const up = l === 0 ? 0.72 : 0.42 + rnd() * 0.25
    const out = l === 0 ? 0 : 0.14 + rnd() * 0.07
    const r = l === 0 ? 0.25 : 0.17 + rnd() * 0.06
    const p = g.attributes.position
    const c = new Float32Array(p.count * 3)
    const nr = g.attributes.normal
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      const b = 0.8 + 0.42 * noise(x * 2.6 + l * 9 + z * 1.7, y * 2.6 + z * 2.1)
      p.setXYZ(i, Math.cos(a) * out + x * r * b * 0.9, up + y * r * b * 0.78, Math.sin(a) * out + z * r * b * 0.9)
      nr.setXYZ(i, x, y, z)
      const s = 0.26 + 0.4 * smooth(-0.9, 0.7, y)
      c.set([s, s, s], i * 3)
    }
    g.deleteAttribute("uv")
    g.setAttribute("color", new THREE.BufferAttribute(c, 3))
    parts.push(g.index ? g.toNonIndexed() : g)
    // Sprays of leaves standing out of the crown, so its edge is ragged.
    const pos: number[] = []
    const nor: number[] = []
    const col: number[] = []
    const sprays = l === 0 ? 56 : 36
    for (let i = 0; i < sprays; i++) {
      const h = 1 - (2 * (i + 0.5)) / sprays
      const t = i * 2.39996 + rnd() * 0.5
      const n = new THREE.Vector3(Math.cos(t) * Math.sqrt(1 - h * h), h, Math.sin(t) * Math.sqrt(1 - h * h))
      const b = 0.86 + 0.42 * noise(n.x * 2.6 + l * 9 + n.z * 1.7, n.y * 2.6 + n.z * 2.1)
      const at = new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out).add(n.clone().multiply(new THREE.Vector3(r * b, r * b * 0.84, r * b)))
      const face = n.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).multiplyScalar(1.3)).normalize()
      const u = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(face).normalize()
      const v = face.clone().cross(u)
      const lit = (0.5 + 0.65 * smooth(-0.8, 0.8, h)) * (0.75 + rnd() * 0.5)
      for (let k = 0; k < 3; k++) {
        const w = (k / 3) * 6.28 + rnd()
        const size = 0.055 + rnd() * 0.035
        const tip = (d: number, s: number) => at.clone().addScaledVector(u, Math.cos(w + d) * s).addScaledVector(v, Math.sin(w + d) * s)
        for (const [q, s] of [[at, 0.55], [tip(-0.45, size * 0.75), 0.9], [tip(0.45, size), 1.15]] as const) {
          pos.push(q.x, q.y, q.z)
          nor.push(n.x, n.y + 0.25, n.z)
          col.push(lit * s, lit * s, lit * s)
        }
      }
    }
    const f = new THREE.BufferGeometry()
    f.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    f.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
    f.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
    parts.push(f)
  }
  return mergeGeometries(parts)
}

function chalet(k: Kit, rnd: () => number, w: number, d: number, h: number, wood: RGB, roof: RGB, shutter: RGB) {
  const lower = h * 0.42
  k.box(w, 1.0, d, "#e8e2d4", 0, lower - 0.5, 0)
  k.box(w * 1.02, h - lower, d * 1.02, wood, 0, lower + (h - lower) / 2, 0)
  // Boards.
  for (let y = lower + 0.05; y < h; y += 0.07) k.box(w * 1.035, 0.012, d * 1.035, "#3b2413", 0, y, 0)
  const rise = d * 0.42
  const gable = new THREE.Shape()
  gable.moveTo(-d * 0.51, 0)
  gable.lineTo(d * 0.51, 0)
  gable.lineTo(0, rise)
  gable.closePath()
  k.add(new THREE.ExtrudeGeometry(gable, { depth: w * 1.02, bevelEnabled: false }).translate(0, 0, -w * 0.51), wood, 0, h, 0, Math.PI / 2)
  const slope = Math.hypot(d * 0.51, rise) * 1.3
  const tilt = Math.atan2(rise, d * 0.51)
  for (const s of [-1, 1]) {
    k.box(w * 1.28, 0.045, slope, roof, 0, h + rise - Math.sin(tilt) * slope * 0.5 + 0.03, s * Math.cos(tilt) * slope * 0.5, 0, s * tilt)
    // Rows of shingles.
    for (let i = 1; i < 7; i++) k.box(w * 1.285, 0.05, 0.012, "#2e2420", 0, h + rise - Math.sin(tilt) * slope * (i / 7) + 0.036, s * Math.cos(tilt) * slope * (i / 7), 0, s * tilt)
  }
  k.box(w * 1.3, 0.05, 0.07, "#4a3a30", 0, h + rise + 0.035, 0)
  k.box(0.12, 0.34, 0.12, "#b9aa98", w * 0.24, h + rise * 0.85, -d * 0.16).box(0.15, 0.04, 0.15, "#6b6058", w * 0.24, h + rise * 0.85 + 0.18, -d * 0.16)
  // Windows all round, with shutters.
  const win = (x: number, y: number, z: number, ry: number) => {
    const at = k.at.clone()
    k.at = at.clone().multiply(new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z))
    k.box(0.125, 0.155, 0.02, "#f5f1e6").box(0.095, 0.125, 0.026, "#16202a").box(0.012, 0.125, 0.032, "#f5f1e6").box(0.095, 0.012, 0.032, "#f5f1e6")
    for (const s of [-1, 1]) k.box(0.052, 0.15, 0.022, shutter, s * 0.093, 0, 0.004)
    if (rnd() < 0.6) k.box(0.2, 0.035, 0.05, "#5a3a20", 0, -0.1, 0.02).box(0.19, 0.035, 0.05, rnd() < 0.5 ? "#c4232f" : "#d9577c", 0, -0.075, 0.022)
    k.at = at
  }
  const nx = Math.max(2, Math.round(w / 0.36))
  const nz = Math.max(2, Math.round(d / 0.36))
  for (const y of [lower * 0.56, (lower + h) / 2 + 0.02])
    for (const s of [-1, 1]) {
      for (let i = 0; i < nx; i++) if (!(s === 1 && y < lower && i === 0)) win(((i + 0.5) / nx - 0.5) * w * 0.92, y, s * d * 0.515, s > 0 ? 0 : Math.PI)
      for (let i = 0; i < nz; i++) win(s * w * 0.515, y, ((i + 0.5) / nz - 0.5) * d * 0.88, (s * Math.PI) / 2)
    }
  for (const s of [-1, 1]) win(s * w * 0.515, h + rise * 0.3, 0, (s * Math.PI) / 2)
  k.box(0.13, 0.24, 0.03, "#4a2c17", (0.5 / nx - 0.5) * w * 0.92, 0.12, d * 0.505)
  // Balcony.
  k.box(w * 1.0, 0.025, 0.14, "#5a3a20", 0, lower, d * 0.51 + 0.07).box(w * 1.0, 0.02, 0.02, "#5a3a20", 0, lower + 0.13, d * 0.51 + 0.135)
  for (let i = 0; i <= 12; i++) k.box(0.014, 0.13, 0.014, "#5a3a20", (i / 12 - 0.5) * w * 0.98, lower + 0.065, d * 0.51 + 0.135)
}

interface Scenery {
  /** The brass plate, left off where the screen would cut it. */
  plate: THREE.Object3D | null
  /** A glint that runs down the line just chosen: which line, how far along, how bright. */
  gleam: { value: THREE.Vector3 }
  dispose(): void
}

/** Everything that stands still. `mirror` marks what the lake should show. */
export async function buildScenery(scene: THREE.Scene, ground: Ground, env: THREE.Texture, mirror: (o: THREE.Object3D) => void): Promise<Scenery> {
  const rnd = seeded(9)
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ envMap: env, roughness: 0.9, ...o })
  const mats: THREE.Material[] = []
  const texes: THREE.Texture[] = []
  const own = <M extends THREE.Material>(m: M) => (mats.push(m), m)
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, reflected = false) => {
    const m = new THREE.Mesh(geo, mat)
    m.castShadow = m.receiveShadow = true
    scene.add(m)
    if (reflected) mirror(m)
    return m
  }
  const painted = own(dress(std({ vertexColors: true, roughness: 0.75 }), { detail: PAINTED }))
  const metal = own(dress(std({ vertexColors: true, roughness: 0.45, metalness: 0.35 }), { detail: PAINTED }))
  const stone = own(dress(std({ color: "#b3a58c" }), { detail: MASONRY }))
  stone.defines = { ...stone.defines, USE_UV: "" }
  const names: Stretch[] = ["back", "lake", "viaduct"]

  // ---- Track.
  const gleam = { value: new THREE.Vector3(9, 0, 0) }
  const shiny = own(
    dress(std({ color: "#b9b4ac", roughness: 0.28, metalness: 1 }), {
      carry: ["Way", "Run"],
      uniforms: { uGleam: gleam },
      detail: "if (abs(vWay - uGleam.x) < 0.5) { float d = (uGleam.y - vRun) / 3.0; totalEmissiveRadiance += vec3(1.0, 0.86, 0.6) * uGleam.z * (d > 0.0 ? exp(-d * 2.0) : exp(d * 9.0)); }",
    })
  )
  const rusty = own(dress(std({ color: "#6b4630", roughness: 0.8, metalness: 0.2 })))
  const gravel = own(dress(std({ color: "#8c857b" }), { detail: "{ float a = tn(vWPos.xz * 30.0), b = tn(vWPos.xz * 55.0); diffuseColor.rgb *= 0.45 + 0.7 * a + 0.4 * b; normal = tilt(normal, (vec3(a, 0.5, b) - 0.5) * 0.9); }" }))
  const tops: THREE.BufferGeometry[] = []
  const webs: THREE.BufferGeometry[] = []
  const beds: THREE.BufferGeometry[] = []
  const ties: THREE.Matrix4[] = []
  const G = 0.15
  await breathe()
  for (const name of names) {
    for (const kind of [GROUND, BRIDGE])
      for (const [a, b] of ground.runs(name, kind)) {
        const lo = Math.max(a - 6, 0)
        const hi = Math.min(b + 6, LINES[name].count - 1)
        for (const s of [-G, G]) {
          const top = sweep(name, lo, hi, [[s + 0.023, 0.058], [s - 0.023, 0.058]])
          const count = top.attributes.position.count
          const run = new Float32Array(count)
          for (let v = 0; v < count; v++) run[v] = (lo + 3 * (Math.floor(v / 6) + ([1, 4, 5].includes(v % 6) ? 1 : 0))) * STEP
          top.setAttribute("aRun", new THREE.BufferAttribute(run, 1))
          top.setAttribute("aWay", new THREE.BufferAttribute(new Float32Array(count).fill(names.indexOf(name)), 1))
          tops.push(top)
          webs.push(sweep(name, lo, hi, [[s + 0.036, 0.0], [s + 0.023, 0.012], [s + 0.023, 0.058]]), sweep(name, lo, hi, [[s - 0.023, 0.058], [s - 0.023, 0.012], [s - 0.036, 0.0]]))
        }
        beds.push(sweep(name, lo, hi, [[0.46, -0.17], [0.30, -0.035], [-0.30, -0.035], [-0.46, -0.17]]))
        for (const p of walk(name, lo, hi, 4))
          ties.push(new THREE.Matrix4().makeRotationY(Math.atan2(-p.tz, p.tx) + (rnd() - 0.5) * 0.05).setPosition(p.x, p.y - 0.022, p.z))
      }
  }
  await breathe()
  put(mergeGeometries(tops), shiny)
  put(mergeGeometries(webs), rusty)
  put(mergeGeometries(beds), gravel)
  const tie = new THREE.InstancedMesh(new THREE.BoxGeometry(0.095, 0.05, 0.52), own(dress(std({ color: "#5b4636" }), { detail: "{ float a = tn3(vWPos * vec3(20.0, 20.0, 20.0)); diffuseColor.rgb *= 0.6 + 0.7 * a; }" })), ties.length)
  ties.forEach((m, i) => tie.setMatrixAt(i, m))
  tie.receiveShadow = true
  scene.add(tie)

  // ---- Bridges.
  const works: THREE.BufferGeometry[] = []
  const rings = new Kit()
  const caps: THREE.BufferGeometry[] = []
  const steel = new Kit()
  await breathe()
  for (const name of names)
    for (const [a, b] of ground.runs(name, BRIDGE)) {
      if (name !== "lake") {
        works.push(arches(name, a, b, ground, rings))
        for (const s of [-1, 1]) {
          const edge: [number, number][] = [[0.47 * s, -0.12], [0.47 * s, -0.06], [0.44 * s, -0.06], [0.44 * s, 0.12], [0.37 * s, 0.12], [0.37 * s, -0.12]]
          caps.push(sweep(name, a, b, s > 0 ? edge : edge.reverse(), 1))
        }
        continue
      }
      // A riveted truss over the outflow, on stone abutments.
      const green = "#7e2f22"
      const bay = 18
      const w = 0.5
      const tall = 0.95
      const n = Math.floor((b - a) / bay)
      const nodes = [...walk(name, a, a + n * bay, bay)]
      const rod = (p: number[], q: number[], t: number) => {
        const d = new THREE.Vector3(q[0] - p[0], q[1] - p[1], q[2] - p[2])
        const l = d.length()
        const m = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize()))
        m.setPosition((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2)
        steel.at = m
        steel.box(l + t * 0.6, t, t * 0.7, green)
        steel.at = new THREE.Matrix4()
      }
      for (const s of [-w, w]) {
        const lo = nodes.map((p) => [p.x - p.tz * s, p.y - 0.12, p.z + p.tx * s])
        const hi = nodes.map((p) => [p.x - p.tz * s, p.y - 0.12 + tall, p.z + p.tx * s])
        for (let i = 0; i < n; i++) {
          rod(lo[i], lo[i + 1], 0.1)
          if (i > 0 && i < n - 1) rod(hi[i], hi[i + 1], 0.09)
          if (i === 0) rod(lo[0], hi[1], 0.09)
          else if (i === n - 1) rod(hi[n - 1], lo[n], 0.09)
          else rod(i % 2 ? hi[i] : lo[i], i % 2 ? lo[i + 1] : hi[i + 1], 0.055)
          if (i > 0) rod(lo[i], hi[i], 0.05)
          for (const p of [lo[i], hi[i]]) if (i > 0 || p === lo[0]) steel.box(0.17, 0.15, 0.085, green, p[0], p[1], p[2])
        }
      }
      for (let i = 0; i <= n; i++) {
        const p = nodes[i]
        const e = (y: number, s: number) => [p.x - p.tz * s, p.y + y, p.z + p.tx * s]
        rod(e(-0.15, -w), e(-0.15, w), 0.08)
        if (i > 0 && i < n) rod(e(tall - 0.12, -w), e(tall - 0.12, w), 0.05)
      }
      for (const p of [nodes[0], nodes[n]]) {
        const g = new THREE.BoxGeometry(0.6, 2.4, 1.35).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(-p.tz, p.tx)).setPosition(p.x, p.y - 1.38, p.z)).toNonIndexed()
        const q = g.attributes.position
        const t = g.attributes.uv
        for (let i = 0; i < q.count; i++) t.setXY(i, q.getX(i) + q.getZ(i), q.getY(i))
        works.push(g)
        // Stone posts mark the end of the span, on its bearings.
        for (const s of [-0.78, 0.78]) {
          const q = [p.x - p.tz * s, p.z + p.tx * s]
          const post = new THREE.BoxGeometry(0.34, 2.9, 0.3).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(-p.tz, p.tx)).setPosition(q[0], p.y - 1.0, q[1])).toNonIndexed()
          const v = post.attributes.position
          for (let i = 0; i < v.count; i++) post.attributes.uv.setXY(i, v.getX(i) + v.getZ(i), v.getY(i))
          works.push(post)
          const lid = new THREE.BoxGeometry(0.42, 0.07, 0.38).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.atan2(-p.tz, p.tx)).setPosition(q[0], p.y + 0.48, q[1])).toNonIndexed()
          lid.deleteAttribute("uv")
          caps.push(lid)
        }
      }
    }
  await breathe()
  put(mergeGeometries(works), stone, true)
  const cap = own(dress(std({ color: "#c4b79d" }), { detail: PAINTED }))
  put(mergeGeometries(caps), cap, true)
  put(rings.build(), painted, true)
  put(steel.build(), metal, true)

  // ---- Tunnel mouths.
  const mouths: THREE.BufferGeometry[] = []
  const dark = own(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.006, 0.006, 0.007) }))
  await breathe()
  for (const name of names)
    for (const [a, b] of ground.runs(name, TUNNEL))
      for (const [i, dir] of [[a, -1], [b, 1]] as const) {
        const p = [...walk(name, i, i, 1)][0]
        const wall = new THREE.Shape()
        wall.moveTo(-1.05, -0.9)
        wall.lineTo(-1.05, 1.15)
        wall.lineTo(-0.75, 1.55)
        wall.lineTo(0.75, 1.55)
        wall.lineTo(1.05, 1.15)
        wall.lineTo(1.05, -0.9)
        wall.closePath()
        const arch = (r: number) => {
          const h = new THREE.Path()
          h.moveTo(-r, -0.15)
          h.lineTo(-r, 0.68)
          h.absarc(0, 0.68, r, Math.PI, 0, true)
          h.lineTo(r, -0.15)
          h.closePath()
          return h
        }
        wall.holes.push(arch(0.44))
        const ry = Math.atan2(p.tx * dir, p.tz * dir)
        const m = new THREE.Matrix4().makeRotationY(ry).setPosition(p.x, p.y, p.z)
        mouths.push(new THREE.ExtrudeGeometry(wall, { depth: 0.45, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, -0.12).applyMatrix4(m))
        const ring = new THREE.Shape()
        ring.absarc(0, 0.68, 0.56, 0, Math.PI, false)
        ring.absarc(0, 0.68, 0.44, Math.PI, 0, true)
        ring.closePath()
        mouths.push(new THREE.ExtrudeGeometry(ring, { depth: 0.06, bevelEnabled: false, curveSegments: 20 }).translate(0, 0, 0.32).applyMatrix4(m))
        mouths.push(new THREE.BoxGeometry(1.75, 0.12, 0.62).translate(0, 1.6, 0.1).applyMatrix4(m).toNonIndexed())
        const hole = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(arch(0.45).getPoints(20))), dark)
        hole.applyMatrix4(m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -0.1)))
        scene.add(hole)
      }
  await breathe()
  if (mouths.length) {
    const g = mergeGeometries(mouths.map((m) => (m.index ? m.toNonIndexed() : m)))
    const q = g.attributes.position
    const t = g.attributes.uv
    const nn = g.attributes.normal
    for (let i = 0; i < q.count; i++) t.setXY(i, Math.abs(nn.getX(i)) > 0.6 ? q.getZ(i) : q.getX(i), q.getY(i))
    put(g, stone)
  }

  // ---- The village.
  const kit = new Kit()
  const flats: { x: number; z: number; r: number }[] = []
  const place = (x: number, z: number, ry: number, r: number, make: () => void) => {
    let low = 1e9
    for (let i = 0; i < 8; i++) low = Math.min(low, ground.height(x + Math.cos(i * 0.785) * r * 0.55, z + Math.sin(i * 0.785) * r * 0.55))
    const mid = Math.max(low, ground.height(x, z) - 0.12)
    kit.at = new THREE.Matrix4().makeRotationY(ry).setPosition(x, mid, z)
    make()
    kit.at = new THREE.Matrix4()
    flats.push({ x, z, r })
  }
  const woods = ["#7a4a26", "#8a5a30", "#643a1e", "#94683c"]
  const roofs = ["#6f4a3a", "#7d5140", "#5d4a44", "#86553c"]
  const shutters = ["#2f6b46", "#a8322c", "#2d5a86", "#3f7a4e"]
  flats.push({ x: 12.35, z: 4.15, r: 0.5 })
  const homes: [number, number, number, number, number, number][] = [
    [7.0, -1.3, 0.25, 1.25, 1.0, 0.95], [11.2, -0.4, -0.3, 1.35, 1.05, 1.0], [10.9, -2.5, -0.15, 1.15, 0.95, 0.9], [7.2, -3.4, 0.35, 1.1, 0.9, 0.9],
    [12.0, -4.3, -0.5, 1.0, 0.9, 0.85], [11.6, 1.3, -0.35, 1.05, 0.9, 0.85], [9.6, -4.6, 0.05, 1.0, 0.85, 0.85], [11.0, 5.2, -0.75, 1.1, 0.9, 0.9],
  ]
  await breathe()
  homes.forEach(([x, z, ry, w, d, h], i) => place(x, z, ry, 0.95, () => chalet(kit, rnd, w, d, h, woods[i % 4], roofs[(i * 3 + 1) % 4], shutters[(i * 5) % 4])))
  await breathe()
  // The church.
  place(9.1, -1.0, 0.12, 1.0, () => {
    kit.box(0.95, 1.9, 1.7, "#f2ede0", 0, 0.1, 0)
    const roof = new THREE.Shape([new THREE.Vector2(-0.6, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(0, 0.62)])
    kit.add(new THREE.ExtrudeGeometry(roof, { depth: 1.8, bevelEnabled: false }), "#5b4640", 0, 1.03, -0.9)
    kit.box(0.7, 0.9, 0.7, "#857a69", 0, 0.0, 1.0).box(0.64, 0.05, 0.64, "#c9bfa9", 0, 1.72, 1.0)
    kit.box(0.6, 3.4, 0.6, "#e9e2d2", 0, 0.9, 1.0).box(0.68, 0.06, 0.68, "#d8cfba", 0, 2.58, 1.0)
    kit.add(new THREE.ConeGeometry(0.46, 1.5, 4, 1).rotateY(Math.PI / 4), "#4f6f62", 0, 3.35, 1.0)
    kit.add(new THREE.SphereGeometry(0.045, 10, 8), "#d9a930", 0, 4.12, 1.0).box(0.018, 0.2, 0.018, "#d9a930", 0, 4.24, 1.0).box(0.1, 0.018, 0.018, "#d9a930", 0, 4.27, 1.0)
    for (const [dx, dz, ry] of [[0, 0.31, 0], [0.31, 0, Math.PI / 2], [-0.31, 0, -Math.PI / 2]]) {
      kit.add(new THREE.CylinderGeometry(0.15, 0.15, 0.02, 24).rotateX(Math.PI / 2), "#23313f", dx, 2.0, 1.0 + dz, ry)
      kit.box(0.012, 0.11, 0.03, "#e8c25a", dx, 2.045, 1.0 + dz, ry)
      kit.box(0.17, 0.3, 0.02, "#2a2320", dx, 2.36, 1.0 + dz, ry)
    }
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) kit.box(0.02, 0.5, 0.16, "#1d2a36", s * 0.476, 0.55, -0.65 + i * 0.38)
    kit.box(0.24, 0.42, 0.03, "#4a2c17", 0, 0.2, 1.31)
  })
  await breathe()
  // The station: platform, building, canopy, clock.
  {
    const L = LINES.lake
    let at = 0
    for (let i = 0; i < L.count; i++) if (Math.abs(L.pts[i * 3] - 6.1) < Math.abs(L.pts[at * 3] - 6.1)) at = i
    const p = [...walk("lake", at, at, 1)][0]
    kit.at = new THREE.Matrix4().makeRotationY(Math.atan2(-p.tz, p.tx) + Math.PI).setPosition(p.x, p.y, p.z)
    // It stands on a wall of its own where the bank runs out.
    const base = new THREE.BoxGeometry(5.12, 2.4, 1.5).translate(0, -1.42, -1.2).toNonIndexed()
    const v = base.attributes.position
    for (let i = 0; i < v.count; i++) base.attributes.uv.setXY(i, v.getX(i) + v.getZ(i), v.getY(i))
    put(base.applyMatrix4(kit.at), stone, true)
    kit.box(5.2, 0.5, 0.75, "#b9ad98", 0, -0.12, -0.86).box(5.2, 0.03, 0.07, "#efe9da", 0, 0.142, -0.53)
    const save = kit.at.clone()
    kit.at = save.clone().multiply(new THREE.Matrix4().makeTranslation(0.2, 0.12, -1.55))
    chalet(kit, rnd, 1.9, 0.85, 1.05, "#d9b46a", "#8a4a38", "#2f6b46")
    kit.at = save
    kit.box(2.4, 0.03, 0.62, "#8a4a38", 0.2, 0.82, -0.86, 0, 0.06)
    for (const x of [-0.8, -0.1, 0.6, 1.3]) kit.box(0.035, 0.68, 0.035, "#2f4a3c", x, 0.47, -0.62)
    kit.box(1.79, 0.32, 0.03, "#d8cfba", 0.2, 0.98, -0.55)
    for (const [x, c] of [[-1.9, "#b23a32"], [-1.6, "#e2dccb"], [1.9, "#2d5a86"], [2.2, "#d8b13c"], [-0.45, "#38424c"], [0.9, "#c9743a"]] as const) {
      const z = -0.75 - rnd() * 0.25
      kit.add(new THREE.CapsuleGeometry(0.036, 0.1, 4, 10), c, x, 0.25, z).add(new THREE.SphereGeometry(0.03, 10, 8), "#e6b48c", x, 0.37, z).box(0.05, 0.1, 0.045, "#2a2d33", x, 0.17, z)
    }
    for (const x of [-2.2, 2.45]) kit.box(0.025, 0.8, 0.025, "#2b2f33", x, 0.5, -1.05).add(new THREE.SphereGeometry(0.055, 12, 10), "#fff4d2", x, 0.93, -1.05)
    {
      const c = document.createElement("canvas")
      c.width = 512
      c.height = 84
      const g = pen(c)
      g.fillStyle = "#1f4468"
      g.fillRect(0, 0, 512, 84)
      g.strokeStyle = g.fillStyle = "#f5f1e6"
      g.lineWidth = 5
      g.strokeRect(6, 6, 500, 72)
      g.font = "700 54px Georgia, serif"
      g.textAlign = "center"
      g.textBaseline = "middle"
      g.fillText("LINDENTAL", 256, 45)
      const tex = new THREE.CanvasTexture(c)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 8
      texes.push(tex)
      const sign = put(new THREE.PlaneGeometry(1.75, 0.29), own(dress(std({ map: tex }))))
      sign.applyMatrix4(kit.at.clone().multiply(new THREE.Matrix4().makeTranslation(0.2, 0.98, -0.53)))
    }
    flats.push({ x: p.x, z: p.z - 1.3, r: 1.6 }, { x: p.x - 1.8, z: p.z - 1.0, r: 0.8 }, { x: p.x + 1.8, z: p.z - 1.0, r: 0.8 })
    kit.at = new THREE.Matrix4()
  }
  await breathe()
  // Sheep on the pasture, a fence round them, a barn.
  place(-10.3, 5.6, 0.3, 0.9, () => chalet(kit, rnd, 1.2, 0.95, 0.85, "#6d4526", "#6f4a3a", "#a8322c"))
  await breathe()
  for (let i = 0; i < 13; i++) {
    const x = -8.6 + rnd() * 2.0
    const z = 4.8 + rnd() * 1.4
    kit.at = new THREE.Matrix4().makeRotationY(rnd() * 6.28).setPosition(x, ground.height(x, z), z)
    kit.add(new THREE.SphereGeometry(0.075, 12, 9).scale(1.35, 0.95, 0.95), "#efe8d8", 0, 0.125, 0).add(new THREE.SphereGeometry(0.036, 10, 8).scale(1.3, 1, 0.9), "#3a322c", 0.12, 0.15, 0)
    for (const [a, b] of [[0.05, 0.035], [0.05, -0.035], [-0.05, 0.035], [-0.05, -0.035]]) kit.box(0.014, 0.09, 0.014, "#3a322c", a, 0.045, b)
  }
  flats.push({ x: -8.2, z: 5.5, r: 0.95 }, { x: -7.0, z: 5.5, r: 0.95 })
  kit.at = new THREE.Matrix4()
  const fence = (pts: [number, number][]) => {
    for (let s = 0; s < pts.length - 1; s++) {
      const [a, b] = [pts[s], pts[s + 1]]
      const l = Math.hypot(b[0] - a[0], b[1] - a[1])
      const n = Math.max(1, Math.round(l / 0.42))
      for (let i = 0; i < n; i++) {
        const at = (k: number) => new THREE.Vector3(a[0] + ((b[0] - a[0]) * k) / n, 0, a[1] + ((b[1] - a[1]) * k) / n)
        const p = at(i)
        const q = at(i + 1)
        p.y = ground.height(p.x, p.z)
        q.y = ground.height(q.x, q.z)
        kit.box(0.035, 0.3, 0.035, "#8d7355", p.x, p.y + 0.13, p.z)
        const d = q.clone().sub(p)
        for (const y of [0.13, 0.23]) {
          kit.at = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.clone().normalize())).setPosition((p.x + q.x) / 2, (p.y + q.y) / 2 + y, (p.z + q.z) / 2)
          kit.box(d.length(), 0.026, 0.016, "#a08463")
          kit.at = new THREE.Matrix4()
        }
      }
    }
  }
  await breathe()
  fence([[-9.1, 6.5], [-6.3, 6.5], [-6.2, 4.6], [-8.9, 4.4], [-9.1, 6.5]])
  fence([[9.9, 4.3], [10.2, 3.95]])
  // A rowing boat and a jetty on the lake.
  kit.box(0.34, 0.035, 1.1, "#8d7355", 4.1, WATER_Y + 0.14, 5.4, 0.9)
  for (const [x, z] of [[3.75, 5.0], [4.0, 5.3], [4.4, 5.6]]) kit.box(0.05, 0.6, 0.05, "#5d4a38", x, WATER_Y - 0.12, z)
  kit.add(new THREE.SphereGeometry(0.3, 20, 10, 0, 6.29, Math.PI / 2, Math.PI / 2).scale(1.2, 0.42, 0.45), "#c43d2e", 2.9, WATER_Y + 0.17, 5.2, 0.5)
  kit.add(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 28).scale(1.2, 1, 0.45), "#7a5a3c", 2.9, WATER_Y + 0.13, 5.2, 0.5)
  kit.add(new THREE.TorusGeometry(0.3, 0.018, 6, 28).rotateX(Math.PI / 2).scale(1.2, 1, 0.45), "#d9cdb4", 2.9, WATER_Y + 0.17, 5.2, 0.5)
  await breathe()
  // Telegraph poles along the back and the lake line.
  for (const [name, side] of [["back", -0.75], ["lake", 0.8]] as const) {
    let last: THREE.Vector3 | null = null
    for (const p of walk(name, 40, LINES[name].count - 40, 38)) {
      const x = p.x - p.tz * side
      const z = p.z + p.tx * side
      const y = ground.height(x, z)
      if ((name === "lake" && x > 2.6 && x < 9.4) || Math.abs(y - p.y) > 0.45 || ground.slope(x, z) > 0.7 || Math.abs(z) > 9.7) {
        last = null
        continue
      }
      const ry = Math.atan2(-p.tz, p.tx)
      kit.add(new THREE.CylinderGeometry(0.018, 0.026, 1.35, 8), "#5d4432", x, y + 0.65, z)
      kit.box(0.03, 0.035, 0.34, "#5d4432", x, y + 1.2, z, ry)
      const top = new THREE.Vector3(x, y + 1.24, z)
      if (last) {
        const d = top.clone().sub(last)
        for (let i = 0; i < 8; i++) {
          const sag = (k: number) => last!.clone().addScaledVector(d, k).setY(last!.y + d.y * k - 0.14 * 4 * k * (1 - k))
          const a = sag(i / 8)
          const e = sag((i + 1) / 8).sub(a)
          kit.at = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), e.clone().normalize())).setPosition(a.addScaledVector(e, 0.5))
          kit.box(e.length(), 0.012, 0.012, "#2b2b2b")
          kit.at = new THREE.Matrix4()
        }
      }
      last = top
    }
  }
  await breathe()
  put(kit.build(), painted, true)

  // ---- Trees.
  const road: [number, number][] = [[5.4, 6.35], [7.6, 5.9], [9.3, 4.6], [9.5, 2.4], [8.6, 0.4], [9.6, -2.0]]
  const offRoad = (x: number, z: number) => {
    let d = 9
    for (let i = 0; i < road.length - 1; i++) {
      const [a, b] = [road[i], road[i + 1]]
      const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2
      const k = Math.min(Math.max(((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / l2, 0), 1)
      d = Math.min(d, Math.hypot(x - a[0] - (b[0] - a[0]) * k, z - a[1] - (b[1] - a[1]) * k))
    }
    return d
  }
  const clear = (x: number, z: number, r: number) => {
    if (Math.abs(x) > HALF_X - 0.35 || z > FRONT_Z - 0.35 || z < BACK_Z + 0.25) return false
    if (offRoad(x, z) < 0.4 + r) return false
    for (const f of flats) if (Math.hypot(x - f.x, z - f.z) < f.r + r) return false
    for (const name of names) {
      const { pts, count } = LINES[name]
      const beds = ground.runs(name, TUNNEL)
      for (let i = 0; i < count; i += 8) {
        if (Math.hypot(pts[i * 3] - x, pts[i * 3 + 2] - z) < 0.62 + r && !beds.some(([a, b]) => i > a + 14 && i < b - 14)) return false
      }
    }
    return true
  }
  // What stands in front of a line must not hide it.
  const hides = (x: number, z: number, top: number) => {
    for (const name of ["lake", "viaduct"] as const) {
      const { pts, count } = LINES[name]
      for (let i = 0; i < count; i += 10) {
        const dz = z - pts[i * 3 + 2]
        if (dz > 0 && dz < 4 && Math.abs(pts[i * 3] + dz * 0.1 - x) < 0.35 && top > pts[i * 3 + 1] + 0.12 + dz * 0.6) return true
      }
    }
    return false
  }
  const firs: { m: THREE.Matrix4; c: THREE.Color }[][] = [[], [], []]
  const rounds: { m: THREE.Matrix4; c: THREE.Color }[][] = [[], [], []]
  const q = new THREE.Quaternion()
  const Y = new THREE.Vector3(0, 1, 0)
  await breathe()
  const taken: [number, number, number][] = []
  await breathe()
  for (let i = 0; i < 26000; i++) {
    if (i % 500 === 0) await breathe()
    const x = (rnd() - 0.5) * 2 * HALF_X
    const z = BACK_Z + rnd() * (FRONT_Z - BACK_Z)
    const y = ground.height(x, z)
    if (y < WATER_Y + 0.5 || y > 3.3) continue
    // Rooted: level enough here, and no edge under the boughs.
    if (ground.slope(x, z) > 0.8 || [-0.24, 0.24].some((o) => ground.height(x + o, z) < y - 0.26 || ground.height(x, z + o) < y - 0.26)) continue
    // Nothing leafy right behind the open arches.
    if (x > 2.6 && x < 8.2 && z > -2.2 && z < 2.6) continue
    const wood = noise(x * 0.42 + 11, z * 0.42 + 3)
    const high = smooth(2.0, 3.6, y)
    const rim = smooth(4, 9, Math.abs(z)) * 0.18
    const p = Math.max(high * 1.1, smooth(0.52, 0.72, wood + rim) * 0.9, 0.02)
    if (rnd() > p) continue
    const fir = rnd() < 0.55 + 0.45 * high - 0.35 * smooth(2, 9, x)
    const size = fir ? 0.85 + rnd() * 0.85 : 0.65 + rnd() * 0.6
    const gap = fir ? 0.17 * size : 0.26 * size
    if (taken.some(([a, b, r]) => (a - x) ** 2 + (b - z) ** 2 < (r + gap) ** 2)) continue
    if (hides(x, z, y + size) || !clear(x, z, gap)) continue
    taken.push([x, z, gap])
    q.setFromAxisAngle(Y, rnd() * 6.28)
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.04, z), q, new THREE.Vector3(size * (0.9 + rnd() * 0.25), size, size * (0.9 + rnd() * 0.25)))
    const c = new THREE.Color()
    const t = rnd()
    if (fir) c.setRGB(0.032 + 0.035 * t, 0.082 + 0.05 * t, 0.034 + 0.01 * rnd())
    else c.setRGB(0.075 + 0.11 * t * t, 0.15 + 0.06 * t, 0.02 + 0.012 * rnd())
    ;(fir ? firs : rounds)[i % 3].push({ m, c })
  }
  await breathe()
  const needles = own(dress(std({ vertexColors: true, side: THREE.DoubleSide }), { detail: "{ float a = tn3(vWPos * 24.0); diffuseColor.rgb *= 0.6 + 0.85 * a; shade = 0.75; if (!gl_FrontFacing) normal = -normal; }" }))
  const leaves = own(dress(std({ vertexColors: true, side: THREE.DoubleSide }), { detail: `if (!gl_FrontFacing) normal = -normal; ${LEAVES}` }))
  const grove = (list: typeof firs, make: (k: number) => THREE.BufferGeometry, mat: THREE.Material, reflected: boolean) =>
    list.forEach((l, k) => {
      if (!l.length) return
      const mesh = new THREE.InstancedMesh(make(k), mat, l.length)
      l.forEach((t, i) => {
        mesh.setMatrixAt(i, t.m)
        mesh.setColorAt(i, t.c)
      })
      mesh.castShadow = mesh.receiveShadow = true
      scene.add(mesh)
      if (reflected) mirror(mesh)
    })
  grove(firs, () => conifer(rnd), needles, true)
  await breathe()
  grove(rounds, (k) => broadleaf(rnd, 4 + k), leaves, false)
  await breathe()
  const stems = [...rounds.flat(), ...firs.flat()]
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.018, 0.03, 0.4, 6).translate(0, 0.2, 0), own(dress(std({ color: "#5a4434" }))), stems.length)
  stems.forEach((t, i) => stem.setMatrixAt(i, t.m))
  scene.add(stem)

  // ---- Tufts, flowers and boulders.
  const tuft = (() => {
    const pos: number[] = []
    const nor: number[] = []
    const col: number[] = []
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28 + rnd()
      const l = 0.6 + rnd() * 0.5
      const bx = Math.cos(a) * 0.18
      const bz = Math.sin(a) * 0.18
      pos.push(bx - Math.sin(a) * 0.09, 0, bz + Math.cos(a) * 0.09, bx + Math.sin(a) * 0.09, 0, bz - Math.cos(a) * 0.09, bx + Math.cos(a) * l * 0.55, l, bz + Math.sin(a) * l * 0.55)
      for (let k = 0; k < 3; k++) nor.push(Math.cos(a) * 0.3, 0.95, Math.sin(a) * 0.3)
      col.push(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1.35, 1.35, 1.2)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
    return g
  })()
  const blades: { m: THREE.Matrix4; c: THREE.Color }[] = []
  const petals: { m: THREE.Matrix4; c: THREE.Color }[] = []
  await breathe()
  for (let i = 0; i < 30000 && blades.length < 9000; i++) {
    const x = (rnd() - 0.5) * 2 * (HALF_X - 0.1)
    const z = -4 + rnd() * 13.9
    const y = ground.height(x, z)
    if (y < WATER_Y + 0.2 || y > 4 || ground.slope(x, z) > 0.8 || ground.track(x, z) < 0.62 || offRoad(x, z) < 0.3) continue
    if (flats.some((f) => Math.hypot(x - f.x, z - f.z) < f.r * 0.72)) continue
    if (rnd() > 0.35 + noise(x * 1.7, z * 1.7)) continue
    const s = 0.09 + rnd() * 0.11
    q.setFromAxisAngle(Y, rnd() * 6.28)
    const t = rnd()
    blades.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.01, z), q, new THREE.Vector3(s, s, s)), c: new THREE.Color(0.10 + 0.11 * t, 0.18 + 0.07 * t, 0.026) })
    if (noise(x * 0.9 + 40, z * 0.9) > 0.6 && rnd() < 0.55) {
      const f = 0.018 + rnd() * 0.012
      petals.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y + s * 0.8, z), q, new THREE.Vector3(f, f, f)), c: new THREE.Color(["#f7f3e6", "#f2c230", "#e8668a", "#f7f3e6"][Math.floor(rnd() * 4)]) })
    }
  }
  const spread = (geo: THREE.BufferGeometry, mat: THREE.Material, l: typeof blades, shadow: boolean) => {
    const mesh = new THREE.InstancedMesh(geo, mat, l.length)
    l.forEach((t, i) => {
      mesh.setMatrixAt(i, t.m)
      mesh.setColorAt(i, t.c)
    })
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    scene.add(mesh)
  }
  await breathe()
  spread(tuft, own(dress(std({ vertexColors: true, side: THREE.DoubleSide }), { detail: "if (!gl_FrontFacing) normal = -normal;" })), blades, false)
  await breathe()
  spread(new THREE.IcosahedronGeometry(1, 0), own(dress(std({}))), petals, false)
  const boulder = new THREE.IcosahedronGeometry(1, 2)
  {
    const p = boulder.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      const b = 0.72 + 0.5 * noise(x * 1.6 + 5 + z, y * 1.6 + z * 1.4)
      p.setXYZ(i, x * b, y * b * 0.75, z * b)
    }
    boulder.computeVertexNormals()
  }
  const rocks: typeof blades = []
  await breathe()
  for (let i = 0; i < 9000 && rocks.length < 620; i++) {
    const x = (rnd() - 0.5) * 2 * (HALF_X - 0.3)
    const z = BACK_Z + rnd() * 19.7
    const y = ground.height(x, z)
    const shore = y > WATER_Y - 0.12 && y < WATER_Y + 0.3
    // Scree under the crags.
    const foot = y > 1.6 && y < 3.4 && ground.slope(x, z) < 1.1 && rnd() < 0.5 && [[0.5, 0], [-0.5, 0], [0, -0.5], [0, 0.5]].some(([a, b]) => ground.height(x + a, z + b) > y + 0.75)
    if (!shore && !foot && !(ground.slope(x, z) > 0.45 && ground.slope(x, z) < 0.7 && y < 2.6 && rnd() < 0.12)) continue
    if (ground.track(x, z) < 0.75 || (z > 8.6 && x > -1)) continue
    const s = 0.05 + rnd() * rnd() * 0.2
    q.setFromEuler(new THREE.Euler(rnd() * 0.6, rnd() * 6.28, rnd() * 0.6))
    const t = 0.19 + rnd() * 0.13
    rocks.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y - s * 0.12, z), q, new THREE.Vector3(s * (1 + rnd() * 0.5), s, s)), c: new THREE.Color(t, t * 0.96, t * 0.86) })
  }
  await breathe()
  spread(boulder, own(dress(std({}), { detail: "{ float a = tn3(vWPos * 16.0); diffuseColor.rgb *= 0.6 + 0.7 * a; normal = tilt(normal, (vec3(a, tn3(vWPos * 16.0 + 5.0), tn3(vWPos * 16.0 + 9.0)) - 0.5) * 0.6); }" })), rocks, true)

  const table = put(new THREE.PlaneGeometry(90, 34).rotateX(-Math.PI / 2), own(dress(std({ color: "#6f4c33", roughness: 0.42 }), { detail: TABLE })))
  table.position.set(0, -0.7, FRONT_Z + 17.1)

  // ---- The base it is built on: a board cut to the shape of the land, lipped in oak.
  const oak = own(dress(new THREE.MeshPhysicalMaterial({ color: "#4a3021", roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.22, envMap: env }), { detail: OAK }))
  const board = (at: (k: number) => [number, number], n: number, nx: number, nz: number) => {
    const pos: number[] = []
    const t = 0.22
    for (let i = 0; i < n; i++) {
      const [x0, z0] = at(i / n)
      const [x1, z1] = at((i + 1) / n)
      const y0 = ground.height(x0, z0) + 0.07
      const y1 = ground.height(x1, z1) + 0.07
      const f = (x: number, y: number, z: number, o: number) => [x + nx * o, y, z + nz * o]
      const face = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...b, ...d, ...c)
      face(f(x0, -13, z0, t), f(x1, -13, z1, t), f(x0, y0, z0, t), f(x1, y1, z1, t))
      face(f(x0, y0, z0, t), f(x1, y1, z1, t), f(x0, y0, z0, 0), f(x1, y1, z1, 0))
      face(f(x1, -2.4, z1, 0), f(x0, -2.4, z0, 0), f(x1, y1, z1, 0), f(x0, y0, z0, 0))
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.computeVertexNormals()
    put(g, oak)
  }
  board((k) => [-HALF_X + 2 * HALF_X * k, FRONT_Z], 170, 0, 1)
  let plate: THREE.Mesh | null = null
  await breathe()
  // A brass plate on the front, screwed on by whoever built it.
  {
    const c = document.createElement("canvas")
    c.width = 1024
    c.height = 224
    const g = pen(c)
    g.fillStyle = "#c99a45"
    g.fillRect(0, 0, 1024, 224)
    g.strokeStyle = "#2a1a08"
    g.lineWidth = 5
    g.strokeRect(20, 20, 984, 184)
    g.fillStyle = "#2a1a08"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.font = "600 84px Georgia, 'Times New Roman', serif"
    g.fillText("BRANCH LINE", 512, 82)
    g.font = "italic 600 58px Georgia, 'Times New Roman', serif"
    g.fillText("Valley and viaduct, scale 1:87", 512, 160)
    for (const x of [50, 974]) {
      g.beginPath()
      g.arc(x, 112, 11, 0, 7)
      g.fill()
    }
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    plate = put(new THREE.BoxGeometry(3.4, 0.74, 0.04), own(dress(std({ map: tex, roughness: 0.32, metalness: 0.75, envMapIntensity: 1.6 }), { detail: "{ float a = tn(vWPos.xy * vec2(5.0, 60.0)); roughnessFactor += (a - 0.5) * 0.2; }" })))
    plate.position.set(6.6, 0.2, FRONT_Z + 0.24)
    texes.push(tex)
  }
  await breathe()
  board((k) => [HALF_X, FRONT_Z - (FRONT_Z - BACK_Z) * k], 100, 1, 0)
  board((k) => [-HALF_X, BACK_Z + (FRONT_Z - BACK_Z) * k], 100, -1, 0)

  return {
    gleam,
    plate,
    dispose() {
      for (const m of mats) m.dispose()
      for (const x of texes) x.dispose()
    },
  }
}

import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"

/**
 * Silks. Five long panels of dip-dyed silk hang drying from a steel rail in
 * a pale, high hall, the afternoon sun behind them through tall windows, so
 * the cloth glows with its colour wherever the light comes through. A
 * draught from the windows keeps them swaying. Press on a panel to take hold
 * of the cloth there and pull it: it stretches into folds after your hand,
 * and swings back when you let go. A quick sweep without pressing pushes air
 * through them.
 *
 * Each panel is a grid of particles integrated with Verlet steps and held
 * by distance constraints (along, across, diagonal and a soft skip-one bend),
 * pinned along the top. Air acts on each particle through its normal, so the
 * cloth billows and flutters rather than drifting. Silk is lit by the sun
 * from behind: its back-lit side adds the dye colour times the light that
 * passes through, plus three.js sheen for the sheen on the front.
 */

const NOISE_GLSL = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y);
}
`

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(60.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.2308).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.14;
  c = aces(c * 0.85);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

/** Window glass seen from inside: a bright, slightly blue-white sky with the far bars soft. */
const WINDOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSky;
void main() {
  vec3 c = mix(uSky * 1.15, uSky * vec3(0.85, 0.92, 1.05), vUv.y);
  gl_FragColor = vec4(c, 1.0);
}
`

// Dip-dyed panels: colour at the top, colour at the hem, and a soft tide between.
const DYES: [string, string, string][] = [
  ["#f3b41b", "#e0561f", "#f6d36a"],
  ["#d1206f", "#5b1a7a", "#ef7fae"],
  ["#0c8b8c", "#0b3f6b", "#69c7c0"],
  ["#2a3a9a", "#121a4a", "#6f86d8"],
  ["#f2643a", "#b81f35", "#f9a77e"],
]

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function dyeAtlas(): THREE.CanvasTexture {
  const PW = 192
  const H = 1024
  const cv = document.createElement("canvas")
  cv.width = PW * DYES.length
  cv.height = H
  const g = cv.getContext("2d")!
  const r = rng(5)
  DYES.forEach(([top, hem, pale], i) => {
    const x0 = i * PW
    // Pale undyed band at the top where it was held out of the bath.
    const grad = g.createLinearGradient(0, 0, 0, H)
    grad.addColorStop(0, pale)
    grad.addColorStop(0.16, pale)
    grad.addColorStop(0.3, top)
    grad.addColorStop(0.62, top)
    grad.addColorStop(0.9, hem)
    grad.addColorStop(1, hem)
    g.fillStyle = grad
    g.fillRect(x0, 0, PW, H)
    // Tide lines: where the dye stood still for a while, a darker edge.
    for (const ty of [0.22, 0.27, 0.71, 0.79]) {
      g.strokeStyle = `rgba(0,0,0,${0.06 + r() * 0.05})`
      g.lineWidth = 2 + r() * 3
      g.beginPath()
      for (let s = 0; s <= 24; s++) {
        const x = x0 + (s / 24) * PW
        const y = (ty + Math.sin(s * 0.9 + i + ty * 20) * 0.006 + (r() - 0.5) * 0.004) * H
        if (s === 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
    }
    // Mottling of uneven dye.
    for (let k = 0; k < 140; k++) {
      const light = r() < 0.5
      const a = 0.012 + r() * 0.025
      const x = x0 + r() * PW
      const y = r() * H
      const len = 60 + r() * 260
      const lg = g.createLinearGradient(0, y, 0, y + len)
      const c = light ? "255,255,255" : "0,0,0"
      lg.addColorStop(0, `rgba(${c},0)`)
      lg.addColorStop(0.5, `rgba(${c},${a})`)
      lg.addColorStop(1, `rgba(${c},0)`)
      g.fillStyle = lg
      g.fillRect(x, y, 2 + r() * 10, len)
    }
    // Rolled hems down the sides and along the bottom.
    g.fillStyle = "rgba(0,0,0,0.16)"
    g.fillRect(x0, 0, 3, H)
    g.fillRect(x0 + PW - 3, 0, 3, H)
    g.fillRect(x0, H - 6, PW, 6)
  })
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

const C = 26 // particles across
const R = 58 // particles down
const PANEL_W = 1.1
const PANEL_L = 3.4
const RAIL_Y = 4.25
const SPACING = 1.36
const GATHER = 0.7
const RING_COLS = [0, 5, 10, 15, 20, 25]

class Cloth {
  n = C * R
  pos = new Float32Array(C * R * 3)
  prev = new Float32Array(C * R * 3)
  rest = new Float32Array(C * R * 3)
  inv = new Float32Array(C * R)
  nrm = new Float32Array(C * R * 3)
  cons: Int32Array
  len: Float32Array
  stiff: Float32Array
  tetherPin: Int32Array
  tetherLen: Float32Array
  geo: THREE.BufferGeometry

  constructor(x0: number, z0: number, col: number) {
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        // The top is gathered onto rings at three quarters of the cloth's width.
        const x = x0 + (i / (C - 1) - 0.5) * PANEL_W * (j === 0 ? GATHER : 1)
        const y = RAIL_Y - (j / (R - 1)) * PANEL_L
        // Start with soft pleats from the gather so the cloth buckles into folds, not flat.
        const z = z0 + Math.sin((i / (C - 1)) * Math.PI * 9 + col) * 0.055 * (0.35 + 0.65 * Math.exp(-j / 18))
        this.pos.set([x, y, z], k * 3)
        this.prev.set([x, y, z], k * 3)
        this.rest.set([x, y, z0], k * 3)
        this.inv[k] = j === 0 && RING_COLS.includes(i) ? 0 : 1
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
        if (i + 2 < C) add(k, k + 2, 0.05)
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
    this.cons = new Int32Array(c)
    this.stiff = new Float32Array(s)
    this.len = new Float32Array(s.length)
    for (let q = 0; q < s.length; q++) {
      const a = this.cons[q * 2] * 3
      const b = this.cons[q * 2 + 1] * 3
      this.len[q] = Math.hypot(this.pos[a] - this.pos[b], this.pos[a + 1] - this.pos[b + 1], this.pos[a + 2] - this.pos[b + 2])
    }
    // Geometry: uv into this panel's column of the dye atlas.
    const uv = new Float32Array(C * R * 2)
    for (let j = 0; j < R; j++)
      for (let i = 0; i < C; i++) {
        const k = j * C + i
        uv[k * 2] = (col + 0.012 + (i / (C - 1)) * 0.976) / DYES.length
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

  updateNormals() {
    this.geo.computeVertexNormals()
    ;(this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true
  }

  step(dt: number, t: number, wind: (x: number, y: number, z: number, t: number, out: Float32Array) => void, gust: { p: THREE.Vector3; v: THREE.Vector3; k: number }) {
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
    const inv = this.inv
    const m = len.length
    for (let it = 0; it < iters; it++) {
      for (let q = 0; q < m; q++) {
        const ia = cons[q * 2]
        const ib = cons[q * 2 + 1]
        const wa = inv[ia]
        const wb = inv[ib]
        const ws = wa + wb
        if (ws === 0) continue
        const a = ia * 3
        const b = ib * 3
        const dx = p[b] - p[a]
        const dy = p[b + 1] - p[a + 1]
        const dz = p[b + 2] - p[a + 2]
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9
        // Silk barely stretches but folds freely: stretch is corrected, squash only softly.
        let diff = (d - len[q]) / d
        if (diff < 0) diff *= 0.12
        const s = (diff * stiff[q]) / ws
        p[a] += dx * s * wa
        p[a + 1] += dy * s * wa
        p[a + 2] += dz * s * wa
        p[b] -= dx * s * wb
        p[b + 1] -= dy * s * wb
        p[b + 2] -= dz * s * wb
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

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.8, 0.82, 0.85)
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 80)

  // Toward the sun: high, behind the silks, a little from the left.
  const L = new THREE.Vector3(-0.32, 0.72, -0.62).normalize()
  const SKY = new THREE.Color(3.2, 3.35, 3.6)

  // ---- The hall the cloth and floor reflect.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0.55, 0.56, 0.58)
  const envGeo: THREE.BufferGeometry[] = []
  const card = (w: number, h: number, c: THREE.Color, pos: THREE.Vector3, look: THREE.Vector3) => {
    const geo = new THREE.PlaneGeometry(w, h)
    envGeo.push(geo)
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }))
    m.position.copy(pos)
    m.lookAt(look)
    envScene.add(m)
  }
  {
    const o = new THREE.Vector3()
    for (const x of [-3, 0, 3]) card(1.6, 4.5, SKY.clone().multiplyScalar(1.4), new THREE.Vector3(x, 3, -6), o)
    card(20, 20, new THREE.Color(0.5, 0.5, 0.52), new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, 0))
    card(14, 8, new THREE.Color(0.95, 0.95, 0.96), new THREE.Vector3(0, 8, 0), o)
    card(6, 5, new THREE.Color(1.1, 1.0, 0.92), new THREE.Vector3(0, 3, 8), o)
  }
  const env = pmrem.fromScene(envScene, 0.03).texture
  pmrem.dispose()
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose()
  })
  for (const g of envGeo) g.dispose()

  // ---- Light: the sun behind the cloth, a soft fill from the room.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.9, 0.76), 3.4)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  {
    const sc = sun.shadow.camera
    sc.left = -7
    sc.right = 7
    sc.top = 7
    sc.bottom = -7
    sc.near = 1
    sc.far = 40
  }
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.03
  sun.position.copy(L).multiplyScalar(16)
  sun.target.position.set(0, 1.5, 0)
  scene.add(sun, sun.target)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.85, 0.88, 0.95), new THREE.Color(0.42, 0.4, 0.38), 0.22))
  const fill = new THREE.DirectionalLight(new THREE.Color(1.0, 0.95, 0.9), 0.8)
  fill.position.set(-9, 3.5, 3)
  scene.add(fill)

  // ---- The hall: pale polished concrete, a white wall with tall windows.
  const floorMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.62, 0.62, 0.62), roughness: 0.42, envMap: env, envMapIntensity: 0.7, clearcoat: 0.3, clearcoatRoughness: 0.25 })
  floorMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vFW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vFW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vFW;\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec2 q = vFW.xz;
  float cloud = tn(q * 0.7) * 0.5 + tn(q * 2.3) * 0.3 + tn(q * 9.0) * 0.2;
  diffuseColor.rgb *= 0.86 + 0.2 * cloud;
  // Saw-cut joints in a 3 m grid.
  vec2 jq = abs(fract(q / 3.0 + 0.5) - 0.5) * 3.0;
  float fw = fwidth(q.x) + 0.004;
  float joint = 1.0 - smoothstep(0.004, 0.004 + fw, min(jq.x, jq.y));
  diffuseColor.rgb *= 1.0 - joint * 0.35;`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = 0.32 + tn(vFW.xz * 1.3) * 0.25;")
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 30), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const wallMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.72, 0.71, 0.69), roughness: 0.9, envMap: env, envMapIntensity: 0.3 })
  const WALL_Z = -4.2
  const WIN_W = 1.5
  const WIN_B = 0.6
  const WIN_T = 6.2
  const wins = [-4.5, -2.25, 0, 2.25, 4.5]
  const wallGeos: THREE.BufferGeometry[] = []
  const wallPiece = (w: number, h: number, x: number, y: number) => {
    const g = new THREE.BoxGeometry(w, h, 0.5)
    wallGeos.push(g)
    const m = new THREE.Mesh(g, wallMat)
    m.position.set(x, y, WALL_Z - 0.25)
    m.receiveShadow = true
    m.castShadow = true
    scene.add(m)
  }
  {
    // Piers between the windows, a sill below and a lintel above.
    const left = -12
    const right = 12
    let x = left
    for (const wx of wins) {
      const a = wx - WIN_W / 2
      wallPiece(a - x, WIN_T - WIN_B, (a + x) / 2, (WIN_B + WIN_T) / 2)
      x = wx + WIN_W / 2
    }
    wallPiece(right - x, WIN_T - WIN_B, (right + x) / 2, (WIN_B + WIN_T) / 2)
    wallPiece(right - left, WIN_B, 0, WIN_B / 2)
    wallPiece(right - left, 3, 0, WIN_T + 1.5)
  }
  // Glass, and steel glazing bars that cast the window's shadow pattern.
  const winMat = new THREE.ShaderMaterial({ vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`, fragmentShader: WINDOW_FRAG, uniforms: { uSky: { value: new THREE.Vector3(SKY.r, SKY.g, SKY.b) } } })
  const barMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.06, 0.065, 0.07), roughness: 0.5, metalness: 0.6, envMap: env })
  const barGeo = new THREE.BoxGeometry(1, 1, 1)
  for (const wx of wins) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(WIN_W, WIN_T - WIN_B), winMat)
    glass.position.set(wx, (WIN_B + WIN_T) / 2, WALL_Z - 0.35)
    scene.add(glass)
    const bar = (w: number, h: number, x: number, y: number) => {
      const m = new THREE.Mesh(barGeo, barMat)
      m.scale.set(w, h, 0.06)
      m.position.set(x, y, WALL_Z - 0.3)
      m.castShadow = true
      scene.add(m)
    }
    for (let r = 1; r < 6; r++) bar(WIN_W, 0.045, wx, WIN_B + ((WIN_T - WIN_B) * r) / 6)
    bar(0.045, WIN_T - WIN_B, wx, (WIN_B + WIN_T) / 2)
  }

  // ---- Shafts of sun from each window, slanting down across the hall through
  // dusty air: a prism of the window pushed along the light, drawn additively,
  // brighter through its middle and fading toward the floor and the far side.
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vW; varying vec3 vL; attribute vec3 aLocal; void main(){ vL = aLocal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${NOISE_GLSL}
varying vec3 vW; varying vec3 vL; uniform vec3 uCol; uniform float uTime;
void main() {
  // vL: x,y across the window (0..1), z along the light (0..1).
  float edge = smoothstep(0.0, 0.25, vL.x) * smoothstep(1.0, 0.75, vL.x) * 1.0;
  float along = smoothstep(0.0, 0.08, vL.z) * (1.0 - smoothstep(0.35, 1.0, vL.z));
  float dust = 0.65 + 0.35 * tn(vW.xy * 1.3 + vec2(uTime * 0.05, -uTime * 0.03)) ;
  float a = edge * along * dust * smoothstep(0.0, 1.2, vW.y);
  gl_FragColor = vec4(uCol * a, 1.0);
}`,
    uniforms: { uCol: { value: new THREE.Vector3(0.07, 0.065, 0.05) }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  })
  {
    // Three crossed ribbons per window along the beam read as a soft volume from any side.
    const len = 13
    const dirIn = L.clone().negate()
    const right = new THREE.Vector3(1, 0, 0)
    const up = new THREE.Vector3().crossVectors(dirIn, right).normalize()
    for (const wx of wins) {
      const c0 = new THREE.Vector3(wx, (WIN_B + WIN_T) / 2, WALL_Z - 0.3)
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI
        const across = right.clone().multiplyScalar(Math.cos(a) * WIN_W).addScaledVector(up, Math.sin(a) * (WIN_T - WIN_B) * 0.6)
        const pos: number[] = []
        const loc: number[] = []
        for (const [u, z] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const p = c0.clone().addScaledVector(across, u - 0.5).addScaledVector(dirIn, z * len)
          pos.push(p.x, p.y, p.z)
          loc.push(u, 0.5, z)
        }
        const g = new THREE.BufferGeometry()
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
        g.setAttribute("aLocal", new THREE.Float32BufferAttribute(loc, 3))
        g.setIndex([0, 1, 2, 1, 3, 2])
        g.computeBoundingSphere()
        wallGeos.push(g)
        const m = new THREE.Mesh(g, shaftMat)
        m.renderOrder = 5
        scene.add(m)
      }
    }
  }

  // ---- The rail and its hangers.
  const steelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.08, 0.085), roughness: 0.35, metalness: 0.8, envMap: env })
  const railLen = SPACING * 4 + PANEL_W + 0.8
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, railLen, 16), steelMat)
  rail.rotation.z = Math.PI / 2
  rail.position.set(0, RAIL_Y + 0.03, 0)
  rail.castShadow = true
  scene.add(rail)
  for (const x of [-railLen / 2 + 0.2, railLen / 2 - 0.2]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 3, 8), steelMat)
    rod.position.set(x, RAIL_Y + 1.53, 0)
    rod.castShadow = true
    scene.add(rod)
  }
  const ringGeo = new THREE.TorusGeometry(0.035, 0.006, 8, 20)
  const rings = new THREE.InstancedMesh(ringGeo, steelMat, 5 * 6)
  rings.castShadow = true
  scene.add(rings)

  // ---- The silks.
  const atlas = dyeAtlas()
  const sunV = { value: new THREE.Vector3() }
  const sunC = { value: new THREE.Vector3(1.0 * 3.4, 0.9 * 3.4, 0.76 * 3.4) }
  const skyC = { value: new THREE.Vector3(SKY.r, SKY.g, SKY.b) }
  const silkMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: atlas,
    roughness: 0.55,
    sheen: 0.7,
    sheenRoughness: 0.4,
    sheenColor: new THREE.Color(0.75, 0.7, 0.65),
    side: THREE.DoubleSide,
    envMap: env,
    envMapIntensity: 0.5,
  })
  silkMat.onBeforeCompile = (sh) => {
    sh.uniforms.uSunV = sunV
    sh.uniforms.uSunC = sunC
    sh.uniforms.uSkyC = skyC
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uSunV;\nuniform vec3 uSunC;\nuniform vec3 uSkyC;\nvarying vec3 vSW;\nfloat winMask(vec3 p) {\n  float x = p.x / 2.25;\n  float cell = abs(x - floor(x + 0.5)) * 2.25;\n  float inX = (1.0 - smoothstep(0.5, 0.85, cell)) * (1.0 - smoothstep(5.0, 5.6, abs(p.x)));\n  float inY = smoothstep(0.3, 0.9, p.y) * (1.0 - smoothstep(5.8, 6.4, p.y));\n  return inX * inY;\n}")
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
  // Thin silk passes the light that falls on its far side, coloured by the dye twice over.
  float through = max(dot(-normal, uSunV), 0.0);
  vec3 dye = diffuseColor.rgb;
  reflectedLight.directDiffuse += dye * dye * uSunC * through * 0.75;
  // The windows' skylight through the cloth, softer and everywhere.
  reflectedLight.indirectDiffuse += dye * uSkyC * 0.03;
  // Where a window stands behind the cloth, its brightness glows through, softened by the weave.
  vec3 vd = normalize(vSW - cameraPosition);
  vec3 wp = vSW + vd * max((-4.5 - vSW.z) / min(vd.z, -0.05), 0.0);
  reflectedLight.indirectDiffuse += dye * uSkyC * winMask(wp) * 0.3;`
      )
  }
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide })
  const cloths: Cloth[] = []
  const silks: THREE.Mesh[] = []
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * SPACING
    const z = (i % 2 === 0 ? 0.08 : -0.08) + (i === 2 ? 0.05 : 0)
    const c = new Cloth(x, z, i)
    cloths.push(c)
    const m = new THREE.Mesh(c.geo, silkMat)
    m.castShadow = true
    m.receiveShadow = true
    m.customDepthMaterial = depthMat
    m.frustumCulled = false
    silks.push(m)
    scene.add(m)
  }
  {
    const m4 = new THREE.Matrix4()
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2)
    let k = 0
    cloths.forEach((c) => {
      for (const i of RING_COLS) {
        m4.compose(new THREE.Vector3(c.rest[i * 3], RAIL_Y, c.rest[i * 3 + 2]), q, new THREE.Vector3(1, 1, 1))
        rings.setMatrixAt(k++, m4)
      }
    })
    rings.instanceMatrix.needsUpdate = true
  }

  // A draught from the windows: a steady push toward the room with slow gusts
  // that roll along the row, and small eddies so no two panels move alike.
  const wind = (x: number, y: number, _z: number, t: number, out: Float32Array) => {
    const g = 0.55 + 0.45 * Math.sin(t * 0.37 - x * 0.35) * Math.sin(t * 0.13 + 1.7) + 0.25 * Math.sin(t * 1.1 - x * 0.9 + y * 0.4)
    out[0] = 0.1 * Math.sin(t * 0.29 + y * 0.6 + x)
    out[1] = 0.05 * Math.sin(t * 0.5 + x * 2.0)
    out[2] = (0.22 + 0.5 * Math.max(0, g)) * windK
  }
  let windK = 1

  // ---- Post.
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  const bloomA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const bloomB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.4 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.82, 0.82, 0.83) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  let wasPressed = false
  let grab: { c: Cloth; k: number; plane: THREE.Plane } | null = null
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()
  const target = new THREE.Vector3()
  const lastHand = new THREE.Vector3()
  let handInit = false
  const gust = { p: new THREE.Vector3(), v: new THREE.Vector3(), k: 0 }
  const sway = new THREE.Vector2()
  const camLook = new THREE.Vector3()
  const rowPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
  let simT = 0

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    // Wide screens see the whole row; tall ones the middle three, top to floor.
    camera.fov = camera.aspect >= 1 ? 35 : 52
    camera.updateProjectionMatrix()
  }

  function simulate(dt: number) {
    const sub = 2
    const h = dt / sub
    for (let s = 0; s < sub; s++) {
      simT += h
      for (const c of cloths) c.step(h, simT, wind, gust)
      if (grab) {
        const a = grab.k * 3
        const p = grab.c.pos
        // The held point follows the hand; its neighbours follow through the cloth.
        p[a] += (target.x - p[a]) * 0.5
        p[a + 1] += (target.y - p[a + 1]) * 0.5
        p[a + 2] += (target.z - p[a + 2]) * 0.5
      }
      for (const c of cloths) c.solve(8)
    }
    for (const c of cloths) c.updateNormals()
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, rt: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(rt)
    await renderer.compileAsync(root, cam)
  }

  // Let the cloth settle into the draught before the first frame.
  for (let i = 0; i < 90; i++) simulate(1 / 60)

  return {
    async prepare() {
      if (size[0] === 0) resize(1280, 800)
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const qm = new THREE.Mesh(fsQuad.geometry, mat)
        qm.frustumCulled = false
        return compileFor(qm, fsCam, rt)
      }
      await Promise.all([post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, null)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 30)
      windK = inputs.controls.draught ?? 1
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // Camera: standing in the hall, leaning a little with the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.07) * 0.3
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : 0
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.2))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.2))
      const tall = camera.aspect < 1
      // Standing off to the right, looking along the row so the silks overlap in depth.
      const dist = tall ? 5.4 : 8.6
      const yaw = (tall ? 0.2 : 0.24) + sway.x * 0.06
      camera.position.set(Math.sin(yaw) * dist, (tall ? 2.0 : 1.6) - sway.y * 0.15, Math.cos(yaw) * dist)
      camLook.set(sway.x * 0.1, tall ? 2.45 : 2.3, -0.3)
      camera.lookAt(camLook)
      camera.updateMatrixWorld()

      ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
      ray.setFromCamera(ndc, camera)

      // Press: take hold of the cloth under the hand.
      if (pressed && !wasPressed) {
        for (const m of silks) m.geometry.computeBoundingSphere()
        const hits = ray.intersectObjects(silks, false)
        if (hits.length && hits[0].face) {
          const mi = silks.indexOf(hits[0].object as THREE.Mesh)
          const c = cloths[mi]
          const f = hits[0].face
          let best = f.a
          let bd = Infinity
          for (const k of [f.a, f.b, f.c]) {
            const d = hit.set(c.pos[k * 3], c.pos[k * 3 + 1], c.pos[k * 3 + 2]).distanceToSquared(hits[0].point)
            if (d < bd) {
              bd = d
              best = k
            }
          }
          if (c.inv[best] > 0) {
            const n = camera.getWorldDirection(new THREE.Vector3()).negate()
            grab = { c, k: best, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, hits[0].point) }
            c.inv[best] = 0
          }
        }
      }
      if (!pressed && grab) {
        grab.c.inv[grab.k] = 1
        grab = null
      }
      wasPressed = pressed
      if (grab && ray.ray.intersectPlane(grab.plane, hit)) target.copy(hit)

      // A sweep of the hand moves the air where it passes.
      if (ray.ray.intersectPlane(rowPlane, hit)) {
        if (!handInit) {
          lastHand.copy(hit)
          handInit = true
        }
        gust.v.subVectors(hit, lastHand).divideScalar(dt).clampLength(0, 6)
        gust.v.z += gust.v.length() * 0.4
        gust.p.copy(hit)
        lastHand.copy(hit)
        gust.k = live && !grab ? 0.35 : 0
      }

      simulate(dt)

      sunV.value.copy(L).transformDirection(camera.matrixWorldInverse)
      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      shaftMat.uniforms.uTime.value = t
      pass(finalMat, null)
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      for (const g of wallGeos) g.dispose()
      depthMat.dispose()
      env.dispose()
      atlas.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}

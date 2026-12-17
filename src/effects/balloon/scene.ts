import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"

/**
 * Daybreak. Drifting in a hot-air balloon over a valley of eroded tuff
 * canyons just after sunrise, mist lying in the valleys, two dozen other
 * balloons floating at their own heights across the light. Hold to fire the
 * burner: the flame roars up into the envelope, which glows, and the
 * balloon climbs as the air inside heats. Let go and it slowly sinks. The
 * wind blows a different way at each height, as it does at dawn, so
 * choosing your height is how you steer.
 *
 * The terrain is drawn by its vertex shader from a height function of world
 * position on a grid that follows the camera, so the valley never ends; the
 * low sun's shadows are marched per vertex along the same function.
 */

const TERRAIN_GLSL = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y); }
float tfbm(vec2 p, int oct) { float a = 0.5, s = 0.0; mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 6; i++) { if (i >= oct) break; s += a * tn(p); p = r * p * 2.02 + 7.3; a *= 0.5; } return s; }
// Eroded tuff: rolling plateaus cut by valleys, stepped into soft terraces.
float terrain(vec2 p, int oct) {
  float n = tfbm(p * 0.0021, oct);
  float valley = abs(tn(p * 0.0011 + 3.1) - 0.5) * 2.0;
  float h = pow(max(n - 0.18, 0.0), 1.5) * 420.0 * smoothstep(0.02, 0.4, valley);
  float t = h / 24.0;
  float terr = (floor(t) + smoothstep(0.15, 0.85, fract(t))) * 24.0;
  h = mix(h, terr, 0.22);
  h += tn(p * 0.03) * 1.2 * smoothstep(5.0, 40.0, h);
  return h;
}
`

const SKY_GLSL = /* glsl */ `
uniform vec3 uSunW;
vec3 sunCol() { return vec3(1.0, 0.64, 0.36); }
vec3 skyCol(vec3 d) {
  float y = d.y;
  float mu = max(dot(d, uSunW), 0.0);
  vec3 zen = vec3(0.12, 0.26, 0.58);
  vec3 hor = vec3(1.02, 0.7, 0.5);
  vec3 c = mix(hor, zen, pow(clamp(y * 1.6 + 0.05, 0.0, 1.0), 0.55));
  // Warm side toward the sun, cool and pink away from it.
  float side = pow(dot(d, uSunW) * 0.5 + 0.5, 3.0);
  c *= mix(vec3(0.82, 0.88, 1.02), vec3(1.25, 0.92, 0.68), side);
  c = mix(c, vec3(1.15, 0.62, 0.42), (1.0 - smoothstep(0.0, 0.22, y)) * side * 0.5);
  c += sunCol() * (pow(mu, 10.0) * 0.8 + pow(mu, 200.0) * 3.0);
  c += vec3(30.0, 24.0, 16.0) * smoothstep(0.9993, 0.9997, mu);
  return c * 1.1;
}
// Morning haze: denser low down, warm toward the sun.
vec3 hazeCol(vec3 d) {
  float mu = max(dot(normalize(vec3(d.x, 0.02, d.z)), uSunW), 0.0);
  float side = pow(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunW.x, 0.0, uSunW.z))) * 0.5 + 0.5, 2.0);
  return mix(vec3(0.7, 0.66, 0.7), vec3(1.2, 0.8, 0.55), side) + vec3(0.3, 0.2, 0.1) * pow(mu, 8.0);
}
vec3 applyHaze(vec3 c, vec3 cam, vec3 w) {
  vec3 d = w - cam;
  float dist = length(d);
  // Height fog integrated along the ray: mist pools in the valleys.
  float k = 0.0008;
  float hf = 1.0 / 28.0;
  float y0 = cam.y * hf, y1 = w.y * hf;
  float dy = y1 - y0;
  float od = abs(dy) > 1e-3 ? (exp(-y0) - exp(-y1)) / dy : exp(-y0);
  float fog = 1.0 - exp(-dist * k * od - dist * 0.00008);
  return mix(c, hazeCol(d / max(dist, 1e-3)), clamp(fog, 0.0, 1.0));
}
`

const TERRAIN_VERT = /* glsl */ `
${TERRAIN_GLSL}
uniform vec2 uOrigin;
uniform vec3 uSunW;
varying vec3 vW;
varying vec3 vN;
varying float vShadow;
void main() {
  vec2 p = position.xz + uOrigin;
  float h = terrain(p, 6);
  float e = 3.0;
  float hx = terrain(p + vec2(e, 0.0), 5);
  float hz = terrain(p + vec2(0.0, e), 5);
  vN = normalize(vec3(h - hx, e, h - hz));
  vW = vec3(p.x, h, p.y);
  // March toward the low sun along the height function.
  vec2 sd = normalize(uSunW.xz);
  float slope = uSunW.y / length(uSunW.xz);
  float sh = 1.0;
  // Start from the same octaves the march samples, or fine relief shadows itself.
  float h4 = terrain(p, 3) + 2.0;
  for (int i = 1; i <= 12; i++) {
    float d = float(i * i) * 6.0;
    float hh = terrain(p + sd * d, 3);
    sh = min(sh, clamp((h4 + slope * d - hh) / (d * 0.32) + 0.5, 0.0, 1.0));
  }
  vShadow = sh;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`

const TERRAIN_FRAG = /* glsl */ `
${TERRAIN_GLSL}
${SKY_GLSL}
uniform vec3 uCam;
varying vec3 vW;
varying vec3 vN;
varying float vShadow;
void main() {
  // Per-pixel normal from the same height function: crisp ledges, no facets.
  float e = 1.5;
  float h0 = terrain(vW.xz, 6);
  vec3 N = normalize(vec3(h0 - terrain(vW.xz + vec2(e, 0.0), 6), e, h0 - terrain(vW.xz + vec2(0.0, e), 6)));
  N = normalize(mix(N, normalize(vN), smoothstep(400.0, 1400.0, length(vW - uCam))));
  float slope = 1.0 - N.y;
  // Layered tuff in cream, rose and ochre; flat ground dusty with orchards.
  float band = smoothstep(0.2, 0.8, tn(vec2(vW.y * 0.09, tn(vW.xz * 0.01) * 2.0)));
  vec3 tuff = mix(vec3(0.84, 0.68, 0.5), vec3(0.78, 0.5, 0.38), band);
  tuff = mix(tuff, vec3(0.88, 0.8, 0.68), smoothstep(0.6, 0.9, tn(vW.xz * 0.05 + vW.y * 0.1)));
  vec3 flat_ = mix(vec3(0.52, 0.42, 0.3), vec3(0.34, 0.38, 0.2), smoothstep(0.45, 0.7, tn(vW.xz * 0.012)));
  // Patchwork of fields and dark orchards on the valley floor.
  vec2 q = mat2(0.86, -0.5, 0.5, 0.86) * vW.xz;
  vec2 cell = floor(q / vec2(52.0, 23.0) + vec2(tn(q * 0.008), tn(q * 0.008 + 4.0)) * 1.4);
  float plot = th(cell);
  flat_ *= mix(0.9, 1.06, plot);
  flat_ = mix(flat_, vec3(0.2, 0.25, 0.12), step(0.72, plot) * 0.6 * smoothstep(70.0, 20.0, vW.y));
  // Lone trees as dark dots, faded before they fall under a pixel.
  vec2 tg = vW.xz / 9.0;
  vec2 tc = floor(tg);
  float tr = th(tc + 17.0);
  float tdot = smoothstep(0.16 + 0.16 * th(tc + 5.0), 0.06, length(fract(tg) - 0.5 - (vec2(th(tc + 3.0), th(tc + 9.0)) - 0.5) * 0.4));
  float tfade = 1.0 - smoothstep(0.15, 0.4, fwidth(tg.x));
  flat_ = mix(flat_, vec3(0.12, 0.16, 0.07), tdot * step(0.5, tr) * smoothstep(0.5, 0.65, tn(vW.xz * 0.012 + 9.0)) * tfade * smoothstep(60.0, 20.0, vW.y) * 0.85);
  vec3 alb = mix(flat_, tuff, smoothstep(0.08, 0.3, slope + smoothstep(30.0, 90.0, vW.y) * 0.25));
  float ndl = clamp((dot(N, uSunW) + 0.12) / 1.12, 0.0, 1.0);
  vec3 sun = sunCol() * 5.6 * ndl * vShadow;
  vec3 amb = mix(vec3(0.22, 0.24, 0.34), vec3(0.32, 0.34, 0.46), N.y) * 0.42;
  vec3 c = alb * (sun + amb);
  c = applyHaze(c, uCam, vW);
  gl_FragColor = vec4(c, 1.0);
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
  c += texture2D(tBloom, vUv).rgb * 0.09;
  c = aces(c * 0.85);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

/** Gore designs, one row each: a strip of 24 gores wrapped round the envelope. */
const DESIGNS: string[][] = [
  ["#d7362b", "#f2b43a", "#d7362b", "#f4ead8"],
  ["#1f4e8c", "#f4ead8", "#e0533a", "#f4ead8"],
  ["#2f7d5b", "#f2c94c", "#2f7d5b", "#e9e2d0"],
  ["#7b2d8e", "#f08a3c", "#f4d35e", "#2c9aa8", "#e94f64", "#f4ead8"],
  ["#f4ead8", "#e94f64", "#f4ead8", "#1b9aaa"],
  ["#f28c28", "#f6d55c", "#ed553b", "#3caea3", "#20639b", "#f6d55c"],
  ["#c0392b", "#c0392b", "#f4ead8", "#2c3e50"],
  ["#e5a823", "#2a6f97", "#e5a823", "#f4ead8"],
]
function envelopeTexture() {
  const c = document.createElement("canvas")
  const W = 1024, ROW = 128
  c.width = W
  c.height = ROW * DESIGNS.length
  const g = c.getContext("2d")!
  DESIGNS.forEach((cols, d) => {
    const y0 = d * ROW
    const gores = 24
    for (let i = 0; i < gores; i++) {
      g.fillStyle = cols[i % cols.length]
      g.fillRect((i / gores) * W, y0, W / gores + 1, ROW)
    }
    // A crown band and a mouth band on some designs, and seams.
    if (d % 2 === 0) {
      g.fillStyle = cols[1]
      g.fillRect(0, y0 + ROW * 0.08, W, ROW * 0.08)
    }
    g.fillStyle = "rgba(255,255,255,0.12)"
    g.fillRect(0, y0 + ROW * 0.6, W, ROW * 0.04)
    g.fillStyle = "rgba(0,0,0,0.25)"
    for (let i = 0; i < gores; i++) g.fillRect((i / gores) * W - 1, y0, 2, ROW)
    for (let k = 1; k < 10; k++) {
      g.fillStyle = "rgba(0,0,0,0.08)"
      g.fillRect(0, y0 + (k / 10) * ROW, W, 1)
    }
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = THREE.RepeatWrapping
  return t
}

/** A balloon envelope, mouth at y=0, crown at y=1 (unit height), gores scalloped. */
function envelopeGeometry() {
  const prof: [number, number][] = [
    [0.07, 0.0],
    [0.12, 0.08],
    [0.21, 0.2],
    [0.29, 0.34],
    [0.34, 0.48],
    [0.355, 0.6],
    [0.345, 0.7],
    [0.31, 0.8],
    [0.24, 0.9],
    [0.14, 0.97],
    [0.0, 1.0],
  ]
  const curve = new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y)))
  const pts = curve.getPoints(40)
  const SEG = 96
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let j = 0; j < pts.length; j++) {
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2
      // Each gore bulges between its load tapes.
      const bulge = 1 + 0.035 * Math.abs(Math.sin(a * 12)) * Math.sin((j / (pts.length - 1)) * Math.PI)
      const r = pts[j].x * bulge
      pos.push(Math.cos(a) * r, pts[j].y, Math.sin(a) * r)
      uv.push(i / SEG, 1 - pts[j].y)
    }
  }
  for (let j = 0; j < pts.length - 1; j++)
    for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i
      const b = a + SEG + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function wickerTexture() {
  const c = document.createElement("canvas")
  c.width = c.height = 128
  const g = c.getContext("2d")!
  g.fillStyle = "#6b4a2b"
  g.fillRect(0, 0, 128, 128)
  for (let y = 0; y < 128; y += 8)
    for (let x = 0; x < 128; x += 8) {
      g.fillStyle = (x / 8 + y / 8) % 2 ? "#9a7146" : "#7c5734"
      g.fillRect(x + 1, y + 1, 6, 6)
    }
  g.fillStyle = "#3a2817"
  g.fillRect(0, 0, 128, 10)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Wind at a height above sea level: each layer blows its own way at dawn. */
function windAt(y: number, out: THREE.Vector3) {
  const k1 = THREE.MathUtils.smoothstep(y, 120, 190)
  const k2 = THREE.MathUtils.smoothstep(y, 280, 360)
  out.set(3.2, 0, -1.2)
  out.lerp(new THREE.Vector3(-2.6, 0, -2.4), k1)
  out.lerp(new THREE.Vector3(0.6, 0, -4.2), k2)
  return out
}

/** The same height function on the CPU, for keeping balloons off the ground. */
function hash(x: number, y: number) {
  let p3x = (x * 0.1031) % 1, p3y = (y * 0.1031) % 1, p3z = (x * 0.1031) % 1
  if (p3x < 0) p3x += 1
  if (p3y < 0) p3y += 1
  if (p3z < 0) p3z += 1
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33)
  p3x += d
  p3y += d
  p3z += d
  const r = ((p3x + p3y) * p3z) % 1
  return r < 0 ? r + 1 : r
}
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
function terrainCPU(x: number, y: number) {
  let a = 0.5, s = 0, px = x * 0.0021, py = y * 0.0021
  for (let i = 0; i < 4; i++) {
    s += a * noise(px, py)
    const nx = 0.8 * px + 0.6 * py, ny = -0.6 * px + 0.8 * py
    px = nx * 2.02 + 7.3
    py = ny * 2.02 + 7.3
    a *= 0.5
  }
  const valley = Math.abs(noise(x * 0.0011 + 3.1, y * 0.0011 + 3.1) - 0.5) * 2
  return Math.pow(Math.max(s - 0.18, 0), 1.5) * 420 * THREE.MathUtils.smoothstep(valley, 0.02, 0.4)
}

interface Craft {
  p: THREE.Vector3
  vy: number
  heat: number
  burn: number
  design: number
  scale: number
  target: number
  spin: number
}

export default function createBalloon(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "high-performance" })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 4000)
  const sunW = new THREE.Vector3(-0.92, 0.27, 0.2).normalize()
  const shared = { uSunW: { value: sunW }, uCam: { value: new THREE.Vector3() } }

  // ---- Sky.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: shared,
      vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `${SKY_GLSL}\nvarying vec3 vD;\nvoid main() { vec3 d = normalize(vD); vec3 c = skyCol(d); if (d.y < 0.03) c = mix(hazeCol(d), c, smoothstep(-0.02, 0.03, d.y)); gl_FragColor = vec4(c, 1.0); }`,
    })
  )
  sky.frustumCulled = false
  sky.renderOrder = -1
  scene.add(sky)

  // ---- Terrain on a grid that follows the camera.
  const GRID = 2600
  const terrainGeo = new THREE.PlaneGeometry(GRID, GRID, 300, 300)
  terrainGeo.rotateX(-Math.PI / 2)
  const terrainMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uOrigin: { value: new THREE.Vector2() } },
    vertexShader: TERRAIN_VERT,
    fragmentShader: TERRAIN_FRAG,
  })
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat)
  terrainMesh.frustumCulled = false
  scene.add(terrainMesh)

  // ---- Light for the balloons.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.72, 0.48), 3.2)
  sun.position.copy(sunW).multiplyScalar(100)
  scene.add(sun)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.5, 0.55, 0.8), new THREE.Color(0.55, 0.42, 0.36), 0.8))

  // ---- Balloons: one instanced envelope for all, ours at index 0.
  const N = 26
  const envTex = envelopeTexture()
  const envMat = new THREE.MeshStandardMaterial({ map: envTex, roughness: 0.75, side: THREE.DoubleSide })
  const sunV = { value: new THREE.Vector3() }
  envMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uSunV: sunV })
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aDesign;\nattribute float aBurn;\nvarying float vBurn;\nvarying vec3 vEW;\nvarying float vEY;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n  vMapUv = vec2(uv.x * 2.0, (uv.y + aDesign) / 8.0);\n  vBurn = aBurn;\n  vEY = position.y;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vEW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${SKY_GLSL}\nuniform vec3 uCam;\nuniform vec3 uSunV;\nvarying float vBurn;\nvarying vec3 vEW;\nvarying float vEY;`)
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  {
    // Nylon glows with the sun behind it, and from inside when the burner fires.
    vec3 V = normalize(vViewPosition);
    float through = pow(max(dot(-V, uSunV), 0.0), 3.0) * 1.8;
    float back = max(-dot(normal, uSunV), 0.0);
    totalEmissiveRadiance += diffuseColor.rgb * sunCol() * through * (0.3 + back) * 0.9;
    float glow = vBurn * (0.6 + 1.6 * (1.0 - vEY)) ;
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.2) * glow * 2.2;
  }`
      )
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, uCam, vEW);")
  }
  const envGeo = envelopeGeometry()
  const aDesign = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  const aBurn = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  envGeo.setAttribute("aDesign", aDesign)
  envGeo.setAttribute("aBurn", aBurn)
  const envelopes = new THREE.InstancedMesh(envGeo, envMat, N)
  envelopes.frustumCulled = false
  scene.add(envelopes)

  // Baskets, burners and the load lines, scaled with their envelopes.
  const basketGeo = new THREE.BoxGeometry(0.09, 0.05, 0.09)
  basketGeo.translate(0, -0.13, 0)
  const wicker = wickerTexture()
  const basketMat = new THREE.MeshStandardMaterial({ map: wicker, roughness: 0.9 })
  basketMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vBW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${SKY_GLSL}\nuniform vec3 uCam;\nvarying vec3 vBW;`)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, uCam, vBW);")
  }
  const baskets = new THREE.InstancedMesh(basketGeo, basketMat, N)
  baskets.frustumCulled = false
  scene.add(baskets)
  const cableGeo = new THREE.BufferGeometry()
  {
    // Four cables from basket corners to the mouth, and the burner frame.
    const pts: number[] = []
    for (const [x, z] of [
      [-0.045, -0.045],
      [0.045, -0.045],
      [0.045, 0.045],
      [-0.045, 0.045],
    ]) {
      pts.push(x, -0.105, z, x * 1.4, 0.0, z * 1.4)
      pts.push(x, -0.105, z, 0, -0.07, 0)
    }
    cableGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
  }
  const cables = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.0012, 0.0012, 1, 4).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.8 }),
    N * 8
  )
  cables.frustumCulled = false
  scene.add(cables)
  const cableSegs: [THREE.Vector3, THREE.Vector3][] = []
  {
    const a = cableGeo.attributes.position
    for (let i = 0; i < a.count; i += 2) cableSegs.push([new THREE.Vector3().fromBufferAttribute(a, i), new THREE.Vector3().fromBufferAttribute(a, i + 1)])
  }
  // Our burner's flame.
  const flame = new THREE.Mesh(
    new THREE.ConeGeometry(0.018, 0.09, 12, 1, true).translate(0, 0.045, 0),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 5, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false })
  )
  scene.add(flame)

  // ---- The fleet.
  const crafts: Craft[] = []
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const START = new THREE.Vector3(0, 0, 0)
  START.y = terrainCPU(0, 0) + 150
  crafts.push({ p: START.clone(), vy: 0, heat: 0.5, burn: 0, design: 0, scale: 30, target: 150, spin: 0 })
  for (let i = 1; i < N; i++) {
    // Spread them out so no two envelopes start stacked in one line of sight.
    const p = new THREE.Vector3()
    for (let k = 0; k < 30; k++) {
      p.set((rnd() - 0.5) * 1300, 0, -80 - rnd() * 1100)
      if (crafts.every((o) => Math.hypot(o.p.x - p.x, o.p.z - p.z) > 110)) break
    }
    const agl = 30 + rnd() * 320
    p.y = terrainCPU(p.x, p.z) + agl
    crafts.push({ p, vy: 0, heat: 0.5, burn: 0, design: 1 + (i % 7), scale: 26 + rnd() * 8, target: agl, spin: rnd() * 6.28 })
  }
  crafts.forEach((c, i) => (aDesign.array[i] = c.design))
  aDesign.needsUpdate = true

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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.0 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.8, 0.66, 0.62) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  let lastInput = -99
  let wasPressed = false
  let tapBurn = 0
  const wind = new THREE.Vector3()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s3 = new THREE.Vector3()
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  let camInit = false

  function stepCraft(c: Craft, dt: number, burnOn: boolean) {
    // Burner heats the air in the envelope; it cools toward the morning air.
    c.burn += ((burnOn ? 1 : 0) - c.burn) * (1 - Math.exp(-dt * (burnOn ? 14 : 6)))
    c.heat += (c.burn * 0.16 - (c.heat - 0.5) * 0.05) * dt
    const lift = (c.heat - 0.5) * 9
    c.vy += (lift - c.vy * 0.35) * dt
    windAt(c.p.y, wind)
    c.p.addScaledVector(wind, dt)
    c.p.y += c.vy * dt
    const ground = terrainCPU(c.p.x, c.p.z) + 18
    if (c.p.y < ground) {
      c.p.y = ground
      c.vy = Math.max(c.vy, 0)
      c.heat = Math.max(c.heat, 0.52)
    }
  }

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
    const hfov = THREE.MathUtils.degToRad(64)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / camera.aspect)), 42, 80)
    camera.updateProjectionMatrix()
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  // Let the fleet settle into its drift before the first frame.
  for (let i = 0; i < 120; i++) for (const c of crafts) stepCraft(c, 1 / 20, c.p.y - terrainCPU(c.p.x, c.p.z) < c.target && c.vy < 0.3)

  return {
    async prepare() {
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
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pace = inputs.controls.pace ?? 1
      const sdt = dt * pace

      // Hold to burn; a tap is a short blast. Idle, the pilot holds height.
      const pressed = inputs.pressed ?? false
      if (pressed && !wasPressed) tapBurn = 0.6
      wasPressed = pressed
      if (pressed || (inputs.pointer ?? 0) > 0.05) lastInput = t
      tapBurn = Math.max(0, tapBurn - dt)
      const me = crafts[0]
      const agl = me.p.y - terrainCPU(me.p.x, me.p.z)
      let burnOn = pressed || tapBurn > 0
      if (!pressed && t - lastInput > 4) {
        // Autopilot: bursts to hold about 150 m, wandering a little.
        const want = 150 + 70 * Math.sin(t * 0.05)
        burnOn = burnOn || (agl < want && me.vy < 0.6) || (me.burn > 0.5 && me.vy < 1.2 && agl < want + 10)
      }
      stepCraft(me, sdt, burnOn)
      for (let i = 1; i < N; i++) {
        const c = crafts[i]
        const a = c.p.y - terrainCPU(c.p.x, c.p.z)
        const want = c.target + 30 * Math.sin(t * 0.07 + i)
        stepCraft(c, sdt, (a < want && c.vy < 0.4) || (c.burn > 0.5 && c.vy < 1.0 && a < want + 8))
        // Keep the fleet round us: one that falls far behind comes round again ahead.
        const dx = c.p.x - me.p.x, dz = c.p.z - me.p.z
        if (dz > 120 || Math.abs(dx) > 750 || dz < -1300) {
          c.p.x = me.p.x + (rnd() - 0.5) * 1200
          c.p.z = me.p.z - 700 - rnd() * 500
          c.p.y = terrainCPU(c.p.x, c.p.z) + c.target
          c.vy = 0
        }
      }

      // Instances.
      crafts.forEach((c, i) => {
        q.setFromAxisAngle(up, c.spin + t * 0.02 * (i % 2 ? 1 : -1))
        s3.setScalar(c.scale)
        m4.compose(c.p, q, s3)
        envelopes.setMatrixAt(i, m4)
        baskets.setMatrixAt(i, m4)
        aBurn.array[i] = c.burn * (0.8 + 0.2 * Math.sin(t * 40 + i))
        cableSegs.forEach(([a, b], k) => {
          const pa = tmp.copy(a).applyMatrix4(m4)
          const pb = b.clone().applyMatrix4(m4)
          const d = pb.clone().sub(pa)
          const len = d.length()
          const qq = new THREE.Quaternion().setFromUnitVectors(up, d.normalize())
          cables.setMatrixAt(i * 8 + k, new THREE.Matrix4().compose(pa, qq, new THREE.Vector3(1 * c.scale, len, 1 * c.scale)))
        })
      })
      envelopes.instanceMatrix.needsUpdate = true
      baskets.instanceMatrix.needsUpdate = true
      cables.instanceMatrix.needsUpdate = true
      aBurn.needsUpdate = true
      flame.position.set(me.p.x, me.p.y - me.scale * 0.075, me.p.z)
      flame.scale.setScalar(me.scale * (0.4 + 0.8 * me.burn) * (0.9 + 0.1 * Math.sin(t * 50)))
      flame.visible = me.burn > 0.05

      // Camera: off our basket's left side, looking across the valley into
      // the sunrise; our balloon fills the right of the frame.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      const mx = (inputs.mouse[0] - 0.5) * 2
      const my = (inputs.mouse[1] - 0.5) * 2
      tmp.set(-24 + tall * 24 + mx * 3, 4 + my * 2, 72 + tall * 16)
      const wantPos = tmp.clone().add(me.p)
      const wantLook = new THREE.Vector3(me.p.x - 24 + tall * 24, me.p.y + 2 + tall * 14, me.p.z - 200)
      if (!camInit) {
        camPos.copy(wantPos)
        camLook.copy(wantLook)
        camInit = true
      }
      camPos.lerp(wantPos, 1 - Math.exp(-dt * 1.5))
      camLook.lerp(wantLook, 1 - Math.exp(-dt * 1.5))
      camera.position.copy(camPos)
      camera.lookAt(camLook)
      camera.updateMatrixWorld()
      shared.uCam.value.copy(camera.position)
      sunV.value.copy(sunW).transformDirection(camera.matrixWorldInverse)
      // Snap to whole grid cells so vertices land on the same ground and the land never swims.
      const cell = GRID / 300
      const ox = Math.round(camera.position.x / cell) * cell
      const oz = Math.round((camera.position.z - GRID * 0.38) / cell) * cell
      terrainMat.uniforms.uOrigin.value.set(ox, oz)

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
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      finalMat.uniforms.uTime.value = t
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
      cableGeo.dispose()
      envTex.dispose()
      wicker.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}

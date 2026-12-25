import * as THREE from "three"
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { SURF, WATER_GLSL } from "./glsl"
import { MAX_FISH, MAX_FOOD, createSchool } from "./school"

/**
 * Shoal. Sunlit shallows over a sandy reef: a bait ball of seven hundred
 * silver fish mills round like a slow tornado under a rippling surface, the
 * sun throws a moving net of caustics over the sand, the rocks and the fish,
 * and shafts of light stand in the water. Hold anywhere to sprinkle food and
 * the school breaks to feed; sweep the pointer fast through it and a fright
 * runs through the fish as a flashing wave.
 *
 * Lit in linear HDR and tone-mapped once (ACES). The water is one function of
 * distance and direction applied to every pixel from the depth buffer, so the
 * fish, the rocks and the surface all fade into the same blue.
 */

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const SURFACE_VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

// The underside of the surface: Snell's window of bright sky and sun through
// the waves, and beyond it the mirror of total internal reflection.
const SURFACE_FRAG = /* glsl */ `
${WATER_GLSL}
varying vec3 vW;
void main() {
  vec2 p = vW.xz;
  float t = uTime;
  vec2 g = vec2(0.0);
  vec2 d1 = normalize(vec2(1.0, 0.3)); float a1 = dot(p, d1) * 2.1 + t * 1.3;
  vec2 d2 = normalize(vec2(-0.4, 1.0)); float a2 = dot(p, d2) * 3.3 + t * 1.7;
  vec2 d3 = normalize(vec2(0.7, -0.8)); float a3 = dot(p, d3) * 5.1 + t * 2.2;
  vec2 d4 = normalize(vec2(-1.0, -0.2)); float a4 = dot(p, d4) * 8.3 + t * 2.9;
  g += d1 * cos(a1) * 0.11 + d2 * cos(a2) * 0.09 + d3 * cos(a3) * 0.07 + d4 * cos(a4) * 0.05;
  g += (vec2(vnoise(p * 3.1 + t * 0.6), vnoise(p * 3.1 - t * 0.5 + 9.0)) - 0.5) * 0.3;
  // Fine ripples fade before they alias.
  float fw = length(fwidth(p));
  g *= mix(1.0, 0.35, smoothstep(0.3, 1.5, fw));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(vW - cameraPosition);
  vec3 r = refract(v, -n, 1.2);
  vec3 tir = waterCol(reflect(v, -n)) * 0.85;
  vec3 col = tir;
  if (dot(r, r) > 1e-4) {
    vec3 sky = mix(vec3(1.0, 1.35, 1.5), vec3(0.4, 0.8, 1.45), clamp(r.y, 0.0, 1.0)) * 2.4;
    vec3 sa = normalize(-uSun * vec3(0.7, 1.0, 0.7));
    float s = max(dot(r, sa), 0.0);
    sky += vec3(1.0, 0.97, 0.9) * (pow(s, 420.0) * 90.0 + pow(s, 24.0) * 3.0);
    float edge = smoothstep(0.0, 0.45, r.y);
    col = mix(tir, sky * (0.6 + 0.4 * uLight), edge);
  }
  gl_FragColor = vec4(col, 1.0);
}
`

const SHAFT_FRAG = /* glsl */ `
${WATER_GLSL}
uniform sampler2D tDepth;
uniform mat4 uInvVP;
uniform vec3 uCam;
varying vec2 vUv;
void main() {
  float d = texture2D(tDepth, vUv).x;
  vec4 w = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 wp = w.xyz / w.w;
  vec3 rd = wp - uCam;
  float tEnd = min(length(rd), 42.0);
  rd = normalize(rd);
  // Up to the surface only.
  if (rd.y > 0.0) tEnd = min(tEnd, (SURF - uCam.y) / rd.y);
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  const int N = 26;
  float ds = tEnd / float(N);
  float acc = 0.0;
  for (int i = 0; i < N; i++) {
    float tt = (float(i) + ign) * ds;
    vec3 p = uCam + rd * tt;
    float depth = SURF - p.y;
    float a = shaftPattern(p) * exp(-depth * 0.07) * exp(-tt * 0.045);
    acc += a * ds;
  }
  float c = dot(rd, -uSun);
  float g = 0.55;
  float ph = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5));
  gl_FragColor = vec4(vec3(acc * (ph + 0.025)), 1.0);
}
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
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(30.0)), 1.0);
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

// The water itself: absorption (red goes first) and in-scattered blue along
// every view ray, from the depth buffer; then shafts, bloom, one tone map.
const FINAL_FRAG = /* glsl */ `
${WATER_GLSL}
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tShaft; uniform sampler2D tBloom;
uniform mat4 uInvVP; uniform vec3 uCam;
uniform vec2 uShaftTexel; uniform vec3 uShaftCol; uniform vec2 uRes;
uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  float d = texture2D(tDepth, vUv).x;
  vec4 w = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 wp = w.xyz / w.w;
  vec3 rd = wp - uCam;
  float dist = d >= 0.99999 ? 400.0 : length(rd);
  rd = normalize(rd);
  vec3 sigma = vec3(0.13, 0.05, 0.042);
  vec3 tr = exp(-dist * sigma);
  c = c * tr + waterCol(rd) * (1.0 - exp(-dist * 0.07 - dist * dist * 0.0004));
  c *= exp(-dist * dist * 0.0002);
  vec3 s = texture2D(tShaft, vUv).rgb * 0.4;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(2.5, 1.0)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(-1.0, 2.5)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(-2.5, -1.0)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(1.0, -2.5)).rgb * 0.15;
  s *= uShaftCol;
  c += s / (1.0 + 1.2 * max(s.r, max(s.g, s.b)));
  c += texture2D(tBloom, vUv).rgb * 0.12;
  c = aces(c * 0.95);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.45, 1.0, pow(clamp(e.x * e.y * 12.0, 0.0, 1.0), 0.5));
  // Deeper water toward the bottom corners.
  c *= mix(0.8, 1.0, smoothstep(0.0, 0.45, vUv.y));
  c = srgb(c);
  c += (hash12(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const SNOW_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime; uniform float uPx; uniform vec3 uCam;
varying float vB;
void main() {
  vec3 p = position;
  float s = aSeed * 6.2831;
  p.x += sin(uTime * 0.07 + s) * 0.4 + uTime * 0.05;
  p.y += sin(uTime * 0.05 + s * 1.7) * 0.25 - uTime * 0.03 * (0.4 + aSeed);
  p.z += cos(uTime * 0.06 + s * 2.3) * 0.4;
  // Wrapped in a box round the camera.
  vec3 box = vec3(30.0, 9.6, 30.0);
  vec3 o = uCam - vec3(15.0, 0.0, 20.0);
  p.x = mod(p.x - o.x, box.x) + o.x;
  p.z = mod(p.z - o.z, box.z) + o.z;
  p.y = mod(p.y, box.y) + 0.3;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vB = 0.35 + 0.65 * fract(aSeed * 13.7);
  float size = (0.012 + 0.016 * fract(aSeed * 7.3)) * uPx / -mv.z;
  gl_PointSize = clamp(size, 1.0, 10.0);
  gl_Position = projectionMatrix * mv;
}
`

const SNOW_FRAG = /* glsl */ `
uniform vec3 uCol;
varying float vB;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  if (dot(q, q) > 1.0) discard;
  gl_FragColor = vec4(uCol * vB, 1.0);
}
`

const FOOD_VERT = /* glsl */ `
attribute float aAge;
uniform float uPx;
varying float vA;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vA = aAge;
  gl_PointSize = clamp(0.055 * uPx / -mv.z, 2.0, 8.0);
  gl_Position = projectionMatrix * mv;
}
`

const FOOD_FRAG = /* glsl */ `
varying float vA;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  if (dot(q, q) > 1.0) discard;
  float tw = 0.8 + 0.4 * sin(vA * 9.0);
  gl_FragColor = vec4(vec3(1.5, 0.62, 0.22) * tw, 1.0);
}
`

const ROCK_H = /* glsl */ `
float rockH(vec3 p) {
  return vnoise(p.xz * 7.0 + p.y * 2.0) * 0.45 + vnoise(p.xy * 13.0 + p.z) * 0.3 + vnoise(p.zy * 23.0 - p.x) * 0.25;
}
`

// ---- Material injection: the caustic net on the sun, and per-material extras.

interface Extra {
  vertexHead?: string
  vertexBegin?: string
  fragmentHead?: string
  colorFragment?: string
  metalFragment?: string
  afterMaps?: string
  normalFragment?: string
}

function underwater(mat: THREE.MeshStandardMaterial, shared: Record<string, THREE.IUniform>, extra: Extra = {}) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\nuniform float uTime;\nvarying vec3 vCW;\n${extra.vertexHead ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${extra.vertexBegin ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
  vec4 cw = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  cw = instanceMatrix * cw;
  #endif
  vCW = (modelMatrix * cw).xyz;`
      )
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${WATER_GLSL}\nvarying vec3 vCW;\n${extra.fragmentHead ?? ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${extra.colorFragment ?? ""}`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>\n${extra.metalFragment ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${extra.normalFragment ?? ""}`)
      .replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>\n${extra.afterMaps ?? ""}`)
      .replace(
        "#include <lights_fragment_begin>",
        THREE.ShaderChunk.lights_fragment_begin.replace(
          "getDirectionalLightInfo( directionalLight, directLight );",
          "getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= caustic(vCW) * (0.55 + 0.45 * uLight);"
        )
      )
  }
}

// ---- Geometry.

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function hash3(x: number, y: number, z: number) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
  return s - Math.floor(s)
}
function noise3(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z)
  const fx = x - ix, fy = y - iy, fz = z - iz
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz)
  const l = (a: number, b: number, t: number) => a + (b - a) * t
  return l(
    l(l(hash3(ix, iy, iz), hash3(ix + 1, iy, iz), ux), l(hash3(ix, iy + 1, iz), hash3(ix + 1, iy + 1, iz), ux), uy),
    l(l(hash3(ix, iy, iz + 1), hash3(ix + 1, iy, iz + 1), ux), l(hash3(ix, iy + 1, iz + 1), hash3(ix + 1, iy + 1, iz + 1), ux), uy),
    uz
  )
}
function fbm3(x: number, y: number, z: number) {
  let s = 0, a = 0.5
  for (let i = 0; i < 4; i++) {
    s += a * noise3(x, y, z)
    x *= 2.03
    y *= 2.03
    z *= 2.03
    a *= 0.5
  }
  return s
}

/** Height of the sea floor: long dunes, a rise behind, a dip under the school. */
function floorY(x: number, z: number) {
  let y = 0.35 * Math.sin(x * 0.21 + z * 0.08) + 0.25 * Math.sin(z * 0.17 - x * 0.05 + 1.3)
  y += (fbm3(x * 0.08, 0, z * 0.08) - 0.5) * 1.6
  y += Math.max(0, -z - 14) * 0.18
  return y
}

/** A small silver fish facing +z, about 0.38 m long, flanks along x. */
function fishGeometry() {
  const rings = 16
  const seg = 12
  const z0 = -0.13
  const z1 = 0.17
  const pos: number[] = []
  const idx: number[] = []
  for (let i = 0; i <= rings; i++) {
    const u = i / rings
    const z = z0 + (z1 - z0) * u
    const p = Math.max(Math.pow(Math.sin(Math.PI * Math.min(u * 1.05, 1)), 0.62), 0.14)
    const h = 0.062 * p
    const w = 0.022 * p
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2
      const y = Math.sin(a) * h * (Math.sin(a) < 0 ? 0.85 : 1)
      pos.push(Math.cos(a) * w, y, z)
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j
      const b = i * seg + ((j + 1) % seg)
      const c = a + seg
      const d = b + seg
      idx.push(a, c, b, b, c, d)
    }
  const body = new THREE.BufferGeometry()
  body.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  body.setIndex(idx)
  body.computeVertexNormals()
  // Forked tail fin.
  const rt = [0, 0.012, z0 + 0.005], rb = [0, -0.012, z0 + 0.005]
  const tt = [0, 0.058, z0 - 0.085], tb = [0, -0.052, z0 - 0.08], nn = [0, 0, z0 - 0.045]
  const finPos = [...rt, ...tt, ...nn, ...rt, ...nn, ...rb, ...rb, ...nn, ...tb]
  const fin = new THREE.BufferGeometry()
  fin.setAttribute("position", new THREE.Float32BufferAttribute(finPos, 3))
  fin.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(9).fill([1, 0, 0]).flat(), 3))
  // Dorsal fin.
  const df = [0, 0.055, 0.03, 0, 0.1, -0.005, 0, 0.05, -0.03]
  const dorsal = new THREE.BufferGeometry()
  dorsal.setAttribute("position", new THREE.Float32BufferAttribute(df, 3))
  dorsal.setAttribute("normal", new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3))
  const merged = mergeGeometries([body.toNonIndexed(), fin, dorsal])!
  return merged
}

function rockGeometry(r: () => number, sx: number, sy: number, sz: number) {
  const ico = new THREE.IcosahedronGeometry(1, 5)
  ico.deleteAttribute("normal")
  ico.deleteAttribute("uv")
  const g = mergeVertices(ico)
  const p = g.attributes.position as THREE.BufferAttribute
  const o = r() * 100
  const col: number[] = []
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const n = fbm3(x * 1.3 + o, y * 1.3, z * 1.3) - 0.5
    const ridge = Math.abs(noise3(x * 3.1 + o, y * 3.1, z * 3.1) - 0.5)
    const fine = fbm3(x * 7 + o, y * 7, z * 7) - 0.5
    const k = 1 + n * 0.8 - ridge * 0.3 + fine * 0.12
    const fy = y < -0.2 ? 0.55 + 0.45 * (y + 1) : 1
    p.setXYZ(i, x * k * sx, y * k * sy * fy, z * k * sz)
    // Dark stone; green-brown growth on the tops; pale encrusting patches.
    const top = Math.max(0, y)
    const enc = noise3(x * 4 + o, y * 4, z * 4)
    const moss = Math.max(0, Math.min(1, top * 1.6 + (noise3(x * 2 + o, y * 2, z * 2) - 0.5) * 1.5))
    let cr = 0.13 + moss * 0.05, cg = 0.11 + moss * 0.12, cb = 0.09 - moss * 0.02
    if (enc > 0.68) {
      cr = 0.5
      cg = 0.38
      cb = 0.42
    }
    const v = 0.75 + 0.5 * noise3(x * 9 + o, y * 9, z * 9)
    col.push(cr * v, cg * v, cb * v)
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

export default function createShoal(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const shared: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uSun: { value: new THREE.Vector3(-0.18, -1, 0.7).normalize() },
    uLight: { value: 1 },
  }
  const sunDir = shared.uSun.value as THREE.Vector3

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0, 0, 0)
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 160)

  // ---- Environment for reflections: the sea as a fish sees it, a bright
  // window overhead, teal round the sides, dark below. Silver reads as silver
  // from that contrast: a fish rolling toward the light flashes.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const envMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
${WATER_GLSL}
varying vec3 vD;
void main() {
  vec3 d = normalize(vD);
  vec3 c = waterCol(d) * 1.6;
  float win = smoothstep(0.62, 0.8, d.y);
  c = mix(c, vec3(1.2, 1.9, 2.1) * 2.2, win);
  c += vec3(4.0) * pow(max(dot(d, -uSun), 0.0), 60.0);
  gl_FragColor = vec4(c, 1.0);
}`,
  })
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), envMat))
  const env = pmrem.fromScene(envScene, 0.02).texture
  pmrem.dispose()
  envMat.dispose()

  // ---- Lights: one sun from above through the caustic net, a dim blue sky.
  const sun = new THREE.DirectionalLight(new THREE.Color(0.75, 0.95, 1.0), 3.4)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  const sc = sun.shadow.camera
  sc.left = -11
  sc.right = 11
  sc.top = 11
  sc.bottom = -11
  sc.near = 1
  sc.far = 40
  sun.shadow.bias = -0.0008
  sun.shadow.normalBias = 0.03
  sun.shadow.radius = 3
  scene.add(sun, sun.target)
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.1, 0.42, 0.5), new THREE.Color(0.02, 0.05, 0.05), 0.2)
  scene.add(hemi)

  // ---- Sand: long dunes and fine ripples, the ripples in the shader.
  const sandGeo = new THREE.PlaneGeometry(170, 170, 240, 240)
  sandGeo.rotateX(-Math.PI / 2)
  sandGeo.translate(0, 0, -40)
  {
    const p = sandGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) p.setY(i, floorY(p.getX(i), p.getZ(i)))
    sandGeo.computeVertexNormals()
  }
  const sandMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.46, 0.36), roughness: 0.95, metalness: 0, envMap: env, envMapIntensity: 0.25 })
  underwater(sandMat, shared, {
    colorFragment: /* glsl */ `
  float grain = vnoise(vCW.xz * 9.0) * 0.5 + vnoise(vCW.xz * 31.0) * 0.5;
  float patchy = vnoise(vCW.xz * 0.35);
  diffuseColor.rgb *= 0.78 + 0.32 * grain;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.78, 0.7), smoothstep(0.55, 0.8, patchy));
  float speck = step(0.93, hash12(floor(vCW.xz * 40.0)));
  diffuseColor.rgb *= 1.0 - speck * 0.45;`,
    normalFragment: /* glsl */ `
  {
    // Ripples across the dunes, bent by noise, faded below a pixel.
    vec2 q = vCW.xz;
    float warp = vnoise(q * 0.4) * 6.0;
    vec2 dir = normalize(vec2(1.0, 0.35));
    float ph = dot(q, dir) * 5.2 + warp;
    float fw = length(fwidth(q)) * 5.2;
    float amp = 0.11 * (1.0 - smoothstep(0.4, 2.0, fw));
    vec2 grad = dir * cos(ph) * 5.2 * amp;
    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    nW = normalize(nW + vec3(-grad.x, 0.0, -grad.y));
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`,
  })
  const sand = new THREE.Mesh(sandGeo, sandMat)
  sand.receiveShadow = true
  scene.add(sand)

  // ---- Rocks: a dark one close on the left framing the view, more behind.
  const r = rng(11)
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, envMap: env, envMapIntensity: 0.2 })
  underwater(rockMat, shared, {
    fragmentHead: ROCK_H,
    colorFragment: /* glsl */ `
  float lic = vnoise(vCW.xz * 6.0 + vCW.y * 3.0);
  diffuseColor.rgb *= 0.7 + 0.6 * lic;
  diffuseColor.rgb *= 0.75 + 0.5 * smoothstep(0.3, 0.7, rockH(vCW));`,
    normalFragment: /* glsl */ `
  {
    // Pitted, crusted stone: a bump from a height field, faded below a pixel.
    float H = rockH(vCW);
    float fw = length(fwidth(vCW)) * 7.0;
    vec2 dH = vec2(dFdx(H), dFdy(H)) * 0.07 * (1.0 - smoothstep(0.6, 2.0, fw));
    vec3 sp = -vViewPosition;
    vec3 sx = dFdx(sp), sy = dFdy(sp);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1) * faceDirection;
    vec3 grad = sign(det) * (dH.x * r1 + dH.y * r2);
    normal = normalize(abs(det) * normal - grad);
  }`,
  })
  const rocks: [number, number, number, number, number, number][] = [
    [-7.4, -0.2, 6.5, 2.6, 1.9, 2.2],
    [-10.5, 0.0, 0.5, 3.2, 2.6, 2.8],
    [-4.2, 0.0, -7.5, 2.0, 1.4, 1.8],
    [9.5, 0.0, -4.0, 2.8, 2.2, 2.4],
    [7.0, 0.0, 4.5, 1.2, 0.8, 1.1],
    [13.0, 0.0, -12.0, 4.0, 3.4, 3.0],
    [-14.0, 0.0, -14.0, 4.5, 3.6, 3.6],
    [1.5, 0.0, -16.0, 3.0, 1.8, 2.6],
    [-1.8, 0.0, 3.2, 0.7, 0.45, 0.6],
    [4.6, 0.0, 6.8, 0.5, 0.35, 0.45],
  ]
  for (const [x, y, z, sx, sy, sz] of rocks) {
    const m = new THREE.Mesh(rockGeometry(r, sx, sy, sz), rockMat)
    m.position.set(x, floorY(x, z) + y + sy * 0.1, z)
    m.rotation.y = r() * 6.28
    m.castShadow = true
    m.receiveShadow = true
    scene.add(m)
  }

  // ---- Sea grass in patches, swaying.
  const bladeGeo = new THREE.PlaneGeometry(0.11, 1, 1, 6)
  bladeGeo.translate(0, 0.5, 0)
  {
    const p = bladeGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.8))
  }
  const grassMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.42, 0.14), roughness: 0.6, metalness: 0, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.3 })
  underwater(grassMat, shared, {
    vertexBegin: /* glsl */ `
  {
    vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float h = position.y;
    float sw = sin(uTime * 0.9 + ip.x * 0.35 + ip.z * 0.22) * 0.6 + sin(uTime * 1.7 + ip.x * 1.3) * 0.2;
    transformed.x += sw * h * h * 0.35;
    transformed.z += cos(uTime * 0.7 + ip.z * 0.4) * h * h * 0.15;
  }`,
    colorFragment: /* glsl */ `
  diffuseColor.rgb *= 0.65 + 0.7 * vnoise(vCW.xz * 3.0);`,
  })
  const BLADES = 2400
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, BLADES)
  {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    let k = 0
    let tries = 0
    while (k < BLADES && tries < 60000) {
      tries++
      const x = -24 + r() * 44
      const z = -18 + r() * 28
      const patchN = fbm3(x * 0.12, 3.3, z * 0.12)
      if (patchN < 0.52) continue
      const hgt = 0.5 + r() * 1.6 * (patchN - 0.4)
      e.set((r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.3)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(x, floorY(x, z) - 0.05, z), q, new THREE.Vector3(1 + r() * 0.6, hgt, 1))
      grass.setMatrixAt(k++, m)
    }
    grass.count = k
    grass.instanceMatrix.needsUpdate = true
  }
  grass.receiveShadow = true
  grass.frustumCulled = false
  scene.add(grass)

  // ---- The fish.
  const school = createSchool()
  const fishGeo = fishGeometry()
  const swim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FISH * 2), 2)
  swim.setUsage(THREE.DynamicDrawUsage)
  fishGeo.setAttribute("aSwim", swim)
  const fishMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.92, 0.95, 1.0), roughness: 0.2, metalness: 1, side: THREE.DoubleSide, envMap: env, envMapIntensity: 1.0 })
  underwater(fishMat, shared, {
    vertexHead: /* glsl */ `attribute vec2 aSwim;\nvarying vec3 vF;\nvarying float vFlash;`,
    vertexBegin: /* glsl */ `
  {
    // Tail beat: a travelling wave that grows toward the tail.
    float w = smoothstep(0.1, -0.22, position.z);
    transformed.x += sin(aSwim.x + position.z * 16.0) * 0.042 * w * w;
    transformed.x += sin(aSwim.x) * 0.008;
    vF = position;
    vFlash = aSwim.y;
  }`,
    fragmentHead: /* glsl */ `varying vec3 vF;\nvarying float vFlash;`,
    colorFragment: /* glsl */ `
  float bodyH = 0.062;
  float dors = smoothstep(0.1, 0.75, vF.y / bodyH);
  vec3 back = vec3(0.07, 0.17, 0.2);
  vec3 col = mix(vec3(0.95, 0.97, 1.0), back, dors);
  // A dark stripe along the side and fine bars on the back.
  float stripe = smoothstep(0.012, 0.0, abs(vF.y - 0.012)) * smoothstep(-0.12, 0.0, vF.z);
  col = mix(col, vec3(0.25, 0.32, 0.36), stripe * 0.5);
  col *= 1.0 - 0.25 * dors * step(0.5, fract(vF.z * 60.0));
  // The eye.
  float eye = smoothstep(0.012, 0.007, length(vec2(vF.z - 0.13, vF.y - 0.01)));
  col = mix(col, vec3(0.02), eye);
  col = mix(col, vec3(0.5, 0.6, 0.6), max(step(vF.z, -0.125), step(0.056, vF.y)));
  diffuseColor.rgb = col;`,
    metalFragment: /* glsl */ `
  {
    float dors2 = smoothstep(0.1, 0.75, vF.y / 0.062);
    float finM = max(step(vF.z, -0.125), step(0.056, vF.y));
    metalnessFactor = mix(1.0, 0.25, max(dors2, finM));
  }`,
    afterMaps: /* glsl */ `
  #ifdef USE_ENVMAP
  radiance *= 1.0 + vFlash * 2.5;
  #endif`,
  })
  const fish = new THREE.InstancedMesh(fishGeo, fishMat, MAX_FISH)
  fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  fish.castShadow = true
  fish.receiveShadow = false
  fish.frustumCulled = false
  scene.add(fish)

  // ---- Food flakes.
  const foodGeo = new THREE.BufferGeometry()
  const foodPos = new THREE.BufferAttribute(new Float32Array(MAX_FOOD * 3), 3)
  const foodAge = new THREE.BufferAttribute(new Float32Array(MAX_FOOD), 1)
  foodPos.setUsage(THREE.DynamicDrawUsage)
  foodAge.setUsage(THREE.DynamicDrawUsage)
  foodGeo.setAttribute("position", foodPos)
  foodGeo.setAttribute("aAge", foodAge)
  const foodMat = new THREE.ShaderMaterial({ vertexShader: FOOD_VERT, fragmentShader: FOOD_FRAG, uniforms: { uPx: { value: 900 } } })
  const foodPts = new THREE.Points(foodGeo, foodMat)
  foodPts.frustumCulled = false
  scene.add(foodPts)

  // ---- Marine snow.
  const SNOW = 2200
  const snowGeo = new THREE.BufferGeometry()
  {
    const p = new Float32Array(SNOW * 3)
    const s = new Float32Array(SNOW)
    for (let i = 0; i < SNOW; i++) {
      p[i * 3] = r() * 30
      p[i * 3 + 1] = r() * 9.6
      p[i * 3 + 2] = r() * 30
      s[i] = r()
    }
    snowGeo.setAttribute("position", new THREE.BufferAttribute(p, 3))
    snowGeo.setAttribute("aSeed", new THREE.BufferAttribute(s, 1))
  }
  const snowMat = new THREE.ShaderMaterial({
    vertexShader: SNOW_VERT,
    fragmentShader: SNOW_FRAG,
    uniforms: { uTime: shared.uTime, uPx: { value: 900 }, uCam: { value: new THREE.Vector3() }, uCol: { value: new THREE.Color(0.35, 0.6, 0.6) } },
  })
  const snow = new THREE.Points(snowGeo, snowMat)
  snow.frustumCulled = false
  scene.add(snow)

  // ---- The surface.
  const surfMat = new THREE.ShaderMaterial({ vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms: shared, side: THREE.DoubleSide })
  const surfGeo = new THREE.PlaneGeometry(400, 400, 1, 1)
  surfGeo.rotateX(Math.PI / 2)
  const surface = new THREE.Mesh(surfGeo, surfMat)
  surface.position.y = SURF
  surface.frustumCulled = false
  scene.add(surface)

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  hdr.depthTexture = new THREE.DepthTexture(4, 4)
  const shaftRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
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
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms: { ...shared, ...uniforms }, depthTest: false, depthWrite: false })
  const invVP = new THREE.Matrix4()
  const camPos = new THREE.Vector3()
  const shaftMat = fsMat(SHAFT_FRAG, { tDepth: { value: hdr.depthTexture }, uInvVP: { value: invVP }, uCam: { value: camPos } })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 3.0 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tDepth: { value: hdr.depthTexture },
    tShaft: { value: shaftRT.texture },
    tBloom: { value: bloomA.texture },
    uInvVP: { value: invVP },
    uCam: { value: camPos },
    uShaftTexel: { value: new THREE.Vector2() },
    uShaftCol: { value: new THREE.Color() },
    uRes: { value: new THREE.Vector2() },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.02, 0.2, 0.25) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  const par = new THREE.Vector2()
  const look = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const fwd = new THREE.Vector3()
  const hand = { x: 0, y: 0, z: 0, on: 0 }
  let lastMouse: [number, number] = [0.5, 0.5]
  let speed = 0
  let lastPointer = -99
  let dropAcc = 0
  let nextIdle = 5
  let idleKind = 0
  let startleCool = 0
  const m4 = new THREE.Matrix4()
  const xA = new THREE.Vector3()
  const yA = new THREE.Vector3()
  const zA = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(1.9e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    shaftRT.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    snowMat.uniforms.uPx.value = sh
    foodMat.uniforms.uPx.value = sh
    finalMat.uniforms.uShaftTexel.value.set(1 / shaftRT.width, 1 / shaftRT.height)
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    const hfov = THREE.MathUtils.degToRad(76)
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vfov), 46, 80)
    camera.updateProjectionMatrix()
  }

  /** The pointer as a point in the water, on the plane through the school facing the camera. */
  function pointerToWorld(mx: number, my: number, out: { x: number; y: number; z: number }) {
    ray.set(mx * 2 - 1, 1 - my * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    camera.getWorldDirection(fwd)
    const c = school.centre
    const dist = (c[0] - camera.position.x) * fwd.x + (c[1] - camera.position.y) * fwd.y + (c[2] - camera.position.z) * fwd.z
    const t = dist / Math.max(0.1, ray.dot(fwd))
    out.x = camera.position.x + ray.x * t
    out.y = camera.position.y + ray.y * t
    out.z = camera.position.z + ray.z * t
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  function updateFish(count: number) {
    const { pos, vel, roll, size: sz, phase, fear } = school
    const sa = swim.array as Float32Array
    for (let i = 0; i < count; i++) {
      const ix = i * 3
      zA.set(vel[ix], vel[ix + 1], vel[ix + 2]).normalize()
      xA.crossVectors(up, zA).normalize()
      yA.crossVectors(zA, xA)
      // Roll about the heading.
      const c = Math.cos(roll[i]), s = Math.sin(roll[i])
      const x0 = xA.x, x1 = xA.y, x2 = xA.z
      xA.set(x0 * c + yA.x * s, x1 * c + yA.y * s, x2 * c + yA.z * s)
      yA.crossVectors(zA, xA)
      const k = sz[i]
      m4.set(
        xA.x * k, yA.x * k, zA.x * k, pos[ix],
        xA.y * k, yA.y * k, zA.y * k, pos[ix + 1],
        xA.z * k, yA.z * k, zA.z * k, pos[ix + 2],
        0, 0, 0, 1
      )
      fish.setMatrixAt(i, m4)
      sa[i * 2] = phase[i]
      sa[i * 2 + 1] = fear[i]
    }
    fish.count = count
    fish.instanceMatrix.needsUpdate = true
    swim.needsUpdate = true
  }

  return {
    async prepare() {
      updateFish(MAX_FISH)
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const q = new THREE.Mesh(fsQuad.geometry, mat)
        q.frustumCulled = false
        return compileFor(q, fsCam, rt)
      }
      await Promise.all([post(shaftMat, shaftRT), post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, out.target)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const light = inputs.controls.light ?? 1
      const count = Math.round(MAX_FISH * THREE.MathUtils.clamp(inputs.controls.shoal ?? 1, 0.2, 1))
      shared.uTime.value = t
      shared.uLight.value = light

      // Camera: low over the sand, looking up into the school; the pointer
      // turns the head a little.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      const mx = inputs.mouse[0]
      const my = inputs.mouse[1]
      const kPar = 1 - Math.exp(-dt * 1.6)
      par.x += (mx - 0.5 - par.x) * kPar
      par.y += (my - 0.5 - par.y) * kPar
      const drift = Math.sin(t * 0.13) * 0.35
      camera.position.set(-2.2 + tall * 3.6 + par.x * 0.9 + drift, 2.6 - par.y * 0.4 + Math.sin(t * 0.21) * 0.12, 8.6 + tall * 3.0)
      look.set(1.6 + tall * 0.9 + par.x * 1.6, 5.2 - par.y * 1.0, -1.5)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      camPos.copy(camera.position)

      // The hand.
      const pointer = inputs.pointer ?? 0
      const pressed = inputs.pressed ?? false
      if (pointer > 0.05 || pressed) lastPointer = t
      const vx = (mx - lastMouse[0]) / dt
      const vy = (my - lastMouse[1]) / dt
      lastMouse = [mx, my]
      speed += (Math.hypot(vx * aspect, vy) - speed) * (1 - Math.exp(-dt * 12))
      pointerToWorld(mx, my, hand)
      hand.on = Math.min(1, pointer * 1.5)
      startleCool -= dt

      // Hold to sprinkle food where you are.
      if (pressed) {
        dropAcc += dt
        while (dropAcc > 0.05) {
          dropAcc -= 0.05
          school.drop(hand.x + (Math.random() - 0.5) * 0.5, hand.y + 0.8 + Math.random() * 0.6, hand.z + (Math.random() - 0.5) * 0.5)
        }
      } else dropAcc = 0.05
      // A fast sweep through the school frightens it.
      if (!pressed && pointer > 0.3 && speed > 1.4 && startleCool <= 0) {
        school.startle(hand.x, hand.y, hand.z, 1.6)
        startleCool = 0.12
      }

      // Left alone: now and then a pinch of food, now and then a fright.
      if (t - lastPointer > 6 && t > nextIdle) {
        const c = school.centre
        if (idleKind % 2 === 0) {
          const ax = c[0] + (Math.random() - 0.3) * 3
          const az = c[2] + (Math.random() - 0.5) * 2
          for (let i = 0; i < 26; i++) school.drop(ax + (Math.random() - 0.5) * 0.9, c[1] + 2.4 + Math.random() * 0.8, az + (Math.random() - 0.5) * 0.9)
        } else {
          const a = Math.random() * 6.28
          school.startle(c[0] + Math.cos(a) * 2.2, c[1] + (Math.random() - 0.5), c[2] + Math.sin(a) * 2.2, 1.4)
        }
        idleKind++
        nextIdle = t + 9 + Math.random() * 5
      }

      school.step(dt, t, hand)
      updateFish(count)

      // Food positions.
      const fp = foodPos.array as Float32Array
      const fa = foodAge.array as Float32Array
      for (let k = 0; k < school.foodCount; k++) {
        fp[k * 3] = school.food[k * 4]
        fp[k * 3 + 1] = school.food[k * 4 + 1]
        fp[k * 3 + 2] = school.food[k * 4 + 2]
        fa[k] = school.food[k * 4 + 3]
      }
      foodPos.needsUpdate = true
      foodAge.needsUpdate = true
      foodGeo.setDrawRange(0, school.foodCount)

      // The sun's shadow box follows the school.
      const c = school.centre
      sun.target.position.set(c[0], 1.5, c[2])
      sun.position.copy(sun.target.position).addScaledVector(sunDir, -20)
      sun.target.updateMatrixWorld()
      sun.intensity = 3.4 * (0.6 + 0.4 * light)
      snowMat.uniforms.uCam.value.copy(camera.position)

      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)

      invVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
      pass(shaftMat, shaftRT)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)

      finalMat.uniforms.uShaftCol.value.setRGB(0.4, 1.1, 1.2).multiplyScalar(0.34 * light)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      env.dispose()
      for (const rt of [hdr, shaftRT, bloomA, bloomB]) rt.dispose()
      for (const mm of [shaftMat, brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { SURF, WATER_GLSL } from "./glsl"
import { MAX_FISH, MAX_FOOD, createSchool } from "./school"
import { softShadow } from "../three/shadow"

/**
 * Shoal. Sunlit shallows over a sandy reef: a bait ball of fourteen hundred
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
  vec2 px = dFdx(p), py = dFdy(p);
  // Sixteen trains of waves running every which way, from a slow chop to fine
  // ripples, a little sharp in the crest and gently bent so none runs on straight.
  // What is finer than a pixel along its own run is left out of the slope and kept as spread.
  vec2 q = p + (vec2(vnoise(p * 0.45 + t * 0.05), vnoise(p * 0.45 + 17.0 - t * 0.04)) - 0.5) * 0.9;
  vec2 g = vec2(0.0);
  float lost = 0.0;
  float f = 0.75;
  float a = 0.4;
  for (int i = 0; i < 16; i++) {
    vec2 d = vec2(cos(a), sin(a));
    float ph = dot(q, d) * f + t * sqrt(f) * 1.5 + float(i) * 1.9;
    float s = 0.092;
    float keep = 1.0 - smoothstep(0.7, 2.4, (abs(dot(px, d)) + abs(dot(py, d))) * f);
    float e = exp(1.6 * (sin(ph) - 1.0));
    g += d * cos(ph) * (0.6 + 1.1 * e) * s * keep;
    lost += s * s * (1.0 - keep * keep);
    f *= 1.29;
    a += 2.399;
  }
  lost = sqrt(lost);
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(vW - cameraPosition);
  // Snell: below the critical angle nothing gets out and the surface is a mirror.
  float c = max(dot(v, n), 0.0);
  float k = 1.0 - 1.77 * (1.0 - c * c);
  float soft = 0.10 + lost * 1.6;
  float T = smoothstep(-soft, 0.34 + soft, k);
  vec3 rr = reflect(v, -n);
  // The mirror shows the lit floor and the blue between.
  vec3 tir = waterCol(rr) * 1.15 + vec3(0.004, 0.030, 0.036) * smoothstep(0.1, -0.7, rr.y);
  vec3 r = normalize(1.33 * v + (sqrt(max(k, 0.0)) - 1.33 * c) * n);
  vec3 sky = mix(vec3(0.55, 1.05, 1.35), vec3(0.22, 0.58, 1.15), clamp(r.y, 0.0, 1.0)) * 1.7;
  vec3 sa = normalize(-uSun * vec3(0.7, 1.0, 0.7));
  float sd = max(dot(r, sa), 0.0);
  sky += vec3(1.0, 0.97, 0.88) * (pow(sd, 260.0) * 60.0 / (1.0 + lost * 22.0) + pow(sd, 22.0) * 2.6);
  // Even the mirrored part is lit from above, in long soft folds that follow the waves.
  float fold = clamp(0.5 + 0.9 * dot(g, normalize(vec2(0.4, -1.0))), 0.0, 1.0);
  tir += vec3(0.010, 0.105, 0.135) * fold * fold * (0.6 + 0.4 * uLight);
  vec3 col = mix(tir, sky * 0.86 * (0.6 + 0.4 * uLight), T);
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
  gl_FragColor = vec4(vec3(acc * (ph + 0.018)), 1.0);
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
  vec3 sigma = vec3(0.092, 0.038, 0.031);
  vec3 tr = exp(-dist * sigma);
  c = c * tr + waterCol(rd) * (1.0 - exp(-dist * 0.055 - dist * dist * 0.0006));
  dist = min(dist, 74.0);
  c *= exp(-dist * dist * 0.0002);
  vec3 s = texture2D(tShaft, vUv).rgb * 0.4;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(2.5, 1.0)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(-1.0, 2.5)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(-2.5, -1.0)).rgb * 0.15;
  s += texture2D(tShaft, vUv + uShaftTexel * vec2(1.0, -2.5)).rgb * 0.15;
  s *= uShaftCol;
  c += s / (1.0 + 1.2 * max(s.r, max(s.g, s.b)));
  c += texture2D(tBloom, vUv).rgb * 0.12;
  c = aces(c * 1.12);
  // A little more bite: water between the beams goes properly dark.
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.35);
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
  gl_PointSize = clamp(size, 1.0, 5.0);
  gl_Position = projectionMatrix * mv;
}
`

const SNOW_FRAG = /* glsl */ `
uniform vec3 uCol;
varying float vB;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float cover = 1.0 - smoothstep(0.25, 1.0, length(q));
  if (cover < 0.05) discard;
  gl_FragColor = vec4(uCol * vB, cover);
}
`

const FOOD_VERT = /* glsl */ `
attribute float aAge;
uniform float uPx;
varying float vA; varying float vSeed;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vA = aAge;
  gl_PointSize = clamp((0.075 + 0.045 * sin(position.x * 91.0)) * uPx / -mv.z, 2.5, 15.0);
  vSeed = position.x * 37.0;
  gl_Position = projectionMatrix * mv;
}
`

const FOOD_FRAG = /* glsl */ `
varying float vA; varying float vSeed;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  // A torn crumb, turning as it sinks.
  float a = atan(q.y, q.x) + vA * 1.7 + vSeed;
  float edge = 0.62 + 0.16 * sin(a * 2.0) + 0.10 * sin(a * 5.0 + vSeed);
  float cover = 1.0 - smoothstep(edge - 0.18, edge + 0.12, length(q));
  if (cover < 0.02) discard;
  float tw = 0.8 + 0.4 * sin(vA * 9.0);
  gl_FragColor = vec4(vec3(1.7, 0.80, 0.34) * tw * (0.75 + 0.5 * q.y * -1.0), cover);
}
`

const ROCK_H = /* glsl */ `
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(mix(h13(i), h13(i + vec3(1, 0, 0)), f.x), mix(h13(i + vec3(0, 1, 0)), h13(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h13(i + vec3(0, 0, 1)), h13(i + vec3(1, 0, 1)), f.x), mix(h13(i + vec3(0, 1, 1)), h13(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
// Pits and nodules in crusted stone, finest first to go.
float rockH(vec3 p, float fw) {
  float h = abs(vn3(p * 5.0) - 0.5) * 1.1;
  h += abs(vn3(p * 12.0 + 7.0) - 0.5) * 0.55 * (1.0 - smoothstep(0.25, 0.7, fw * 12.0));
  h += vn3(p * 31.0 + 3.0) * 0.22 * (1.0 - smoothstep(0.25, 0.7, fw * 31.0));
  return h;
}
// A world-space bump from any of these, by finite differences (screen
// derivatives would show their two-pixel blocks).
vec3 bumpW(vec3 n, vec3 grad, float k) { return normalize(n - k * (grad - dot(grad, n) * n)); }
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
  // three keys programs on this closure's source, which is the same for every
  // material here: without a key of their own the fish were drawn with the grass's shader.
  const key = JSON.stringify(extra)
  mat.customProgramCacheKey = () => key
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

/**
 * A sardine facing +z, about 0.4 m from snout to fork: a slim body with a blunt
 * head and a keeled belly, a deeply forked tail and small clear fins. The colour
 * attribute marks what a vertex is: 0 body, 1 fin.
 */
const Z0 = -0.15
const Z1 = 0.18
function fishGeometry() {
  const rings = 15
  const seg = 10
  const pos: number[] = []
  const idx: number[] = []
  const half = (u: number) => {
    const top = 0.64
    if (u > top) return Math.pow(Math.max(0, 1 - Math.pow((u - top) / (1 - top), 2.1)), 0.62)
    const k = u / top
    return 0.17 + 0.83 * (k * k * (3 - 2 * k)) ** 0.8
  }
  for (let i = 0; i <= rings; i++) {
    const u = i / rings
    const z = Z0 + (Z1 - Z0) * (u + 0.035 * Math.sin(u * Math.PI * 2))
    const p = Math.max(half(u), 0.02)
    for (let j = 0; j < seg; j++) {
      const a = ((j + 0.5) / seg) * Math.PI * 2
      const c = Math.cos(a), sn = Math.sin(a)
      // Slab sides, a rounded back and a belly drawn to an edge.
      const wide = Math.sign(c) * Math.pow(Math.abs(c), sn < 0 ? 0.95 : 0.7)
      pos.push(wide * 0.0185 * p, sn * (sn < 0 ? 0.043 : 0.034) * p, z)
    }
  }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j
      const b = i * seg + ((j + 1) % seg)
      idx.push(a, b, a + seg, b, b + seg, a + seg)
    }
  const body = new THREE.BufferGeometry()
  body.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  body.setIndex(idx)
  body.computeVertexNormals()
  const parts = [body.toNonIndexed()]
  const fin = (tris: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(tris, 3))
    g.computeVertexNormals()
    parts.push(g)
  }
  // The tail: two swept lobes, each two triangles so the trailing edge curves.
  const zr = Z0 + 0.012
  for (const s of [1, -1]) {
    const root = [0, 0.006 * s, zr], tip = [0, 0.062 * s, Z0 - 0.095], lead = [0, 0.030 * s, Z0 - 0.028], inner = [0, 0.020 * s, Z0 - 0.052], mid = [0, 0, Z0 - 0.026]
    fin([...root, ...lead, ...inner, ...lead, ...tip, ...inner, ...root, ...inner, ...mid])
  }
  // Dorsal, anal and a pair of pectorals held a little out from the body.
  fin([0, 0.031, 0.045, 0, 0.060, 0.012, 0, 0.032, 0.0, 0, 0.032, 0.0, 0, 0.060, 0.012, 0, 0.040, -0.012])
  fin([0, -0.026, -0.055, 0, -0.045, -0.09, 0, -0.017, -0.1])
  for (const s of [1, -1]) fin([0.013 * s, -0.018, 0.095, 0.034 * s, -0.036, 0.045, 0.013 * s, -0.026, 0.075])
  const merged = mergeGeometries(parts)!
  const n = merged.attributes.position.count
  const bodyN = parts[0].attributes.position.count
  const part = new Float32Array(n)
  part.fill(1, bodyN)
  merged.setAttribute("aPart", new THREE.BufferAttribute(part, 1))
  return merged
}

/** A unit sphere with shared vertices, to be pushed into rocks and coral heads. */
function ball(detail: number) {
  const ico = new THREE.IcosahedronGeometry(1, detail)
  ico.deleteAttribute("normal")
  ico.deleteAttribute("uv")
  return mergeVertices(ico, 1e-5)
}

/** A reef boulder: a lumpy mass, cleft where the lumps meet. Colour is how deep in a cleft we are. */
async function rockGeometry(base: THREE.BufferGeometry, r: () => number, sx: number, sy: number, sz: number) {
  const g = base.clone()
  const p = g.attributes.position as THREE.BufferAttribute
  const o = r() * 100
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    if (i % 400 === 0) await breathe()
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const w = noise3(x * 1.1 + o, y * 1.1, z * 1.1 + 5)
    const n = fbm3(x * 1.2 + o, y * 1.2, z * 1.2) - 0.47
    const l1 = Math.min(1, Math.abs(noise3(x * 2.1 + o + w, y * 2.1, z * 2.1) - 0.5) * 4)
    const l2 = Math.min(1, Math.abs(noise3(x * 5.3 + o, y * 5.3 + w * 2, z * 5.3) - 0.5) * 4)
    const l3 = Math.min(1, Math.abs(noise3(x * 12.0 + o, y * 12.0, z * 12.0) - 0.5) * 4)
    const k = 0.80 + n * 1.0 + 0.24 * Math.sqrt(l1) + 0.085 * Math.sqrt(l2) + 0.03 * l3
    const fy = y < -0.2 ? 0.55 + 0.45 * (y + 1) : 1
    p.setXYZ(i, x * k * sx, y * k * sy * fy, z * k * sz)
    const ao = (0.35 + 0.65 * Math.sqrt(l1)) * (0.55 + 0.45 * Math.sqrt(l2))
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

/** Branching coral, or with flat set a sea fan that spreads in one plane. Colour runs from the holdfast to pale tips. */
function branchGeometry(r: () => number, flat: boolean) {
  const pos: number[] = []
  const nor: number[] = []
  const col: number[] = []
  const idx: number[] = []
  const sides = flat ? 4 : 6
  const dir = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3()
  const ring = (c: THREE.Vector3, d: THREE.Vector3, rad: number, tone: number) => {
    u.set(0.31, 0.2, 0.93).cross(d).normalize()
    v.crossVectors(d, u)
    const at = pos.length / 3
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2
      n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a))
      pos.push(c.x + n.x * rad, c.y + n.y * rad, c.z + n.z * rad)
      nor.push(n.x, n.y, n.z)
      col.push(tone, tone, tone)
    }
    return at
  }
  const grow = (from: THREE.Vector3, d0: THREE.Vector3, rad: number, len: number, level: number, tone: number) => {
    const c = from.clone()
    const d = d0.clone()
    const steps = 3
    let prev = ring(c, d, rad, tone)
    const levels = flat ? 6 : 4
    for (let i = 1; i <= steps; i++) {
      dir.set((r() - 0.5) * 0.35, 0.10, flat ? 0 : (r() - 0.5) * 0.35)
      d.add(dir).normalize()
      c.addScaledVector(d, len / steps)
      const end = level === levels && i === steps
      const rr = end ? rad * 0.35 : rad * (1 - (0.22 * i) / steps)
      const to = level + i / steps
      const cur = ring(c, d, rr, Math.min(1, to / levels))
      for (let j = 0; j < sides; j++) {
        const j2 = (j + 1) % sides
        idx.push(prev + j, prev + j2, cur + j, prev + j2, cur + j2, cur + j)
      }
      prev = cur
    }
    if (level >= levels) return
    const kids = flat ? (level < 2 ? 3 : 2) : level === 0 ? 5 : 2 + (r() < 0.45 ? 1 : 0)
    const spin = r() * 6.28
    for (let k = 0; k < kids; k++) {
      const out = new THREE.Vector3()
      if (flat) out.set((k - (kids - 1) / 2) * 0.85 + (r() - 0.5) * 0.35, 0.85, (r() - 0.5) * 0.06)
      else {
        const a = spin + (k / kids) * 6.28 + (r() - 0.5) * 0.6
        out.set(Math.cos(a) * 0.75, 0.7 + r() * 0.35, Math.sin(a) * 0.75)
      }
      const nd = d.clone().multiplyScalar(flat ? 0.75 : 0.7).add(out).normalize()
      grow(c.clone().addScaledVector(d, -rad * 0.4), nd, rad * (flat ? 0.70 : 0.78), len * (flat ? 0.86 : 0.8) * (0.8 + r() * 0.4), level + 1, (level + 1) / levels)
    }
  }
  if (flat) grow(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 1, 0), 0.028, 0.26, 0, 0)
  else
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * 6.28 + r()
      grow(new THREE.Vector3(Math.cos(a) * 0.1, -0.08, Math.sin(a) * 0.1), new THREE.Vector3(Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5).normalize(), 0.05, 0.24, 0, 0)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

export default async function createShoal(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas, { depth: false, stencil: false, preserveDrawingBuffer: false })
  await breathe()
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
  // The sides are brighter than the eye sees them: a flank mirrors light that
  // reached it from every lit metre of water.
  vec3 c = waterCol(d) * 1.6 + vec3(0.08, 0.13, 0.15) * smoothstep(-0.7, 0.35, d.y);
  float win = smoothstep(0.62, 0.8, d.y);
  c = mix(c, vec3(1.2, 1.9, 2.1) * 2.2, win);
  c += vec3(4.0) * pow(max(dot(d, -uSun), 0.0), 60.0);
  gl_FragColor = vec4(c, 1.0);
}`,
  })
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), envMat))
  await breathe()
  const env = pmrem.fromScene(envScene, 0.02).texture
  await breathe()
  pmrem.dispose()
  envMat.dispose()

  // ---- Lights: one sun from above through the caustic net, a dim blue sky.
  const sun = new THREE.DirectionalLight(new THREE.Color(0.98, 0.98, 0.86), 3.5)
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
  sun.shadow.radius = 1.8
  scene.add(sun, sun.target)
  const hemi = new THREE.HemisphereLight(new THREE.Color(0.1, 0.42, 0.5), new THREE.Color(0.02, 0.05, 0.05), 0.2)
  scene.add(hemi)

  await breathe()
  // ---- Sand: long dunes and fine ripples, the ripples in the shader.
  const sandGeo = new THREE.PlaneGeometry(170, 170, 240, 240)
  await breathe()
  sandGeo.rotateX(-Math.PI / 2)
  await breathe()
  sandGeo.translate(0, 0, -40)
  await breathe()
  {
    const p = sandGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      if (i % 4000 === 0) await breathe()
      p.setY(i, floorY(p.getX(i), p.getZ(i)))
    }
    await breathe()
    sandGeo.computeVertexNormals()
  }
  // The sand as it is drawn: between its grid points it is flat, not the smooth curve.
  const sandY = (x: number, z: number) => {
    const c = 170 / 240, u = (x + 85) / c, v = (z + 125) / c, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    const h = (m: number, n: number) => floorY(m * c - 85, n * c - 125)
    const [h00, h10, h01, h11] = [h(i, j), h(i + 1, j), h(i, j + 1), h(i + 1, j + 1)]
    return a + b < 1 ? h00 + (h10 - h00) * a + (h01 - h00) * b : h11 + (h01 - h11) * (1 - a) + (h10 - h11) * (1 - b)
  }
  const meadow = (x: number, z: number) => fbm3(x * 0.16 + 2.0, 3.3, z * 0.16)
  await breathe()
  {
    // How much sea grass stands on it, for the shade at its foot.
    const p = sandGeo.attributes.position as THREE.BufferAttribute
    const g = new Float32Array(p.count)
    for (let i = 0; i < p.count; i++) {
      if (i % 4000 === 0) await breathe()
      g[i] = THREE.MathUtils.smoothstep(meadow(p.getX(i), p.getZ(i)), 0.43, 0.52) * (p.getX(i) > -7 && p.getX(i) < 0.5 && p.getZ(i) > 3 ? 0 : 1)
    }
    sandGeo.setAttribute("aGrass", new THREE.BufferAttribute(g, 1))
  }
  // Everything that stands on the sand: where, and how wide, for the dark round its foot.
  const FEET = 17
  await breathe()
  const feet = Array.from({ length: FEET }, () => new THREE.Vector3(0, 0, 0))
  const sandMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.46, 0.36), roughness: 0.95, metalness: 0, envMap: env, envMapIntensity: 0.25 })
  underwater(sandMat, { ...shared, uFeet: { value: feet } }, {
    vertexHead: "attribute float aGrass;\nvarying float vGr;",
    vertexBegin: "vGr = aGrass;",
    fragmentHead: `varying float vGr;\nuniform vec3 uFeet[${FEET}];`,
    colorFragment: /* glsl */ `
  float grain = vnoise(vCW.xz * 9.0) * 0.5 + vnoise(vCW.xz * 31.0) * 0.5;
  float patchy = vnoise(vCW.xz * 0.35);
  diffuseColor.rgb *= 0.78 + 0.32 * grain;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.78, 0.7), smoothstep(0.55, 0.8, patchy));
  // Bits of shell and coral, each a soft fleck of its own size, gone before they are a pixel.
  vec2 sp = vCW.xz * 26.0;
  vec2 si = floor(sp);
  float sh = hash12(si);
  vec2 so = vec2(hash12(si + 3.1), hash12(si + 7.7)) * 0.5 + 0.25;
  float fleck = step(0.90, sh) * smoothstep(0.30, 0.12, length((fract(sp) - so) * vec2(1.0, 1.7)));
  fleck *= 1.0 - smoothstep(0.15, 0.4, length(fwidth(sp)));
  diffuseColor.rgb = mix(diffuseColor.rgb, sh > 0.96 ? vec3(0.75, 0.70, 0.62) : vec3(0.26, 0.21, 0.17), fleck * 0.7);
  // Stones stand in their own shade, with a drift of coarse, dark litter round the foot.
  float shade = 1.0;
  for (int i = 0; i < ${FEET}; i++) {
    float fd = length(vCW.xz - uFeet[i].xy) / max(uFeet[i].z, 0.01) + (vnoise(vCW.xz * 2.3) - 0.5) * 0.22;
    shade *= mix(0.22, 1.0, smoothstep(0.86, 1.6, fd));
  }
  diffuseColor.rgb *= shade * mix(1.0, 0.34, vGr * (0.6 + 0.6 * vnoise(vCW.xz * 3.0)));`,
    normalFragment: /* glsl */ `
  {
    // Ripples across the dunes, bent by noise, faded below a pixel.
    vec2 q = vCW.xz;
    float warp = vnoise(q * 0.4) * 6.0;
    vec2 dir = normalize(vec2(1.0, 0.35));
    float ph = dot(q, dir) * 5.2 + warp;
    float fw = length(fwidth(q)) * 5.2;
    float amp = 0.075 * (0.4 + 0.9 * vnoise(q * 0.23 + 4.0)) * (1.0 - smoothstep(0.4, 2.0, fw));
    vec2 grad = dir * cos(ph) * 5.2 * amp;
    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    nW = normalize(nW + vec3(-grad.x, 0.0, -grad.y));
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`,
  })
  softShadow(sandMat)
  const sand = new THREE.Mesh(sandGeo, sandMat)
  sand.receiveShadow = true
  scene.add(sand)

  // ---- Rocks: a dark one close on the left framing the view, more behind.
  const r = rng(11)
  const geos: THREE.BufferGeometry[] = []
  const stones: THREE.Mesh[] = []
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMap: env, envMapIntensity: 0.25 })
  const BUMP = /* glsl */ `
  {
    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float fw = length(fwidth(vCW));
    float e = max(0.012, fw);
    float h0 = rockH(vCW, fw);
    vec3 g = vec3(rockH(vCW + vec3(e, 0, 0), fw), rockH(vCW + vec3(0, e, 0), fw), rockH(vCW + vec3(0, 0, e), fw)) - h0;
    nW = bumpW(nW, g / e, 0.11);
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`
  underwater(rockMat, shared, {
    vertexHead: "varying vec3 vRN;",
    vertexBegin: "vRN = normalize(mat3(modelMatrix) * normal);",
    fragmentHead: `varying vec3 vRN;\n${ROCK_H}`,
    colorFragment: /* glsl */ `
  {
    // Dark stone under a living crust: olive turf on what faces the light, pink
    // coralline algae in plates, a little orange sponge in the shade of the clefts.
    float cleft = vColor.r;
    float n1 = vn3(vCW * 1.7 + 2.0) * 0.6 + vn3(vCW * 6.1) * 0.4;
    float n2 = vn3(vCW * 2.6 + 19.0) * 0.6 + vn3(vCW * 9.0 + 4.0) * 0.4;
    float fine = vn3(vCW * 26.0);
    vec3 c = mix(vec3(0.16, 0.13, 0.11), vec3(0.30, 0.26, 0.21), n1);
    float up = vRN.y;
    float turf = smoothstep(0.05, 0.55, up + (n1 - 0.5) * 1.3);
    c = mix(c, mix(vec3(0.13, 0.17, 0.05), vec3(0.32, 0.33, 0.11), fine), turf * 0.85);
    float pink = smoothstep(0.55, 0.62, n2 + (cleft - 0.6) * 0.12);
    c = mix(c, mix(vec3(0.46, 0.17, 0.27), vec3(0.62, 0.36, 0.44), fine), pink * 0.9);
    float orange = smoothstep(0.66, 0.70, vn3(vCW * 3.7 + 41.0)) * smoothstep(0.75, 0.35, up);
    c = mix(c, vec3(0.75, 0.24, 0.05) * (0.7 + 0.5 * fine), orange);
    diffuseColor.rgb = c * cleft * cleft * (0.75 + 0.5 * rockH(vCW, 0.02));
  }`,
    normalFragment: BUMP,
  })
  const rocks: [number, number, number, number, number, number][] = [
    [-7.4, -0.2, 5.4, 2.4, 1.9, 2.0],
    [-10.5, 0.0, 0.5, 3.2, 2.6, 2.8],
    [-4.2, 0.0, -7.5, 2.0, 1.4, 1.8],
    [9.5, 0.0, -4.0, 2.8, 2.2, 2.4],
    [6.4, 0.0, 2.6, 1.5, 1.05, 1.3],
    [13.0, 0.0, -12.0, 4.0, 3.4, 3.0],
    [-14.0, 0.0, -14.0, 4.5, 3.6, 3.6],
    [1.5, 0.0, -16.0, 3.0, 1.8, 2.6],
    [-1.8, 0.0, 0.8, 0.7, 0.45, 0.6],
    [3.6, 0.0, 4.4, 0.55, 0.36, 0.5],
  ]
  await breathe()
  const fineBall = ball(34)
  await breathe()
  const farBall = ball(16)
  geos.push(fineBall, farBall)
  await breathe()
  for (const [x, y, z, sx, sy, sz] of rocks) {
    const m = new THREE.Mesh(await rockGeometry(z > -5 && sx > 1 ? fineBall : farBall, r, sx, sy * 1.25, sz), rockMat)
    // Widest at the sand or under it, so it is sunk in and not set down on top.
    m.position.set(x, sandY(x, z) + y - sy * 0.36, z)
    m.rotation.y = r() * 6.28
    m.castShadow = true
    m.receiveShadow = true
    m.updateMatrixWorld()
    scene.add(m)
    feet[stones.length].set(x, z, (sx + sz) * 0.47)
    stones.push(m)
  }

  await breathe()
  // ---- What grows on them: brain coral, staghorn and sea fans, set down on the
  // boulders by dropping a line from above.
  const drop = new THREE.Raycaster()
  const ground = (x: number, z: number) => {
    drop.set(new THREE.Vector3(x, 9, z), new THREE.Vector3(0, -1, 0))
    const hit = drop.intersectObjects(stones, false)[0]
    const y = sandY(x, z)
    return hit && hit.point.y > y ? { y: hit.point.y, n: hit.face!.normal.clone().transformDirection(hit.object.matrixWorld) } : { y, n: new THREE.Vector3(0, 1, 0) }
  }
  const brainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMap: env, envMapIntensity: 0.3 })
  underwater(brainMat, shared, {
    vertexHead: "varying vec3 vOP;",
    vertexBegin: "vOP = position;",
    fragmentHead: `varying vec3 vOP;\n${ROCK_H}
// Valleys that wander over the head and never cross.
float maze(vec3 p) {
  p += 0.10 * vec3(vn3(p * 9.0), vn3(p * 9.0 + 5.0), vn3(p * 9.0 + 11.0));
  return 0.5 + 0.5 * sin((vn3(p * 3.6 + 4.0) + 0.8 * vn3(p * 7.7)) * 38.0);
}`,
    colorFragment: /* glsl */ `
  {
    float fade = 1.0 - smoothstep(0.02, 0.07, length(fwidth(vOP)));
    float mz = mix(0.55, maze(vOP), fade);
    diffuseColor.rgb = mix(vec3(0.06, 0.07, 0.02), vec3(0.34, 0.25, 0.10), mz) * (0.6 + 0.7 * vn3(vOP * 2.3)) * vColor.r;
  }`,
    normalFragment: /* glsl */ `
  {
    vec3 nW = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
    float fade = 1.0 - smoothstep(0.02, 0.07, length(fwidth(vOP)));
    float e = 0.012;
    vec3 g = vec3(maze(vOP + vec3(e, 0, 0)), maze(vOP + vec3(0, e, 0)), maze(vOP + vec3(0, 0, e))) - maze(vOP);
    nW = bumpW(nW, g / e, 0.028 * fade);
    normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  }`,
  })
  const brains: [number, number, number][] = [
    [5.6, 3.5, 0.42], [-6.2, 4.6, 0.5], [2.3, 3.6, 0.3], [8.6, -2.6, 0.7], [-3.4, 2.2, 0.36], [-9.2, 2.2, 0.7], [0.6, -3.5, 0.5],
  ]
  await breathe()
  for (const spot of brains) {
    await breathe()
    const [x, z, k] = spot
    const g = farBall.clone()
    const p = g.attributes.position as THREE.BufferAttribute
    const col = new Float32Array(p.count * 3)
    const o = r() * 50
    for (let i = 0; i < p.count; i++) {
      const px = p.getX(i), py = p.getY(i), pz = p.getZ(i)
      const b = 0.93 + 0.16 * noise3(px * 0.9 + o, py * 0.9, pz * 0.9)
      p.setXYZ(i, px * b, py * b * 0.78, pz * b)
      col.fill(THREE.MathUtils.smoothstep(py, -0.5, 0.45) * 0.75 + 0.25, i * 3, i * 3 + 3)
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3))
    g.computeVertexNormals()
    const m = new THREE.Mesh(g, brainMat)
    m.scale.setScalar(k)
    const at = ground(x, z)
    m.position.set(x, at.y - k * 0.08, z)
    if (at.y - sandY(x, z) < 0.05) feet[stones.length + brains.indexOf(spot)].set(x, z, k * 1.0)
    m.rotation.y = r() * 6.28
    m.castShadow = m.receiveShadow = true
    scene.add(m)
  }

  await breathe()
  const stagMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, envMap: env, envMapIntensity: 0.3 })
  underwater(stagMat, shared, {
    colorFragment: /* glsl */ `
  {
    float to = vColor.r;
    vec3 c = mix(vec3(0.20, 0.10, 0.04), vec3(0.62, 0.36, 0.13), smoothstep(0.0, 0.7, to));
    c = mix(c, vec3(0.92, 0.86, 0.95), smoothstep(0.86, 1.0, to));
    diffuseColor.rgb = c * (0.8 + 0.4 * vnoise(vCW.xz * 40.0 + vCW.y * 37.0)) * (0.35 + 0.65 * smoothstep(0.0, 0.45, to));
  }`,
  })
  const fanMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, envMap: env, envMapIntensity: 0.3 })
  underwater(fanMat, shared, {
    vertexBegin: /* glsl */ `
  {
    float ph = instanceMatrix[3][0] * 1.7 + instanceMatrix[3][2];
    float h2 = position.y * position.y;
    transformed.z += (sin(uTime * 0.9 + ph) * 0.10 + sin(uTime * 2.1 + ph + position.x * 3.0) * 0.02) * h2;
  }`,
    colorFragment: "diffuseColor.rgb = mix(vec3(0.22, 0.04, 0.16), vec3(0.66, 0.16, 0.42), vColor.r) * (0.5 + 0.5 * vColor.r);",
  })
  const plant = (geo: THREE.BufferGeometry, mat: THREE.Material, spots: [number, number, number, number][]) => {
    geos.push(geo)
    const im = new THREE.InstancedMesh(geo, mat, spots.length)
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), upY = new THREE.Vector3(0, 1, 0)
    spots.forEach(([x, z, k, turn], i) => {
      const g = ground(x, z)
      q.setFromUnitVectors(upY, g.n.lerp(upY, 0.6).normalize()).multiply(qy.setFromAxisAngle(upY, turn))
      m.compose(new THREE.Vector3(x, g.y - 0.02, z), q, new THREE.Vector3(k, k * (0.9 + r() * 0.25), k))
      im.setMatrixAt(i, m)
    })
    im.castShadow = im.receiveShadow = true
    im.frustumCulled = false
    scene.add(im)
  }
  const stagA = branchGeometry(r, false)
  await breathe()
  const stagB = branchGeometry(r, false)
  await breathe()
  plant(stagA, stagMat, [[6.6, 2.5, 0.75, 1.2], [4.5, 5.0, 0.55, 3.1], [-5.6, 4.0, 0.7, 0.4], [9.4, -3.6, 1.3, 2.2], [-8.8, 1.2, 1.2, 4.0], [1.6, 1.4, 0.5, 5.2]])
  await breathe()
  plant(stagB, stagMat, [[7.4, 3.4, 0.6, 0.2], [2.9, 4.9, 0.42, 1.0], [-7.6, 5.0, 0.75, 2.9], [5.7, 1.4, 0.8, 5.0], [-4.4, -7.0, 1.2, 1.7], [-2.6, 1.3, 0.45, 2.0]])
  await breathe()
  plant(branchGeometry(r, true), fanMat, [[7.1, 1.9, 0.95, 0.3], [-6.6, 3.9, 0.95, -0.4], [8.3, -2.6, 1.5, 0.2], [4.1, 4.0, 0.6, 0.5]])
  await breathe()
  plant(branchGeometry(r, true), fanMat, [[5.4, 2.2, 0.7, -0.3], [-8.4, 4.4, 1.1, 0.35], [10.8, -3.8, 1.5, -0.2]])

  await breathe()
  // ---- Sea grass in patches, swaying.
  const bladeGeo = new THREE.PlaneGeometry(0.05, 1, 2, 7)
  bladeGeo.translate(0, 0.5, 0)
  {
    // A strap that keeps its width and rounds off at the tip, folded a little along its rib.
    const p = bladeGeo.attributes.position as THREE.BufferAttribute
    const n = bladeGeo.attributes.normal as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), side = p.getX(i) / 0.025
      p.setX(i, p.getX(i) * Math.sqrt(Math.max(0.02, 1 - Math.pow(y, 5))) * (0.22 + 0.78 * Math.min(1, y * 2.6)) * (1 - 0.35 * y))
      p.setZ(i, side * side * 0.008 + y * y * 0.18)
      const l = Math.hypot(side * 0.55, 1)
      n.setXYZ(i, (side * 0.55) / l, 0.25, 1 / l)
    }
  }
  const grassMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.19, 0.40, 0.11), roughness: 0.5, metalness: 0, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.35 })
  underwater(grassMat, shared, {
    vertexHead: "varying float vH;",
    vertexBegin: /* glsl */ `
  {
    vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
    float h = position.y;
    vH = h;
    float sw = sin(uTime * 0.9 + ip.x * 0.55 + ip.z * 0.32) * 0.6 + sin(uTime * 1.7 + ip.x * 1.3) * 0.2 + 0.25;
    transformed.x += sw * h * h * 0.34;
    transformed.z += cos(uTime * 0.7 + ip.z * 0.4) * h * h * 0.15;
  }`,
    fragmentHead: "varying float vH;",
    colorFragment: /* glsl */ `
  {
    float tuft = vnoise(vCW.xz * 1.3);
    float one_ = hash12(floor(vCW.xz * 9.0));
    vec3 c = mix(vec3(0.10, 0.24, 0.07), vec3(0.34, 0.46, 0.13), tuft * 0.6 + one_ * 0.4);
    // Old tips go brown and furred; the foot stands in its own shade.
    c = mix(c, vec3(0.34, 0.25, 0.12), smoothstep(0.72, 1.0, vH) * 0.6);
    c *= mix(0.3, 1.25, smoothstep(0.0, 0.6, vH));
    // The sheath at the root is pale and dusted with sand, so a blade ends in the bottom and not on it.
    diffuseColor.rgb = mix(vec3(0.30, 0.27, 0.17), c, smoothstep(0.05, 0.24, vH));
  }`,
  })
  const BLADES = 9000
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, BLADES)
  await breathe()
  {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    let k = 0
    let tries = 0
    while (k < BLADES && tries < 90000) {
      if (tries++ % 500 === 0) await breathe()
      const x = -24 + r() * 44
      const z = -18 + r() * 28
      const patchN = meadow(x, z)
      // Meadows with ragged edges; none on the boulders or under the title.
      if (patchN < 0.50 + r() * 0.05 || (x > -7 && x < 0.5 && z > 3)) continue
      if (rocks.some(([rx, , rz, sx, , sz]) => ((x - rx) / sx) ** 2 + ((z - rz) / sz) ** 2 < 0.9)) continue
      const hgt = 0.28 + r() * 0.35 + r() * 2.4 * Math.max(0, patchN - 0.48)
      e.set((r() - 0.5) * 0.3, r() * 6.28, (r() - 0.5) * 0.3)
      q.setFromEuler(e)
      m.compose(new THREE.Vector3(x, sandY(x, z) - 0.05, z), q, new THREE.Vector3(0.8 + r() * 0.6, hgt, hgt))
      grass.setMatrixAt(k++, m)
    }
    grass.count = k
    grass.instanceMatrix.needsUpdate = true
  }
  grass.receiveShadow = true
  grass.frustumCulled = false
  scene.add(grass)

  await breathe()
  // ---- The fish.
  const school = createSchool()
  await breathe()
  const fishGeo = fishGeometry()
  const swim = new THREE.InstancedBufferAttribute(new Float32Array(MAX_FISH * 2), 2)
  swim.setUsage(THREE.DynamicDrawUsage)
  fishGeo.setAttribute("aSwim", swim)
  const fishMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.92, 0.95, 1.0), roughness: 0.26, metalness: 1, side: THREE.DoubleSide, envMap: env, envMapIntensity: 1.25 })
  underwater(fishMat, shared, {
    vertexHead: /* glsl */ `attribute vec2 aSwim;\nattribute float aPart;\ncentroid varying vec3 vF;\nvarying float vFlash;\nvarying float vPart;`,
    vertexBegin: /* glsl */ `
  {
    // Tail beat: a travelling wave that grows toward the tail.
    float w = smoothstep(0.12, -0.24, position.z);
    transformed.x += sin(aSwim.x + position.z * 15.0) * 0.05 * w * w;
    transformed.x += sin(aSwim.x + 2.0) * 0.006;
    vF = position;
    vPart = aPart;
    vFlash = aSwim.y;
  }`,
    fragmentHead: /* glsl */ `centroid varying vec3 vF;\nvarying float vFlash;\nvarying float vPart;`,
    colorFragment: /* glsl */ `
  float finK = step(0.5, vPart);
  // The far wall of a body, seen through the seam of its keel, would glitter.
  if (!gl_FrontFacing && vPart < 0.5) discard;
  float ff = length(fwidth(vF.yz));
  float dors = smoothstep(0.006, 0.020, vF.y);
  // Steel-blue back, a green shimmer where it meets the silver, a white belly.
  vec3 col = mix(vec3(0.74, 0.80, 0.84), vec3(0.016, 0.052, 0.085), dors);
  col = mix(col, vec3(0.55, 0.74, 0.78), exp(-pow((vF.y - 0.009) / 0.005, 2.0)) * 0.4);
  col = mix(col, vec3(1.0), smoothstep(-0.018, -0.034, vF.y) * 0.6);
  // Scales in offset rows, and the row of dark spots a sardine wears.
  vec2 sc = vec2(vF.z * 130.0, vF.y * 150.0);
  sc.x += 0.5 * floor(mod(sc.y, 2.0));
  float scale = length(fract(sc) - vec2(0.35, 0.5));
  col *= 1.0 - 0.35 * smoothstep(0.35, 0.65, scale) * (1.0 - smoothstep(0.0025, 0.006, ff)) * step(vF.z, 0.095);
  float sz = fract(vF.z * 38.0) - 0.5;
  float spot = smoothstep(0.0042, 0.0026, length(vec2(sz / 38.0, vF.y - 0.0045))) * step(-0.09, vF.z) * step(vF.z, 0.085);
  col = mix(col, vec3(0.03, 0.05, 0.07), spot * 0.75);
  // The gill cover and the eye.
  float gill = smoothstep(0.003, 0.0, abs(length(vec2(vF.z - 0.132, vF.y + 0.002)) - 0.034)) * step(vF.z, 0.12);
  col *= 1.0 - gill * 0.5;
  float ed = length(vec2(vF.z - 0.150, vF.y - 0.007));
  col = mix(col, vec3(0.85, 0.82, 0.70), smoothstep(0.0085, 0.0070, ed));
  col = mix(col, vec3(0.005), smoothstep(0.0055, 0.0042, ed));
  // Clear fins with rays.
  col = mix(col, vec3(0.30, 0.38, 0.38) * (0.75 + 0.25 * sin(vF.y * 900.0) * (1.0 - smoothstep(0.001, 0.003, ff))), finK);
  diffuseColor.rgb = col;`,
    // At the very rim the normal runs off the last triangle and catches the sun in single white dots.
    normalFragment: /* glsl */ `
  roughnessFactor = mix(0.8, roughnessFactor, smoothstep(0.08, 0.38, dot(normal, normalize(vViewPosition))));`,
    metalFragment: /* glsl */ `
  {
    float dors2 = smoothstep(0.006, 0.020, vF.y);
    metalnessFactor = mix(0.88, 0.5, max(dors2, step(0.5, vPart)));
    metalnessFactor *= 1.0 - 0.6 * smoothstep(-0.018, -0.034, vF.y);
  }`,
    afterMaps: /* glsl */ `
  #ifdef USE_ENVMAP
  // Silver is a mirror: mostly it shows dark water, and now and then the sun.
  float lum = max(radiance.r, max(radiance.g, radiance.b));
  radiance *= mix(0.34, 2.3, smoothstep(0.14, 0.9, lum));
  radiance *= 1.0 + vFlash * 2.5;
  #endif`,
  })
  const fish = new THREE.InstancedMesh(fishGeo, fishMat, MAX_FISH)
  fish.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  fish.castShadow = true
  fish.receiveShadow = true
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
  const foodMat = new THREE.ShaderMaterial({ vertexShader: FOOD_VERT, fragmentShader: FOOD_FRAG, uniforms: { uPx: { value: 900 } }, alphaToCoverage: true })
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
    alphaToCoverage: true,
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
  const shaftB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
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
  await breathe()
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
    shaftB.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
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

  function updateFish(count: number) {
    const { pos, vel, roll, size: sz, phase, fear } = school
    const now = shared.uTime.value
    const sa = swim.array as Float32Array
    for (let i = 0; i < count; i++) {
      const ix = i * 3
      zA.set(vel[ix], vel[ix + 1], vel[ix + 2]).normalize()
      xA.crossVectors(up, zA).normalize()
      yA.crossVectors(zA, xA)
      // Roll about the heading.
      // Each one also rocks a little by itself, so there is always some glitter in the ball.
      const lean = roll[i] + 0.20 * Math.sin(now * (0.9 + (i % 7) * 0.13) + i * 2.4)
      const c = Math.cos(lean), s = Math.sin(lean)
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
    async prepare(w, h) {
      resize(w, h)
      updateFish(MAX_FISH)
      await compileAhead(renderer, [
        [scene, camera, hdr],
        [shaftMat, fsCam, shaftRT],
        [brightMat, fsCam, bloomA],
        [blurMat, fsCam, bloomB],
        [finalMat, fsCam, out.target],
        out.pass,
      ])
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
      camera.position.set(-2.2 + tall * 3.6 + par.x * 0.9 + drift, 2.6 - par.y * 0.4 + Math.sin(t * 0.21) * 0.12, 8.6 + tall * 1.0)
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
      // Smooth the dither out of the shafts before they are laid over the picture.
      blurMat.uniforms.tSrc.value = shaftRT.texture
      blurMat.uniforms.uDir.value.set(1.3 / shaftRT.width, 0)
      pass(blurMat, shaftB)
      blurMat.uniforms.tSrc.value = shaftB.texture
      blurMat.uniforms.uDir.value.set(0, 1.3 / shaftRT.height)
      pass(blurMat, shaftRT)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)

      finalMat.uniforms.uShaftCol.value.setRGB(0.32, 1.0, 1.25).multiplyScalar(0.17 * light)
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
      for (const g of geos) g.dispose()
      env.dispose()
      for (const rt of [hdr, shaftRT, shaftB, bloomA, bloomB]) rt.dispose()
      for (const mm of [shaftMat, brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { growTree } from "./tree"

/**
 * Hanami. An old cherry tree in full bloom against a pale spring sky, lit from
 * behind by a low sun so every petal glows. Petals let go on the breeze and
 * drift across the view. Swipe across the tree to blow a gust: the branches
 * bend, and a storm of petals tears loose and swirls after your hand. Tap for
 * a puff.
 *
 * The bend is one function of position shared by bark, blossom and the
 * petals' starting points, so everything that hangs on a branch moves with it.
 * Petals are lit like thin paper: light coming through from the sun behind.
 * Depth of field from the depth buffer, bloom on the sun, ACES once.
 */

const SWAY_GLSL = /* glsl */ `
uniform vec3 uWind;
uniform float uTime;
uniform vec3 uCrown;
vec3 sway(vec3 p) {
  float h = max(p.y - 1.6, 0.0);
  float reach = length(p.xz - uCrown.xz);
  float k = pow(h / 4.5, 1.5) * 0.22 + pow(reach / 4.0, 2.0) * 0.12;
  float ph = uTime * 1.7 + p.x * 0.6 + p.z * 0.4;
  float w = length(uWind);
  vec3 o = uWind * k * (0.75 + 0.25 * sin(ph));
  o.y -= w * k * 0.25;
  o += vec3(sin(uTime * 3.3 + p.x * 3.1 + p.y * 2.0), sin(uTime * 2.9 + p.z * 2.7), cos(uTime * 3.7 + p.y * 2.3)) * 0.02 * k * (0.3 + w);
  return o;
}
`

/** The same bend on the CPU, for where a petal lets go. */
function sway(x: number, y: number, z: number, t: number, wind: THREE.Vector3, crown: THREE.Vector3, out: THREE.Vector3) {
  const h = Math.max(y - 1.6, 0)
  const reach = Math.hypot(x - crown.x, z - crown.z)
  const k = Math.pow(h / 4.5, 1.5) * 0.22 + Math.pow(reach / 4, 2) * 0.12
  const ph = t * 1.7 + x * 0.6 + z * 0.4
  const w = wind.length()
  const s = k * (0.75 + 0.25 * Math.sin(ph))
  out.set(wind.x * s, wind.y * s - w * k * 0.25, wind.z * s)
  return out
}

const PETAL_GLSL = /* glsl */ `
uniform vec3 uSunV;
uniform vec3 uSunCol;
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
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(40.0)), 1.0);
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
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tBloom;
uniform vec2 uTexel; uniform vec2 uRes; uniform float uTime;
uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uAperture;
uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(vec2 uv) {
  float z = viewZ(texture2D(tDepth, uv).x);
  return clamp(abs(1.0 / uFocus - 1.0 / z) * uAperture, 0.0, 9.0);
}
void main() {
  float c0 = coc(vUv);
  vec3 acc = texture2D(tScene, vUv).rgb;
  float wsum = 1.0;
  if (c0 > 0.35) {
    float ang = h(gl_FragCoord.xy) * 6.2831;
    for (int i = 0; i < 16; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 16.0) * c0;
      float a = ang + fi * 2.39996;
      vec2 o = vec2(cos(a), sin(a)) * r * uTexel;
      float ci = coc(vUv + o);
      float w = smoothstep(r - 0.5, r + 0.5, ci + 0.5);
      acc += texture2D(tScene, vUv + o).rgb * w;
      wsum += w;
    }
  }
  vec3 c = acc / wsum;
  c += texture2D(tBloom, vUv).rgb * 0.07;
  c = aces(c * 0.95);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.45));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

// Spring sky: blue overhead, warm haze at the horizon, the sun low behind the
// tree with a wide glow, and far hills with other trees in blossom.
const SKY_FRAG = /* glsl */ `
uniform vec3 uSunW;
varying vec3 vD;
float hh(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hh(i), hh(i + 1.0), f); }
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec3 d = normalize(vD);
  float el = d.y;
  float az = atan(d.x, -d.z);
  vec3 zen = vec3(0.12, 0.3, 0.78);
  vec3 hor = vec3(0.66, 0.74, 0.86);
  vec3 c = mix(hor, zen, pow(clamp(el, 0.0, 1.0), 0.4));
  float s = max(dot(d, uSunW), 0.0);
  c += vec3(1.0, 0.85, 0.65) * (pow(s, 6.0) * 0.35 + pow(s, 60.0) * 1.2) + vec3(1.0, 0.95, 0.85) * pow(s, 1500.0) * 25.0;
  // Soft clouds.
  vec2 cp = d.xz / max(el + 0.15, 0.05);
  float cl = smoothstep(0.55, 0.85, n2(cp * 1.3 + 3.0) * 0.6 + n2(cp * 3.1) * 0.4) * smoothstep(0.02, 0.25, el);
  c = mix(c, vec3(1.15, 1.12, 1.1) + vec3(0.4, 0.3, 0.2) * pow(s, 4.0), cl * 0.55);
  // Far hills: two ranges, the near one with blossom trees, in haze.
  float far = 0.035 + 0.03 * n1(az * 3.0) + 0.015 * n1(az * 9.0);
  float near = 0.012 + 0.03 * n1(az * 5.0 + 4.0) + 0.012 * n1(az * 17.0);
  vec3 farC = mix(hor, vec3(0.55, 0.65, 0.78), 0.45);
  vec3 nearC = vec3(0.42, 0.52, 0.42);
  float bl = n1(az * 14.0) * 0.6 + n1(az * 31.0 + 2.0) * 0.4;
  nearC = mix(nearC, vec3(0.95, 0.78, 0.84), smoothstep(0.45, 0.8, bl) * 0.45);
  nearC = mix(nearC, hor, 0.35);
  c = mix(c, farC, smoothstep(far + 0.002, far - 0.002, el));
  c = mix(c, nearC, smoothstep(near + 0.002, near - 0.002, el));
  // A meadow below, hazy toward the hills.
  if (el < 0.0) {
    vec3 g = vec3(0.3, 0.42, 0.2) * (0.9 + 0.2 * n1(az * 6.0));
    c = mix(mix(nearC, hor, 0.2), g, smoothstep(0.0, -0.12, el));
  }
  gl_FragColor = vec4(c, 1.0);
}
`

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

/** The path of one petal pointing up from the centre: broad, notched at the tip. */
function petalPath(ctx: CanvasRenderingContext2D, R: number) {
  ctx.beginPath()
  ctx.moveTo(0, 0.05 * R)
  ctx.bezierCurveTo(-0.46 * R, 0.22 * R, -0.54 * R, 0.86 * R, -0.13 * R, 0.99 * R)
  ctx.quadraticCurveTo(-0.05 * R, 0.97 * R, 0, 0.87 * R)
  ctx.quadraticCurveTo(0.05 * R, 0.97 * R, 0.13 * R, 0.99 * R)
  ctx.bezierCurveTo(0.54 * R, 0.86 * R, 0.46 * R, 0.22 * R, 0, 0.05 * R)
  ctx.closePath()
}

function paintPetal(ctx: CanvasRenderingContext2D, R: number, r: () => number) {
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R)
  g.addColorStop(0, "#c9426c")
  g.addColorStop(0.16, "#ef9ab3")
  g.addColorStop(0.45, "#fbdde6")
  g.addColorStop(0.85, "#fff4f7")
  g.addColorStop(1, "#ffe6ee")
  petalPath(ctx, R)
  ctx.fillStyle = g
  ctx.fill()
  // Fine veins fanning from the base.
  ctx.save()
  petalPath(ctx, R)
  ctx.clip()
  ctx.strokeStyle = "rgba(205, 120, 150, 0.16)"
  ctx.lineWidth = Math.max(1, R * 0.006)
  for (let k = -6; k <= 6; k++) {
    ctx.beginPath()
    ctx.moveTo(0, 0.08 * R)
    ctx.quadraticCurveTo(k * 0.03 * R, 0.5 * R, k * 0.07 * R + (r() - 0.5) * 0.03 * R, 0.98 * R)
    ctx.stroke()
  }
  ctx.restore()
  petalPath(ctx, R)
  ctx.strokeStyle = "rgba(210, 140, 160, 0.35)"
  ctx.lineWidth = Math.max(1, R * 0.008)
  ctx.stroke()
}

/** A cherry flower drawn once at high resolution: five petals, a red eye, stamens. */
function flowerTexture(): THREE.CanvasTexture {
  const S = 512
  const c = document.createElement("canvas")
  c.width = S
  c.height = S
  const ctx = c.getContext("2d")!
  const r = rng(4)
  ctx.translate(S / 2, S / 2)
  const R = S * 0.49
  for (let k = 0; k < 5; k++) {
    ctx.save()
    ctx.rotate((k / 5) * Math.PI * 2 + (r() - 0.5) * 0.12)
    paintPetal(ctx, R * (0.94 + 0.06 * r()), r)
    ctx.restore()
  }
  // The eye and the stamens with their pollen.
  const eye = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 0.2)
  eye.addColorStop(0, "rgba(150, 20, 60, 0.95)")
  eye.addColorStop(1, "rgba(200, 60, 100, 0)")
  ctx.fillStyle = eye
  ctx.beginPath()
  ctx.arc(0, 0, R * 0.2, 0, Math.PI * 2)
  ctx.fill()
  for (let k = 0; k < 26; k++) {
    const a = (k / 26) * Math.PI * 2 + r() * 0.2
    const l = R * (0.26 + 0.12 * r())
    ctx.strokeStyle = "rgba(245, 215, 225, 0.95)"
    ctx.lineWidth = R * 0.008
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * R * 0.05, Math.sin(a) * R * 0.05)
    ctx.lineTo(Math.cos(a) * l, Math.sin(a) * l)
    ctx.stroke()
    ctx.fillStyle = "#e3b046"
    ctx.beginPath()
    ctx.arc(Math.cos(a) * l, Math.sin(a) * l, R * 0.018, 0, Math.PI * 2)
    ctx.fill()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** One loose petal, base at the bottom. */
function petalTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 256
  c.height = 256
  const ctx = c.getContext("2d")!
  ctx.translate(128, 4)
  paintPetal(ctx, 248, rng(8))
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

/** A shallow cup the flower texture is laid on, radius 1, facing +z. */
function cupGeometry(rings: number, segs: number, cup: number) {
  const pos: number[] = [0, 0, 0]
  const uv: number[] = [0.5, 0.5]
  const idx: number[] = []
  for (let i = 1; i <= rings; i++) {
    const rr = i / rings
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2
      const x = Math.cos(a) * rr, y = Math.sin(a) * rr
      pos.push(x, y, cup * rr * rr)
      uv.push(0.5 + 0.5 * x, 0.5 + 0.5 * y)
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + j, 1 + ((j + 1) % segs))
  for (let i = 1; i < rings; i++)
    for (let j = 0; j < segs; j++) {
      const a = 1 + (i - 1) * segs + j
      const b = 1 + (i - 1) * segs + ((j + 1) % segs)
      idx.push(a, a + segs, b, b, a + segs, b + segs)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** A loose petal: a curled quad carrying the petal texture, centred. */
function loosePetalGeometry() {
  const g = new THREE.PlaneGeometry(1, 1, 3, 3)
  const p = g.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i)
    p.setZ(i, 0.18 * (x * x * 2 + y * y))
  }
  g.computeVertexNormals()
  return g
}

/** Sway applied to a whole instance at its origin, so it moves rigidly with its branch. */
function instanceSway(sh: THREE.WebGLProgramParametersWithUniforms, swayed: boolean) {
  sh.vertexShader = sh.vertexShader.replace(
    "#include <project_vertex>",
    `vec4 mvPosition = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
  #endif
  vec4 wp = modelMatrix * mvPosition;
  ${swayed ? "wp.xyz += sway((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz);" : ""}
  mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;`
  )
}

/** Petal shading: the painted texture, shade deep in the crown, light through it. */
function petalMaterial(shared: Record<string, THREE.IUniform>, swayed: boolean, map: THREE.Texture) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.2, alphaToCoverage: true })
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${SWAY_GLSL}\nattribute float aOpen;\nvarying float vOpen;`)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vOpen = aOpen;")
    instanceSway(sh, swayed)
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${PETAL_GLSL}\nvarying float vOpen;`)
      .replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb *= mix(0.5, 1.0, vOpen);")
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  {
    // Thin petals let the sun through: strongest looking toward it.
    vec3 V = normalize(vViewPosition);
    float through = pow(max(dot(-V, uSunV), 0.0), 3.0) * 1.6 + 0.35;
    float wrap = 0.5 + 0.5 * abs(dot(normal, uSunV));
    totalEmissiveRadiance += diffuseColor.rgb * uSunCol * through * wrap * vOpen * 0.8;
  }`
      )
  }
  return mat
}

export default function createHanami(canvas: HTMLCanvasElement): ThreeScene {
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

  const scene = new THREE.Scene()
  // Spring haze: the meadow fades into the hills.
  scene.fog = new THREE.Fog(new THREE.Color(0.66, 0.72, 0.8), 13, 60)
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.2, 400)

  const ROOT = new THREE.Vector3(2.6, -0.2, -0.6)
  const tree = growTree(77, ROOT, 42000)
  const crown = new THREE.Vector3(ROOT.x - 1.2, ROOT.y + 4.6, ROOT.z)
  const sunW = new THREE.Vector3(-0.32, 0.42, -0.85).normalize()
  const wind = new THREE.Vector3()
  const shared: Record<string, THREE.IUniform> = {
    uWind: { value: wind },
    uTime: { value: 0 },
    uCrown: { value: crown },
    uRoot: { value: ROOT },
    uSunV: { value: new THREE.Vector3() },
    uSunCol: { value: new THREE.Color(1.0, 0.86, 0.7) },
  }

  // ---- Sky.
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { uSunW: { value: sunW } },
    vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: SKY_FRAG,
  })
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), skyMat)
  sky.frustumCulled = false
  sky.renderOrder = -1
  scene.add(sky)

  // ---- Light: the sun low behind the tree, the sky all round.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.88, 0.72), 2.6)
  sun.position.copy(sunW).multiplyScalar(30)
  scene.add(sun)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.62, 0.74, 1.0), new THREE.Color(0.42, 0.4, 0.28), 0.95))

  // ---- Ground: spring grass, a carpet of fallen petals under the crown.
  const groundMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.27, 0.1), roughness: 0.95, metalness: 0 })
  groundMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vGW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform vec3 uCrown;
uniform vec3 uRoot;
varying vec3 vGW;
float gh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float gn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  {
    vec2 q = vGW.xz;
    float fw = length(fwidth(q));
    diffuseColor.rgb *= 0.75 + 0.5 * gn(q * 1.3) * (0.6 + 0.4 * gn(q * 9.0));
    float under = 1.0 - smoothstep(2.5, 6.0, length((q - uCrown.xz) * vec2(0.8, 1.2)));
    float pet = step(0.86 - under * 0.3, gh(floor(q * 18.0))) * (1.0 - smoothstep(0.02, 0.08, fw));
    float carpet = under * 0.18 * smoothstep(0.02, 0.08, fw);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.8, 0.84), max(pet * (0.4 + under * 0.6), carpet));
    // Bare, shaded earth round the foot of the trunk.
    float foot = 1.0 - smoothstep(0.3, 1.9, length(q - uRoot.xz));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.09, 0.06), foot * 0.75);
    diffuseColor.rgb *= 1.0 - 0.5 * (1.0 - smoothstep(0.2, 1.2, length(q - uRoot.xz)));
  }`
      )
  }
  const groundGeo = new THREE.PlaneGeometry(400, 400)
  groundGeo.rotateX(-Math.PI / 2)
  const ground = new THREE.Mesh(groundGeo, groundMat)
  ground.position.y = 0
  scene.add(ground)

  // ---- Bark.
  const barkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.16, 0.115, 0.1), roughness: 0.88, metalness: 0 })
  barkMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${SWAY_GLSL}\nvarying vec3 vBW;`)
      .replace(
        "#include <project_vertex>",
        `vec4 wp = modelMatrix * vec4(transformed, 1.0);
  vBW = wp.xyz;
  wp.xyz += sway(wp.xyz);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;`
      )
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vBW;
float bh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float bn(vec3 x) { vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bh(i), bh(i + vec3(1,0,0)), f.x), mix(bh(i + vec3(0,1,0)), bh(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(bh(i + vec3(0,0,1)), bh(i + vec3(1,0,1)), f.x), mix(bh(i + vec3(0,1,1)), bh(i + vec3(1,1,1)), f.x), f.y), f.z); }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  {
    // Cherry bark: dark, with pale horizontal lenticel bands and lichen.
    float bands = smoothstep(0.75, 0.95, bn(vBW * vec3(6.0, 40.0, 6.0)));
    float lic = smoothstep(0.55, 0.8, bn(vBW * 2.5 + 7.0));
    diffuseColor.rgb *= 0.7 + 0.6 * bn(vBW * 9.0);
    diffuseColor.rgb *= 1.0 + bands * 1.2;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.1, 0.07), lic * 0.4);
  }`
      )
  }
  const bark = new THREE.Mesh(tree.bark, barkMat)
  bark.frustumCulled = false
  scene.add(bark)

  // ---- Blossom: textured flowers, each on a short stalk from its spur.
  const r = rng(91)
  const flowerGeo = cupGeometry(2, 9, 0.3)
  flowerGeo.setAttribute("aOpen", new THREE.InstancedBufferAttribute(tree.openness, 1))
  const flowerMat = petalMaterial(shared, true, flowerTexture())
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, tree.count)
  const stalkGeo = new THREE.CylinderGeometry(0.0025, 0.003, 1, 3, 1, true)
  stalkGeo.translate(0, 0.5, 0)
  const stalkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.32, 0.16, 0.1), roughness: 0.7, metalness: 0 })
  stalkMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${SWAY_GLSL}`)
    instanceSway(sh, true)
  }
  const stalks = new THREE.InstancedMesh(stalkGeo, stalkMat, tree.count)
  {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const p = new THREE.Vector3()
    const s = new THREE.Vector3()
    const dir = new THREE.Vector3()
    const col = new THREE.Color()
    const zAxis = new THREE.Vector3(0, 0, 1)
    const yAxis = new THREE.Vector3(0, 1, 0)
    const spin = new THREE.Quaternion()
    for (let i = 0; i < tree.count; i++) {
      const f = tree.flowers
      p.set(f[i * 4], f[i * 4 + 1], f[i * 4 + 2])
      dir.set(tree.facing[i * 3], tree.facing[i * 3 + 1], tree.facing[i * 3 + 2])
      q.setFromUnitVectors(zAxis, dir)
      q.multiply(spin.setFromAxisAngle(zAxis, r() * 6.28))
      const k = 0.064 * f[i * 4 + 3]
      s.set(k, k, k)
      m.compose(p, q, s)
      flowers.setMatrixAt(i, m)
      const pink = r()
      col.setRGB(1, 0.95 + 0.05 * pink, 0.96 + 0.04 * pink)
      flowers.setColorAt(i, col)
      // The stalk, from the spur on the bark to the back of the flower.
      const sx = tree.stalk[i * 3], sy = tree.stalk[i * 3 + 1], sz = tree.stalk[i * 3 + 2]
      dir.set(p.x - sx, p.y - sy, p.z - sz)
      const L = dir.length()
      dir.divideScalar(L || 1)
      q.setFromUnitVectors(yAxis, dir)
      m.compose(p.set(sx, sy, sz), q, s.set(1, L, 1))
      stalks.setMatrixAt(i, m)
    }
    flowers.instanceColor!.needsUpdate = true
  }
  flowers.frustumCulled = false
  stalks.frustumCulled = false
  scene.add(flowers, stalks)

  // ---- Loose petals.
  const NP = 2600
  const petalGeo = loosePetalGeometry()
  petalGeo.setAttribute("aOpen", new THREE.InstancedBufferAttribute(new Float32Array(NP).fill(1), 1))
  const petalMat = petalMaterial(shared, false, petalTexture())
  const petals = new THREE.InstancedMesh(petalGeo, petalMat, NP)
  petals.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  petals.frustumCulled = false
  {
    const col = new THREE.Color()
    for (let i = 0; i < NP; i++) {
      col.setRGB(1, 0.92 + 0.08 * r(), 0.94 + 0.06 * r())
      petals.setColorAt(i, col)
    }
    petals.instanceColor!.needsUpdate = true
  }
  scene.add(petals)
  const pp = new Float32Array(NP * 3)
  const pv = new Float32Array(NP * 3)
  const pax = new Float32Array(NP * 3)
  const pang = new Float32Array(NP)
  const pspin = new Float32Array(NP)
  const alive = new Uint8Array(NP)
  let nextFree = 0

  // ---- Post.
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  hdr.depthTexture = new THREE.DepthTexture(4, 4)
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.8 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tDepth: { value: hdr.depthTexture },
    tBloom: { value: bloomA.texture },
    uTexel: { value: new THREE.Vector2() },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uNear: { value: camera.near },
    uFar: { value: camera.far },
    uFocus: { value: 10 },
    uAperture: { value: 30 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.75, 0.78, 0.85) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  const par = new THREE.Vector2()
  const look = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const hand = new THREE.Vector3()
  const lastHand = new THREE.Vector3()
  const handVel = new THREE.Vector3()
  const gust = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const sc = new THREE.Vector3()
  const pos3 = new THREE.Vector3()
  let handOn = false
  let wasPressed = false
  let pressAt = 0
  let pressMouse: [number, number] = [0, 0]
  let moved = false
  let shedAcc = 0
  let lastInput = -99
  let nextIdleGust = 7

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
    finalMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    const hfov = THREE.MathUtils.degToRad(66)
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vfov), 38, 78)
    camera.updateProjectionMatrix()
  }

  function spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number) {
    // Reuse the oldest slot: a ring buffer.
    const i = nextFree
    nextFree = (nextFree + 1) % NP
    pp[i * 3] = x
    pp[i * 3 + 1] = y
    pp[i * 3 + 2] = z
    pv[i * 3] = vx
    pv[i * 3 + 1] = vy
    pv[i * 3 + 2] = vz
    tmp.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
    pax[i * 3] = tmp.x
    pax[i * 3 + 1] = tmp.y
    pax[i * 3 + 2] = tmp.z
    pang[i] = r() * 6.28
    pspin[i] = 2 + r() * 6
    alive[i] = 1
  }

  /** A petal lets go of a flower, near a point if given. */
  function shed(t: number, near: THREE.Vector3 | null, radius: number, vx: number, vy: number, vz: number) {
    for (let tries = 0; tries < 30; tries++) {
      const i = Math.floor(r() * tree.count)
      const f = tree.flowers
      const x = f[i * 4], y = f[i * 4 + 1], z = f[i * 4 + 2]
      if (near && (x - near.x) ** 2 + (y - near.y) ** 2 + (z - near.z) ** 2 > radius * radius) continue
      sway(x, y, z, t, wind, crown, tmp)
      spawn(x + tmp.x, y + tmp.y, z + tmp.z, vx + (r() - 0.5) * 0.3, vy + (r() - 0.5) * 0.3, vz + (r() - 0.5) * 0.3)
      return
    }
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  // Petals already in the air on the first frame.
  for (let i = 0; i < 260; i++) {
    shed(0, null, 0, 0, 0, 0)
    const k = (nextFree + NP - 1) % NP
    pp[k * 3] += -4 * r()
    pp[k * 3 + 1] -= 4 * r()
  }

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
      const breezeK = inputs.controls.breeze ?? 1
      const blur = inputs.controls.focus ?? 1
      shared.uTime.value = t

      // Camera: under the crown looking up into it, the trunk to the right.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      const kPar = 1 - Math.exp(-dt * 1.5)
      par.x += (inputs.mouse[0] - 0.5 - par.x) * kPar
      par.y += (inputs.mouse[1] - 0.5 - par.y) * kPar
      camera.position.set(-0.4 + tall * 2.2 + par.x * 0.6, 1.45 + tall * 0.6 + par.y * 0.25, 8.4 + tall * 1.6)
      look.set(0.4 + tall * 1.4 + par.x * 0.3, 3.7 + tall * 0.4, 0)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      ;(shared.uSunV.value as THREE.Vector3).copy(sunW).transformDirection(camera.matrixWorldInverse)
      finalMat.uniforms.uFocus.value = camera.position.distanceTo(crown) * 0.98
      finalMat.uniforms.uAperture.value = 34 * (hdr.height / 900) * blur

      // The hand, as a point in the plane of the tree.
      const mx = inputs.mouse[0]
      const my = inputs.mouse[1]
      ray.set(mx * 2 - 1, 1 - my * 2, 0.5).unproject(camera).sub(camera.position).normalize()
      const tPlane = (crown.z - camera.position.z) / ray.z
      lastHand.copy(hand)
      hand.copy(camera.position).addScaledVector(ray, tPlane)
      const pointer = inputs.pointer ?? 0
      const pressed = inputs.pressed ?? false
      if (handOn) {
        tmp.subVectors(hand, lastHand).divideScalar(dt)
        handVel.lerp(tmp, 1 - Math.exp(-dt * 14))
      }
      handOn = pointer > 0.05 || pressed
      if (handOn) lastInput = t

      // A swipe is a gust: horizontal speed of the hand pushes the whole
      // crown, and petals near the hand are torn off and carried along.
      const hs = handVel.length()
      if (handOn && hs > 2.2) {
        const k = Math.min(1, (hs - 2.2) / 8)
        gust.x += (THREE.MathUtils.clamp(handVel.x * 0.16, -2.5, 2.5) - gust.x) * k * dt * 6
        gust.z += (THREE.MathUtils.clamp(handVel.y * 0.05, -0.8, 0.8) - gust.z) * k * dt * 6
        shedAcc += dt * (80 + 700 * k)
        while (shedAcc > 1) {
          shedAcc -= 1
          shed(t, hand, 2.2, handVel.x * 0.35, handVel.y * 0.35, 0)
        }
      }
      // A tap: a puff of air from the fingertip.
      if (pressed && !wasPressed) {
        pressAt = t
        pressMouse = [mx, my]
        moved = false
      }
      if (pressed && Math.hypot(mx - pressMouse[0], my - pressMouse[1]) > 0.02) moved = true
      if (!pressed && wasPressed && !moved && t - pressAt < 0.4) {
        for (let k = 0; k < 70; k++) {
          tmp.set(r() - 0.5, r() - 0.2, r() - 0.5).normalize().multiplyScalar(1.5 + r() * 2)
          shed(t, hand, 1.3, tmp.x, tmp.y, tmp.z)
        }
        for (let i = 0; i < NP; i++) {
          if (!alive[i]) continue
          const dx = pp[i * 3] - hand.x, dy = pp[i * 3 + 1] - hand.y, dz = pp[i * 3 + 2] - hand.z
          const d = Math.hypot(dx, dy, dz) + 1e-4
          if (d < 2) {
            const k = (1 - d / 2) * 4
            pv[i * 3] += (dx / d) * k
            pv[i * 3 + 1] += (dy / d) * k
            pv[i * 3 + 2] += (dz / d) * k
          }
        }
        gust.x += (hand.x < crown.x ? 1 : -1) * 0.6
      }
      wasPressed = pressed

      // Left alone, now and then a gust of its own.
      if (t - lastInput > 5 && t > nextIdleGust) {
        gust.x += -1.4 - r()
        nextIdleGust = t + 8 + r() * 6
      }
      gust.multiplyScalar(Math.exp(-dt * 0.7))

      // The breeze, from the right, gusting softly.
      const breeze = (-0.35 - 0.2 * Math.sin(t * 0.37) - 0.12 * Math.sin(t * 1.13 + 1)) * breezeK
      wind.set(breeze + gust.x, 0, 0.08 * Math.sin(t * 0.21) + gust.z)

      // Petals let go all the time, more in a gust.
      shedAcc += dt * (18 + 320 * Math.max(0, gust.length() - 0.4)) * breezeK
      while (shedAcc > 1) {
        shedAcc -= 1
        shed(t, null, 0, wind.x * 0.5, 0, wind.z * 0.5)
      }

      // Flight: drag toward the moving air, a slow fall, flutter.
      const ax = wind.x * 2.2
      const az = wind.z * 2.2
      for (let i = 0; i < NP; i++) {
        if (!alive[i]) continue
        const o = i * 3
        const x = pp[o], y = pp[o + 1], z = pp[o + 2]
        const tx = ax + 0.5 * Math.sin(y * 1.3 + t * 0.9 + z * 0.4) + 0.3 * Math.sin(z * 2.1 - t * 1.3)
        const ty = -0.55 + 0.35 * Math.sin(x * 1.1 + t * 1.7 + i) + 0.2 * Math.sin(z * 1.7 + t * 0.8)
        const tz = az + 0.35 * Math.cos(x * 0.9 + t * 0.7)
        let kx = 1.4
        // The hand's own wake.
        if (handOn && hs > 1.5) {
          const dx = x - hand.x, dy = y - hand.y, dz = z - hand.z
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 < 3.5) {
            const f = (1 - d2 / 3.5) * dt * 5
            pv[o] += handVel.x * f * 0.4
            pv[o + 1] += handVel.y * f * 0.4
            pv[o + 2] += handVel.z * f * 0.4
            kx = 0.8
          }
        }
        const kk = 1 - Math.exp(-dt * kx)
        pv[o] += (tx - pv[o]) * kk
        pv[o + 1] += (ty - pv[o + 1]) * kk
        pv[o + 2] += (tz - pv[o + 2]) * kk
        pp[o] = x + pv[o] * dt
        pp[o + 1] = y + pv[o + 1] * dt
        pp[o + 2] = z + pv[o + 2] * dt
        const vrel = Math.abs(pv[o] - tx) + Math.abs(pv[o + 1] - ty)
        pang[i] += pspin[i] * dt * (0.6 + vrel)
        if (pp[o + 1] < -1.2 || pp[o] < -22 || pp[o] > 22 || pp[o + 2] > 14 || pp[o + 2] < -20) alive[i] = 0
      }
      for (let i = 0; i < NP; i++) {
        if (alive[i]) {
          const o = i * 3
          tmp.set(pax[o], pax[o + 1], pax[o + 2])
          q.setFromAxisAngle(tmp, pang[i])
          pos3.set(pp[o], pp[o + 1], pp[o + 2])
          sc.set(0.06, 0.06, 0.06)
        } else {
          pos3.set(0, -50, 0)
          sc.set(0, 0, 0)
        }
        m4.compose(pos3, q, sc)
        petals.setMatrixAt(i, m4)
      }
      petals.instanceMatrix.needsUpdate = true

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
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}

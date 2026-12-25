import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { BLIND_GLSL, BLIND_Z, MULLION, SLATS, SLAT_PITCH, SLAT_TOP, SLAT_W, WALL, WIN, slatOpenness } from "./glsl"
import { bakeAll } from "./textures"

/**
 * Siesta. A quiet room in the afternoon: sun comes in through a wooden
 * venetian blind and lies in stripes across an oak desk and the floor, the
 * beams stand in the dusty air, and a branch in a vase throws its leaves into
 * the light. Drag up or down to tilt the slats: the stripes widen, narrow and
 * close, the beams fade, and the whole room dims or fills with bounce light.
 *
 * Built after the lighting habits in the Skills repo's interior and material
 * notes: one raking key through one window and little ambient, so the grain
 * shows; the light everywhere comes from one function of the window and the
 * slats, so stripes, shafts and dust agree; everything is lit in linear HDR and
 * tone-mapped once (ACES) at the end, then dithered.
 */

const HALF_PI = Math.PI / 2

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const SHAFT_FRAG = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvVP;
uniform vec3 uCam;
uniform float uTime;
varying vec2 vUv;
${BLIND_GLSL}
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
void main() {
  float d = texture2D(tDepth, vUv).x;
  vec4 w = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 wp = w.xyz / w.w;
  vec3 rd = wp - uCam;
  float tEnd = length(rd);
  rd /= tEnd;
  // Only the part of the ray inside the room, in front of the first surface.
  vec3 bmin = vec3(-3.0, 0.0, -0.06);
  vec3 bmax = vec3(2.1, 2.7, 3.8);
  vec3 inv = 1.0 / rd;
  vec3 t0 = (bmin - uCam) * inv;
  vec3 t1 = (bmax - uCam) * inv;
  vec3 tmn = min(t0, t1);
  vec3 tmx = max(t0, t1);
  float tn = max(max(max(tmn.x, tmn.y), tmn.z), 0.0);
  float tf = min(min(min(tmx.x, tmx.y), tmx.z), tEnd);
  if (tf <= tn) { gl_FragColor = vec4(0.0); return; }
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31) * 0.0);
  const int N = 28;
  float ds = (tf - tn) / float(N);
  float acc = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = uCam + rd * (tn + (float(i) + ign) * ds);
    float v = blindVis(p);
    if (v > 0.002) {
      float dens = 0.45 + 1.1 * n3(p * vec3(2.2, 1.6, 2.2) + vec3(uTime * 0.03, uTime * 0.05, -uTime * 0.04));
      // Air thins near the floor and the desk so beams do not wash what they land on.
      dens *= smoothstep(0.0, 0.25, p.y) * mix(0.35, 1.0, smoothstep(0.76, 0.95, p.y)) * smoothstep(-0.05, 0.6, p.z);
      // The sunlit air just over the desk is seen edge on, through a long
      // path, and sits right in front of the things on it: keep it thin.
      float overDesk = (1.0 - smoothstep(0.85, 1.05, p.z)) * (1.0 - smoothstep(1.0, 1.45, p.y));
      dens *= 1.0 - 0.8 * overDesk;
      acc += v * dens * ds;
    }
  }
  float c = dot(uSun, -rd);
  float g = 0.45;
  float ph = (1.0 - g * g) / (12.566 * pow(1.0 + g * g - 2.0 * g * c, 1.5));
  gl_FragColor = vec4(vec3(acc * (ph + 0.02)), 1.0);
}
`

/** Written squeezed into 0..1, so the edges of the slats average cleanly against the bright garden; undone after the resolve. */
const PACK = "gl_FragColor.rgb /= 1.0 + max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));"
const UNPACK = "vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.04); }"

const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
${UNPACK}
void main() {
  vec3 c = vec3(0.0);
  c += unpack(texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb);
  c += unpack(texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb);
  c += unpack(texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb);
  c += unpack(texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb);
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * max(l - uThreshold, 0.0) / max(l, 1e-4), 1.0);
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
uniform sampler2D tScene; uniform sampler2D tShaft; uniform sampler2D tBloom;
uniform vec3 uShaftCol; uniform float uExposure; uniform float uTime; uniform vec2 uRes;
uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
${UNPACK}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = unpack(texture2D(tScene, vUv).rgb);
  vec3 s = texture2D(tShaft, vUv).rgb;
  // Beams add light but never fog the room: compress them before adding.
  s *= uShaftCol;
  c += s / (1.0 + 1.6 * max(s.r, max(s.g, s.b)));
  c += texture2D(tBloom, vUv).rgb * 0.16;
  c *= uExposure;
  c = aces(c);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.80, 1.0, pow(clamp(e.x * e.y * 18.0, 0.0, 1.0), 0.35));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  // The first frames rise out of the placeholder tone instead of popping in.
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const DUST_VERT = /* glsl */ `
attribute float aSeed;
uniform float uTime; uniform float uPx;
varying float vBright;
${BLIND_GLSL}
void main() {
  vec3 p = position;
  float s = aSeed * 6.2831;
  // Slow drift on lazy currents, wrapped in the room's air.
  p.x += sin(uTime * 0.05 + s) * 0.25 + uTime * 0.012;
  p.y += sin(uTime * 0.037 + s * 1.7) * 0.18 - uTime * 0.006 * (0.5 + aSeed);
  p.z += cos(uTime * 0.043 + s * 2.3) * 0.2;
  p.x = mod(p.x + 2.2, 4.0) - 2.2;
  p.y = mod(p.y, 2.4) + 0.1;
  vec3 world = p;
  float v = blindVis(world);
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vec3 toEye = normalize(cameraPosition - world);
  float c = dot(uSun, toEye);
  float ph = 0.25 + 2.5 * pow(max(c, 0.0), 6.0);
  vBright = v * ph * (0.4 + 0.6 * fract(aSeed * 13.7));
  float size = (0.0026 + 0.003 * fract(aSeed * 7.3)) * uPx / -mv.z;
  // A mote smaller than a few pixels is drawn soft and fainter, not as one white dot.
  vBright *= min(size * size / 9.0, 1.0);
  gl_PointSize = v > 0.01 ? clamp(size, 3.0, 9.0) : 0.0;
  gl_Position = projectionMatrix * mv;
}
`

const DUST_FRAG = /* glsl */ `
uniform vec3 uSunCol;
varying float vBright;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float a = 1.0 - smoothstep(0.2, 1.0, length(q));
  vec3 c = uSunCol * vBright * a * 0.9;
  gl_FragColor = vec4(c / (1.0 + max(c.r, max(c.g, c.b))), 1.0);
}
`

const SKY_FRAG = /* glsl */ `
uniform float uTime; uniform vec3 uSky; uniform vec3 uLeaf;
varying vec2 vUv;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * n(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  // A bright garden out of focus: hazy sky above, the soft mass of a tree.
  vec2 p = vUv;
  vec3 c = uSky * mix(1.15, 0.8, p.y);
  float sway = sin(uTime * 0.4) * 0.01 + sin(uTime * 0.23 + 1.0) * 0.008;
  float tree = fbm(vec2(p.x * 3.0 + sway, p.y * 3.0) + 2.0);
  float mass = smoothstep(0.44, 0.60, tree + (0.60 - p.y) * 1.1);
  float sunny = fbm(p * 11.0 + sway * 3.0);
  c = mix(c, uLeaf * mix(vec3(0.45, 0.55, 0.5), vec3(1.5, 1.45, 1.1), smoothstep(0.3, 0.7, sunny)), mass);
  // A far hedge and the lawn in front of it.
  c = mix(c, uLeaf * vec3(1.25, 1.2, 0.8), smoothstep(0.30, 0.24, p.y + 0.03 * fbm(vec2(p.x * 6.0, 1.0))));
  gl_FragColor = vec4(c / (1.0 + max(c.r, max(c.g, c.b))), 1.0);
}
`

interface BlindUniforms {
  uSlat: { value: number[] }
  uSun: { value: THREE.Vector3 }
  uSoft: { value: number }
}

/** Teach a standard material that the sun only gets in through the window and between the slats. */
function withBlind<T extends THREE.MeshStandardMaterial>(mat: T, u: BlindUniforms): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSlat = u.uSlat
    shader.uniforms.uSun = u.uSun
    shader.uniforms.uSoft = u.uSoft
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSiestaWorld;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 sw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            sw = instanceMatrix * sw;
          #endif
          vSiestaWorld = (modelMatrix * sw).xyz;
        }`
      )
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSiestaWorld;\n${BLIND_GLSL}`)
      .replace(
        "#include <lights_fragment_begin>",
        THREE.ShaderChunk.lights_fragment_begin.replace(
          "getDirectionalLightInfo( directionalLight, directLight );",
          `getDirectionalLightInfo( directionalLight, directLight );\n\t\tsb_foot = min(fwidth(vSiestaWorld.y - uSun.y * (${BLIND_Z.toFixed(4)} - vSiestaWorld.z) / min(-uSun.z, -0.02)), 0.05);\n\t\tdirectLight.color *= blindVis( vSiestaWorld );`
        )
      )
      .replace("#include <dithering_fragment>", `#include <dithering_fragment>\n${PACK}`)
  }
  mat.customProgramCacheKey = () => "siesta-blind"
  return mat
}

function boxAt(geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  parent.add(m)
  return m
}

/** Slat geometry: a thin board with a slight crown across its width. */
function slatGeometry(len: number) {
  const g = new THREE.BoxGeometry(len, 0.0032, SLAT_W * 2, 1, 1, 8)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i) / SLAT_W
    pos.setY(i, pos.getY(i) + 0.0022 * (1 - z * z))
  }
  g.computeVertexNormals()
  return g
}

/** A smooth lathe from a list of [radius, height] points. */
function lathe(points: [number, number][], segments = 48) {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)))
  return new THREE.LatheGeometry(curve.getPoints(80), segments)
}

/** Deterministic random, so the branch grows the same every time. */
function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * A baked contact shadow: a soft rounded rectangle (or disc) that multiplies
 * what is drawn beneath it. A shadow map from the sun alone leaves the seam
 * where an object meets the surface light, and nothing in the scene computes
 * the skylight and bounce that a desk, a vase or a corner hides; these pools
 * stand in for that occlusion. They draw after the opaque scene and before
 * the dust, and never write depth.
 */
const POOL_FRAG = /* glsl */ `
uniform vec2 uHalf; uniform float uRadius; uniform float uSoft; uniform float uStrength;
varying vec2 vUv;
void main() {
  vec2 p = (vUv - 0.5) * (uHalf + uSoft) * 2.0;
  vec2 q = abs(p) - uHalf + uRadius;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRadius;
  float occ = uStrength * (1.0 - smoothstep(-uSoft * 0.35, uSoft, d));
  gl_FragColor = vec4(vec3(1.0 - occ), 1.0);
}
`

function pool(halfW: number, halfD: number, radius: number, soft: number, strength: number) {
  const mat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: POOL_FRAG,
    uniforms: {
      uHalf: { value: new THREE.Vector2(halfW, halfD) },
      uRadius: { value: radius },
      uSoft: { value: soft },
      uStrength: { value: strength },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const m = new THREE.Mesh(new THREE.PlaneGeometry((halfW + soft) * 2, (halfD + soft) * 2), mat)
  m.renderOrder = -1
  return m
}

/** Lay a pool flat on a horizontal surface at height y. */
function floorPool(parent: THREE.Object3D, x: number, y: number, z: number, halfW: number, halfD: number, radius: number, soft: number, strength: number, rotY = 0) {
  const m = pool(halfW, halfD, radius, soft, strength)
  m.rotation.set(-HALF_PI, rotY, 0, "YXZ")
  m.position.set(x, y + 0.0005, z)
  parent.add(m)
  return m
}

/** Per-vertex colour for a lathe by height: a list of [y, r, g, b] stops. */
function colourByHeight(g: THREE.BufferGeometry, stops: [number, number, number, number][]) {
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    let k = stops.length - 1
    for (let j = 1; j < stops.length; j++) {
      if (y < stops[j][0]) {
        k = j
        break
      }
    }
    const a = stops[Math.max(0, k - 1)]
    const b = stops[k]
    const t = b[0] === a[0] ? 0 : THREE.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1)
    const u = t * t * (3 - 2 * t)
    col[i * 3] = a[1] + (b[1] - a[1]) * u
    col[i * 3 + 1] = a[2] + (b[2] - a[2]) * u
    col[i * 3 + 2] = a[3] + (b[3] - a[3]) * u
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3))
  return g
}

export default async function createSiesta(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas, { depth: false, stencil: false, preserveDrawingBuffer: false })
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const tex = await bakeAll(renderer)
  const baked: THREE.Texture[] = []
  const blind: BlindUniforms = {
    uSlat: { value: new Array<number>(SLATS).fill(-0.62) },
    uSun: { value: new THREE.Vector3(0.3, -0.5, 0.8).normalize() },
    uSoft: { value: 1 },
  }

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0, 0, 0)
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 30)

  // ---- Environment: a dark room holding one bright window card, a warm
  // floor patch and a dim ceiling, prefiltered once. Gloss reads as gloss
  // from contrast, and this keeps reflections from inventing light that the
  // room does not have.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0.012, 0.013, 0.014)
  const card = (w: number, h: number, c: [number, number, number], pos: [number, number, number], rot: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.rotation.set(...rot)
    envScene.add(m)
  }
  card(WIN.x1 - WIN.x0, WIN.y1 - WIN.y0, [5.0, 4.5, 3.8], [(WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, -0.05], [0, 0, 0])
  card(2.0, 1.4, [0.5, 0.3, 0.16], [0.6, 0.01, 1.4], [-HALF_PI, 0, 0])
  card(5, 4, [0.07, 0.075, 0.08], [0, 2.8, 1.5], [HALF_PI, 0, 0])
  card(4, 2.8, [0.05, 0.055, 0.05], [2.1, 1.4, 1.5], [0, -HALF_PI, 0])
  await breathe()
  const env = pmrem.fromScene(envScene, 0.015)
  await breathe()
  pmrem.dispose()

  // ---- Materials.
  const std = (p: THREE.MeshStandardMaterialParameters, envI = 0.35) =>
    withBlind(new THREE.MeshStandardMaterial({ envMap: env.texture, envMapIntensity: envI, ...p }), blind)
  const phys = (p: THREE.MeshPhysicalMaterialParameters, envI = 0.5) =>
    withBlind(new THREE.MeshPhysicalMaterial({ envMap: env.texture, envMapIntensity: envI, ...p }), blind)

  // Render-target textures cannot be cloned with their own repeat (a clone
  // loses the GPU image), so tiling is done in the geometry's UVs instead.
  const scaleUv = (g: THREE.BufferGeometry, x: number, y: number) => {
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * x, uv.getY(i) * y)
    return g
  }

  const floorMat = std(
    {
      map: tex.floor.map,
      roughnessMap: tex.floor.data,
      bumpMap: tex.floor.data,
      bumpScale: 0.5,
      roughness: 1,
    },
    0.3
  )
  const plasterMat = std(
    {
      map: tex.plaster.map,
      roughnessMap: tex.plaster.data,
      bumpMap: tex.plaster.data,
      bumpScale: 0.45,
      roughness: 1,
    },
    0.18
  )
  const skirtMat = std({ color: new THREE.Color(0.50, 0.455, 0.37), roughness: 0.42 }, 0.25)
  const deskTopMat = phys(
    {
      map: tex.desk.map,
      roughnessMap: tex.desk.data,
      bumpMap: tex.desk.data,
      bumpScale: 0.9,
      roughness: 1,
      clearcoat: 0.2,
      clearcoatRoughness: 0.4,
    },
    0.32
  )
  const deskMat = std({ map: tex.desk.map, roughnessMap: tex.desk.data, roughness: 1 }, 0.3)
  const frameMat = std({ color: new THREE.Color(0.62, 0.6, 0.55), roughness: 0.5 }, 0.3)
  const slatMat = std({ color: new THREE.Color(0.56, 0.42, 0.27), roughness: 0.55 }, 0.25)
  // Thin wood with the sky behind it: the shaded side glows a little instead of going black.
  slatMat.emissive = new THREE.Color(0.17, 0.115, 0.065)
  const cordMat = std({ color: new THREE.Color(0.55, 0.5, 0.42), roughness: 0.9 }, 0.1)
  const glaze = phys({ color: new THREE.Color(1, 1, 1), vertexColors: true, roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.06 }, 0.35)
  const mugMat = phys({ color: new THREE.Color(1, 1, 1), vertexColors: true, roughness: 0.5, clearcoat: 0.8, clearcoatRoughness: 0.12 }, 0.7)
  const handleMat = phys({ color: new THREE.Color(0.58, 0.32, 0.2), roughness: 0.5, clearcoat: 0.8, clearcoatRoughness: 0.12 }, 0.7)
  const paperMat = std({ color: new THREE.Color(0.78, 0.75, 0.68), map: tex.cloth.map, roughness: 0.92 }, 0.2)
  const pencilPaint = phys({ color: new THREE.Color(0.06, 0.16, 0.09), roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.2 }, 0.5)
  const pencilWood = std({ color: new THREE.Color(0.62, 0.45, 0.3), roughness: 0.8 }, 0.2)
  const graphite = std({ color: new THREE.Color(0.05, 0.05, 0.055), roughness: 0.4, metalness: 0.4 }, 0.4)
  const brass = phys(
    {
      color: new THREE.Color().setRGB(0.89, 0.72, 0.36, THREE.LinearSRGBColorSpace),
      metalness: 1,
      roughness: 1,
      roughnessMap: tex.brass.data,
      map: tex.brass.map,
    },
    1.0
  )
  const waxMat = std({ color: new THREE.Color(0.8, 0.76, 0.68), roughness: 0.6 }, 0.3)
  const bark = std({ color: new THREE.Color(0.11, 0.075, 0.05), roughness: 0.85 }, 0.15)
  const leafMat = std({ color: new THREE.Color(0.17, 0.21, 0.12), roughness: 0.6, side: THREE.DoubleSide }, 0.25)
  const clothMats = [
    [0.04, 0.1, 0.065],
    [0.36, 0.1, 0.05],
    [0.42, 0.27, 0.05],
  ].map(([r, g, b]) =>
    phys({ color: new THREE.Color(r, g, b), map: tex.cloth.map, roughnessMap: tex.cloth.data, bumpMap: tex.cloth.data, bumpScale: 0.6, roughness: 1, sheen: 0.6, sheenColor: new THREE.Color(r * 1.6 + 0.08, g * 1.6 + 0.08, b * 1.6 + 0.08), sheenRoughness: 0.5 }, 0.3)
  )
  const pagesMat = std({ map: tex.pages.map, bumpMap: tex.pages.data, bumpScale: 0.5, roughness: 0.9 }, 0.2)

  const castable: THREE.Object3D[] = []
  const room = new THREE.Group()
  scene.add(room)

  // ---- The room: floor, back wall with its opening, right wall, ceiling.
  const floor = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(9, 9), 4.5, 4.5), floorMat)
  floor.rotation.x = -HALF_PI
  floor.position.set(-0.5, 0, 2.5)
  floor.receiveShadow = true
  room.add(floor)

  const RX = 2.1
  {
    // The back wall is one piece with the opening cut through it, so there is no
    // joint anywhere for a hairline to show in. Plaster runs by metres.
    const shape = new THREE.Shape([[-4, 0], [RX + WALL, 0], [RX + WALL, 2.8], [-4, 2.8]].map(([x, y]) => new THREE.Vector2(x, y)))
    shape.holes.push(new THREE.Path([[WIN.x0, WIN.y0], [WIN.x0, WIN.y1], [WIN.x1, WIN.y1], [WIN.x1, WIN.y0]].map(([x, y]) => new THREE.Vector2(x, y))))
    const g = new THREE.ExtrudeGeometry(shape, { depth: WALL, bevelEnabled: false })
    g.translate(0, 0, -WALL)
    const uv = g.attributes.uv
    const pos = g.attributes.position
    const nrm = g.attributes.normal
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.abs(nrm.getX(i)) > 0.5 ? pos.getZ(i) : pos.getX(i)) / 2.2, (Math.abs(nrm.getY(i)) > 0.5 ? pos.getZ(i) : pos.getY(i)) / 2.2)
    // The reveal round the window sits in the light of the sky, also where the sun misses it.
    const reveal = std({ map: tex.plaster.map, bumpMap: tex.plaster.data, bumpScale: 0.45, roughness: 0.95, emissive: new THREE.Color(0.17, 0.155, 0.135), emissiveMap: tex.plaster.map }, 0.18)
    const m = new THREE.Mesh(g, [plasterMat, reveal])
    m.receiveShadow = true
    room.add(m)
  }
  await breathe()
  const rightWall = new THREE.Mesh(scaleUv(new THREE.PlaneGeometry(6, 2.8), 6 / 2.2, 2.8 / 2.2), plasterMat)
  rightWall.rotation.y = -HALF_PI
  rightWall.position.set(RX, 1.4, 3)
  rightWall.receiveShadow = true
  room.add(rightWall)
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), std({ color: new THREE.Color(0.55, 0.52, 0.45), roughness: 0.95 }, 0.15))
  ceiling.rotation.x = HALF_PI
  ceiling.position.set(-0.5, 2.8, 2.5)
  room.add(ceiling)

  await breathe()
  // Skirting along both walls.
  const skirtBack = new RoundedBoxGeometry(6.1, 0.1, 0.018, 2, 0.004)
  await breathe()
  boxAt(skirtBack, skirtMat, -0.95, 0.05, 0.009, room).receiveShadow = true
  const skirtRight = new RoundedBoxGeometry(0.018, 0.1, 6, 2, 0.004)
  boxAt(skirtRight, skirtMat, RX - 0.009, 0.05, 3, room).receiveShadow = true

  // ---- The window: painted frame and glazing bar in the reveal, a sill.
  const fz = MULLION.z
  const fw = 0.045
  const bar = (w: number, h: number, x: number, y: number) => boxAt(new RoundedBoxGeometry(w, h, 0.06, 2, 0.006), frameMat, x, y, fz, room)
  bar(WIN.x1 - WIN.x0, fw, (WIN.x0 + WIN.x1) / 2, WIN.y0 + fw / 2)
  bar(WIN.x1 - WIN.x0, fw, (WIN.x0 + WIN.x1) / 2, WIN.y1 - fw / 2)
  bar(fw, WIN.y1 - WIN.y0, WIN.x0 + fw / 2, (WIN.y0 + WIN.y1) / 2)
  await breathe()
  bar(fw, WIN.y1 - WIN.y0, WIN.x1 - fw / 2, (WIN.y0 + WIN.y1) / 2)
  bar(MULLION.half * 2, WIN.y1 - WIN.y0, MULLION.x, (WIN.y0 + WIN.y1) / 2)
  await breathe()
  const sill = boxAt(new RoundedBoxGeometry(WIN.x1 - WIN.x0 + 0.12, 0.028, 0.26, 3, 0.008), deskTopMat, (WIN.x0 + WIN.x1) / 2, WIN.y0 - 0.014, -0.08, room)
  sill.receiveShadow = true

  // The garden outside, bright and out of focus.
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: SKY_FRAG,
    uniforms: { uTime: { value: 0 }, uSky: { value: new THREE.Vector3(2, 1.9, 1.8) }, uLeaf: { value: new THREE.Vector3(0.58, 0.76, 0.33) } },
  })
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(9, 6), skyMat)
  sky.position.set(-0.2, 1.6, -3.2)
  scene.add(sky)

  // ---- The blind: head rail, 17 crowned slats, ladder tapes, and the wand.
  const slatLen = WIN.x1 - WIN.x0 - 0.024
  await breathe()
  const slats = new THREE.InstancedMesh(slatGeometry(slatLen), slatMat, SLATS)
  scene.add(slats)
  const head = boxAt(new RoundedBoxGeometry(WIN.x1 - WIN.x0 - 0.01, 0.045, 0.06, 2, 0.006), slatMat, (WIN.x0 + WIN.x1) / 2, WIN.y1 - 0.03, BLIND_Z, scene)
  head.receiveShadow = false
  const tapeGeo = new THREE.BoxGeometry(0.012, SLAT_TOP - (SLAT_TOP - (SLATS - 1) * SLAT_PITCH) + 0.03, 0.0012)
  const tapes: THREE.Mesh[] = []
  for (const x of [WIN.x0 + 0.22, WIN.x1 - 0.22]) {
    for (const side of [-1, 1]) {
      const m = boxAt(tapeGeo, cordMat, x, SLAT_TOP - ((SLATS - 1) * SLAT_PITCH) / 2, BLIND_Z + side * SLAT_W, scene)
      m.userData.side = side
      tapes.push(m)
    }
  }
  const wand = new THREE.Group()
  wand.position.set(WIN.x1 - 0.05, WIN.y1 - 0.055, BLIND_Z + 0.034)
  const wandRod = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.72, 10), slatMat)
  wandRod.position.y = -0.38
  wand.add(wandRod)
  await breathe()
  const wandTip = new THREE.Mesh(new THREE.SphereGeometry(0.009, 12, 8), slatMat)
  wandTip.position.y = -0.745
  wand.add(wandTip)
  scene.add(wand)

  // ---- The desk: an oak top on four tapered legs and an apron.
  const DESK = { x0: -1.2, x1: 0.72, z0: 0.07, z1: 0.8, top: 0.76 }
  const desk = new THREE.Group()
  room.add(desk)
  await breathe()
  const topGeo = new RoundedBoxGeometry(DESK.x1 - DESK.x0, 0.034, DESK.z1 - DESK.z0, 3, 0.006)
  // Boards run the length of the desk: turn the grain on the faces that show it.
  const along = (g: THREE.BufferGeometry, u0: number, u1: number) => {
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + (u1 - u0) * uv.getY(i), uv.getX(i))
    return g
  }
  along(topGeo, 0, 1)
  const top = boxAt(topGeo, deskTopMat, (DESK.x0 + DESK.x1) / 2, DESK.top - 0.017, (DESK.z0 + DESK.z1) / 2, desk)
  top.receiveShadow = true
  top.castShadow = true
  const legGeo = new THREE.CylinderGeometry(0.02, 0.014, DESK.top - 0.11, 4, 1)
  legGeo.rotateY(Math.PI / 4)
  for (const [x, z] of [
    [DESK.x0 + 0.06, DESK.z0 + 0.05],
    [DESK.x1 - 0.06, DESK.z0 + 0.05],
    [DESK.x0 + 0.06, DESK.z1 - 0.05],
    [DESK.x1 - 0.06, DESK.z1 - 0.05],
  ]) {
    const leg = boxAt(legGeo, deskMat, x, (DESK.top - 0.11) / 2, z, desk)
    leg.castShadow = true
    leg.receiveShadow = true
  }
  const apron = boxAt(along(new RoundedBoxGeometry(DESK.x1 - DESK.x0 - 0.1, 0.075, DESK.z1 - DESK.z0 - 0.08, 2, 0.004), 0.36, 0.46), deskMat, (DESK.x0 + DESK.x1) / 2, DESK.top - 0.072, (DESK.z0 + DESK.z1) / 2, desk)
  apron.castShadow = true
  apron.receiveShadow = true
  castable.push(desk)

  // ---- On the desk.
  const things = new THREE.Group()
  room.add(things)

  await breathe()
  // A glazed indigo vase with an olive branch.
  const vase = new THREE.Mesh(
    colourByHeight(lathe([
      [0.001, 0],
      [0.05, 0.004],
      [0.072, 0.05],
      [0.078, 0.11],
      [0.06, 0.18],
      [0.028, 0.235],
      [0.024, 0.262],
      [0.032, 0.272],
      [0.026, 0.275],
    ], 64),
    // Raw clay at the foot where the glaze stops, a deep indigo that pools
    // dark low down and breaks paler over the shoulder and the lip.
    [
      [0, 0.4, 0.26, 0.16],
      [0.011, 0.4, 0.26, 0.16],
      [0.016, 0.012, 0.026, 0.075],
      [0.12, 0.02, 0.045, 0.12],
      [0.2, 0.05, 0.09, 0.18],
      [0.24, 0.028, 0.06, 0.14],
      [0.27, 0.1, 0.13, 0.2],
    ]),
    glaze
  )
  const VASE = new THREE.Vector3(-0.5, DESK.top, 0.36)
  vase.position.copy(VASE)
  vase.castShadow = true
  vase.receiveShadow = true
  things.add(vase)

  await breathe()
  const rand = rng(7)
  const leafGeo = new THREE.SphereGeometry(1, 10, 6)
  leafGeo.scale(0.0075, 0.0012, 0.032)
  leafGeo.translate(0, 0, 0.03)
  const leafMatrices: THREE.Matrix4[] = []
  const stems: THREE.Mesh[] = []
  const branch = (from: THREE.Vector3, dir: THREE.Vector3, len: number, depth: number) => {
    const pts = [from.clone()]
    const d = dir.clone().normalize()
    let p = from.clone()
    const n = 6
    for (let i = 1; i <= n; i++) {
      d.add(new THREE.Vector3((rand() - 0.5) * 0.35, (rand() - 0.35) * 0.18, (rand() - 0.5) * 0.25)).normalize()
      p = p.clone().addScaledVector(d, len / n)
      pts.push(p)
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    const r = depth === 0 ? 0.0045 : 0.0024
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, r, 5, false), bark)
    tube.castShadow = true
    stems.push(tube)
    things.add(tube)
    // Leaves in opposite pairs along the outer part of the stem.
    const pairs = depth === 0 ? 9 : 7
    for (let i = 0; i < pairs; i++) {
      const t = 0.32 + (i / pairs) * 0.66
      const at = curve.getPointAt(t)
      const tan = curve.getTangentAt(t)
      for (const side of [-1, 1]) {
        const out = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 0, 1)).normalize().multiplyScalar(side)
        const leafDir = out.clone().multiplyScalar(0.8).addScaledVector(tan, 0.75).add(new THREE.Vector3(0, -0.25, (rand() - 0.5) * 0.9)).normalize()
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), leafDir)
        const roll = new THREE.Quaternion().setFromAxisAngle(leafDir, (rand() - 0.5) * 1.6)
        const s = 0.75 + rand() * 0.5
        leafMatrices.push(new THREE.Matrix4().compose(at, roll.multiply(q), new THREE.Vector3(s, s, s)))
      }
    }
    if (depth === 0) {
      for (let k = 0; k < 2; k++) {
        const t = 0.35 + k * 0.25
        branch(curve.getPointAt(t), curve.getTangentAt(t).add(new THREE.Vector3((k ? 1 : -1) * 0.7, 0.1, 0.2)), len * 0.45, 1)
      }
    }
  }
  const neck = VASE.clone().add(new THREE.Vector3(0, 0.26, 0))
  await breathe()
  branch(neck, new THREE.Vector3(0.25, 1, 0.05), 0.62, 0)
  await breathe()
  branch(neck, new THREE.Vector3(-0.45, 1, 0.15), 0.5, 0)
  await breathe()
  branch(neck, new THREE.Vector3(0.75, 0.7, 0.2), 0.42, 0)
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, leafMatrices.length)
  leafMatrices.forEach((m, i) => leaves.setMatrixAt(i, m))
  leaves.castShadow = true
  things.add(leaves)

  // A stack of cloth-bound books.
  const books = new THREE.Group()
  books.position.set(0.22, DESK.top, 0.5)
  books.rotation.y = 0.22
  things.add(books)
  const bookDims: [number, number, number][] = [
    [0.27, 0.042, 0.2],
    [0.24, 0.03, 0.175],
    [0.215, 0.036, 0.155],
  ]
  let by = 0
  await breathe()
  bookDims.forEach(([w, h, d], i) => {
    const g = new THREE.Group()
    g.position.y = by + h / 2
    g.rotation.y = (i - 1) * 0.12
    const cover = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.004), clothMats[i])
    cover.castShadow = true
    cover.receiveShadow = true
    g.add(cover)
    const pages = new THREE.Mesh(new THREE.BoxGeometry(w - 0.012, h - 0.007, d - 0.004), pagesMat)
    pages.position.set(0.0075, 0, 0)
    pages.receiveShadow = true
    g.add(pages)
    books.add(g)
    by += h
  })

  // A terracotta-glazed mug.
  const mug = new THREE.Group()
  mug.position.set(-0.05, DESK.top, 0.62)
  await breathe()
  const mugBody = new THREE.Mesh(
    colourByHeight(lathe([
      [0.001, 0],
      [0.036, 0.002],
      [0.04, 0.02],
      [0.041, 0.09],
      [0.037, 0.092],
      [0.034, 0.012],
      [0.001, 0.014],
    ]),
    [
      [0, 0.46, 0.31, 0.21],
      [0.018, 0.46, 0.31, 0.21],
      [0.024, 0.5, 0.24, 0.13],
      [0.085, 0.62, 0.34, 0.2],
      [0.092, 0.72, 0.5, 0.34],
    ]),
    mugMat
  )
  mugBody.castShadow = true
  mugBody.receiveShadow = true
  mug.add(mugBody)
  await breathe()
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.022, 0.006, 8, 20, Math.PI), handleMat)
  handle.rotation.z = -HALF_PI
  handle.position.set(0.04, 0.05, 0)
  handle.castShadow = true
  mug.add(handle)
  mug.rotation.y = -0.6
  await breathe()
  things.add(mug)

  // A turned brass candlestick, worn where hands hold it.
  const stick = new THREE.Mesh(
    lathe([
      [0.001, 0],
      [0.048, 0.002],
      [0.05, 0.008],
      [0.03, 0.016],
      [0.012, 0.03],
      [0.009, 0.12],
      [0.016, 0.135],
      [0.009, 0.15],
      [0.02, 0.165],
      [0.022, 0.172],
      [0.012, 0.172],
    ]),
    brass
  )
  stick.position.set(-0.92, DESK.top, 0.5)
  stick.castShadow = true
  stick.receiveShadow = true
  things.add(stick)
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.0105, 0.011, 0.16, 20), waxMat)
  candle.position.set(-0.92, DESK.top + 0.25, 0.5)
  candle.castShadow = true
  things.add(candle)
  // A sheet of paper and a pencil, where someone was writing.
  const PAPER = new THREE.Vector3(-0.22, DESK.top, 0.58)
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.0006, 0.297), paperMat)
  paper.position.set(PAPER.x, DESK.top + 0.0004, PAPER.z)
  paper.rotation.y = 0.18
  paper.receiveShadow = true
  things.add(paper)
  const pencil = new THREE.Group()
  pencil.position.set(PAPER.x + 0.05, DESK.top + 0.0042, PAPER.z + 0.03)
  pencil.rotation.y = -0.5
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.0037, 0.0037, 0.15, 6), pencilPaint)
  body.rotation.z = HALF_PI
  pencil.add(body)
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.0037, 0.018, 12), pencilWood)
  cone.rotation.z = -HALF_PI
  cone.position.x = 0.084
  pencil.add(cone)
  const lead = new THREE.Mesh(new THREE.ConeGeometry(0.0012, 0.0055, 8), graphite)
  lead.rotation.z = -HALF_PI
  lead.position.x = 0.0955
  pencil.add(lead)
  things.add(pencil)
  castable.push(things)

  // ---- A rush-seated chair pushed back from the desk, half in the sun.
  const chairMat = std({ color: new THREE.Color(0.23, 0.115, 0.055), roughness: 0.42 }, 0.45)
  const CHAIR = { x: 0.78, z: 1.42, turn: 0.62 }
  await breathe()
  {
    const chair = new THREE.Group()
    chair.position.set(CHAIR.x, 0, CHAIR.z)
    chair.rotation.y = CHAIR.turn
    things.add(chair)
    const rail = (a: [number, number, number], b: [number, number, number], r0: number, r1 = r0) => {
      const va = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(va)
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, d.length(), 14), chairMat)
      m.position.copy(va).addScaledVector(d, 0.5)
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
      m.receiveShadow = true
      chair.add(m)
    }
    // Seat 46 cm up; the back posts lean away above it. The sitter faces -z.
    for (const s of [-1, 1]) {
      rail([s * 0.205, 0, -0.19], [s * 0.205, 0.475, -0.19], 0.013, 0.017)
      rail([s * 0.17, 0, 0.215], [s * 0.17, 0.46, 0.19], 0.013, 0.017)
      rail([s * 0.17, 0.46, 0.19], [s * 0.175, 0.98, 0.275], 0.017, 0.011)
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.017, 16, 12), chairMat)
      knob.position.set(s * 0.1755, 0.99, 0.277)
      chair.add(knob)
      for (const y of [0.14, 0.26]) rail([s * 0.205, y, -0.19], [s * 0.17, y, 0.205], 0.009)
    }
    for (const y of [0.18, 0.30]) rail([-0.205, y, -0.19], [0.205, y, -0.19], 0.009)
    rail([-0.17, 0.22, 0.205], [0.17, 0.22, 0.205], 0.009)
    // Three bowed ladder slats.
    for (const y of [0.60, 0.745, 0.885]) {
      const g = new RoundedBoxGeometry(0.335, 0.062, 0.011, 2, 0.004)
      const wide = new THREE.BoxGeometry(0.335, 0.062, 0.011, 16, 1, 1)
      g.dispose()
      const p = wide.attributes.position
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / 0.1675
        p.setZ(i, p.getZ(i) + 0.03 * (1 - x * x))
        if (p.getY(i) > 0) p.setY(i, p.getY(i) + 0.012 * (1 - x * x))
      }
      wide.computeVertexNormals()
      const m = new THREE.Mesh(wide, chairMat)
      m.position.set(0, y, 0.19 + (y - 0.46) * 0.163)
      m.receiveShadow = true
      chair.add(m)
    }
    // Rush: cords wound over the rails from the four corners, meeting in a cross.
    const seat = new RoundedBoxGeometry(0.42, 0.036, 0.40, 4, 0.017)
    const p = seat.attributes.position
    const suv = seat.attributes.uv
    for (let i = 0; i < p.count; i++) {
      suv.setXY(i, 0.5 + p.getX(i) / 0.42, 0.5 + p.getZ(i) / 0.40)
      p.setX(i, p.getX(i) * (1 - 0.16 * (0.5 + p.getZ(i) / 0.40)))
      const e = Math.max(Math.abs(p.getX(i)) / 0.21, Math.abs(p.getZ(i)) / 0.2)
      if (p.getY(i) > 0) p.setY(i, p.getY(i) - 0.012 * (1 - e * e))
    }
    seat.computeVertexNormals()
    const c = document.createElement("canvas"), b = document.createElement("canvas")
    c.width = c.height = b.width = b.height = 512
    const g = c.getContext("2d")!, gb = b.getContext("2d")!
    g.fillStyle = "#8a6a3c"
    g.fillRect(0, 0, 512, 512)
    gb.fillStyle = "#000"
    gb.fillRect(0, 0, 512, 512)
    const rr = rng(23)
    for (let side = 0; side < 4; side++) {
      for (const [ctx, lit] of [[g, false], [gb, true]] as const) {
        ctx.save()
        ctx.translate(256, 256)
        ctx.rotate((side * Math.PI) / 2)
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(-257, -257)
        ctx.lineTo(257, -257)
        ctx.closePath()
        ctx.clip()
        // Each quarter's cords run in from its own rail, side by side.
        for (let k = -32; k <= 32; k++) {
          const x = k * 8
          const grad = ctx.createLinearGradient(x, 0, x + 8, 0)
          if (lit) {
            grad.addColorStop(0, "#111")
            grad.addColorStop(0.5, "#fff")
            grad.addColorStop(1, "#111")
          } else {
            const v = 0.72 + rr() * 0.4
            const tone = (r: number, q: number, w: number) => `rgb(${r * v},${q * v},${w * v})`
            grad.addColorStop(0, tone(70, 50, 24))
            grad.addColorStop(0.45, tone(214, 176, 112))
            grad.addColorStop(1, tone(78, 56, 28))
          }
          ctx.fillStyle = grad
          ctx.fillRect(x, -257, 8.2, 257)
        }
        ctx.restore()
      }
    }
    const rush = new THREE.CanvasTexture(c), rushB = new THREE.CanvasTexture(b)
    rush.colorSpace = THREE.SRGBColorSpace
    rush.anisotropy = rushB.anisotropy = 8
    baked.push(rush, rushB)
    const m = new THREE.Mesh(seat, std({ map: rush, bumpMap: rushB, bumpScale: 1.6, roughness: 0.8 }, 0.2))
    m.position.y = 0.462
    m.receiveShadow = true
    chair.add(m)
  }

  // ---- A flat-woven rug on the boards, where the sun lands.
  const RUG = { x: 0.16, z: 1.98, w: 2.0, d: 1.2, turn: -0.05 }
  await breathe()
  {
    const c = document.createElement("canvas"), b = document.createElement("canvas")
    c.width = b.width = 2048
    c.height = b.height = 1024
    const g = c.getContext("2d")!, gb = b.getContext("2d")!
    const rr = rng(41)
    const inks = { ground: [214, 199, 170], red: [186, 122, 92], blue: [112, 122, 132], ochre: [205, 168, 112], dark: [58, 42, 36] } as const
    // Bands across the short way, mirrored about the middle; stepped diamonds in the wide ones.
    const bands: [number, keyof typeof inks, keyof typeof inks | null][] = [
      [30, "ground", null], [26, "blue", null], [12, "ground", null], [12, "red", null], [40, "ground", null], [120, "red", "ground"], [40, "ground", null], [12, "ochre", null], [10, "ground", null], [12, "blue", null],
      [330, "ground", null], [14, "red", null], [12, "ground", null], [14, "red", null], [260, "ground", null], [10, "ochre", null],
    ]
    const strip: (x: number) => [keyof typeof inks, keyof typeof inks | null, number, number] = (x) => {
      const m = x < 1024 ? x : 2047 - x
      let at = 0
      for (const [w, a, m2] of bands) {
        if (m < at + w) return [a, m2, (m - at) / w, w]
        at += w
      }
      return ["ground", null, (m - at) / Math.max(1, 1024 - at), 200]
    }
    // Drawn knot by knot, four pixels each: the steps of the pattern are the weave's own.
    const px = 4
    for (let x = 0; x < 2048; x += px) {
      await breathe()
      const [a, m2, u, bw] = strip(x)
      const abrash = 0.93 + 0.10 * rr()
      for (let y = 0; y < 1024; y += px) {
        let ink: keyof typeof inks = a
        if (m2) {
          const cell = bw > 100 ? 170.67 : 64
          const v = Math.abs(((y / cell) % 1) - 0.5) * 2
          const r = Math.abs(u - 0.5) * 2 + v * 0.98
          if (r < 0.92 && !(r > 0.52 && r < 0.68)) ink = m2
          if (r < 0.24) ink = a === "ground" ? "blue" : "ochre"
        }
        const [r0, g0, b0] = inks[ink]
        const k = abrash * (0.88 + 0.2 * rr())
        g.fillStyle = `rgb(${r0 * k | 0},${g0 * k | 0},${b0 * k | 0})`
        g.fillRect(x, y, px, px)
        const h = 90 + 120 * rr()
        gb.fillStyle = `rgb(${h | 0},${h | 0},${h | 0})`
        gb.fillRect(x, y, px, px - 1)
      }
    }
    const map = new THREE.CanvasTexture(c), bump = new THREE.CanvasTexture(b)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = bump.anisotropy = 8
    baked.push(map, bump)
    const rugMat = std({ map, bumpMap: bump, bumpScale: 0.8, roughness: 0.95 }, 0.12)
    const geo = new THREE.PlaneGeometry(RUG.w, RUG.d, 60, 36)
    geo.rotateX(-HALF_PI)
    const p = geo.attributes.position
    for (let i = 0; i < p.count; i++) {
      // It never lies quite flat: a ruck by the chair, a corner that lifts.
      const x = p.getX(i), z = p.getZ(i)
      const ruck = Math.exp(-(((x - 0.52 + z * 0.4) / 0.045) ** 2)) * 0.012 * Math.exp(-(((z + 0.35) / 0.35) ** 2))
      p.setY(i, 0.006 + ruck + 0.0015 * Math.sin(x * 5 + z * 3) + 0.0015 * Math.sin(z * 9))
      p.setZ(i, z + 0.006 * Math.sin(x * 4.3))
    }
    geo.computeVertexNormals()
    const rug = new THREE.Group()
    rug.position.set(RUG.x, 0, RUG.z)
    rug.rotation.y = RUG.turn
    const top = new THREE.Mesh(geo, rugMat)
    top.receiveShadow = true
    rug.add(top)
    // A fringe of knotted warps at the short ends.
    const N = 150
    const tassel = new THREE.CylinderGeometry(0.0022, 0.0034, 0.075, 5)
    tassel.rotateZ(HALF_PI)
    const fringe = new THREE.InstancedMesh(tassel, std({ color: new THREE.Color(0.55, 0.46, 0.33), roughness: 0.9 }, 0.15), N * 2)
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
    for (let i = 0; i < N * 2; i++) {
      const s = i < N ? -1 : 1
      q.setFromAxisAngle(up, (rr() - 0.5) * 0.5)
      m4.compose(v.set(s * (RUG.w / 2 + 0.034), 0.004, (((i % N) + 0.5) / N - 0.5) * RUG.d), q, one)
      fringe.setMatrixAt(i, m4)
    }
    fringe.receiveShadow = true
    rug.add(fringe)
    room.add(rug)
  }

  await breathe()
  // ---- On the right wall, a small painting in a dark frame.
  {
    const c = document.createElement("canvas")
    c.width = 640
    c.height = 800
    const g = c.getContext("2d")!
    const rr = rng(5)
    g.fillStyle = "#e7dcc4"
    g.fillRect(0, 0, 640, 800)
    const wash = (path: () => void, col: string, n: number, spread: number) => {
      // Many thin coats, each a little out of register, build a painted edge.
      for (let i = 0; i < n; i++) {
        g.save()
        g.globalAlpha = 0.16
        g.translate((rr() - 0.5) * spread, (rr() - 0.5) * spread)
        g.fillStyle = col
        path()
        g.fill()
        g.restore()
      }
    }
    const box = (x: number, y: number, w: number, h: number) => () => {
      g.beginPath()
      g.rect(x, y, w, h)
    }
    wash(box(70, 70, 500, 480), "#d99a4e", 16, 7)
    wash(() => { g.beginPath(); g.arc(395, 270, 84, 0, 7) }, "#c2472b", 18, 6)
    wash(() => { g.beginPath(); g.moveTo(70, 520); g.bezierCurveTo(190, 380, 300, 420, 400, 470); g.bezierCurveTo(470, 500, 520, 440, 570, 430); g.lineTo(570, 730); g.lineTo(70, 730); g.closePath() }, "#7c4a32", 16, 7)
    wash(() => { g.beginPath(); g.moveTo(70, 610); g.bezierCurveTo(220, 560, 330, 640, 570, 560); g.lineTo(570, 730); g.lineTo(70, 730); g.closePath() }, "#2f4057", 18, 6)
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = rr() < 0.5 ? "rgba(255,240,210,0.05)" : "rgba(40,20,10,0.05)"
      g.fillRect(rr() * 640, rr() * 800, 2 + rr() * 16, 1.5)
    }
    const art = new THREE.CanvasTexture(c)
    art.colorSpace = THREE.SRGBColorSpace
    art.anisotropy = 8
    baked.push(art)
    const pic = new THREE.Group()
    pic.position.set(RX - 0.012, 1.52, 1.25)
    pic.rotation.y = -HALF_PI
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.6), std({ map: art, roughness: 0.75 }, 0.2))
    face.position.z = 0.006
    pic.add(face)
    for (const [w, h, x, y] of [[0.54, 0.03, 0, 0.315], [0.54, 0.03, 0, -0.315], [0.03, 0.66, 0.255, 0], [0.03, 0.66, -0.255, 0]]) boxAt(new RoundedBoxGeometry(w, h, 0.03, 2, 0.004), chairMat, x, y, 0.012, pic)
    room.add(pic)
  }

  // ---- Grounding: the occlusion no light here computes. Under and round
  // the desk, at its feet, where each thing stands on it, along the
  // skirting and into the corner.
  const pools = new THREE.Group()
  scene.add(pools)
  // The desk against the wall, and the wall's foot in the corner.
  const wallPool = (x: number, y: number, z: number, hw: number, hh: number, soft: number, k: number, rotY = 0) => {
    const m = pool(hw, hh, 0.02, soft, k)
    m.position.set(x, y, z)
    m.rotation.y = rotY
    pools.add(m)
  }
  const DCX = (DESK.x0 + DESK.x1) / 2
  const DCZ = (DESK.z0 + DESK.z1) / 2
  await breathe()
  floorPool(pools, DCX, 0, DCZ, (DESK.x1 - DESK.x0) / 2 - 0.05, (DESK.z1 - DESK.z0) / 2 - 0.08, 0.12, 0.55, 0.62)
  for (const [x, z] of [
    [DESK.x0 + 0.06, DESK.z0 + 0.05],
    [DESK.x1 - 0.06, DESK.z0 + 0.05],
    [DESK.x0 + 0.06, DESK.z1 - 0.05],
    [DESK.x1 - 0.06, DESK.z1 - 0.05],
  ]) {
    floorPool(pools, x, 0, z, 0.018, 0.018, 0.018, 0.11, 0.72)
  }
  for (const [x, z] of [[-0.205, -0.19], [0.205, -0.19], [-0.17, 0.215], [0.17, 0.215]]) {
    const cs = Math.cos(CHAIR.turn), sn = Math.sin(CHAIR.turn)
    floorPool(pools, CHAIR.x + x * cs + z * sn, 0.009, CHAIR.z - x * sn + z * cs, 0.012, 0.012, 0.012, 0.06, 0.6)
  }
  wallPool(RX - 0.0006, 1.50, 1.25, 0.29, 0.35, 0.09, 0.45, -HALF_PI)
  floorPool(pools, -0.9, 0, 0.0, 3.2, 0.02, 0.02, 0.28, 0.32)
  floorPool(pools, 2.1, 0, 2.5, 0.02, 3.0, 0.02, 0.28, 0.32)
  const onDesk = DESK.top + 0.0002
  floorPool(pools, VASE.x, onDesk, VASE.z, 0.05, 0.05, 0.05, 0.05, 0.75)
  floorPool(pools, mug.position.x, onDesk, mug.position.z, 0.032, 0.032, 0.032, 0.035, 0.7)
  floorPool(pools, stick.position.x, onDesk, stick.position.z, 0.04, 0.04, 0.04, 0.035, 0.6)
  floorPool(pools, books.position.x, onDesk, books.position.z, bookDims[0][0] / 2 - 0.01, bookDims[0][2] / 2 - 0.01, 0.01, 0.03, 0.6, books.rotation.y)
  floorPool(pools, PAPER.x, onDesk + 0.0007, PAPER.z, 0.1, 0.143, 0.002, 0.006, 0.18, 0.18)
  wallPool(DCX, DESK.top - 0.02, 0.0006, (DESK.x1 - DESK.x0) / 2, 0.02, 0.16, 0.35)
  wallPool(2.1, 1.4, 0.0006, 0.02, 1.4, 0.3, 0.35)
  wallPool(2.0994, 1.4, 0.0, 0.02, 1.4, 0.3, 0.35, -HALF_PI)

  for (const o of castable) o.traverse((c) => ((c as THREE.Mesh).isMesh ? ((c as THREE.Mesh).castShadow = true) : null))

  // ---- Lights. One sun, a dim cool sky fill, and the warm bounce off the
  // sunlit boards, which rises and falls with how open the blind is.
  const sun = new THREE.DirectionalLight(0xffffff, 6)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const sc = sun.shadow.camera
  sc.left = -2.2
  sc.right = 2.2
  sc.top = 2.2
  sc.bottom = -2.2
  sc.near = 0.5
  sc.far = 12
  sun.shadow.bias = -0.0003
  sun.shadow.normalBias = 0.012
  sun.shadow.radius = 3
  scene.add(sun)
  scene.add(sun.target)
  const sky2 = new THREE.HemisphereLight(0x9aa9b6, 0x7a5636, 0.58)
  scene.add(sky2)
  await breathe()
  // Skylight through the blind: a soft area light the size of the window,
  // as bright as the slats are open.
  RectAreaLightUniformsLib.init()
  await breathe()
  const pane = new THREE.RectAreaLight(0xdfe6ee, 0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0)
  pane.position.set((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, -0.02)
  pane.lookAt(pane.position.x, pane.position.y - 0.3, 2)
  scene.add(pane)
  // The bounce off the sunlit boards. It has no shadow, so it stays well
  // under the sun: any brighter and it fills the sun shadows on the desk.
  const bounce = new THREE.PointLight(0xffb37a, 0, 5, 1.6)
  scene.add(bounce)
  // And what the walls behind us send back, so nothing turned away from the window is black.
  const back = new THREE.PointLight(0xffd9b0, 1.5, 6, 1.4)
  back.position.set(1.5, 1.5, 3.1)
  scene.add(back)
  // The sunlit desk top bounces warm light up the wall behind it and onto
  // the sides of the things standing on it: an area light lying on the
  // sunlit part of the top, facing up. Lying in the top's own plane it adds
  // nothing to the top (so the sun shadows there stay), and nothing below it
  // (so the wall under the desk stays dark).
  const deskBounce = new THREE.RectAreaLight(0xffb37a, 0, 0.95, 0.5)
  deskBounce.position.set(-0.15, DESK.top + 0.002, 0.42)
  deskBounce.lookAt(-0.15, DESK.top + 1, 0.42)
  scene.add(deskBounce)

  // ---- Dust in the air.
  const DUST = 1600
  const dPos = new Float32Array(DUST * 3)
  const dSeed = new Float32Array(DUST)
  const dr = rng(11)
  for (let i = 0; i < DUST; i++) {
    dPos[i * 3] = -2.2 + dr() * 4
    dPos[i * 3 + 1] = 0.1 + dr() * 2.4
    dPos[i * 3 + 2] = 0.02 + dr() * 2.8
    dSeed[i] = dr()
  }
  const dGeo = new THREE.BufferGeometry()
  dGeo.setAttribute("position", new THREE.BufferAttribute(dPos, 3))
  dGeo.setAttribute("aSeed", new THREE.BufferAttribute(dSeed, 1))
  const dustMat = new THREE.ShaderMaterial({
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    uniforms: { uTime: { value: 0 }, uPx: { value: 800 }, uSunCol: { value: new THREE.Color() }, uSlat: blind.uSlat, uSun: blind.uSun, uSoft: blind.uSoft },
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  })
  const dust = new THREE.Points(dGeo, dustMat)
  dust.frustumCulled = false
  scene.add(dust)

  // ---- Post: scene into a half-float MSAA target with depth; the beams in
  // half resolution; a small bloom; one final tone map.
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
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })

  const shaftMat = fsMat(SHAFT_FRAG, {
    tDepth: { value: hdr.depthTexture },
    uInvVP: { value: new THREE.Matrix4() },
    uCam: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSlat: blind.uSlat,
    uSun: blind.uSun,
    // In the air the stripes are drawn soft: a sheet of light seen edge-on
    // every few pixels would alias into moire at half resolution.
    uSoft: { value: 3.5 },
  })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.2 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tShaft: { value: shaftRT.texture },
    tBloom: { value: bloomA.texture },
    uShaftCol: { value: new THREE.Color() },
    uExposure: { value: 1 },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2() },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.2, 0.17, 0.13) },
  })
  // Seconds of shown frames, for the fade in from the placeholder.
  let shown = 0

  // ---- State.
  const slat = blind.uSlat.value
  let tilt = -0.5
  let tiltTarget = -0.5
  let wasPressed = false
  let lastY = 0
  let lastTouch = -99
  let hourSet = -1
  let size: [number, number] = [0, 0]
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const par = new THREE.Vector2(0, 0)
  const sunCol = new THREE.Color()
  const invVP = new THREE.Matrix4()
  const sunDir = blind.uSun.value

  function setHour(h: number) {
    const e = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(64, 32, h))
    const phi = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(-6, 24, h))
    sunDir.set(Math.sin(phi) * Math.cos(e), -Math.sin(e), Math.cos(phi) * Math.cos(e)).normalize()
    const k = Math.pow(h, 1.4)
    sunCol.setRGB(THREE.MathUtils.lerp(1.0, 1.0, k), THREE.MathUtils.lerp(0.92, 0.6, k), THREE.MathUtils.lerp(0.82, 0.33, k))
    sun.color.copy(sunCol)
    sun.intensity = THREE.MathUtils.lerp(14.0, 12.0, h)
    sun.target.position.set(-0.1, 0.6, 1.2)
    sun.position.copy(sun.target.position).addScaledVector(sunDir, -6)
    sun.target.updateMatrixWorld()
    sun.updateMatrixWorld()
    skyMat.uniforms.uSky.value.set(1.95, THREE.MathUtils.lerp(1.9, 1.6, k), THREE.MathUtils.lerp(1.85, 1.25, k))
    renderer.shadowMap.needsUpdate = true
  }

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    // The scene is drawn at no more than about 2.1 megapixels and scaled up
    // in the final pass: a soft, photographic picture loses nothing, and a
    // retina 4K screen costs the same as a laptop.
    const s = Math.min(1, Math.sqrt(2.1e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    shaftRT.setSize(Math.max(2, sw >> 1), Math.max(2, sh >> 1))
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    dustMat.uniforms.uPx.value = sh
    shaftB.setSize(shaftRT.width, shaftRT.height)
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    // Keep the desk and window in frame on a tall screen: widen the lens.
    const hfov = THREE.MathUtils.degToRad(62)
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vfov), 38, 74)
    camera.updateProjectionMatrix()
  }

  return {
    // Shader programs are what keep the first frame waiting (a second or
    // more on some GPUs). compileAsync hands them all to the driver at once
    // and lets them build in parallel, off the main thread where the browser
    // supports it, so the page keeps scrolling meanwhile.
    async prepare(w, h) {
      resize(w, h)
      hourSet = 0.5
      setHour(0.5)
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
      const hour = inputs.controls.hour ?? 0.5
      const haze = inputs.controls.haze ?? 1
      if (Math.abs(hour - hourSet) > 1e-4) {
        hourSet = hour
        setHour(hour)
      }

      // The hand: drag up or down anywhere to tilt the slats, the way you
      // would turn the wand. The tilt stays where you leave it.
      const pressed = inputs.pressed ?? false
      const my = inputs.mouse[1]
      if (pressed) {
        if (!wasPressed) lastY = my
        tiltTarget = THREE.MathUtils.clamp(tiltTarget + (my - lastY) * 3.2, -1.35, 1.35)
        lastY = my
        lastTouch = t
      } else if (t - lastTouch > 9) {
        // Left alone, someone adjusts it now and then: a slow drift between
        // wide open and nearly shut.
        // Centred on the slats lying along the sun's rays, so the idle room is
        // mostly lit, swinging to nearly shut and back.
        const along = Math.asin(Math.min(1, -sunDir.y))
        const idle = -along + 0.30 + 0.25 * Math.sin(t * 0.13) + 0.1 * Math.sin(t * 0.051 + 1.3)
        tiltTarget += (idle - tiltTarget) * (1 - Math.exp(-dt * 0.6))
      }
      wasPressed = pressed
      tilt += (tiltTarget - tilt) * (1 - Math.exp(-dt * 14))

      // The top slat follows the mechanism, each slat below follows the one
      // above on its ladder, so a turn runs down the blind; a draft from the
      // open window rocks the lower slats a little.
      const gust = 0.5 + 0.5 * Math.sin(t * 0.31) * Math.sin(t * 0.17 + 2.0)
      for (let i = 0; i < SLATS; i++) {
        const lead = i === 0 ? tilt : slat[i - 1]
        const sway = 0.03 * gust * (i / SLATS) * Math.sin(t * 2.1 + i * 0.5)
        slat[i] += (lead + sway - slat[i]) * (1 - Math.exp(-dt * 38))
      }
      const m = new THREE.Matrix4()
      const q = new THREE.Quaternion()
      const one = new THREE.Vector3(1, 1, 1)
      for (let i = 0; i < SLATS; i++) {
        // Slat angle th lifts the room-side edge: rotation about +x by -th.
        q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -slat[i])
        m.compose(new THREE.Vector3((WIN.x0 + WIN.x1) / 2, SLAT_TOP - i * SLAT_PITCH, BLIND_Z), q, one)
        slats.setMatrixAt(i, m)
      }
      slats.instanceMatrix.needsUpdate = true
      const avg = slat[Math.floor(SLATS / 2)]
      for (const tp of tapes) tp.position.z = BLIND_Z + (tp.userData.side as number) * SLAT_W * Math.cos(avg)
      wand.rotation.y = tilt * 4

      // How open the blind is sets the bounce and the reflections.
      const open = slatOpenness(slat, [sunDir.x, sunDir.y, sunDir.z])
      bounce.color.copy(sunCol)
      bounce.intensity = 0.30 * (0.2 + open) * sun.intensity
      bounce.position.set(0.3, 0.6, 1.9)
      deskBounce.color.copy(sunCol)
      deskBounce.intensity = 0.10 * (0.1 + open) * sun.intensity
      pane.intensity = 0.3 + 0.7 * open
      const envGain = 0.35 + 0.65 * open

      scene.traverse((o) => {
        const all = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | THREE.MeshStandardMaterial[] | undefined
        for (const mat of Array.isArray(all) ? all : all ? [all] : []) {
          if ("envMapIntensity" in mat && mat.userData.envBase === undefined) mat.userData.envBase = mat.envMapIntensity
          if (mat.userData.envBase !== undefined) mat.envMapIntensity = mat.userData.envBase * envGain
        }
      })

      // A slow look round as the pointer moves.
      const px = inputs.mouse[0] - 0.5
      const py = inputs.mouse[1] - 0.5
      par.x += (px - par.x) * (1 - Math.exp(-dt * 2.5))
      par.y += (py - par.y) * (1 - Math.exp(-dt * 2.5))
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      camPos.set(-1.6 + par.x * 0.22 + tall * 0.6, 1.4 - par.y * 0.07, 4.15 - tall * 0.15)
      camLook.set(0.08 + tall * 0.02, 0.73 + tall * 0.07, 0.6)
      camera.position.copy(camPos)
      camera.lookAt(camLook)
      camera.updateMatrixWorld()

      skyMat.uniforms.uTime.value = t
      dustMat.uniforms.uTime.value = t
      dustMat.uniforms.uSunCol.value.copy(sunCol).multiplyScalar(sun.intensity * 0.22 * Math.min(haze, 1.4))

      // Scene, beams, bloom, finish.
      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)

      invVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
      shaftMat.uniforms.uInvVP.value.copy(invVP)
      shaftMat.uniforms.uCam.value.copy(camera.position)
      shaftMat.uniforms.uTime.value = t
      pass(shaftMat, shaftRT)
      // Twice across and down, a little wider the second time, until no dither is left.
      for (const k of [1, 2.2]) {
        blurMat.uniforms.tSrc.value = shaftRT.texture
        blurMat.uniforms.uDir.value.set(k / shaftRT.width, 0)
        pass(blurMat, shaftB)
        blurMat.uniforms.tSrc.value = shaftB.texture
        blurMat.uniforms.uDir.value.set(0, k / shaftRT.height)
        pass(blurMat, shaftRT)
      }

      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)

      finalMat.uniforms.uShaftCol.value.copy(sunCol).multiplyScalar(sun.intensity * 0.42 * haze * (1 - 0.55 * THREE.MathUtils.smoothstep(open, 0.35, 0.95)))
      // The eye closes down as the room fills, so the wood and the weave stay in the light.
      finalMat.uniforms.uExposure.value = 1.14 - 0.5 * THREE.MathUtils.smoothstep(open, 0.4, 1)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      finalMat.uniforms.uTime.value = t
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
      for (const k of Object.values(tex)) k.dispose()
      for (const b of baked) b.dispose()
      env.dispose()
      for (const rt of [hdr, shaftRT, shaftB, bloomA, bloomB]) rt.dispose()
      for (const mm of [shaftMat, brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

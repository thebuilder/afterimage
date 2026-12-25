import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { buildDrips, RUN_FRAG, RUN_N, RUN_S, runs } from "./drips"
import { FLOW_FRAG, LOOK_FRAG } from "./flow"
import { NOISE_GLSL } from "./noise"
import { buildProps, CUP } from "./props"
import { BAKE_FRAG, BASE_FRAG, BERRIES, SHAPE_GLSL, TOP } from "./shape"
import { OBJ_VERT, TABLE_FRAG, TABLE_VERT, THREAD_FRAG } from "./table"

/**
 * Slow Pour. Two waffles in morning light and a dipper of honey in your hand.
 * The honey is a real thick liquid: it falls in a thread that coils where it
 * lands, fills a pocket, climbs its ridge and runs on into the next, and hangs
 * down the side in drips. Move to drizzle, press to pour.
 *
 * Units are centimetres. The cloth is y = 0 and the plate stands at the origin.
 */

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
// The table as you find it: somebody has already started.
const START_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tBase; uniform float uN; uniform vec3 uRuns[${RUN_N}];
${NOISE_GLSL}
${SHAPE_GLSL}
void main() {
  vec2 p = (vUv - 0.5) * DOM;
  float b = texelFetch(tBase, ivec2(gl_FragCoord.xy), 0).r;
  float n = (vn(p * 0.55 + 5.0) - 0.5) * 3.0 + (vn(p * 1.7) - 0.5) * 0.9;
  float d = length((p - vec2(-1.7, 1.4)) * vec2(0.95, 1.0)) + n;
  float h = max(5.62 - 0.10 * d - b, 0.0) * smoothstep(4.5, 3.8, d) * step(3.4, b);
  h += 0.13 * smoothstep(4.5, 3.4, d) * step(3.4, b);
  // What has run down the front (drips.ts) gathers at its foot.
  float o = outline(upperP(p), 11.0);
  h *= smoothstep(-0.15, -0.6, o);
  // Each run is fed over the rim by a wet tongue from the pockets behind it.
  for (int i = 0; i < ${RUN_N}; i++) { float u = (p.x - uRuns[i].x) / (uRuns[i].y * 2.0 + 0.12); h += 0.15 * exp(-u * u) * smoothstep(-1.9, -1.2, o) * smoothstep(0.0, -0.35, o) * step(0.0, p.y) * step(3.4, b); }
  float pd = length((p - vec2(-1.35, 7.15) + 0.2 * sin(p.yx * 1.3)) * vec2(0.66, 1.2)) / 1.45;
  // It found a low place in the glaze and went on that way.
  float pe = length((rot(p - vec2(-2.75, 7.75), 0.45)) * vec2(0.85, 1.25)) / 1.05;
  float pk = clamp(0.5 + (pd - pe) / 0.9, 0.0, 1.0);
  pd = mix(pd, pe, pk) - 0.225 * 4.0 * pk * (1.0 - pk) + 0.55 * (vn(p * 0.95 + 2.0) - 0.5) + 0.16 * (vn(p * 2.3) - 0.5);
  h = max(h, 0.95 + 0.50 * sqrt(max(1.0 - pd * pd, 0.0)) - b - step(1.0, pd));
  gl_FragColor = vec4(max(h, 0.0), 0.2, 0.0, 1.0);
}
`
const COPY_FRAG = /* glsl */ `
uniform sampler2D tSrc; varying vec2 vUv;
void main() { gl_FragColor = texture2D(tSrc, vUv); }
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
    + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(6.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
// Colour with the size of its blur disc, in pixels, signed: behind the focus is positive.
const COC_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform sampler2D tDepth; uniform vec2 uNF; uniform float uFocus; uniform float uLens;
varying vec2 vUv;
void main() {
  float z = texture2D(tDepth, vUv).r;
  float d = uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x));
  float c = uLens * (1.0 / uFocus - 1.0 / d);
  c = sign(c) * max(abs(c) - 0.6, 0.0);
  gl_FragColor = vec4(min(texture2D(tSrc, vUv).rgb, vec3(14.0)), clamp(c, -26.0, 26.0));
}
`
const LENS_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tSrc, vUv);
  // How wide to look: this pixel's own disc, or a nearer neighbour's spilling over it.
  float R = abs(c.a);
  for (int i = 0; i < 8; i++) { float a = float(i) * 0.7854; R = max(R, -texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * uTexel * 14.0).a); }
  if (R < 0.5) { gl_FragColor = vec4(c.rgb, 1.0); return; }
  vec3 s = c.rgb; float w = 1.0;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.283;
  for (int i = 0; i < 40; i++) {
    float r = sqrt((float(i) + 0.5) / 40.0) * R; float a = float(i) * 2.39996 + j;
    vec4 q = texture2D(tSrc, vUv + vec2(cos(a), sin(a)) * r * uTexel);
    // A sharp thing never bleeds into the blur behind it.
    float k = q.a > c.a + 0.5 ? smoothstep(r - 1.5, r + 1.0, min(abs(q.a), abs(c.a) + 1.0)) : smoothstep(r - 1.5, r + 1.0, abs(q.a));
    s += q.rgb * k; w += k;
  }
  gl_FragColor = vec4(s / w, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform vec2 uTexel; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
const vec3 LU = vec3(0.3, 0.59, 0.11);
vec3 tap(vec2 uv) { vec3 c = texture2D(tScene, uv).rgb; return c / (1.0 + dot(c, LU)); }
// Smooth the stairs along edges: blur a little along the edge, never across it.
vec3 smoothed(vec2 uv) {
  vec3 nw = tap(uv + uTexel * vec2(-1.0, -1.0)), ne = tap(uv + uTexel * vec2(1.0, -1.0)), sw = tap(uv + uTexel * vec2(-1.0, 1.0)), se = tap(uv + uTexel);
  vec3 o = tap(uv);
  float a = dot(nw, LU), b = dot(ne, LU), e = dot(sw, LU), f = dot(se, LU), m = dot(o, LU);
  float lo = min(m, min(min(a, b), min(e, f))), hi = max(m, max(max(a, b), max(e, f)));
  if (hi - lo > max(0.03, hi * 0.11)) {
    vec2 dir = vec2(-((a + b) - (e + f)), (a + e) - (b + f));
    dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + max((a + b + e + f) * 0.03, 0.008)), -8.0, 8.0) * uTexel;
    vec3 s1 = 0.5 * (tap(uv - dir * 0.1667) + tap(uv + dir * 0.1667));
    vec3 s2 = s1 * 0.5 + 0.25 * (tap(uv - dir * 0.5) + tap(uv + dir * 0.5));
    float l = dot(s2, LU);
    o = l < lo || l > hi ? s1 : s2;
  }
  return o / max(1.0 - dot(o, LU), 0.02);
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = smoothed(vUv) + texture2D(tBloom, vUv).rgb * 0.16;
  vec2 q = vUv - vec2(0.56, 0.52);
  c *= 1.0 - 0.55 * smoothstep(0.30, 0.95, length(q * vec2(uRes.x / max(uRes.x, uRes.y), uRes.y / max(uRes.x, uRes.y)) * 1.35));
  c = srgb(aces(c * 0.98));
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (2.0 / 255.0);
  gl_FragColor = vec4(mix(uFadeCol, c, uFade), 1.0);
}
`

const BASE_N = 2048
const FLOW_N = 640
const LAND = TOP + 0.1 // where the hand's thread is aimed
const RISE = 4.3 // how far above it the dipper hangs
// Neighbour distances in turn, straight and slantwise, so a puddle grows round and not square.
const PASSES = [[1, 0], [6, 1], [3, 0], [1, 1], [8, 1], [2, 0]] as const
const RINGS = 72
const SIDES = 14
const FADE = [0.30, 0.15, 0.13] as const

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false
  const full = renderer.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType

  const scene = new THREE.Scene()
  const front = new THREE.Scene() // the thread, drawn over a copy of the rest
  const camera = new THREE.PerspectiveCamera(28, 16 / 9, 4, 120)
  const sun = new THREE.Vector3(-0.52, 0.66, -0.55).normalize()

  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const mats: THREE.ShaderMaterial[] = []
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
    mats.push(m)
    return m
  }
  const target = (w: number, h: number, extra: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...extra })
  const nearest = { type: full, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter } as const

  // ---- The solid table, worked out once, at the size it is looked at and at the size the honey runs.
  const berry = { value: BERRIES.map(([x, z, r, y]) => new THREE.Vector4(x, z, r, y)) }
  const baseBig = target(BASE_N, BASE_N, nearest)
  const baseRT = target(FLOW_N, FLOW_N, nearest)
  const bakeRT = target(BASE_N, BASE_N)
  let flowA = target(FLOW_N, FLOW_N, nearest)
  let flowB = target(FLOW_N, FLOW_N, nearest)
  const lookRT = target(FLOW_N, FLOW_N)
  const runRT = target(RUN_S, RUN_N, nearest)
  const runMat = fsMat(RUN_FRAG, { uRuns: runs })
  const baseMat = fsMat(BASE_FRAG, { uBerry: berry })
  const bakeMat = fsMat(BAKE_FRAG, { tBase: { value: baseBig.texture }, uN: { value: BASE_N } })
  const startMat = fsMat(START_FRAG, { uRuns: runs, tBase: { value: baseRT.texture }, uN: { value: FLOW_N } })
  const flowMat = fsMat(FLOW_FRAG, {
    tHoney: { value: null },
    tBase: { value: baseRT.texture },
    uN: { value: FLOW_N },
    uDt: { value: 1 / 240 },
    uRun: { value: 3.4 },
    uPourA: { value: new THREE.Vector4() },
    uPourB: { value: new THREE.Vector4() },
    uRad: { value: 0.16 },
    uRate: { value: 0 },
    uStride: { value: 1 },
    uDiag: { value: false },
  })
  const lookMat = fsMat(LOOK_FRAG, { tHoney: { value: null }, tBase: { value: baseRT.texture }, uN: { value: FLOW_N }, uSun: { value: sun } })
  let baked = false
  let turn = 0
  function bake() {
    if (baked) return
    baked = true
    pass(baseMat, baseBig)
    pass(baseMat, baseRT)
    pass(bakeMat, bakeRT)
    baseBig.dispose() // only ever needed for the bake
    pass(runMat, runRT)
    pass(startMat, flowA)
    for (let i = 0; i < 30; i++) flow(0)
  }
  function flow(rate: number) {
    flowMat.uniforms.uRate.value = rate
    const [stride, diag] = PASSES[turn++ % PASSES.length]
    flowMat.uniforms.uStride.value = stride
    flowMat.uniforms.uDiag.value = diag === 1
    flowMat.uniforms.tHoney.value = flowA.texture
    pass(flowMat, flowB)
    ;[flowA, flowB] = [flowB, flowA]
  }

  const U: Record<string, THREE.IUniform> = {
    uSun: { value: sun },
    uTime: { value: 0 },
    uDip: { value: new THREE.Vector4() },
    uDipAxis: { value: new THREE.Vector3(0, 1, 0) },
    uStream: { value: new THREE.Vector4(0, 0, 0.1, 0) },
    tBake: { value: bakeRT.texture },
    tLook: { value: lookRT.texture },
  }
  const PV = new THREE.Matrix4()
  const invPV = new THREE.Matrix4()
  const tableMat = new THREE.ShaderMaterial({
    vertexShader: TABLE_VERT,
    fragmentShader: TABLE_FRAG,
    uniforms: { ...U, uInvPV: { value: invPV }, uPV: { value: PV }, uCam: { value: camera.position }, uPix: { value: 0.001 }, uCup: { value: new THREE.Vector2(...CUP) } },
  })
  mats.push(tableMat)
  const table = new THREE.Mesh(fsQuad.geometry, tableMat)
  table.frustumCulled = false
  table.renderOrder = 10 // last, so what stands in front of it saves the work
  scene.add(table)
  const props = buildProps(scene, U)

  // ---- The thread: a tube rebuilt every frame from where the dipper has been.
  const tubePos = new THREE.BufferAttribute(new Float32Array((RINGS + 1) * (SIDES + 1) * 3), 3)
  const tubeNor = new THREE.BufferAttribute(new Float32Array((RINGS + 1) * (SIDES + 1) * 3), 3)
  const tube = new THREE.BufferGeometry()
  tube.setAttribute("position", tubePos)
  tube.setAttribute("normal", tubeNor)
  const ti: number[] = []
  for (let j = 0; j < RINGS; j++)
    for (let i = 0; i < SIDES; i++) {
      const a = j * (SIDES + 1) + i
      ti.push(a, a + 1, a + SIDES + 1, a + 1, a + SIDES + 2, a + SIDES + 1)
    }
  tube.setIndex(ti)
  const out = smoothOut(renderer)
  const hdr = target(4, 4, { depthBuffer: true, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) })
  const back = target(4, 4)
  const cocRT = target(4, 4)
  const lens = target(4, 4)
  const bloomA = target(4, 4)
  const bloomB = target(4, 4)
  const threadMat = new THREE.ShaderMaterial({ vertexShader: OBJ_VERT, fragmentShader: THREAD_FRAG, uniforms: { ...U, tBack: { value: back.texture }, uRes: { value: new THREE.Vector2() }, uThick: { value: 0.1 } }, transparent: true })
  mats.push(threadMat)
  const thread = new THREE.Mesh(tube, threadMat)
  thread.frustumCulled = false
  front.add(thread)
  const drips = buildDrips({ ...U, tRuns: { value: runRT.texture }, tBack: { value: back.texture }, uRes: threadMat.uniforms.uRes })
  front.add(drips.mesh)
  flowMat.uniforms.uFoot = { value: drips.foot }

  // ---- Post.
  const copyMat = fsMat(COPY_FRAG, { tSrc: { value: hdr.texture } })
  const cocMat = fsMat(COC_FRAG, { tSrc: { value: hdr.texture }, tDepth: { value: hdr.depthTexture }, uNF: { value: new THREE.Vector2(camera.near, camera.far) }, uFocus: { value: 30 }, uLens: { value: 400 } })
  const lensMat = fsMat(LENS_FRAG, { tSrc: { value: cocRT.texture }, uTexel: { value: new THREE.Vector2() } })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: lens.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.3 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: lens.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTexel: lensMat.uniforms.uTexel,
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(...FADE) },
  })

  let size: [number, number] = [0, 0]
  let sh = 4
  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    sh = Math.max(4, Math.round(h * s))
    for (const rt of [hdr, cocRT, lens]) rt.setSize(sw, sh)
    back.setSize(sw >> 1, sh >> 1)
    for (const rt of [bloomA, bloomB]) rt.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    threadMat.uniforms.uRes.value.set(sw, sh)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    lensMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    cocMat.uniforms.uLens.value = sh * 0.46
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  // Where the dipper has been, newest first in time, for the thread to hang from.
  const HIST = 64
  const past = Array.from({ length: HIST }, () => ({ t: -1, x: 0, z: 0 }))
  let head = 0
  const was = (t: number, out: { x: number; z: number }) => {
    let b = past[head]
    for (let i = 1; i < HIST; i++) {
      const a = past[(head - i + HIST) % HIST]
      if (a.t < 0 || a.t <= t) {
        const k = a.t < 0 || b.t <= a.t ? 0 : Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t)))
        out.x = a.t < 0 ? b.x : a.x + (b.x - a.x) * k
        out.z = a.t < 0 ? b.z : a.z + (b.z - a.z) * k
        return
      }
      b = a
    }
    out.x = b.x
    out.z = b.z
  }
  const fallTime = (s: number) => 0.028 * Math.pow(Math.max(s, 0), 0.85)

  const pos = new THREE.Vector3(-1, 0, 1)
  const vel = new THREE.Vector3()
  const aim = new THREE.Vector3(-1, 0, 1)
  const ndc = new THREE.Vector3()
  const lean = new THREE.Vector2()
  const sway = new THREE.Vector2()
  const land = new THREE.Vector4()
  const h1 = { x: 0, z: 0 }
  let clock = 0
  let coil = 0
  let stream = 0.09
  let rate = 0.4
  let shown = 0
  let idle = 0
  let mixIn = 0

  /** The thread's middle, s centimetres below the dipper. */
  function middle(t: number, s: number, turn: number, out: { x: number; z: number }) {
    was(t - fallTime(s), out)
    const near = THREE.MathUtils.smoothstep(s, RISE - 1.5, RISE + 0.3)
    const r = 0.2 * near + stream * 0.5 * near
    const a = turn + (RISE - s) * 2.6
    out.x += Math.cos(a) * r
    out.z += Math.sin(a) * r
  }

  function buildTube(t: number) {
    const top = LAND + RISE
    const P = { x: 0, z: 0 }
    const Q = { x: 0, z: 0 }
    const T = new THREE.Vector3()
    const A = new THREE.Vector3()
    const B = new THREE.Vector3()
    const len = top - 0.9
    for (let j = 0; j <= RINGS; j++) {
      const s = Math.pow(j / RINGS, 1.25) * len
      middle(t, s, coil, P)
      middle(t, s + 0.05, coil, Q)
      T.set(Q.x - P.x, -0.05, Q.z - P.z).normalize()
      A.set(1, 0, 0).addScaledVector(T, -T.x).normalize()
      B.crossVectors(T, A)
      // A heavy drop drawn out thin, thinner the faster it falls.
      const neck = 0.62 * Math.exp(-s * 2.6) + 0.18 * Math.exp(-s * 0.8)
      const r = stream * (0.78 + 0.5 / (1 + s * 0.6)) + neck * Math.min(1, 0.35 + stream * 5) * Math.sqrt(Math.min(1, s / 0.45))
      const slope = -(0.62 * 2.6 * Math.exp(-s * 2.6) + 0.18 * 0.8 * Math.exp(-s * 0.8))
      for (let i = 0; i <= SIDES; i++) {
        const a = (i / SIDES) * 2 * Math.PI
        const c = Math.cos(a)
        const d = Math.sin(a)
        const k = j * (SIDES + 1) + i
        const nx = A.x * c + B.x * d
        const ny = A.y * c + B.y * d
        const nz = A.z * c + B.z * d
        tubePos.setXYZ(k, P.x + nx * r, top - s + ny * r, P.z + nz * r)
        const l = Math.hypot(nx - T.x * slope, ny - T.y * slope, nz - T.z * slope)
        tubeNor.setXYZ(k, (nx - T.x * slope) / l, (ny - T.y * slope) / l, (nz - T.z * slope) / l)
      }
    }
    tubePos.needsUpdate = true
    tubeNor.needsUpdate = true
  }

  return {
    async prepare() {
      if (size[0] === 0) resize(1280, 800)
      const compile = async (root: THREE.Object3D, cam: THREE.Camera, rt: THREE.WebGLRenderTarget | null) => {
        renderer.setRenderTarget(rt)
        await renderer.compileAsync(root, cam)
      }
      const one = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const m = new THREE.Mesh(fsQuad.geometry, mat)
        m.frustumCulled = false
        return compile(m, fsCam, rt)
      }
      await Promise.all([
        one(baseMat, baseRT),
        one(bakeMat, bakeRT),
        one(startMat, flowA),
        one(runMat, runRT),
        one(flowMat, flowA),
        one(lookMat, lookRT),
        one(copyMat, back),
        one(cocMat, cocRT),
        one(lensMat, lens),
        one(brightMat, bloomA),
        one(blurMat, bloomB),
        one(finalMat, out.target),
        compile(scene, camera, hdr),
        compile(front, camera, hdr),
      ])
      bake()
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      bake()
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed
      U.uTime.value = t

      // ---- Camera: close, looking down across the table, drifting a little.
      const tall = camera.aspect < 1
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.13) * 0.7
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : Math.sin(t * 0.1) * 0.5
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.1))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.1))
      props.cup.visible = !tall
      tableMat.uniforms.uCup.value.x = tall ? -60 : CUP[0]
      const el = 0.66 - sway.y * 0.035
      const az = 0.10 + sway.x * 0.055
      const dist = tall ? 38 / Math.max(camera.aspect, 0.42) ** 0.42 : 34.5
      const tx = tall ? 0.2 : -3.6 * Math.min(1, (camera.aspect - 0.9) / 0.6)
      const ty = tall ? 3.2 : 4.35
      const tz = tall ? 1.6 : 1.0
      camera.position.set(tx + Math.sin(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, tz + Math.cos(az) * Math.cos(el) * dist)
      camera.lookAt(tx, ty, tz)
      camera.updateMatrixWorld()
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert()
      PV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      invPV.copy(PV).invert()
      tableMat.uniforms.uPix.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / sh

      // ---- The hand holds the dipper over the point it is aimed at.
      ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2, 0.5).unproject(camera).sub(camera.position)
      const k = (LAND - camera.position.y) / Math.min(ndc.y, -1e-3)
      const hx = camera.position.x + ndc.x * k
      const hz = camera.position.z + ndc.z * k
      idle += dt * 0.55
      const ix = -1.7 + 2.4 * Math.sin(idle * 0.37 + 0.6) + 0.7 * Math.sin(idle * 1.13)
      const iz = 0.7 + 3.0 * Math.sin(idle * 0.53 + 2.1) + 0.6 * Math.cos(idle * 0.97)
      mixIn += ((live ? 1 : 0) - mixIn) * (1 - Math.exp(-dt * (live ? 14 : 1.2)))
      aim.set(ix + (hx - ix) * mixIn, 0, iz + (hz - iz) * mixIn)
      // Over the rim the thread would only clip the side of the stack: a hand
      // there keeps to the top, and past the side it pours clear of it onto the plate.
      {
        const c = Math.cos(0.15), s = Math.sin(0.15)
        const px = aim.x - 0.2, pz = aim.z + 0.2
        let ux = c * px + s * pz, uz = c * pz - s * px
        const m = Math.max(Math.abs(ux), Math.abs(uz))
        const want = m < 4.9 ? m : m < 6.7 ? 4.9 : Math.max(m, 7.5)
        ux *= want / Math.max(m, 1e-3)
        uz *= want / Math.max(m, 1e-3)
        aim.set(c * ux - s * uz + 0.2, 0, c * uz + s * ux - 0.2)
      }
      // The berries on top are garnish: the thread is led round them, not through.
      for (let pass = 0; pass < 4; pass++)
        for (const [bx, bz, br, by] of BERRIES) {
          if (by < TOP) continue
          const dx = aim.x - bx - 1e-4, dz = aim.z - bz + 1e-4
          const d = Math.hypot(dx, dz), clear = br + 1.0
          if (d >= clear) continue
          // Always toward the open side of the stack, so it never settles in among them.
          const ox = dx / d - 0.75, oz = dz / d + 0.9
          const o = Math.hypot(ox, oz) || 1
          aim.x += (ox / o) * (clear - d + 0.05)
          aim.z += (oz / o) * (clear - d + 0.05)
        }
      const far = Math.hypot(aim.x, aim.z)
      if (far > 11.4) aim.multiplyScalar(11.4 / far)
      const steps = Math.max(1, Math.round(dt * 240))
      const sub = dt / steps
      const warm = inputs.controls.warmth ?? 1
      const gain = inputs.controls.pour ?? 1
      stream += ((pressed ? 0.25 : 0.125) * Math.sqrt(gain) - stream) * (1 - Math.exp(-dt * (pressed ? 7 : 3.5)))
      rate += ((pressed ? 3.2 : 0.65) * gain - rate) * (1 - Math.exp(-dt * (pressed ? 6 : 3.5)))
      const F = flowMat.uniforms
      F.uDt.value = sub
      F.uRun.value = 3.4 * warm
      F.uRad.value = 0.05 + stream * (pressed ? 1.9 : 0.95)
      for (let i = 0; i < steps; i++) {
        // A critically damped follow: heavy enough to feel, quick enough to trust.
        const K = 190
        const C = 2 * Math.sqrt(K)
        vel.x += (K * (aim.x - pos.x) - C * vel.x) * sub
        vel.z += (K * (aim.z - pos.z) - C * vel.z) * sub
        pos.x += vel.x * sub
        pos.z += vel.z * sub
        clock += sub
        head = (head + 1) % HIST
        past[head].t = clock
        past[head].x = pos.x
        past[head].z = pos.z
        coil += sub * (pressed ? 9 : 13)
        middle(clock, RISE, coil, h1)
        land.x = h1.x
        land.y = h1.z
        middle(clock, RISE + LAND - 1, coil, h1)
        land.z = h1.x
        land.w = h1.z
        F.uPourA.value.copy(F.uPourB.value.lengthSq() === 0 ? land : F.uPourB.value)
        F.uPourB.value.copy(land)
        flow(rate)
      }
      drips.feed(dt, land.x, land.y, rate, warm)
      lookMat.uniforms.tHoney.value = flowA.texture
      pass(lookMat, lookRT)

      // ---- The dipper leans with its own movement.
      const top = LAND + RISE
      lean.x += (THREE.MathUtils.clamp(vel.x * 0.012, -0.25, 0.25) - lean.x) * (1 - Math.exp(-dt * 7))
      lean.y += (THREE.MathUtils.clamp(vel.z * 0.012, -0.25, 0.25) - lean.y) * (1 - Math.exp(-dt * 7))
      const ax = U.uDipAxis.value as THREE.Vector3
      ax.set(0.78 + lean.x, 0.56 + (pressed ? 0.06 : 0), -0.30 + lean.y).normalize()
      // The thread leaves from the lowest point of the head, whichever way it leans.
      const drop = Math.sqrt(2.1 * ax.y * ax.y + 1.3 * (1 - ax.y * ax.y))
      const off = 1.4 - (0.8 * ax.y) / drop
      U.uDip.value.set(pos.x - ax.x * off, top - 0.5 + drop - ax.y * 1.4, pos.z - ax.z * off, 0)
      props.dipper.position.set(U.uDip.value.x, U.uDip.value.y, U.uDip.value.z)
      props.dipper.quaternion.setFromUnitVectors(ndc.set(0, 1, 0), ax)
      props.dipper.rotateY(t * 0.35)
      buildTube(clock)
      U.uStream.value.set(pos.x, pos.z, stream, 0)
      threadMat.uniforms.uThick.value = stream

      // ---- Draw.
      renderer.setRenderTarget(hdr)
      renderer.clear()
      renderer.render(scene, camera)
      pass(copyMat, back)
      renderer.setRenderTarget(hdr)
      renderer.render(front, camera)
      cocMat.uniforms.uFocus.value = camera.position.distanceTo(ndc.set(0.4, TOP, 1.6))
      pass(cocMat, cocRT)
      pass(lensMat, lens)
      pass(brightMat, bloomA)
      for (const s of [1, 2]) {
        blurMat.uniforms.tSrc.value = bloomA.texture
        blurMat.uniforms.uDir.value.set(s / bloomA.width, 0)
        pass(blurMat, bloomB)
        blurMat.uniforms.tSrc.value = bloomB.texture
        blurMat.uniforms.uDir.value.set(0, s / bloomA.height)
        pass(blurMat, bloomA)
      }
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      props.dispose()
      drips.dispose()
      tube.dispose()
      for (const m of mats) m.dispose()
      hdr.depthTexture?.dispose()
      for (const rt of [baseBig, baseRT, bakeRT, flowA, flowB, lookRT, runRT, hdr, back, cocRT, lens, bloomA, bloomB]) rt.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

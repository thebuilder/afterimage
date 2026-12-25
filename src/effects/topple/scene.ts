import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { H, T, W, createChain } from "./chain"

/**
 * Topple. Sixteen hundred lacquered dominoes stand in one long spiral on a
 * polished concrete floor. Their backs are painted, so as the chain falls
 * and the boards lie down, a picture opens out across the floor behind the
 * wave. Tap a domino to knock it; press and drag over fallen ones to stand
 * them back up, and tap again.
 *
 * One raking key light for long shadows, a prefiltered studio of softbox
 * cards for the lacquer, linear HDR, a shallow depth of field like a macro
 * lens, ACES once.
 */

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
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(20.0)), 1.0);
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

// Depth of field from the depth buffer (a gather of 16 taps scaled by each
// tap's own blur, so sharp things in front do not smear), then bloom, ACES.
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
  return clamp(abs(1.0 / uFocus - 1.0 / z) * uAperture, 0.0, 7.0);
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
  c += texture2D(tBloom, vUv).rgb * 0.08;
  c = aces(c);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.7, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.45));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const NOISE_GLSL = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y);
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

/** The painting on the backs: a pinwheel of petals that twist outward. */
const PALETTE: [number, number, number][] = [
  [0.012, 0.075, 0.5], // cobalt
  [0.86, 0.17, 0.012], // tangerine
  [0.68, 0.045, 0.14], // rose
  [0.92, 0.5, 0.012], // sunflower
  [0.0, 0.25, 0.22], // teal
  [0.95, 0.93, 0.88], // ivory
]
function paint(x: number, z: number, out: THREE.Color) {
  const r = Math.hypot(x, z)
  const phi = Math.atan2(z, x)
  const petals = 5
  const twist = r * 0.075
  const u = (((phi + twist) / (Math.PI * 2)) * petals + 100) % petals
  const band = Math.floor(u)
  const f = u - band
  let idx = band % 5
  // A thin ivory seam between the blades.
  if (f < 0.045) idx = 5
  const p = PALETTE[idx]
  // Every second turn of the spiral a shade deeper, like mixed lacquer.
  const deep = 0.82 + 0.18 * Math.cos(r * 4.83)
  out.setRGB(p[0] * deep, p[1] * deep, p[2] * deep)
}

export default function createTopple(canvas: HTMLCanvasElement): ThreeScene {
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

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.012, 0.014, 0.02)
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 1, 900)

  // ---- Studio for the lacquer: dark room, a big softbox overhead, a
  // strip light on one side, a warm card on the other, a grey floor.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0.02, 0.02, 0.022)
  const card = (w: number, h: number, c: [number, number, number], pos: [number, number, number], look: [number, number, number]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.lookAt(...look)
    envScene.add(m)
  }
  card(6, 4, [4.2, 4.1, 3.9], [-2, 7, 1], [0, 0, 0])
  card(1.2, 7, [2.6, 2.7, 2.9], [8, 3, -2], [0, 1, 0])
  card(5, 3, [0.9, 0.55, 0.35], [-8, 2, 4], [0, 1, 0])
  card(30, 30, [0.12, 0.12, 0.13], [0, -1, 0], [0, 0, 0])
  const env = pmrem.fromScene(envScene, 0.02).texture
  pmrem.dispose()

  // ---- Lights: one low key raking across the floor, a soft sky.
  const key = new THREE.DirectionalLight(new THREE.Color(1.0, 0.76, 0.48), 5.6)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  const sc = key.shadow.camera
  sc.left = -26
  sc.right = 26
  sc.top = 26
  sc.bottom = -26
  sc.near = 1
  sc.far = 120
  key.shadow.bias = -0.0004
  key.shadow.normalBias = 0.05
  key.position.set(-34, 15, -20)
  key.target.position.set(0, 0, 0)
  scene.add(key, key.target)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.36, 0.52, 0.95), new THREE.Color(0.30, 0.17, 0.10), 0.62))

  // ---- Floor: polished grey concrete with trowel marks and pores.
  const floorMat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.05, 0.06, 0.082), roughness: 0.42, metalness: 0, envMap: env, envMapIntensity: 0.35, transparent: true })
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
  // Trowelled clouds, turned between octaves so nothing lines up.
  mat2 turn = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 q1 = q + 1.6 * vec2(tn(q * 0.21), tn(q * 0.21 + 9.0));
  float cloud = tn(q1 * 0.11) * 0.42 + tn(turn * q1 * 0.37) * 0.28 + tn(turn * turn * q1 * 1.1) * 0.18 + tn(q1 * 3.7) * 0.12;
  diffuseColor.rgb *= 0.55 + 0.9 * cloud;
  // Saw cuts between the pours, softened to the pixel.
  vec2 cell = abs(fract((turn * q + vec2(3.0, 5.0)) / 17.0) - 0.5) * 17.0;
  vec2 fw = fwidth(q) + 0.02;
  float cut = 1.0 - smoothstep(0.035, 0.035 + max(fw.x, fw.y) * 1.5, min(8.5 - cell.x, 8.5 - cell.y));
  diffuseColor.rgb *= 1.0 - 0.7 * cut * min(1.0, 0.07 / max(fw.x, fw.y));
  // Polished: part of what you see is the boards upside down below.
  float graze = 1.0 - abs(normalize(cameraPosition - vFW).y);
  diffuseColor.a = 1.0 - (0.2 + 0.6 * graze * graze * graze) * (0.75 + 0.5 * cloud);`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + (cloud - 0.5) * 0.5, 0.2, 0.9);`
      )
  }
  const floorGeo = new THREE.PlaneGeometry(1400, 1400)
  floorGeo.rotateX(-Math.PI / 2)
  const floor = new THREE.Mesh(floorGeo, floorMat)
  floor.receiveShadow = true
  floor.renderOrder = 2
  scene.add(floor)

  // ---- Dominoes.
  const COUNT = 1600
  const OPEN = 520
  const chain = createChain(COUNT, 2.6, 1.3)
  const boxGeo = new RoundedBoxGeometry(W, H, T, 3, 0.036)
  const domMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0, envMap: env, envMapIntensity: 0.55, clearcoat: 1, clearcoatRoughness: 0.12 })
  domMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aReveal;\nvarying vec3 vOP;\nvarying vec3 vON;\nvarying float vReveal;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vOP = position;\n  vON = normal;\n  vReveal = aReveal;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vOP;\nvarying vec3 vON;\nvarying float vReveal;\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  {
    // Ivory board; the painted back has a thin ivory margin, a little
    // brush grain, and a fine groove across the middle like a real domino.
    vec3 ivory = vec3(0.86, 0.8, 0.68);
    float back = step(vON.z, -0.6);
    vec2 fp = vOP.xy;
float fw2 = max(fwidth(fp.x), fwidth(fp.y));
    float ex = min(${(W / 2 - 0.035).toFixed(3)} - abs(fp.x), ${(H / 2 - 0.035).toFixed(3)} - abs(fp.y));
    // The margin is softened to the pixel, and gone where it is thinner than one.
    float margin = mix(smoothstep(-0.6, 0.6, ex / max(fw2, 1e-5)), 1.0, smoothstep(0.018, 0.045, fw2));
    // Two coats, brushed the long way: the first shows where the second ran thin.
    float coat = tn(fp * vec2(46.0, 5.0) + vColor.rg * 90.0) * 0.6 + tn(fp * vec2(110.0, 11.0) + vColor.gb * 50.0) * 0.4;
    vec3 paintC = vColor.rgb * mix(0.72, 1.22, coat) * (0.90 + 0.20 * tn(vColor.rg * 300.0 + fp * 1.3));
    vec3 c = mix(ivory, paintC, back * margin * vReveal);
    float groove = back * smoothstep(0.008, 0.0, abs(fp.y)) * step(abs(fp.x), ${(W / 2 - 0.05).toFixed(3)});
    c *= 1.0 - groove * 0.45 * (1.0 - smoothstep(0.004, 0.010, fwidth(fp.y)));
    // Boards this close shade one another: darker down between them, darkest
    // where they meet the floor, open to the sky along the top.
    float up = fp.y / ${H.toFixed(3)} + 0.5;
    c *= mix(vec3(1.0), mix(0.32, 1.12, smoothstep(0.0, 0.8, up)) * mix(vec3(1.10, 0.95, 0.80), vec3(1.0), smoothstep(0.0, 0.55, up)), (1.0 - vReveal) * step(abs(vON.y), 0.7));
    // A lying board's edges look into the gap beside the next one.
    c *= 1.0 - 0.42 * vReveal * step(vON.z, 0.6) * step(-0.6, vON.z) * step(abs(vON.x), 0.7);
    c *= 0.95 + 0.10 * tn(fp * vec2(9.0, 23.0) + vColor.rg * 40.0);
    diffuseColor.rgb = c;
  }`
      )
  }
  // How far each board has gone over: the paint on its back shows as it lies down.
  const reveal = new THREE.InstancedBufferAttribute(new Float32Array(COUNT), 1)
  reveal.setUsage(THREE.DynamicDrawUsage)
  boxGeo.setAttribute("aReveal", reveal)
  const doms = new THREE.InstancedMesh(boxGeo, domMat, COUNT)
  doms.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  doms.castShadow = true
  doms.receiveShadow = true
  doms.frustumCulled = false
  {
    const col = new THREE.Color()
    for (let i = 0; i < COUNT; i++) {
      paint(chain.x[i], chain.z[i], col)
      doms.setColorAt(i, col)
    }
    doms.instanceColor!.needsUpdate = true
  }
  scene.add(doms)
  // The polished floor's reflection: the same boards upside down below it,
  // fading with depth, seen through the floor's own varnish.
  const mirrorMat = domMat.clone()
  mirrorMat.onBeforeCompile = (sh, r) => {
    domMat.onBeforeCompile(sh, r)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vDown;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vDown = -(modelMatrix * instanceMatrix * vec4(transformed, 1.0)).y;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vDown;")
      .replace("#include <opaque_fragment>", "outgoingLight *= 0.75 * smoothstep(0.0, 0.22, vDown) * exp(-max(vDown, 0.0) * 2.4);\n#include <opaque_fragment>")
  }
  mirrorMat.customProgramCacheKey = () => "topple-mirror"
  const mirror = new THREE.InstancedMesh(boxGeo, mirrorMat, COUNT)
  mirror.instanceMatrix = doms.instanceMatrix
  mirror.instanceColor = doms.instanceColor
  mirror.scale.y = -1
  mirror.frustumCulled = false
  scene.add(mirror)
  // Tiny per-board irregularity, so the rows are not machine perfect.
  const r = rng(5)
  const jitterYaw = new Float32Array(COUNT).map(() => (r() - 0.5) * 0.06)

  // ---- Post.
  const out = smoothOut(renderer)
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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.2 } })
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
    uFocus: { value: 50 },
    uAperture: { value: 120 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.16, 0.16, 0.17) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  const par = new THREE.Vector2()
  const ray = new THREE.Vector3()
  const look = new THREE.Vector3()
  const m4 = new THREE.Matrix4()
  const qy = new THREE.Quaternion()
  const qx = new THREE.Quaternion()
  const qv = new THREE.Quaternion()
  const pv = new THREE.Vector3()
  const sv = new THREE.Vector3(1, 1, 1)
  const off = new THREE.Vector3()
  const yAxis = new THREE.Vector3(0, 1, 0)
  const xAxis = new THREE.Vector3(1, 0, 0)
  let wasPressed = false
  let pressAt = 0
  let pressMouse: [number, number] = [0, 0]
  let dragging = false
  let lastInput = -99
  let rewindAt = -1
  let lastKnock = -99
  const rightAt = new Float32Array(COUNT).fill(-1)
  // Opens with the wave well on its way, so there is a picture to look at.
  chain.lay(OPEN)

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    finalMat.uniforms.uRes.value.set(w, h)
    finalMat.uniforms.uAperture.value = 120 * (sh / 900)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    const hfov = THREE.MathUtils.degToRad(46)
    const vfov = 2 * Math.atan(Math.tan(hfov / 2) / aspect)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(vfov), 26, 62)
    camera.updateProjectionMatrix()
  }

  function floorPoint(mx: number, my: number): [number, number] | null {
    ray.set(mx * 2 - 1, 1 - my * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    if (ray.y > -0.01) return null
    const t = -camera.position.y / ray.y
    return [camera.position.x + ray.x * t, camera.position.z + ray.z * t]
  }

  const hover = new THREE.Vector2(99, 99)
  let hoverOn = 0
  const tmp2 = new THREE.Vector2()
  let hoverT = 0

  function updateBoards() {
    const ra = reveal.array as Float32Array
    for (let i = 0; i < COUNT; i++) {
      qy.setFromAxisAngle(yAxis, chain.yaw[i] + jitterYaw[i])
      // Boards still standing rock a little as the hand passes over them.
      const near = (chain.x[i] - hover.x) ** 2 + (chain.z[i] - hover.y) ** 2
      const rock = near < 9 && chain.theta[i] < 0.01 ? 0.13 * hoverOn * Math.exp(-near * 0.6) * (0.75 + 0.25 * Math.sin(hoverT * 9 - i * 0.9)) : 0
      qx.setFromAxisAngle(xAxis, chain.theta[i] + rock)
      qv.copy(qy).multiply(qx)
      // The board pivots on its front bottom edge.
      off.set(0, H / 2, -T / 2).applyQuaternion(qv)
      pv.set(chain.x[i] + off.x, off.y, chain.z[i] + off.z)
      m4.compose(pv, qv, sv)
      doms.setMatrixAt(i, m4)
      ra[i] = THREE.MathUtils.smoothstep(chain.theta[i], 0.35, 1.25)
    }
    doms.instanceMatrix.needsUpdate = true
    reveal.needsUpdate = true
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  return {
    async prepare() {
      updateBoards()
      await compileFor(scene, camera, hdr)
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const q = new THREE.Mesh(fsQuad.geometry, mat)
        q.frustumCulled = false
        return compileFor(q, fsCam, rt)
      }
      await Promise.all([post(brightMat, bloomA), post(blurMat, bloomB), post(finalMat, out.target)])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const speed = inputs.controls.speed ?? 1
      const blur = inputs.controls.focus ?? 1

      // Camera: high and to one side, drifting slowly round; the spiral
      // sits right of centre so the lower left is bare floor.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      const kPar = 1 - Math.exp(-dt * 1.5)
      par.x += (inputs.mouse[0] - 0.5 - par.x) * kPar
      par.y += (inputs.mouse[1] - 0.5 - par.y) * kPar
      const orbit = -0.55 + Math.sin(t * 0.03) * 0.12 + par.x * 0.12
      const dist = 36 + tall * 5.5
      const elev = 0.52 + tall * 0.42 - par.y * 0.07
      look.set(-7.6 + tall * 7.2, 0, 2.9 + tall * 1.4)
      camera.position.set(look.x + Math.sin(orbit) * Math.cos(elev) * dist, Math.sin(elev) * dist, look.z + Math.cos(orbit) * Math.cos(elev) * dist)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      finalMat.uniforms.uFocus.value = camera.position.distanceTo(look) * 0.9
      finalMat.uniforms.uAperture.value = 130 * (hdr.height / 900) * blur

      // The hand: a tap knocks the board under it; press and drag over
      // fallen boards to stand them up again.
      const pressed = inputs.pressed ?? false
      const mx = inputs.mouse[0]
      const my = inputs.mouse[1]
      const over = (inputs.pointer ?? 0) > 0.05 ? floorPoint(mx, my) : null
      if (over) hover.lerp(tmp2.set(over[0], over[1]), hoverOn < 0.05 ? 1 : 1 - Math.exp(-dt * 16))
      hoverOn += ((over ? 1 : 0) - hoverOn) * (1 - Math.exp(-dt * 9))
      hoverT = t
      if (pressed && !wasPressed) {
        pressAt = t
        pressMouse = [mx, my]
        dragging = false
      }
      if (pressed) {
        lastInput = t
        rewindAt = -1
        if (Math.hypot(mx - pressMouse[0], my - pressMouse[1]) > 0.02 || t - pressAt > 0.35) dragging = true
        if (dragging) {
          const p = floorPoint(mx, my)
          if (p)
            for (let i = 0; i < COUNT; i++) {
              const d = (chain.x[i] - p[0]) ** 2 + (chain.z[i] - p[1]) ** 2
              if (d < 2.6 && chain.theta[i] > 0) chain.right(i)
            }
        }
      }
      if (!pressed && wasPressed && !dragging) {
        const p = floorPoint(mx, my)
        if (p) {
          const i = chain.nearest(p[0], p[1], 2.2)
          if (i >= 0) {
            chain.knock(i, 2.2)
            lastKnock = t
          }
        }
      }
      wasPressed = pressed

      // Left alone: knock the first board; once most have fallen, a while
      // later stand them all up again from the far end, and go again.
      const idle = t - lastInput
      if (idle > 2.5 && chain.fallen() === 0 && t - lastKnock > 1.5 && t > 0.8 && rewindAt < 0) {
        chain.knock(0, 2.4)
        lastKnock = t
      }
      if (idle > 6 && rewindAt < 0 && chain.fallen() > COUNT * 0.97 && t - lastKnock > 6) {
        rewindAt = t + 3.5
        for (let i = 0; i < COUNT; i++) rightAt[i] = rewindAt + (COUNT - 1 - i) * 0.0045
      }
      if (rewindAt > 0) {
        let left = 0
        for (let i = 0; i < COUNT; i++) {
          if (rightAt[i] > 0 && t >= rightAt[i]) {
            chain.right(i)
            rightAt[i] = -1
          }
          if (rightAt[i] > 0) left++
        }
        if (left === 0 && chain.fallen() === 0) {
          rewindAt = -1
          lastKnock = t
        }
      }

      // Physics in small steps.
      const g = 60 * speed
      const steps = 3
      for (let k = 0; k < steps; k++) chain.step(dt / steps, t, g)
      updateBoards()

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
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}


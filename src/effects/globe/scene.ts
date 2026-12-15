import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { Snow, groundY, type Roof } from "./snow"

/**
 * Snow Globe. A water-filled glass globe on a turned walnut base, on a desk by
 * a window on a snowy evening. Inside, a little village under snow with its
 * windows lit. Press and the globe comes up in your hand; shake it and the
 * snow swirls, then drifts back down onto the roofs while the swirl slowly
 * dies away.
 *
 * The glass is a transmissive sphere: three.js draws the opaque scene once
 * into a texture and the sphere refracts it, so the village is magnified and
 * the window behind is bent and flipped at the rim, as in a real globe. The
 * snow is simulated in the globe's frame: what moves the water is the change
 * in the globe's velocity, never the pointer itself.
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

// Depth of field with an in-focus band around the globe, so the glass stays
// crisp and the window behind goes to soft discs.
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tBloom;
uniform vec2 uTexel; uniform vec2 uRes; uniform float uTime;
uniform float uNear; uniform float uFar; uniform float uFocus; uniform float uAperture; uniform float uBand;
uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)); }
float coc(vec2 uv) {
  float z = viewZ(texture2D(tDepth, uv).x);
  return clamp(max(abs(1.0 / uFocus - 1.0 / z) - uBand, 0.0) * uAperture, 0.0, 22.0);
}
void main() {
  float c0 = coc(vUv);
  vec3 acc = texture2D(tScene, vUv).rgb;
  float wsum = 1.0;
  if (c0 > 0.35) {
    float ang = h(gl_FragCoord.xy) * 6.2831;
    for (int i = 0; i < 28; i++) {
      float fi = float(i) + 0.5;
      float r = sqrt(fi / 28.0) * c0;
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
  c = aces(c * 1.0);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.72, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

// Across the street through the window: a blue-hour sky, snowy rooftops with
// lit windows, sodium street lamps, and snow falling in three layers.
const OUTSIDE_FRAG = /* glsl */ `
uniform float uTime;
varying vec2 vP;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float h2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float roofAt(float x) {
  float i = floor(x / 7.0);
  float f = fract(x / 7.0);
  float base = 12.0 + 9.0 * h1(i);
  float gable = step(0.5, h1(i + 7.0)) * (1.0 - abs(f - 0.5) * 2.0) * 2.4;
  return base + gable;
}
void main() {
  vec2 p = vP;
  float sky = clamp((p.y + 4.0) / 40.0, 0.0, 1.0);
  vec3 col = mix(vec3(0.16, 0.2, 0.36), vec3(0.025, 0.045, 0.12), pow(sky, 0.7));
  // Houses across the street.
  float roof = roofAt(p.x);
  float bld = smoothstep(roof + 0.5, roof - 0.5, p.y);
  if (bld > 0.0) {
    vec3 skyC = col;
    float i = floor(p.x / 7.0);
    vec3 wall = mix(vec3(0.03, 0.032, 0.045), vec3(0.06, 0.045, 0.04), h1(i + 3.0));
    col = wall;
    // Snow lies along the roof line.
    col += vec3(0.12, 0.14, 0.2) * smoothstep(roof - 1.2, roof - 0.2, p.y);
    vec2 cell = vec2(p.x / 1.25, (p.y + 0.2) / 1.9);
    vec2 ci = floor(cell);
    vec2 cf = fract(cell);
    vec2 wd = abs(cf - 0.5) - vec2(0.24, 0.3);
    float inWin = 1.0 - smoothstep(-0.12, 0.14, max(wd.x, wd.y));
    float lit = step(0.76, h2(ci + 11.0)) * step(p.y, roof - 1.4);
    vec3 warm = mix(vec3(2.2, 1.2, 0.45), vec3(1.6, 1.25, 0.8), h2(ci + 5.0)) * (0.25 + 0.45 * h2(ci + 2.0));
    col = mix(col, mix(vec3(0.03, 0.045, 0.08), warm, lit), inWin * smoothstep(roof - 0.6, roof - 1.6, p.y));
    col = mix(skyC, col, bld);
  }
  // Street lamps below.
  for (int k = 0; k < 4; k++) {
    float fk = float(k);
    vec2 c = vec2(-30.0 + fk * 20.0 + h1(fk) * 6.0, 4.0 + h1(fk + 9.0) * 2.0);
    float d = length(p - c);
    col += vec3(5.0, 3.0, 1.1) * exp(-d * d * 14.0) + vec3(0.25, 0.15, 0.05) * exp(-d * 0.45);
  }
  // Falling snow, lit by the lamps.
  for (int l = 0; l < 3; l++) {
    float fl = float(l);
    float sz = 1.6 - fl * 0.4;
    vec2 q = p / sz + vec2(sin(uTime * 0.4 + fl) * 0.6, uTime * (1.2 - fl * 0.25));
    q.x += sin(q.y * 0.35 + fl * 2.0) * 0.5;
    vec2 qi = floor(q);
    vec2 qf = fract(q) - 0.5;
    float o = h2(qi + fl * 17.0);
    vec2 j = vec2(h2(qi + 3.1), h2(qi + 7.7)) - 0.5;
    float d = length(qf - j * 0.6);
    col += vec3(0.55, 0.58, 0.66) * step(0.55, o) * exp(-d * d * 90.0) * 0.8 * (0.6 + fl * 0.2);
  }
  gl_FragColor = vec4(col, 1.0);
}
`

function walnutTexture() {
  const c = document.createElement("canvas")
  c.width = 1024
  c.height = 512
  const g = c.getContext("2d")!
  g.fillStyle = "#3a2216"
  g.fillRect(0, 0, 1024, 512)
  let s = 7
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  // Long grain lines along the board with wandering cathedral figure.
  for (let i = 0; i < 520; i++) {
    const y0 = rnd() * 512
    const amp = 4 + rnd() * 18
    const freq = 0.002 + rnd() * 0.006
    const ph = rnd() * 6.28
    const dark = rnd() < 0.6
    g.strokeStyle = dark ? `rgba(18,9,5,${0.12 + rnd() * 0.28})` : `rgba(120,70,40,${0.05 + rnd() * 0.12})`
    g.lineWidth = 0.6 + rnd() * 2.6
    g.beginPath()
    for (let x = -10; x <= 1034; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3.1 + ph * 2) * amp * 0.2
      if (x === -10) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  }
  // Pores.
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(10,5,2,${0.2 + rnd() * 0.3})`
    g.fillRect(rnd() * 1024, rnd() * 512, 1.5 + rnd() * 3, 0.7)
  }
  // Boards.
  for (let y = 0; y < 512; y += 128) {
    g.fillStyle = "rgba(8,4,2,0.7)"
    g.fillRect(0, y, 1024, 1.5)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/** Plaster with a little unevenness, a lit window texture for the houses. */
function windowTexture() {
  const c = document.createElement("canvas")
  c.width = 128
  c.height = 128
  const g = c.getContext("2d")!
  g.fillStyle = "#000"
  g.fillRect(0, 0, 128, 128)
  const grd = g.createRadialGradient(64, 70, 4, 64, 64, 70)
  grd.addColorStop(0, "#fff0c8")
  grd.addColorStop(1, "#d98a3a")
  g.fillStyle = grd
  g.fillRect(14, 10, 100, 108)
  // Glazing bars and a curtain edge.
  g.fillStyle = "#2a1a10"
  g.fillRect(61, 10, 6, 108)
  g.fillRect(14, 58, 100, 6)
  g.fillStyle = "rgba(120,30,20,0.55)"
  g.fillRect(14, 10, 16, 108)
  g.fillRect(98, 10, 16, 108)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** A gabled roof as a prism with overhang, ridge along x. */
function roofGeometry(w: number, d: number, rise: number, over: number) {
  const hw = w / 2 + over
  const hd = d / 2 + over
  const th = 0.012
  const shape = new THREE.Shape()
  shape.moveTo(-hd, 0)
  shape.lineTo(0, rise)
  shape.lineTo(hd, 0)
  shape.lineTo(hd, -th)
  shape.lineTo(0, rise - th * 1.4)
  shape.lineTo(-hd, -th)
  shape.closePath()
  const g = new THREE.ExtrudeGeometry(shape, { depth: hw * 2, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 })
  g.translate(0, 0, -hw)
  g.rotateY(Math.PI / 2)
  return g
}

/** A fir: three snow-laden tiers on a short trunk, coloured per vertex. */
function firGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const paint = (g: THREE.BufferGeometry, fn: (y: number, x: number, z: number) => [number, number, number]) => {
    const p = g.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) col.set(fn(p.getY(i), p.getX(i), p.getZ(i)), i * 3)
    g.setAttribute("color", new THREE.BufferAttribute(col, 3))
    return g
  }
  const trunk = new THREE.CylinderGeometry(0.012, 0.016, 0.08, 6)
  trunk.translate(0, 0.04, 0)
  parts.push(paint(trunk, () => [0.12, 0.07, 0.04]))
  // Five boughs, each a cone with a ragged, drooping hem and snow on its top.
  const tiers = [
    [0.105, 0.12, 0.05],
    [0.088, 0.11, 0.1],
    [0.07, 0.1, 0.15],
    [0.052, 0.09, 0.2],
    [0.034, 0.085, 0.25],
  ]
  tiers.forEach(([r, hgt, y], ti) => {
    const cone = new THREE.ConeGeometry(r, hgt, 18, 3)
    const p = cone.attributes.position
    for (let i = 0; i < p.count; i++) {
      const yy = p.getY(i)
      const k = (hgt / 2 - yy) / hgt // 0 at the tip, 1 at the hem
      const a = Math.atan2(p.getZ(i), p.getX(i))
      const rag = 1 + 0.16 * k * Math.sin(a * 9 + ti * 1.7) + 0.08 * k * Math.sin(a * 23 + ti)
      p.setX(i, p.getX(i) * rag)
      p.setZ(i, p.getZ(i) * rag)
      p.setY(i, yy - 0.018 * k * k * (0.5 + 0.5 * Math.sin(a * 9 + ti * 1.7)))
    }
    cone.translate(0, y + hgt / 2, 0)
    parts.push(
      paint(cone, (yy, x, z) => {
        const k = (yy - y) / hgt
        const n = Math.sin(x * 160 + ti) * Math.sin(z * 150) + 0.5 * Math.sin((x + z) * 310)
        const snow = THREE.MathUtils.smoothstep(k + n * 0.1, 0.3, 0.5)
        const sh = 0.75 + 0.25 * k
        return [(0.03 + snow * 0.84) * sh, (0.085 + snow * 0.8) * sh, (0.05 + snow * 0.88) * sh]
      })
    )
  })
  const g = mergeGeometries(parts.map((x) => x.toNonIndexed()))!
  g.computeVertexNormals()
  return g
}

export default function createGlobe(canvas: HTMLCanvasElement): ThreeScene {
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
  renderer.transmissionResolutionScale = 1

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.3, 120)

  // ---- Environment for reflections: a dark room, the window, the lamp.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  const room = new THREE.Mesh(new THREE.BoxGeometry(14, 8, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.025, 0.022, 0.024), side: THREE.BackSide }))
  room.position.y = 2
  envScene.add(room)
  const winCard = new THREE.Mesh(new THREE.PlaneGeometry(9, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.16, 0.22, 0.42) }))
  winCard.position.set(0, 3, -6.9)
  envScene.add(winCard)
  for (const x of [-2.3, 0, 2.3]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 5), new THREE.MeshBasicMaterial({ color: 0x050505 }))
    bar.position.set(x, 3, -6.85)
    envScene.add(bar)
  }
  const transom = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.16), new THREE.MeshBasicMaterial({ color: 0x050505 }))
  transom.position.set(0, 4.2, -6.85)
  envScene.add(transom)
  const lampCard = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.5, 4) }))
  lampCard.position.set(-4.6, 5.2, 3.6)
  lampCard.lookAt(0, 1, 0)
  envScene.add(lampCard)
  // A second window behind the viewer: the arc it makes on the glass sells it.
  const backWin = new THREE.Mesh(new THREE.PlaneGeometry(5, 3.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.35, 2.0) }))
  backWin.position.set(2.5, 3.4, 6.9)
  backWin.rotation.y = Math.PI
  envScene.add(backWin)
  for (const x of [1.7, 3.3]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 3.2), new THREE.MeshBasicMaterial({ color: 0x040404 }))
    bar.position.set(x, 3.4, 6.85)
    bar.rotation.y = Math.PI
    envScene.add(bar)
  }
  const deskCard = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.045, 0.025) }))
  deskCard.rotation.x = -Math.PI / 2
  deskCard.position.y = -1.9
  envScene.add(deskCard)
  const env = pmrem.fromScene(envScene, 0.015).texture
  scene.environment = env
  envScene.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
    ;(m.material as THREE.Material | undefined)?.dispose()
  })

  // ---- Lights: a warm desk lamp raking from the left, cool window light behind.
  const lamp = new THREE.SpotLight(new THREE.Color(1.0, 0.78, 0.52), 150, 0, 0.62, 1, 2)
  lamp.position.set(-3.4, 4.4, 2.6)
  lamp.target.position.set(-0.4, 0.5, 0.3)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(1024, 1024)
  lamp.shadow.camera.near = 2.5
  lamp.shadow.camera.far = 11
  lamp.shadow.bias = -0.0004
  lamp.shadow.normalBias = 0.015
  lamp.shadow.radius = 4
  scene.add(lamp, lamp.target)
  const back = new THREE.DirectionalLight(new THREE.Color(0.45, 0.6, 1.0), 0.55)
  back.position.set(0.5, 3, -6)
  scene.add(back)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.18, 0.22, 0.34), new THREE.Color(0.08, 0.05, 0.03), 0.35))

  // ---- Room: walnut desk, the wall with a big window, the street outside.
  const wood = walnutTexture()
  const desk = new THREE.Mesh(
    new THREE.PlaneGeometry(22, 11),
    new THREE.MeshStandardMaterial({ map: wood, color: new THREE.Color(0.85, 0.8, 0.78), roughness: 0.42, metalness: 0, envMapIntensity: 0.7 })
  )
  {
    const uv = desk.geometry.attributes.uv as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4.5, uv.getY(i) * 4.5)
  }
  desk.rotation.x = -Math.PI / 2
  desk.position.z = 1
  desk.receiveShadow = true
  scene.add(desk)

  const WZ = -4.5
  const wallShape = new THREE.Shape()
  wallShape.moveTo(-14, -1)
  wallShape.lineTo(14, -1)
  wallShape.lineTo(14, 10)
  wallShape.lineTo(-14, 10)
  wallShape.closePath()
  const hole = new THREE.Path()
  hole.moveTo(-4.6, 0.3)
  hole.lineTo(-4.6, 5.8)
  hole.lineTo(4.6, 5.8)
  hole.lineTo(4.6, 0.3)
  hole.closePath()
  wallShape.holes.push(hole)
  const paint = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.2, 0.21, 0.24), roughness: 0.85 })
  const wall = new THREE.Mesh(new THREE.ShapeGeometry(wallShape), paint)
  wall.position.z = WZ
  scene.add(wall)
  const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.62, 0.6, 0.56), roughness: 0.55 })
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = frameMat) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)
    b.position.set(x, y, z)
    scene.add(b)
    return b
  }
  box(9.6, 0.08, 0.42, 0, 0.26, WZ + 0.12) // sill
  for (const x of [-4.55, -2.3, 0, 2.3, 4.55]) box(0.1, 5.5, 0.12, x, 3.05, WZ - 0.1)
  box(9.2, 0.1, 0.12, 0, 4.25, WZ - 0.1)
  box(9.2, 0.1, 0.12, 0, 5.75, WZ - 0.1)
  box(9.2, 0.1, 0.12, 0, 0.35, WZ - 0.1)

  const outMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vP; void main() { vP = position.xy + vec2(0.0, 4.5); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: OUTSIDE_FRAG,
  })
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(170, 80), outMat)
  outside.position.set(0, 4.5, -60)
  scene.add(outside)

  // ---- The globe: a group so lifting and tilting moves everything inside.
  const globe = new THREE.Group()
  scene.add(globe)
  const C_Y = 1.12 // centre of the glass above the desk
  const inner = new THREE.Group()
  inner.position.y = C_Y
  globe.add(inner)

  // Turned walnut base, lacquered, with a brass collar holding the glass.
  const prof = [
    [0, 0],
    [1.0, 0],
    [1.04, 0.012],
    [1.05, 0.05],
    [1.03, 0.09],
    [0.98, 0.11],
    [0.95, 0.15],
    [0.9, 0.24],
    [0.87, 0.34],
    [0.87, 0.4],
    [0.9, 0.43],
    [0.9, 0.46],
    [0.5, 0.46],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const baseMat = new THREE.MeshPhysicalMaterial({
    map: wood,
    color: new THREE.Color(0.9, 0.62, 0.5),
    roughness: 0.38,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 0.9,
  })
  const base = new THREE.Mesh(new THREE.LatheGeometry(prof, 96), baseMat)
  base.castShadow = true
  base.receiveShadow = true
  globe.add(base)
  const brass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.89, 0.72, 0.36), metalness: 1, roughness: 0.28, envMapIntensity: 1.3 })
  const collarProf = [
    [0.8, 0.44],
    [0.88, 0.44],
    [0.9, 0.46],
    [0.9, 0.53],
    [0.87, 0.56],
    [0.81, 0.57],
  ].map(([r, y]) => new THREE.Vector2(r, y))
  const collar = new THREE.Mesh(new THREE.LatheGeometry(collarProf, 96), brass)
  collar.castShadow = true
  globe.add(collar)

  // Glass: refracts the opaque scene drawn once into a texture.
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    metalness: 0,
    roughness: 0.0,
    transmission: 1,
    ior: 1.5,
    thickness: 0.6,
    attenuationColor: new THREE.Color(0.9, 0.96, 1.0),
    attenuationDistance: 5,
    specularIntensity: 1,
    envMapIntensity: 2.6,
  })
  const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 96, 0, Math.PI * 2, 0, Math.PI * 0.8), glassMat)
  inner.add(glass)

  // Snowy mound.
  const SEG = 72
  const RINGS = 28
  const gp: number[] = []
  const gi: number[] = []
  for (let r = 0; r <= RINGS; r++) {
    const rr = (r / RINGS) * 0.8
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2
      const x = Math.cos(a) * rr
      const z = Math.sin(a) * rr
      gp.push(x, groundY(x, z), z)
    }
  }
  for (let r = 0; r < RINGS; r++)
    for (let s = 0; s < SEG; s++) {
      const a = r * SEG + s
      const b = r * SEG + ((s + 1) % SEG)
      gi.push(a, b, a + SEG, b, b + SEG, a + SEG)
    }
  const groundGeo = new THREE.BufferGeometry()
  groundGeo.setAttribute("position", new THREE.Float32BufferAttribute(gp, 3))
  groundGeo.setIndex(gi)
  groundGeo.computeVertexNormals()
  const snowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.9, 0.97), roughness: 0.8, envMapIntensity: 0.6 })
  snowMat.onBeforeCompile = (sh) => {
    // Sparkle: a few facets catch the lamp.
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLP;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  vLP = position;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLP;\nfloat gh(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }")
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  {
    vec3 cell = floor(vLP * 420.0);
    float g = gh(cell);
    float glint = step(0.985, g) * pow(max(dot(normal, normalize(vec3(-0.3, 0.6, 0.5) - normalize(vViewPosition))), 0.0), 6.0);
    totalEmissiveRadiance += vec3(1.6, 1.4, 1.1) * glint;
  }`
      )
  }
  const ground = new THREE.Mesh(groundGeo, snowMat)
  ground.receiveShadow = true
  ground.castShadow = true
  inner.add(ground)
  // The seam between the snow and the collar: a dark ring of shadow.
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.018, 8, 96), new THREE.MeshStandardMaterial({ color: 0x8a8f99, roughness: 0.9 }))
  lip.rotation.x = Math.PI / 2
  lip.position.y = -0.6
  inner.add(lip)

  // ---- The village.
  const roofs: Roof[] = []
  const winTex = windowTexture()
  const winMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 2.4, roughness: 0.4 })
  const snowRoof = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.9, 0.93, 0.98), roughness: 0.75 })
  const timber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.18, 0.1, 0.06), roughness: 0.8 })
  const wallCols = [
    [0.62, 0.22, 0.16],
    [0.78, 0.6, 0.32],
    [0.85, 0.82, 0.74],
    [0.32, 0.42, 0.52],
    [0.55, 0.34, 0.22],
  ]
  const winGeo = new THREE.PlaneGeometry(1, 1)
  const addWin = (parent: THREE.Object3D, x: number, y: number, z: number, w: number, h: number, ry = 0) => {
    const m = new THREE.Mesh(winGeo, winMat)
    m.position.set(x, y, z)
    m.scale.set(w, h, 1)
    m.rotation.y = ry
    parent.add(m)
  }
  const house = (x: number, z: number, rot: number, w: number, d: number, hgt: number, col: number) => {
    const g = new THREE.Group()
    const yb = groundY(x, z) - 0.02
    g.position.set(x, yb, z)
    g.rotation.y = rot
    const c = wallCols[col]
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), new THREE.MeshStandardMaterial({ color: new THREE.Color(c[0], c[1], c[2]), roughness: 0.85 }))
    body.position.y = hgt / 2
    body.castShadow = body.receiveShadow = true
    g.add(body)
    const rise = d * 0.42
    const roof = new THREE.Mesh(roofGeometry(w, d, rise, 0.018), snowRoof)
    roof.position.y = hgt
    roof.castShadow = roof.receiveShadow = true
    g.add(roof)
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.07, 0.025), timber)
    chim.position.set(w * 0.25, hgt + rise * 0.7, -d * 0.18)
    chim.castShadow = true
    g.add(chim)
    // Front: door and two lit windows; sides one window each.
    const fz = d / 2 + 0.002
    addWin(g, -w * 0.25, hgt * 0.58, fz, w * 0.2, hgt * 0.26)
    addWin(g, w * 0.25, hgt * 0.58, fz, w * 0.2, hgt * 0.26)
    const door = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.16, hgt * 0.36), timber)
    door.position.set(0, hgt * 0.18 + 0.02, fz)
    g.add(door)
    addWin(g, w / 2 + 0.002, hgt * 0.55, 0, d * 0.22, hgt * 0.24, Math.PI / 2)
    addWin(g, -w / 2 - 0.002, hgt * 0.55, 0, d * 0.22, hgt * 0.24, -Math.PI / 2)
    inner.add(g)
    roofs.push({ x, z, hx: (w / 2 + 0.018), hz: d / 2 + 0.018, top: yb + hgt, ridge: rise, rot })
  }
  house(-0.36, 0.12, 0.35, 0.17, 0.14, 0.12, 0)
  house(0.38, 0.18, -0.4, 0.16, 0.13, 0.11, 1)
  house(-0.2, -0.38, 0.12, 0.15, 0.13, 0.13, 3)
  house(0.43, -0.2, -0.7, 0.14, 0.12, 0.1, 4)
  house(0.02, 0.38, 0.05, 0.13, 0.11, 0.09, 2)

  // The church: nave, tower, spire, a lit rose window.
  {
    const x = 0.08, z = -0.12, rot = -0.15
    const g = new THREE.Group()
    const yb = groundY(x, z) - 0.02
    g.position.set(x, yb, z)
    g.rotation.y = rot
    const stone = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.76, 0.68), roughness: 0.9 })
    const nave = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.15, 0.28), stone)
    nave.position.set(0, 0.075, -0.04)
    nave.castShadow = nave.receiveShadow = true
    g.add(nave)
    const nroof = new THREE.Mesh(roofGeometry(0.28, 0.17, 0.08, 0.015), snowRoof)
    nroof.rotation.y = Math.PI / 2
    nroof.position.set(0, 0.15, -0.04)
    nroof.castShadow = true
    g.add(nroof)
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.3, 0.09), stone)
    tower.position.set(0, 0.15, 0.13)
    tower.castShadow = tower.receiveShadow = true
    g.add(tower)
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.2, 4), snowRoof)
    spire.position.set(0, 0.4, 0.13)
    spire.rotation.y = Math.PI / 4
    spire.castShadow = true
    g.add(spire)
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.05, 0.006), brass)
    cross.position.set(0, 0.52, 0.13)
    g.add(cross)
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.006), brass)
    arm.position.set(0, 0.53, 0.13)
    g.add(arm)
    addWin(g, 0, 0.21, 0.177, 0.04, 0.06)
    addWin(g, 0, 0.08, 0.177, 0.035, 0.07)
    addWin(g, 0.087, 0.08, -0.04, 0.12, 0.05, Math.PI / 2)
    addWin(g, -0.087, 0.08, -0.04, 0.12, 0.05, -Math.PI / 2)
    inner.add(g)
    roofs.push({ x, z: z - 0.04, hx: 0.1, hz: 0.155, top: yb + 0.15, ridge: 0.08, rot: rot + Math.PI / 2 })
    roofs.push({ x: x + Math.sin(rot) * 0.13, z: z + Math.cos(rot) * 0.13, hx: 0.05, hz: 0.05, top: yb + 0.3, ridge: 0.15, rot })
  }

  // Firs round the edge of the mound, and a few in the village.
  const firGeo = firGeometry()
  const firMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })
  const firSpots: [number, number, number][] = []
  {
    let s = 3
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rnd() * 0.15
      const rr = 0.6 + rnd() * 0.12
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr
      // Leave the front open so the village shows.
      if (z > 0.35 && Math.abs(x) < 0.4) continue
      firSpots.push([x, z, 0.8 + rnd() * 0.6])
    }
    firSpots.push([-0.08, 0.2, 0.7], [0.22, -0.42, 0.9], [-0.48, -0.2, 1.1], [0.25, 0.4, 0.6])
  }
  const firs = new THREE.InstancedMesh(firGeo, firMat, firSpots.length)
  {
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    firSpots.forEach(([x, z, k], i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), i * 2.1)
      m.compose(new THREE.Vector3(x, groundY(x, z) - 0.01, z), q, new THREE.Vector3(k, k * (0.9 + (i % 3) * 0.12), k))
      firs.setMatrixAt(i, m)
    })
  }
  firs.castShadow = firs.receiveShadow = true
  inner.add(firs)

  // A street lamp by the church, with its pool of light on the snow.
  {
    const x = -0.12, z = 0.16
    const y = groundY(x, z)
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, 0.16, 6), timber)
    post.position.set(x, y + 0.08, z)
    inner.add(post)
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 1.8) }))
    bulb.position.set(x, y + 0.17, z)
    inner.add(bulb)
    const pl = new THREE.PointLight(new THREE.Color(1, 0.7, 0.35), 0.12, 0.5, 2)
    pl.position.copy(bulb.position)
    inner.add(pl)
  }

  // ---- Snow: instanced flakes, plus some silver glitter.
  const snow = new Snow(4200, roofs)
  const NGLIT = Math.floor(snow.n * 0.16)
  const NFLAKE = snow.n - NGLIT
  const flakeGeo = new THREE.CircleGeometry(1, 6)
  const flakes = new THREE.InstancedMesh(
    flakeGeo,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.96, 1), emissive: new THREE.Color(0.1, 0.11, 0.13), roughness: 0.6, side: THREE.DoubleSide }),
    NFLAKE
  )
  const glitter = new THREE.InstancedMesh(
    flakeGeo,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.92, 0.85), metalness: 1, roughness: 0.18, side: THREE.DoubleSide, envMapIntensity: 2.2 }),
    NGLIT
  )
  flakes.frustumCulled = glitter.frustumCulled = false
  inner.add(flakes, glitter)

  // Contact pool under the base.
  const poolTex = (() => {
    const c = document.createElement("canvas")
    c.width = c.height = 128
    const g = c.getContext("2d")!
    const grd = g.createRadialGradient(64, 64, 20, 64, 64, 64)
    grd.addColorStop(0, "rgba(0,0,0,0.9)")
    grd.addColorStop(0.75, "rgba(0,0,0,0.5)")
    grd.addColorStop(1, "rgba(0,0,0,0)")
    g.fillStyle = grd
    g.fillRect(0, 0, 128, 128)
    return new THREE.CanvasTexture(c)
  })()
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, color: 0x000000 })
  poolMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "diffuseColor.a *= texture2D(map, vMapUv).a;")
  }
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 2.5), poolMat)
  pool.rotation.x = -Math.PI / 2
  pool.position.y = 0.003
  scene.add(pool)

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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.6 } })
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
    uFocus: { value: 5 },
    uAperture: { value: 60 },
    uBand: { value: 0.04 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.04, 0.05, 0.08) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  const par = new THREE.Vector2()
  const look = new THREE.Vector3()
  const ray = new THREE.Vector3()
  const hand = new THREE.Vector3()
  const grab = new THREE.Vector3()
  const gPos = new THREE.Vector3()
  const gVel = new THREE.Vector3()
  const gPrevVel = new THREE.Vector3()
  const target = new THREE.Vector3()
  const tilt = new THREE.Vector2()
  const tiltVel = new THREE.Vector2()
  const tmp = new THREE.Vector3()
  const qInv = new THREE.Quaternion()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const sc = new THREE.Vector3()
  const pos3 = new THREE.Vector3()
  const axis = new THREE.Vector3()
  let wasPressed = false
  let held = 0
  let lastInput = -99
  let idleShakeAt = 9
  let idleShake = -1
  // The globe has just been shaken when the page opens.
  snow.energy = 0.7
  snow.swirl[1] = 0.6
  snow.swirl[2] = 0.35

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
    // Keep the globe a good size on every screen: at least 33 degrees across.
    const tallR = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.25)
    const hfov = THREE.MathUtils.degToRad(46 - tallR * 23)
    const vfovFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect))
    camera.fov = Math.max(31, vfovFromH)
    camera.updateProjectionMatrix()
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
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
      const vigour = inputs.controls.vigour ?? 1
      const blur = inputs.controls.focus ?? 1
      outMat.uniforms.uTime.value = t

      // Camera: a little above the desk, the globe right of centre on wide
      // screens and high in the frame on tall ones.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.25)
      const kPar = 1 - Math.exp(-dt * 1.5)
      par.x += (inputs.mouse[0] - 0.5 - par.x) * kPar
      par.y += (inputs.mouse[1] - 0.5 - par.y) * kPar
      camera.position.set(0.3 + par.x * 0.35, 2.15 + par.y * 0.2 + tall * 0.2, 6.3 + tall * 0.5)
      look.set(-1.05 * (1 - tall) + par.x * 0.15, 1.1 - tall * 0.05, 0)
      camera.lookAt(look)
      camera.updateMatrixWorld()

      // The hand, on the vertical plane through the globe.
      ray.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2, 0.5).unproject(camera).sub(camera.position).normalize()
      hand.copy(camera.position).addScaledVector(ray, -camera.position.z / ray.z)
      const pressed = inputs.pressed ?? false
      if (pressed || (inputs.pointer ?? 0) > 0.05) lastInput = t
      if (pressed && !wasPressed) {
        grab.copy(gPos).sub(hand)
        held = 0
        idleShake = -1
      }
      wasPressed = pressed

      // Idle: give it a shake now and then once the snow has mostly settled.
      if (!pressed && t - lastInput > 6 && t > idleShakeAt && idleShake < 0 && snow.airborne() < 0.25) idleShake = 0
      if (idleShake >= 0) {
        idleShake += dt
        if (idleShake > 1.6) {
          idleShake = -1
          idleShakeAt = t + 14
        }
      }

      // Where the globe wants to be: in your hand while pressed, lifted a
      // little; back on the desk otherwise.
      if (pressed) {
        held += dt
        target.copy(hand).add(grab)
        target.y += 0.35 * Math.min(1, held / 0.18)
        target.x = THREE.MathUtils.clamp(target.x, -1.7, 1.7)
        target.y = THREE.MathUtils.clamp(target.y, 0, 1.5)
        target.z = 0
      } else if (idleShake >= 0) {
        const k = Math.sin(Math.min(1, idleShake / 1.6) * Math.PI)
        target.set(Math.sin(idleShake * 19) * 0.22 * k, 0.22 * k + Math.abs(Math.sin(idleShake * 19)) * 0.05 * k, 0)
      } else target.set(0, 0, 0)

      // Spring toward it: stiff while held, so a shake follows the hand.
      gPrevVel.copy(gVel)
      const sub = 4
      const hdt = dt / sub
      const kS = pressed || idleShake >= 0 ? 260 : 70
      const cS = 2 * Math.sqrt(kS) * (pressed ? 0.75 : 0.95)
      for (let i = 0; i < sub; i++) {
        tmp.subVectors(target, gPos).multiplyScalar(kS).addScaledVector(gVel, -cS)
        gVel.addScaledVector(tmp, hdt)
        gPos.addScaledVector(gVel, hdt)
        if (gPos.y < 0) {
          gPos.y = 0
          if (gVel.y < 0) gVel.y = 0
        }
      }
      // Tilt with the motion, like a globe swung by its base.
      const tx = THREE.MathUtils.clamp(-gVel.x * 0.09, -0.4, 0.4) * (gPos.y > 0.01 ? 1 : 0.2)
      const tz = THREE.MathUtils.clamp(gVel.y * 0.04, -0.2, 0.2) * (gPos.y > 0.01 ? 1 : 0.2)
      tiltVel.x += ((tx - tilt.x) * 90 - tiltVel.x * 12) * dt
      tiltVel.y += ((tz - tilt.y) * 90 - tiltVel.y * 12) * dt
      tilt.x += tiltVel.x * dt
      tilt.y += tiltVel.y * dt
      globe.position.copy(gPos)
      globe.rotation.set(tilt.y, 0, tilt.x)
      globe.updateMatrixWorld()
      pool.position.x = gPos.x
      pool.position.z = gPos.z
      const lift = THREE.MathUtils.clamp(gPos.y / 0.6, 0, 1)
      pool.scale.setScalar(1 + lift * 0.8)
      poolMat.opacity = 0.75 * (1 - lift * 0.85)

      // What the water feels: the change in the globe's velocity, in its frame.
      tmp.subVectors(gVel, gPrevVel).multiplyScalar(vigour)
      qInv.copy(globe.quaternion).invert()
      tmp.applyQuaternion(qInv)
      const dv = [tmp.x, tmp.y, tmp.z]
      const down = tmp.set(0, -1, 0).applyQuaternion(qInv)
      snow.step(dt, t, dv, down.x, down.y, down.z)

      // Flakes: tiny plates tumbling as they fall, lying flat once settled.
      for (let i = 0; i < snow.n; i++) {
        const o = i * 3
        pos3.set(snow.p[o], snow.p[o + 1], snow.p[o + 2])
        if (snow.rest[i]) q.setFromAxisAngle(axis.set(1, 0, 0), -Math.PI / 2 + (snow.axis[o] - 0.5) * 0.4)
        else q.setFromAxisAngle(axis.set(snow.axis[o], snow.axis[o + 1], snow.axis[o + 2]), snow.ang[i])
        const glit = i >= NFLAKE
        const s = glit ? 0.007 + (i % 5) * 0.0008 : 0.0055 + ((i * 7) % 11) * 0.0008
        sc.set(s, s, s)
        m4.compose(pos3, q, sc)
        if (glit) glitter.setMatrixAt(i - NFLAKE, m4)
        else flakes.setMatrixAt(i, m4)
      }
      flakes.instanceMatrix.needsUpdate = true
      glitter.instanceMatrix.needsUpdate = true

      tmp.set(0, C_Y, 0).applyMatrix4(globe.matrixWorld)
      finalMat.uniforms.uFocus.value = camera.position.distanceTo(tmp)
      finalMat.uniforms.uAperture.value = 100 * (hdr.height / 900) * blur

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
      for (const tex of [wood, winTex, poolTex, env]) tex.dispose()
      pmrem.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}

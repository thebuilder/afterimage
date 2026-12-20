import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { createTypewriterSound } from "./sound"

/**
 * Carriage Return. A red enamel portable typewriter on a green leather desk
 * blotter under a lamp, a sheet of paper in it. Left alone it types a few
 * lines by itself, key by key: the key goes down, its type bar flies up out
 * of the basket and strikes the paper through the ribbon, the letter appears
 * in ink, and the carriage steps one space left; near the end of a line the
 * bell rings and the carriage runs back as the paper feeds up a line. Tap
 * the keys and it types your letters instead; the space bar spaces, the
 * RETURN key or the chrome lever on the left returns the carriage.
 *
 * Units are centimetres. The text lives on a canvas the size of the sheet;
 * each strike stamps one glyph with a little unevenness of ink and position,
 * and the sheet's texture offset feeds it up line by line, so the typed
 * lines rise up the paper the way they do on a real machine.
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
  c += texture2D(tBloom, vUv).rgb * 0.1;
  c = aces(c * 0.95);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.7, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL;", "ZXCVBNM,.?"]
const KEYS = ROWS.join("")
const FONT = '"Courier New", Courier, "Courier Prime", "Nimbus Mono PS", "Liberation Mono", monospace'

// Original lines for the machine to type by itself.
const POEM = [
  "Dear reader,",
  "the lamp is on and the ribbon is fresh.",
  "Every key you press lands for good:",
  "no undo, only the next letter.",
  "So type slowly. Leave a space.",
  "Let the bell tell you when to turn.",
]

// The sheet.
const PAPER_W = 21.6
const PX_PER_CM = 1024 / PAPER_W
const CW = 0.42 // character pitch
const LH = 0.78 // line pitch
const MARGIN = 2.2
const COLS = Math.floor((PAPER_W - MARGIN * 2) / CW)
const CANVAS_H = 2048
const SHEET_CM = CANVAS_H / PX_PER_CM
const TOP = 3.2 // cm from the top of the sheet to the first line
const LINES = Math.floor((SHEET_CM - TOP - 2) / LH)

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap

  const MX = 5 // the machine sits a little right, leaving the lower left calm
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.02, 0.025, 0.02)
  const camera = new THREE.PerspectiveCamera(30, 16 / 9, 5, 600)

  // ---- The room the enamel and chrome reflect: a dim study, the lamp
  // shade glowing to the left, a tall window to the right.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0.03, 0.03, 0.028)
  const envGeo: THREE.BufferGeometry[] = []
  const card = (w: number, h: number, c: [number, number, number], pos: [number, number, number]) => {
    const geo = new THREE.PlaneGeometry(w, h)
    envGeo.push(geo)
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }))
    m.position.set(...pos)
    m.lookAt(0, 0, 0)
    envScene.add(m)
  }
  card(3, 2, [7, 5.2, 3.2], [-4, 5, 2])
  card(2.2, 5, [1.6, 1.9, 2.3], [7, 3, -2])
  card(2.2, 5, [1.4, 1.7, 2.1], [7, 3, 1.5])
  card(20, 20, [0.04, 0.07, 0.05], [0, -3, 0])
  card(12, 8, [0.12, 0.1, 0.08], [0, 3, -8])
  const env = pmrem.fromScene(envScene, 0.02).texture
  pmrem.dispose()
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose()
  })
  for (const g of envGeo) g.dispose()

  // ---- Light: a warm desk lamp from the left, cool window light from the right.
  const lamp = new THREE.DirectionalLight(new THREE.Color(1.0, 0.8, 0.58), 4.2)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(2048, 2048)
  {
    const sc = lamp.shadow.camera
    sc.left = -45
    sc.right = 45
    sc.top = 45
    sc.bottom = -45
    sc.near = 10
    sc.far = 200
  }
  lamp.shadow.bias = -0.0004
  lamp.shadow.normalBias = 0.03
  lamp.position.set(-38, 62, 26)
  lamp.target.position.set(2, 0, 0)
  scene.add(lamp, lamp.target)
  const win = new THREE.DirectionalLight(new THREE.Color(0.65, 0.78, 1.0), 0.9)
  win.position.set(50, 30, -20)
  scene.add(win)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.45, 0.5, 0.6), new THREE.Color(0.08, 0.1, 0.07), 0.25))

  // ---- The desk: walnut, with a green leather blotter in brass corners.
  const deskMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, envMap: env, envMapIntensity: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3 })
  deskMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vDW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vDW;\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec2 q = vDW.xz;
  // Quarter-sawn walnut boards: straight grain along the desk, a board every 18 cm.
  float board = floor(q.x / 18.0);
  float w = q.x * 1.3 + tn(vec2(q.x * 0.2, q.y * 0.01 + board * 7.0)) * 1.2;
  float ring = smoothstep(0.55, 0.95, fract(w)) * (1.0 - smoothstep(0.2, 0.6, fwidth(w)));
  float pore = smoothstep(0.65, 0.9, tn(vec2(q.x * 6.0, q.y * 0.12))) * (1.0 - smoothstep(0.2, 0.5, fwidth(q.x * 6.0)));
  vec3 c = mix(vec3(0.1, 0.05, 0.026), vec3(0.06, 0.03, 0.015), ring * 0.35 + tn(vec2(q.x * 0.6, q.y * 0.008)) * 0.4);
  c *= 0.85 + 0.3 * th(vec2(board, 2.0));
  diffuseColor.rgb *= c * (1.0 - pore * 0.25);`
      )
  }
  const desk = new THREE.Mesh(new THREE.PlaneGeometry(400, 300), deskMat)
  desk.rotation.x = -Math.PI / 2
  desk.position.y = -0.4
  desk.receiveShadow = true
  scene.add(desk)

  const BLOT_W = 62
  const BLOT_D = 44
  const leatherMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.62, envMap: env, envMapIntensity: 0.35, sheen: 0.4, sheenRoughness: 0.6, sheenColor: new THREE.Color(0.3, 0.4, 0.3) })
  leatherMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vLW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vLW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vLW;\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec2 q = vLW.xz - vec2(${MX.toFixed(1)}, 1.0);
  // Pebbled grain, faded below a pixel; worn paler where hands rest at the front.
  float g = tn(q * 3.2) * 0.5 + tn(q * 9.0) * 0.3 + tn(q * 0.6) * 0.2;
  float fade = 1.0 - smoothstep(0.3, 0.8, fwidth(q.x * 9.0));
  vec3 c = vec3(0.018, 0.06, 0.036) * (0.8 + 0.4 * mix(0.5, g, fade));
  float worn = exp(-pow((q.y - 14.0) / 6.0, 2.0)) * exp(-pow(q.x / 18.0, 2.0));
  c *= 1.0 + worn * 0.35;
  // A stitched border.
  vec2 e = vec2(${(BLOT_W / 2).toFixed(1)}, ${(BLOT_D / 2).toFixed(1)}) - abs(q);
  float d = min(e.x, e.y);
  float line = smoothstep(0.08, 0.0, abs(d - 1.4) - 0.03);
  float along = e.x < e.y ? q.y : q.x;
  float stitch = line * step(0.45, fract(along * 2.2));
  c = mix(c, vec3(0.45, 0.42, 0.33), stitch * 0.8);
  c *= 0.75 + 0.25 * smoothstep(0.0, 1.2, d);
  diffuseColor.rgb *= c;`
      )
  }
  const blotter = new THREE.Mesh(new RoundedBoxGeometry(BLOT_W, 0.4, BLOT_D, 2, 0.15), leatherMat)
  blotter.position.set(MX, -0.2, 1)
  blotter.receiveShadow = true
  scene.add(blotter)

  // ---- Materials of the machine.
  const enamel = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.42, 0.035, 0.03), roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.06, envMap: env, envMapIntensity: 1.0 })
  const chrome = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.9, 0.9, 0.9), metalness: 1, roughness: 0.12, envMap: env, envMapIntensity: 1.3 })
  const steel = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.55, 0.55, 0.56), metalness: 1, roughness: 0.35, envMap: env })
  const black = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.012, 0.012, 0.013), roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2, envMap: env, envMapIntensity: 0.8 })
  const rubber = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.022), roughness: 0.75, envMap: env, envMapIntensity: 0.3 })

  const machine = new THREE.Group()
  machine.position.x = MX
  scene.add(machine)
  const geos: THREE.BufferGeometry[] = []
  const rbox = (w: number, h: number, d: number, r: number, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = machine) => {
    const g = new RoundedBoxGeometry(w, h, d, 4, r)
    geos.push(g)
    const m = new THREE.Mesh(g, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  const cyl = (r: number, len: number, mat: THREE.Material, seg = 32) => {
    const g = new THREE.CylinderGeometry(r, r, len, seg)
    geos.push(g)
    const m = new THREE.Mesh(g, mat)
    m.castShadow = true
    m.receiveShadow = true
    return m
  }

  // Body: a low base, a keyboard well, side cheeks and a top cover split
  // round an open type basket.
  rbox(31, 3.2, 24, 1.2, enamel, 0, 1.6, 1.5)
  rbox(27, 0.6, 12, 0.25, black, 0, 3.3, 7.2) // floor of the keyboard well
  for (const s of [-1, 1]) rbox(2.4, 7.6, 21, 1.0, enamel, s * 14.6, 4.2, 0)
  rbox(31.6, 3.4, 4.2, 1.2, enamel, 0, 8.2, -7.6) // back of the cover
  for (const s of [-1, 1]) rbox(9.6, 3.2, 8.2, 1.2, enamel, s * 10.6, 8.0, -3.0) // cover either side of the basket
  rbox(31, 1.6, 2.2, 0.7, enamel, 0, 6.4, 1.6) // front lip of the cover
  for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const f = cyl(1.1, 0.5, rubber)
    f.position.set(fx * 13, 0.05, 1.5 + fz * 9.5)
    machine.add(f)
  }
  // The basket floor, dark, and the segment the bars pivot in.
  rbox(12.4, 0.5, 6.6, 0.2, black, 0, 6.9, -3.6)
  {
    const g = new THREE.TorusGeometry(5.6, 0.18, 8, 48, Math.PI)
    geos.push(g)
    const seg = new THREE.Mesh(g, steel)
    seg.rotation.x = Math.PI / 2
    seg.position.set(0, 7.5, -4.2)
    machine.add(seg)
  }

  // A name plate on the front lip.
  {
    const cv = document.createElement("canvas")
    cv.width = 512
    cv.height = 64
    const g = cv.getContext("2d")!
    g.fillStyle = "#000"
    g.fillRect(0, 0, 512, 64)
    g.fillStyle = "#fff"
    g.font = 'italic 600 44px Georgia, "Times New Roman", serif'
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText("Afterimage", 256, 34)
    const t = new THREE.CanvasTexture(cv)
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.9, 0.9, 0.9), metalness: 1, roughness: 0.2, envMap: env, alphaMap: t, transparent: true })
    const g2 = new THREE.PlaneGeometry(7, 0.875)
    geos.push(g2)
    const plate = new THREE.Mesh(g2, mat)
    plate.position.set(0, 6.45, 2.72)
    plate.rotation.x = -0.12
    machine.add(plate)
  }

  // ---- Keys: glass-topped caps in chrome rings on thin levers.
  const glyphCv = document.createElement("canvas")
  glyphCv.width = 512
  glyphCv.height = 320
  {
    const g = glyphCv.getContext("2d")!
    g.fillStyle = "#050505"
    g.fillRect(0, 0, 512, 320)
    g.fillStyle = "#f3efe4"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.font = '600 30px "Helvetica Neue", Helvetica, Arial, sans-serif'
    for (let i = 0; i < KEYS.length; i++) {
      const cx = i % 8
      const cy = Math.floor(i / 8)
      g.fillText(KEYS[i], cx * 64 + 32, cy * 64 + 34)
    }
  }
  const glyphTex = new THREE.CanvasTexture(glyphCv)
  glyphTex.colorSpace = THREE.SRGBColorSpace
  glyphTex.anisotropy = 4
  const capGeo = new THREE.CylinderGeometry(0.78, 0.78, 0.32, 28, 1)
  {
    // Only the top carries the letter, mapped straight from the cap's x and z so
    // it stands upright facing the typist; the sides and bottom take a black corner.
    const uv = capGeo.attributes.uv as THREE.BufferAttribute
    const nr = capGeo.attributes.normal as THREE.BufferAttribute
    const pos = capGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < uv.count; i++) {
      if (nr.getY(i) < 0.5) uv.setXY(i, 0.02, 0.02)
      else uv.setXY(i, 0.5 + pos.getX(i) / 1.56, 0.5 - pos.getZ(i) / 1.56)
    }
  }
  const aCell = new THREE.InstancedBufferAttribute(new Float32Array(KEYS.length * 2), 2)
  capGeo.setAttribute("aCell", aCell)
  geos.push(capGeo)
  const capMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: glyphTex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03, envMap: env, envMapIntensity: 0.9 })
  capMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n  vMapUv = (vMapUv + aCell) / vec2(8.0, 5.0);")
  }
  const caps = new THREE.InstancedMesh(capGeo, capMat, KEYS.length)
  caps.castShadow = true
  const ringGeo = new THREE.TorusGeometry(0.8, 0.1, 8, 28)
  ringGeo.rotateX(Math.PI / 2)
  geos.push(ringGeo)
  const rings = new THREE.InstancedMesh(ringGeo, chrome, KEYS.length)
  const stemGeo = new THREE.BoxGeometry(0.16, 1, 0.16)
  stemGeo.translate(0, -0.5, 0)
  geos.push(stemGeo)
  const stems = new THREE.InstancedMesh(stemGeo, steel, KEYS.length)
  stems.castShadow = true
  machine.add(caps, rings, stems)
  const keyPos: THREE.Vector3[] = []
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 10; i++) {
      // Back row high, front row low, each row stepped a little right.
      const front = r
      keyPos.push(new THREE.Vector3((i - 4.5) * 2.25 + r * 0.55 - 1.6, 7.0 - front * 0.78, 2.9 + front * 2.35))
      const k = r * 10 + i
      aCell.setXY(k, k % 8, 4 - Math.floor(k / 8))
    }
  aCell.needsUpdate = true
  const spaceBar = rbox(16, 0.5, 1.0, 0.24, chrome, 0, 4.2, 12.6)
  // A return key at the right end of the home row, wide and labelled, beside the lever.
  const returnKey = new THREE.Group()
  returnKey.position.set(11.95, 5.44, 7.6)
  machine.add(returnKey)
  {
    rbox(2.75, 0.2, 1.85, 0.09, chrome, 0, -0.06, 0, returnKey)
    const top = rbox(2.5, 0.32, 1.6, 0.15, black, 0, 0, 0, returnKey)
    top.name = "returnKey"
    const cv = document.createElement("canvas")
    cv.width = 256
    cv.height = 160
    const g = cv.getContext("2d")!
    g.fillStyle = "#f3efe4"
    g.strokeStyle = "#f3efe4"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.font = '600 34px "Helvetica Neue", Helvetica, Arial, sans-serif'
    g.fillText("RETURN", 128, 58)
    // The hooked arrow under the word.
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(178, 92)
    g.lineTo(178, 118)
    g.lineTo(90, 118)
    g.stroke()
    g.beginPath()
    g.moveTo(78, 118)
    g.lineTo(98, 104)
    g.lineTo(98, 132)
    g.closePath()
    g.fill()
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const lg = new THREE.PlaneGeometry(2.3, 1.44)
    lg.rotateX(-Math.PI / 2)
    geos.push(lg)
    const label = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, envMap: env, envMapIntensity: 0.6 }))
    label.position.y = 0.165
    label.name = "returnKey"
    returnKey.add(label)
    const stem = rbox(0.2, 2.2, 0.2, 0.05, steel, 0, -1.2, 0, returnKey)
    stem.castShadow = true
  }
  const keyDown = new Float32Array(KEYS.length)
  let spaceDown = 0
  let returnDown = 0

  // ---- Type bars in a fan; each flies up to the printing point on the platen.
  const PLATEN_Y = 11.6
  const PLATEN_Z = -8.0
  const PLATEN_R = 1.6
  const STRIKE = new THREE.Vector3(0, PLATEN_Y - 0.55, PLATEN_Z + 1.5)
  const C0 = new THREE.Vector3(0, 7.5, -4.2)
  const barGeo = new THREE.BoxGeometry(0.11, 1, 0.3)
  barGeo.translate(0, 0.5, 0)
  geos.push(barGeo)
  const bars = new THREE.InstancedMesh(barGeo, steel, KEYS.length)
  bars.castShadow = true
  const slugGeo = new THREE.BoxGeometry(0.3, 0.42, 0.22)
  geos.push(slugGeo)
  const slugs = new THREE.InstancedMesh(slugGeo, chrome, KEYS.length)
  machine.add(bars, slugs)
  const barPivot: THREE.Vector3[] = []
  const barRest: THREE.Quaternion[] = []
  const barHit: THREE.Quaternion[] = []
  const barLen: number[] = []
  const Y = new THREE.Vector3(0, 1, 0)
  // Bars are hung round the segment in keyboard order, so a key's bar sits roughly above it.
  for (let k = 0; k < KEYS.length; k++) {
    const a = ((k + 0.5) / KEYS.length - 0.5) * Math.PI * 0.92
    const p = C0.clone().add(new THREE.Vector3(Math.sin(a) * 5.6, 0, Math.cos(a) * 5.6))
    barPivot.push(p)
    const out = p.clone().sub(C0).normalize()
    const rest = out.multiplyScalar(0.72).add(new THREE.Vector3(0, -0.7, 0)).normalize()
    barRest.push(new THREE.Quaternion().setFromUnitVectors(Y, rest))
    const toHit = STRIKE.clone().sub(p)
    barLen.push(toHit.length())
    barHit.push(new THREE.Quaternion().setFromUnitVectors(Y, toHit.normalize()))
  }
  const barT = new Float32Array(KEYS.length) // 0 rest .. 1 at the platen
  const rising = new Uint8Array(KEYS.length)

  // Ribbon spools and the ribbon across the printing point.
  const ribbonMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.02, 0.02, 0.02), roughness: 0.5 })
  for (const s of [-1, 1]) {
    const cup = cyl(1.7, 0.9, chrome, 32)
    cup.position.set(s * 8.6, 9.95, -4.4)
    machine.add(cup)
    const spool = cyl(1.45, 0.92, ribbonMat, 32)
    spool.position.set(s * 8.6, 10.0, -4.4)
    machine.add(spool)
  }
  {
    const g = new THREE.BoxGeometry(17.2, 1.1, 0.03)
    geos.push(g)
    const band = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(0.06, 0.01, 0.01), roughness: 0.6 }))
    band.position.set(0, STRIKE.y + 0.1, STRIKE.z + 0.35)
    machine.add(band)
  }

  // ---- The carriage: platen, knobs, paper, bail and return lever. It moves.
  const carriage = new THREE.Group()
  machine.add(carriage)
  {
    const pl = cyl(PLATEN_R, 25, rubber, 48)
    pl.rotation.z = Math.PI / 2
    pl.position.set(0, PLATEN_Y, PLATEN_Z)
    carriage.add(pl)
    for (const s of [-1, 1]) {
      const knob = cyl(1.45, 1.6, black, 32)
      knob.rotation.z = Math.PI / 2
      knob.position.set(s * 14.2, PLATEN_Y, PLATEN_Z)
      carriage.add(knob)
      const cap = cyl(0.6, 1.7, chrome, 24)
      cap.rotation.z = Math.PI / 2
      cap.position.set(s * 14.2, PLATEN_Y, PLATEN_Z)
      carriage.add(cap)
      rbox(1.2, 4.8, 5.6, 0.4, enamel, s * 12.9, PLATEN_Y - 0.6, PLATEN_Z, carriage)
    }
    // Paper table behind, and the bail in front of the paper.
    rbox(26, 0.3, 4.2, 0.15, enamel, 0, PLATEN_Y + 1.2, PLATEN_Z - 3.2, carriage).rotation.x = 0.9
    const bail = cyl(0.12, 24, chrome, 12)
    bail.rotation.z = Math.PI / 2
    bail.position.set(0, PLATEN_Y + 1.25, PLATEN_Z + 1.35)
    carriage.add(bail)
    for (const x of [-5, 5]) {
      const roll = cyl(0.32, 0.9, rubber, 16)
      roll.rotation.z = Math.PI / 2
      roll.position.set(x, PLATEN_Y + 1.25, PLATEN_Z + 1.35)
      carriage.add(roll)
    }
    // The return lever: a chrome arm off the left end, bent forward to a flat paddle.
    const pts = [new THREE.Vector3(-13.6, PLATEN_Y + 0.6, PLATEN_Z + 0.8), new THREE.Vector3(-14.6, PLATEN_Y + 1.4, PLATEN_Z + 2.4), new THREE.Vector3(-15.4, PLATEN_Y + 1.6, PLATEN_Z + 4.6), new THREE.Vector3(-15.8, PLATEN_Y + 1.5, PLATEN_Z + 6.0)]
    const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.17, 10)
    geos.push(tg)
    const lever = new THREE.Mesh(tg, chrome)
    lever.castShadow = true
    carriage.add(lever)
    const paddle = rbox(1.0, 0.25, 1.8, 0.12, chrome, -15.85, PLATEN_Y + 1.5, PLATEN_Z + 6.4, carriage)
    paddle.name = "lever"
    lever.name = "lever"
  }
  // Fixed carriage rail behind it.
  {
    const rail = cyl(0.3, 32, chrome, 16)
    rail.rotation.z = Math.PI / 2
    rail.position.set(0, PLATEN_Y - 2.0, PLATEN_Z - 2.0)
    machine.add(rail)
  }

  // ---- Paper: up the front of the platen, over, and leaning back on the table.
  const paperCv = document.createElement("canvas")
  paperCv.width = 1024
  paperCv.height = CANVAS_H
  const pg = paperCv.getContext("2d")!
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  function blankSheet() {
    pg.fillStyle = "#f4f1ea"
    pg.fillRect(0, 0, 1024, CANVAS_H)
    // Paper fibre and a faint cockle.
    for (let i = 0; i < 2600; i++) {
      pg.fillStyle = rnd() < 0.5 ? "rgba(255,255,255,0.18)" : "rgba(120,110,90,0.05)"
      pg.fillRect(rnd() * 1024, rnd() * CANVAS_H, 1 + rnd() * 6, 1)
    }
  }
  blankSheet()
  const paperTex = new THREE.CanvasTexture(paperCv)
  paperTex.colorSpace = THREE.SRGBColorSpace
  paperTex.anisotropy = 8
  paperTex.wrapT = THREE.ClampToEdgeWrapping
  let dStrike = 0
  const paperGeo = (() => {
    const across = 24
    const along = 60
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    const path: { y: number; z: number; d: number }[] = []
    const R = PLATEN_R + 0.04
    const phi0 = THREE.MathUtils.degToRad(-55)
    const phi1 = THREE.MathUtils.degToRad(15)
    const arcN = 20
    let d = 0
    let prev: { y: number; z: number } | null = null
    const strikePhi = Math.atan2(STRIKE.y - PLATEN_Y, STRIKE.z - PLATEN_Z)
    for (let i = 0; i <= arcN; i++) {
      const phi = phi0 + ((phi1 - phi0) * i) / arcN
      const p = { y: PLATEN_Y + R * Math.sin(phi), z: PLATEN_Z + R * Math.cos(phi) }
      if (prev) d += Math.hypot(p.y - prev.y, p.z - prev.z)
      if (Math.abs(phi - strikePhi) < (phi1 - phi0) / arcN / 2 + 1e-6) dStrike = d
      path.push({ ...p, d })
      prev = p
    }
    // Then up and back, curling a little as a sheet does.
    const tail = along - arcN
    let dir = Math.atan2(Math.cos(phi1), -Math.sin(phi1))
    for (let i = 1; i <= tail; i++) {
      dir += 0.006
      const step = 22 / tail
      const p = { y: prev!.y + Math.sin(dir) * step, z: prev!.z + Math.cos(dir) * step }
      d += step
      path.push({ ...p, d })
      prev = p
    }
    for (let j = 0; j < path.length; j++)
      for (let i = 0; i <= across; i++) {
        const u = i / across
        pos.push((u - 0.5) * PAPER_W, path[j].y, path[j].z)
        uv.push(u, path[j].d)
      }
    for (let j = 0; j < path.length - 1; j++)
      for (let i = 0; i < across; i++) {
        const k = j * (across + 1) + i
        idx.push(k, k + 1, k + across + 1, k + 1, k + across + 2, k + across + 1)
      }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    return g
  })()
  geos.push(paperGeo)
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: paperTex, roughness: 0.92, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.4 })
  paperTex.repeat.set(1, 1 / SHEET_CM)
  // The sheet ends at its top edge: nothing above the top of the canvas.
  paperMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "if (vMapUv.y > 1.0) discard;\n#include <map_fragment>")
  }
  const paper = new THREE.Mesh(paperGeo, paperMat)
  paper.castShadow = true
  paper.receiveShadow = true
  carriage.add(paper)

  // ---- Typing state.
  let line = 0
  let col = 0
  let feed = 0 // lines fed, animated
  let carX = 0
  let returning = 0
  const colX = (c: number) => -PAPER_W / 2 + MARGIN + (c + 0.5) * CW
  const lineY = (l: number) => TOP + l * LH // cm from the top of the sheet

  function stamp(ch: string) {
    if (ch === " ") return
    const x = colX(col) * PX_PER_CM + 512
    const y = lineY(line) * PX_PER_CM
    // Uneven ink: a slightly different weight, offset and fill each strike.
    const ink = 0.72 + rnd() * 0.25
    pg.save()
    pg.translate(x + (rnd() - 0.5) * 1.2, y + (rnd() - 0.5) * 1.4)
    pg.rotate((rnd() - 0.5) * 0.03)
    pg.font = `600 ${Math.round(CW * PX_PER_CM * 1.62)}px ${FONT}`
    pg.textAlign = "center"
    pg.textBaseline = "alphabetic"
    pg.fillStyle = `rgba(22,20,24,${ink})`
    pg.fillText(ch, 0, 0)
    pg.globalAlpha = 0.25
    pg.fillText(ch, 0.6, 0.3)
    pg.restore()
    paperTex.needsUpdate = true
  }

  // ---- Sound.
  const sound = createTypewriterSound()
  let armed = false
  let wasMuted: boolean | null = null

  // Pending strikes: key index (or -1 for space) and when the bar lands.
  const queue: { k: number; ch: string; at: number }[] = []
  let clock = 0
  let bellRung = false
  function press(ch: string, k: number) {
    // A key struck mid-return lands once the carriage is home.
    const wait = Math.max(returning, 0)
    if (k >= 0) {
      keyDown[k] = 1
      rising[k] = 1
    } else spaceDown = 1
    queue.push({ k, ch, at: clock + wait + (k >= 0 ? 0.045 : 0.03) })
  }
  function landed(ch: string, k: number) {
    stamp(ch)
    if (k >= 0) sound.strike(0.6 + rnd() * 0.4, (keyPos[k].x + MX) / 20)
    else sound.strike(0.15, 0)
    col++
    if (!bellRung && col >= COLS - 6) {
      sound.bell()
      bellRung = true
    }
    if (col >= COLS) doReturn()
  }
  function doReturn() {
    if (returning > 0) return
    returning = 0.4
    returnDown = 1
    sound.ret()
  }

  // The machine types by itself when left alone.
  let autoLine = 0
  let autoCol = 0
  let autoNext = 0.8
  let lastUser = -99

  // Pre-type the opening so the first frame already shows a page in progress.
  for (let l = 0; l < 3; l++) {
    for (const ch of POEM[l]) {
      stamp(ch)
      col++
    }
    col = 0
    line++
  }
  feed = line
  autoLine = 3
  for (const ch of POEM[3].slice(0, 14)) {
    stamp(ch)
    col++
  }
  autoCol = 14
  carX = -colX(col)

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
    uFadeCol: { value: new THREE.Vector3(0.03, 0.06, 0.04) },
  })

  let size: [number, number] = [0, 0]
  let shown = 0
  let wasPressed = false
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const sway = new THREE.Vector2()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const v3 = new THREE.Vector3()
  const one = new THREE.Vector3(1, 1, 1)
  const camTarget = new THREE.Vector3(MX - 2.5, 8.5, -3)
  let camDist = 80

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
    camera.fov = 30
    camera.updateProjectionMatrix()
    // Fit the machine and its sheet: about 40 cm across and 34 cm tall.
    const tanV = Math.tan(THREE.MathUtils.degToRad(15))
    camDist = Math.max(19 / tanV, 23 / (tanV * camera.aspect))
  }

  function placeKeys() {
    for (let k = 0; k < KEYS.length; k++) {
      const p = keyPos[k]
      const down = keyDown[k] * 0.55
      m4.compose(v3.set(p.x, p.y - down, p.z), q.identity(), one)
      caps.setMatrixAt(k, m4)
      m4.compose(v3.set(p.x, p.y - down - 0.06, p.z), q.identity(), one)
      rings.setMatrixAt(k, m4)
      m4.compose(v3.set(p.x, p.y - down - 0.16, p.z), q.identity(), v3.clone().set(1, p.y - down - 3.6, 1))
      stems.setMatrixAt(k, m4)
      // Bars: rest to strike along an eased swing.
      const t = barT[k]
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      q.slerpQuaternions(barRest[k], barHit[k], e)
      m4.compose(barPivot[k], q, v3.set(1, barLen[k], 1))
      bars.setMatrixAt(k, m4)
      const tip = new THREE.Vector3(0, barLen[k] - 0.15, 0).applyQuaternion(q).add(barPivot[k])
      m4.compose(tip, q, one)
      slugs.setMatrixAt(k, m4)
    }
    for (const im of [caps, rings, stems, bars, slugs]) im.instanceMatrix.needsUpdate = true
    spaceBar.position.y = 4.2 - spaceDown * 0.4
    returnKey.position.y = 5.44 - returnDown * 0.55
  }

  const compileFor = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
    renderer.setRenderTarget(target)
    await renderer.compileAsync(root, cam)
  }

  placeKeys()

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
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pace = inputs.controls.pace ?? 1
      clock += dt
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // Camera: in front and above, to the right, leaning a little with the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.08) * 0.3
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : 0
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.2))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.2))
      const az = THREE.MathUtils.degToRad(16 + sway.x * 4)
      const el = THREE.MathUtils.degToRad(33 - sway.y * 3)
      camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(camDist).add(camTarget)
      camera.lookAt(camTarget)
      camera.updateMatrixWorld()

      // A press on a key types it; on the space bar, a space; on the lever, a return.
      if (pressed && !wasPressed) {
        armed = true
        sound.wake()
        ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
        ray.setFromCamera(ndc, camera)
        // Caps, their rings and their levers all answer for the same key.
        for (const im of [caps, rings, stems]) im.computeBoundingSphere()
        const targets: THREE.Object3D[] = [caps, rings, stems, spaceBar, ...returnKey.children]
        carriage.traverse((o) => {
          if (o.name === "lever") targets.push(o)
        })
        const hits = ray.intersectObjects(targets, false)
        if (hits.length) {
          const hobj = hits[0].object
          lastUser = clock
          if ((hobj === caps || hobj === rings || hobj === stems) && hits[0].instanceId !== undefined) press(KEYS[hits[0].instanceId].toLowerCase(), hits[0].instanceId)
          else if (hobj === spaceBar) press(" ", -1)
          else if (hobj.name === "lever" || hobj.name === "returnKey") doReturn()
        }
      }
      wasPressed = pressed

      // Left alone for a while, it goes on typing the poem with a human rhythm.
      if (clock - lastUser > 4 && returning <= 0) {
        autoNext -= dt * pace
        if (autoNext <= 0) {
          const text = POEM[autoLine % POEM.length]
          if (autoCol < text.length && col < COLS) {
            const ch = text[autoCol]
            const k = KEYS.indexOf(ch.toUpperCase())
            if (ch === " " || k < 0) press(ch, -1)
            else press(ch, k)
            autoCol++
            autoNext = 0.075 + rnd() * 0.12 + (ch === " " ? 0.08 : 0) + (".,:;".includes(ch) ? 0.3 : 0)
          } else {
            doReturn()
            autoLine++
            autoCol = 0
            autoNext = 1.1 + rnd() * 0.6
          }
        }
      }

      // Bars land, then fall back.
      for (let i = queue.length - 1; i >= 0; i--) {
        if (clock >= queue[i].at) {
          landed(queue[i].ch, queue[i].k)
          queue.splice(i, 1)
        }
      }
      for (let k = 0; k < KEYS.length; k++) {
        // Up in 45 ms, back in about 130 ms; the key rises after it.
        if (rising[k]) {
          barT[k] = Math.min(1, barT[k] + dt / 0.045)
          if (barT[k] >= 1) rising[k] = 0
        } else {
          barT[k] = Math.max(0, barT[k] - dt / 0.13)
          keyDown[k] = Math.max(0, keyDown[k] - dt / 0.12)
        }
      }
      spaceDown = Math.max(0, spaceDown - dt / 0.12)
      returnDown = Math.max(0, returnDown - dt / 0.25)

      // The carriage steps left one character a strike; a return runs it back and feeds a line.
      if (returning > 0) {
        returning -= dt
        if (returning <= 0) {
          col = 0
          line++
          bellRung = false
          if (line >= LINES - 1) {
            blankSheet()
            paperTex.needsUpdate = true
            line = 0
            feed = -2
          }
        }
      }
      const targetX = returning > 0 ? -colX(0) : -colX(col)
      // An escapement step is a quick snap; the return is a long slide.
      carX += (targetX - carX) * (1 - Math.exp(-dt * (returning > 0 ? 9 : 45)))
      carriage.position.x = carX
      const feedTarget = line + (returning > 0 ? 1 - returning / 0.4 : 0)
      feed += (feedTarget - feed) * (1 - Math.exp(-dt * 14))
      // The current line sits at the printing point; earlier lines ride up the sheet.
      // The line being typed shows just above the ribbon guide, as on a real machine.
      paperTex.offset.set(0, 1 - lineY(feed) / SHEET_CM - dStrike / SHEET_CM - 0.95 / SHEET_CM)
      placeKeys()

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) armed = true
      wasMuted = muted
      sound.update(armed && !muted ? (inputs.controls.volume ?? 0.6) : 0)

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
      pass(finalMat, null)
    },
    dispose() {
      sound.dispose()
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      for (const g of geos) g.dispose()
      env.dispose()
      glyphTex.dispose()
      paperTex.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      renderer.dispose()
    },
  }
}

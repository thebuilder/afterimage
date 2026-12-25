import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { softShadow } from "../three/shadow"
import { smoothOut } from "../three/smooth"
import { createTypewriterSound } from "./sound"

/**
 * Carriage Return. A red enamel portable typewriter on a green leather desk
 * blotter under a lamp, a sheet of paper in it. Left alone it types a few
 * lines by itself, key by key: the key goes down, its type bar flies up out
 * of the basket and strikes the paper through the ribbon, the letter appears
 * in ink, and the carriage steps one space left; near the end of a line the
 * bell rings and the carriage runs back as the paper feeds up a line. Tap
 * the keys and it types your letters instead; the space bar spaces, the
 * return key at the end of the home row or the chrome lever on the left returns the carriage.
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
// One more cap than letters: the return key, at the end of the home row.
const RET = KEYS.length
const NCAP = KEYS.length + 1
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

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  await breathe()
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
  card(3.2, 1.6, [8, 5.9, 3.7], [-4, 5, 2.4])
  // A long tube of light over the desk draws the line of every edge.
  card(9, 0.7, [3.4, 3.5, 3.7], [0.5, 6, -1.2])
  // A tall window behind the desk, panes and bars, lies in the enamel of the top deck.
  for (const x of [-1.25, 0, 1.25]) for (const y of [4.3, 5.7, 7.1]) card(1.1, 1.25, [2.3, 2.7, 3.3], [x + 1.4, y, -6.4])
  card(5, 3, [0.32, 0.22, 0.15], [-2, 1.4, 8])
  card(2.2, 5, [1.6, 1.9, 2.3], [7, 3, -2])
  card(2.2, 5, [1.4, 1.7, 2.1], [7, 3, 1.5])
  card(20, 20, [0.075, 0.068, 0.058], [0, -3, 0])
  card(12, 8, [0.12, 0.1, 0.08], [0, 3, -8])
  await breathe()
  const env = pmrem.fromScene(envScene, 0.02).texture
  await breathe()
  pmrem.dispose()
  envScene.traverse((o) => {
    if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose()
  })
  for (const g of envGeo) g.dispose()

  // ---- Light: a warm desk lamp from the left, cool window light from the right.
  // A spot with a wide soft edge, so the desk falls away into the evening round it.
  const lamp = new THREE.SpotLight(new THREE.Color(1.0, 0.8, 0.58), 4.9, 0, 0.62, 0.95, 0)
  lamp.castShadow = true
  lamp.shadow.mapSize.set(2048, 2048)
  lamp.shadow.camera.near = 20
  lamp.shadow.camera.far = 200
  lamp.shadow.bias = -0.0004
  lamp.shadow.normalBias = 0.03
  lamp.shadow.radius = 1.9
  lamp.position.set(-38, 62, 26)
  lamp.target.position.set(2, 0, 0)
  scene.add(lamp, lamp.target)
  const win = new THREE.DirectionalLight(new THREE.Color(0.65, 0.78, 1.0), 0.9)
  win.position.set(50, 30, -20)
  scene.add(win)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.45, 0.5, 0.6), new THREE.Color(0.08, 0.1, 0.07), 0.8))

  // ---- The desk: walnut, with a green leather blotter in brass corners.
  const deskMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.45, envMap: env, envMapIntensity: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.24 })
  deskMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vDW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vDW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vDW;\n${NOISE_GLSL}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  vec2 q = vDW.xz * 1.6;
  // Walnut boards running away from us. Most are cut close to the quarter, so the
  // year rings run as fine, slightly drifting lines; now and then one is flat-sawn
  // and opens into long, narrow arches.
  float board = floor(q.x / 17.0);
  float bx = fract(q.x / 17.0) - 0.5;
  float seed = th(vec2(board, 2.0));
  float flat_ = smoothstep(0.55, 0.75, th(vec2(board, 5.0)));
  float drift = tn(vec2(q.x * 0.05 + seed * 40.0, q.y * 0.016)) - 0.5;
  float wob = tn(vec2(q.x * 0.16 + seed * 17.0, q.y * 0.045)) - 0.5;
  float straight = bx * 15.0 + drift * 7.0 + wob * 1.2;
  float arch = q.y * 0.055 * (seed > 0.5 ? 1.0 : -1.0) + bx * bx * 44.0 + drift * 5.0 + wob * 1.6;
  float w = mix(straight, arch, flat_) + seed * 9.0 + 0.35 * tn(vec2(q.x * 1.3, q.y * 0.09));
  float fw = fwidth(w);
  float ring = mix(smoothstep(0.05, 0.92, fract(w)) * smoothstep(1.0, 0.90, fract(w)), 0.45, smoothstep(0.2, 0.7, fw));
  // No two rings are equally dark.
  ring *= 0.55 + 0.6 * th(vec2(floor(w), board));
  float fx = fwidth(q.x);
  float fibre = (tn(vec2(q.x * 11.0, q.y * 0.22)) * 0.6 + tn(vec2(q.x * 4.2, q.y * 0.10)) * 0.4 - 0.5) * (1.0 - smoothstep(0.05, 0.13, fx));
  float pore = smoothstep(0.70, 0.92, tn(vec2(q.x * 9.0, q.y * 0.55 + seed * 7.0))) * (1.0 - smoothstep(0.04, 0.12, fx)) * (0.35 + ring);
  float curl = tn(vec2(q.x * 0.12, q.y * 0.20 + wob * 3.0));
  vec3 c = mix(vec3(0.098, 0.052, 0.028), vec3(0.058, 0.029, 0.015), ring * 0.62);
  // Heartwood runs to purple-brown and back along a board.
  c = mix(c, c * vec3(0.72, 0.66, 0.74), smoothstep(0.35, 0.75, tn(vec2(bx * 2.2 + seed * 9.0, q.y * 0.018 + seed * 5.0))));
  c *= (0.88 + 0.24 * curl) * (0.82 + 0.36 * seed) * (1.0 + 0.7 * fibre);
  float joint = smoothstep(0.012 + fx * 0.05, 0.002, 0.5 - abs(bx));
  c *= 1.0 - 0.75 * joint;
  diffuseColor.rgb *= c * (1.0 - pore * 0.35);`
      )
  }
  softShadow(deskMat, 7)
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
  softShadow(leatherMat, 7)
  await breathe()
  const blotter = new THREE.Mesh(new RoundedBoxGeometry(BLOT_W, 0.4, BLOT_D, 2, 0.15), leatherMat)
  blotter.position.set(MX, -0.2, 1)
  blotter.receiveShadow = true
  scene.add(blotter)

  await breathe()
  // ---- Materials of the machine.
  const enamel = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.36, 0.022, 0.018), roughness: 0.42, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.13, envMap: env, envMapIntensity: 0.9 })
  enamel.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vMP;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vMP = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vMP;\n${NOISE_GLSL}
float peel(vec3 p) { return tn(p.xz * 0.9 + p.y * 0.6) + tn(p.xy * 0.9 + p.z * 0.5 + 7.0); }`)
      .replace(
        "#include <clearcoat_normal_fragment_maps>",
        `#include <clearcoat_normal_fragment_maps>
  {
    // Stove enamel sprayed on steel: never quite flat, so a straight light wavers in it.
    vec3 e = vec3(0.12, 0.0, 0.0);
    float k = peel(vMP);
    vec3 g = vec3(peel(vMP + e.xyy), peel(vMP + e.yxy), peel(vMP + e.yyx)) - k;
    float fade = 1.0 - smoothstep(0.05, 0.25, length(fwidth(vMP)));
    clearcoatNormal = normalize(clearcoatNormal - (viewMatrix * vec4(g, 0.0)).xyz * 0.09 * fade);
  }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
  // Handled for years: dull patches where palms rest, a little dust on the flats.
  float rub = tn(vMP.xz * 0.45 + 3.0) * 0.6 + tn(vMP.xz * 1.9 + vMP.y) * 0.4;
  roughnessFactor = clamp(roughnessFactor + (rub - 0.5) * 0.25, 0.2, 0.8);`
      )
      .replace("#include <clearcoat_pars_fragment>", "#include <clearcoat_pars_fragment>")
  }
  const chrome = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.86, 0.85, 0.83), metalness: 1, roughness: 0.16, envMap: env, envMapIntensity: 1.25 })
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

  // Body: pressed steel. Two cheeks cut to the machine's side view, a flat deck
  // between them with an arched opening over the type basket, an apron down to
  // the keys and a low sill in front of the space bar.
  const extrude = (shape: THREE.Shape, depth: number, bevel: number, mat: THREE.Material) => {
    const flat = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 28 })
    const g = toCreasedNormals(flat, 0.5)
    flat.dispose()
    geos.push(g)
    const m = new THREE.Mesh(g, mat)
    m.castShadow = true
    m.receiveShadow = true
    machine.add(m)
    return m
  }
  await breathe()
  {
    // Drawn as (-z, y), nose to the left.
    const side = new THREE.Shape()
    side.moveTo(-14.6, 0.8)
    side.lineTo(-14.8, 2.0)
    side.quadraticCurveTo(-14.7, 3.3, -13.4, 3.9)
    side.lineTo(-5.2, 7.9)
    side.quadraticCurveTo(-3.4, 8.9, -1.4, 9.1)
    side.lineTo(8.6, 9.7)
    side.quadraticCurveTo(10.9, 9.7, 11.1, 7.6)
    side.lineTo(11.2, 1.4)
    side.quadraticCurveTo(11.2, 0.8, 10.6, 0.8)
    side.closePath()
    for (const s of [-1, 1]) {
      const m = extrude(side, 1.1, 0.42, enamel)
      m.rotation.y = Math.PI / 2
      m.position.x = s > 0 ? 13.6 : -14.7
    }
  }
  await breathe()
  {
    // The deck, drawn as (x, -z).
    const deck = new THREE.Shape()
    deck.moveTo(-13.4, -3.0)
    deck.lineTo(13.4, -3.0)
    deck.lineTo(13.4, 10.6)
    deck.lineTo(-13.4, 10.6)
    deck.closePath()
    const well = new THREE.Path()
    well.moveTo(-7.5, 9.4)
    well.lineTo(-7.5, 5.4)
    well.absarc(0, 5.4, 7.5, Math.PI, Math.PI * 2, false)
    well.lineTo(7.5, 9.4)
    well.closePath()
    deck.holes.push(well)
    for (const s of [-1, 1]) {
      const cup = new THREE.Path()
      cup.absarc(s * 10.5, 4.3, 2.15, 0, Math.PI * 2, false)
      deck.holes.push(cup)
    }
    const m = extrude(deck, 0.25, 0.2, enamel)
    m.rotation.x = -Math.PI / 2 + 0.06
    m.position.set(0, 8.6, 0)
  }
  await breathe()
  // The apron falls from the deck to the keys, with a bright trim along its top.
  const apron = rbox(27.4, 3.9, 0.7, 0.3, enamel, 0, 6.5, 3.35)
  apron.rotation.x = -0.1
  await breathe()
  rbox(27.2, 0.16, 0.16, 0.07, chrome, 0, 8.05, 3.62)
  await breathe()
  rbox(27.4, 2.3, 1.3, 0.5, enamel, 0, 1.95, 14.55)
  await breathe()
  rbox(27.6, 0.5, 25, 0.2, black, 0, 1.0, 1.8) // the tray under it all
  rbox(27.4, 1.6, 0.5, 0.2, black, 0, 3.6, 3.4)
  await breathe()
  rbox(27.4, 8.0, 0.7, 0.3, enamel, 0, 5.2, -11.0)
  await breathe()
  for (const s of [-1, 1]) {
    // Slotted screws where the cheeks are held.
    for (const [y, z] of [[2.3, 12.2], [2.3, -9.2], [7.6, -9.2]]) {
      const head = cyl(0.34, 0.12, chrome, 20)
      head.rotation.z = Math.PI / 2
      head.position.set(s * 15.15, y, z)
      machine.add(head)
      const slot = rbox(0.05, 0.08, 0.5, 0.02, black, s * 15.21, y, z)
      slot.rotation.x = 0.7
    }
  }
  await breathe()
  for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const f = cyl(1.1, 0.9, rubber)
    f.position.set(fx * 13, 0.4, 1.5 + fz * 10.5)
    machine.add(f)
  }

  await breathe()
  // A name plate on the front lip.
  {
    const cv = document.createElement("canvas")
    cv.width = 1024
    cv.height = 128
    const g = cv.getContext("2d")!
    g.fillStyle = "#000"
    g.fillRect(0, 0, 1024, 128)
    g.fillStyle = "#fff"
    g.font = 'italic 600 96px Georgia, "Times New Roman", serif'
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.fillText("Afterimage", 512, 66)
    const t = new THREE.CanvasTexture(cv)
    t.anisotropy = 8
    // Gilt transfer lettering, as the makers put on them.
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.95, 0.70, 0.34), metalness: 0.25, roughness: 0.4, emissive: new THREE.Color(0.10, 0.065, 0.025), envMap: env, alphaMap: t, transparent: true })
    const g2 = new THREE.PlaneGeometry(10.4, 1.3)
    geos.push(g2)
    const plate = new THREE.Mesh(g2, mat)
    plate.position.set(0, 7.0, 3.74)
    plate.rotation.x = -0.1
    plate.receiveShadow = true
    machine.add(plate)
  }

  // ---- Keys: glass-topped caps in chrome rings on thin levers.
  const glyphCv = document.createElement("canvas")
  glyphCv.width = 512
  glyphCv.height = 384
  await breathe()
  {
    const g = glyphCv.getContext("2d")!
    g.fillStyle = "#050505"
    g.fillRect(0, 0, 512, 384)
    g.fillStyle = "#f3efe4"
    g.textAlign = "center"
    g.textBaseline = "middle"
    g.font = '600 30px "Helvetica Neue", Helvetica, Arial, sans-serif'
    for (let i = 0; i < KEYS.length; i++) {
      const cx = i % 8
      const cy = Math.floor(i / 8)
      g.fillText(KEYS[i], cx * 64 + 32, cy * 64 + 34)
    }
    // The return cap carries a hooked arrow in the same cream.
    {
      const ox = (RET % 8) * 64
      const oy = Math.floor(RET / 8) * 64
      g.strokeStyle = "#f3efe4"
      g.lineWidth = 4.5
      g.lineCap = "round"
      g.lineJoin = "round"
      g.beginPath()
      g.moveTo(ox + 44, oy + 20)
      g.lineTo(ox + 44, oy + 38)
      g.lineTo(ox + 24, oy + 38)
      g.stroke()
      g.beginPath()
      g.moveTo(ox + 17, oy + 38)
      g.lineTo(ox + 27, oy + 30)
      g.lineTo(ox + 27, oy + 46)
      g.closePath()
      g.fill()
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
      else uv.setXY(i, 0.5 + pos.getX(i) / 1.72, 0.5 - pos.getZ(i) / 1.72) // short of the cell's edge, or its neighbours' letters bleed in
    }
  }
  const aCell = new THREE.InstancedBufferAttribute(new Float32Array(NCAP * 2), 2)
  capGeo.setAttribute("aCell", aCell)
  geos.push(capGeo)
  const capMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: glyphTex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.03, envMap: env, envMapIntensity: 0.9 })
  capMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n  vMapUv = (vMapUv + aCell) / vec2(8.0, 6.0);")
  }
  const caps = new THREE.InstancedMesh(capGeo, capMat, NCAP)
  caps.castShadow = true
  await breathe()
  const ringGeo = new THREE.TorusGeometry(0.8, 0.1, 8, 28)
  ringGeo.rotateX(Math.PI / 2)
  geos.push(ringGeo)
  const rings = new THREE.InstancedMesh(ringGeo, chrome, NCAP)
  const stemGeo = new THREE.BoxGeometry(0.16, 1, 0.16)
  stemGeo.translate(0, -0.5, 0)
  geos.push(stemGeo)
  const stems = new THREE.InstancedMesh(stemGeo, steel, NCAP)
  // From each stem a flat lever runs back under the apron to the type basket.
  const leverGeo = new THREE.BoxGeometry(0.09, 0.34, 1)
  leverGeo.translate(0, 0, -0.5)
  geos.push(leverGeo)
  const levers = new THREE.InstancedMesh(leverGeo, steel, NCAP)
  levers.castShadow = levers.receiveShadow = true
  stems.castShadow = true
  machine.add(caps, rings, stems, levers)
  const keyPos: THREE.Vector3[] = []
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 10; i++) {
      // Back row high, front row low, each row stepped a little right.
      const front = r
      keyPos.push(new THREE.Vector3((i - 4.5) * 2.25 + r * 0.55 - 1.6, 6.5 - front * 0.76, 5.15 + front * 2.2))
      const k = r * 10 + i
      aCell.setXY(k, k % 8, 5 - Math.floor(k / 8))
    }
  // The return key closes the home row, one step on from the semicolon.
  keyPos.push(new THREE.Vector3((10 - 4.5) * 2.25 + 2 * 0.55 - 1.6, 6.5 - 2 * 0.76, 5.15 + 2 * 2.2))
  aCell.setXY(RET, RET % 8, 5 - Math.floor(RET / 8))
  aCell.needsUpdate = true
  const SPACE_Y = 3.62
  await breathe()
  const spaceBar = rbox(15, 0.55, 1.0, 0.25, black, 0, SPACE_Y, 13.0)
  const keyDown = new Float32Array(NCAP)
  let spaceDown = 0

  // ---- Type bars in a fan; each flies up to the printing point on the platen.
  const PLATEN_Y = 12.2
  const PLATEN_Z = -8.0
  const PLATEN_R = 1.6
  // Where on the platen the type lands, a little above its equator.
  const STRIKE_PHI = 0.09
  const STRIKE = new THREE.Vector3(0, PLATEN_Y + (PLATEN_R + 0.1) * Math.sin(STRIKE_PHI), PLATEN_Z + (PLATEN_R + 0.1) * Math.cos(STRIKE_PHI))
  // The segment: a small arc whose axis runs through the printing point, so
  // every bar is as long as the next and all of them meet there.
  const AXIS = new THREE.Vector3(0, 0.97, -0.243).normalize()
  const FRONT = new THREE.Vector3(0, 0.243, 0.97).normalize()
  const SEG_R = 1.9
  const SEG_H = 5.0
  const C0 = STRIKE.clone().addScaledVector(AXIS, -SEG_H)
  const BAR = Math.hypot(SEG_R, SEG_H)
  await breathe()
  {
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), FRONT, new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), FRONT))
    const arc = (R: number, r: number, mat: THREE.Material, drop: number) => {
      const g = new THREE.TorusGeometry(R, r, 10, 64, Math.PI)
      g.applyMatrix4(basis)
      geos.push(g)
      const m = new THREE.Mesh(g, mat)
      m.position.copy(C0).addScaledVector(AXIS, -drop)
      m.receiveShadow = true
      machine.add(m)
    }
    arc(SEG_R + 0.12, 0.34, steel, 0.2)
    arc(SEG_R + 0.9, 0.12, chrome, 0.25)
    // The heads rest on a ring of felt.
    arc(SEG_R + BAR - 0.8, 0.3, rubber, 0.42)
    const g = new THREE.CircleGeometry(8.6, 48)
    geos.push(g)
    const floor = new THREE.Mesh(g, black)
    floor.rotation.x = -Math.PI / 2
    floor.position.set(0, 5.3, -5.2)
    floor.receiveShadow = true
    machine.add(floor)
  }
  const barMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.34, 0.35, 0.37), metalness: 1, roughness: 0.42, envMap: env, envMapIntensity: 0.4 })
  const barGeo = new THREE.BoxGeometry(0.085, 1, 0.3)
  barGeo.translate(0, 0.5, 0)
  geos.push(barGeo)
  const bars = new THREE.InstancedMesh(barGeo, barMat, KEYS.length)
  bars.castShadow = true
  const slugGeo = new THREE.BoxGeometry(0.3, 0.42, 0.22)
  geos.push(slugGeo)
  const slugs = new THREE.InstancedMesh(slugGeo, chrome, KEYS.length)
  machine.add(bars, slugs)
  const barPivot: THREE.Vector3[] = []
  const barRest: THREE.Quaternion[] = []
  const barHit: THREE.Quaternion[] = []
  const barLen: number[] = []
  const X = new THREE.Vector3(1, 0, 0)
  const Y = new THREE.Vector3(0, 1, 0)
  // Bars are hung round the segment in keyboard order, so a key's bar sits roughly above it.
  for (let k = 0; k < KEYS.length; k++) {
    const a = ((k + 0.5) / KEYS.length - 0.5) * Math.PI * 0.94
    const out = new THREE.Vector3(Math.sin(a), 0, 0).addScaledVector(FRONT, Math.cos(a))
    const p = C0.clone().addScaledVector(out, SEG_R)
    barPivot.push(p)
    barRest.push(new THREE.Quaternion().setFromUnitVectors(Y, out))
    const toHit = STRIKE.clone().sub(p)
    barLen.push(toHit.length())
    barHit.push(new THREE.Quaternion().setFromUnitVectors(Y, toHit.normalize()))
  }
  const barT = new Float32Array(KEYS.length) // 0 rest .. 1 at the platen
  const rising = new Uint8Array(KEYS.length)

  // Ribbon spools in their wells, and the ribbon they pass across the printing point.
  const inked = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.75, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.3 })
  const wound = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.018, 0.017, 0.019), roughness: 0.7 })
  const spools: THREE.Group[] = []
  await breathe()
  for (const s of [-1, 1]) {
    const g = new THREE.Group()
    g.position.set(s * 10.5, 8.5, -4.3)
    machine.add(g)
    spools.push(g)
    const add = (m: THREE.Mesh, y: number) => {
      m.position.y = y
      g.add(m)
    }
    add(cyl(s < 0 ? 1.6 : 1.25, 1.1, wound, 40), 0.35)
    add(cyl(1.85, 0.07, steel, 48), 0.95)
    add(cyl(0.42, 0.5, chrome, 24), 1.15)
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2
      const hole = cyl(0.3, 0.02, black, 20)
      hole.position.set(Math.cos(a) * 1.05, 0.995, Math.sin(a) * 1.05)
      g.add(hole)
    }
    const well = cyl(2.3, 0.3, black, 40)
    well.position.set(s * 10.5, 7.4, -4.3)
    machine.add(well)
  }
  // Half black, half red. It waits under the line and jumps up to meet each letter.
  const ribbon = new THREE.Group()
  machine.add(ribbon)
  let liftRibbon: (k: number) => void = () => {}
  await breathe()
  {
    const zR = STRIKE.z + 0.34
    // Off the front of one spool, over the guides, round the front of the other.
    const path = new THREE.CatmullRomCurve3(
      ([
        [-11.6, 8.86, -3.1],
        [-10.4, 8.86, -2.72],
        [-8.6, 9.0, -2.75],
        [-4.6, 10.15, zR + 0.75],
        [-1.6, STRIKE.y - 1.15, zR],
        [0, STRIKE.y - 1.12, zR],
        [1.6, STRIKE.y - 1.15, zR],
        [4.6, 10.15, zR + 0.75],
        [8.6, 9.0, -3.0],
        [10.4, 8.86, -3.07],
        [11.4, 8.86, -3.4],
      ] as [number, number, number][]).map((p) => new THREE.Vector3(...p)),
      false,
      "centripetal"
    )
    const pts = path.getSpacedPoints(72)
    const pos: number[] = []
    const col: number[] = []
    const idx: number[] = []
    pts.forEach(({ x, y, z }) => {
      // Cloth, slack between its guides: the lower edge hangs back a little.
      const slack = 0.1 * Math.sin(Math.min(1, Math.abs(x) / 9) * Math.PI)
      for (const v of [0.48, 0, 0, -0.48]) pos.push(x, y + v, z + slack * (0.5 - v))
      for (const c of [[0.012, 0.012, 0.014], [0.012, 0.012, 0.014], [0.2, 0.012, 0.014], [0.2, 0.012, 0.014]]) col.push(...c)
    })
    for (let i = 0; i < pts.length - 1; i++)
      for (const v of [0, 2]) {
        const a = i * 4 + v
        idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4)
      }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    geos.push(g)
    const band = new THREE.Mesh(g, inked)
    band.castShadow = true
    machine.add(band)
    // Only the middle jumps; both ends stay wound on their spools.
    const rest = Float32Array.from(pos)
    liftRibbon = (y) => {
      const p = g.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pts.length; i++) {
        const k = 1 - THREE.MathUtils.smoothstep(Math.abs(pts[i].x), 1.6, 8.6)
        for (let j = 0; j < 4; j++) p.setY(i * 4 + j, rest[(i * 4 + j) * 3 + 1] + y * k)
      }
      p.needsUpdate = true
    }
    // The vibrator: a small steel fork that carries it.
    for (const s of [-1, 1]) rbox(0.16, 1.5, 0.1, 0.04, chrome, s * 0.62, STRIKE.y - 1.2, zR + 0.06, ribbon)
    rbox(1.4, 0.16, 0.1, 0.04, chrome, 0, STRIKE.y - 1.95, zR + 0.06, ribbon)
  }

  // ---- The carriage: platen, knobs, paper, bail and return lever. It moves.
  const carriage = new THREE.Group()
  machine.add(carriage)
  await breathe()
  {
    const pl = cyl(PLATEN_R, 24.4, rubber, 64)
    pl.rotation.z = Math.PI / 2
    pl.position.set(0, PLATEN_Y, PLATEN_Z)
    carriage.add(pl)
    // End plates, cut to a soft D that follows the platen.
    const end = new THREE.Shape()
    end.moveTo(-2.5, -1.7)
    end.lineTo(2.9, -1.7)
    end.quadraticCurveTo(3.3, -1.7, 3.3, -1.2)
    end.lineTo(3.0, 0.9)
    end.quadraticCurveTo(2.4, 2.3, 0.4, 2.3)
    end.quadraticCurveTo(-1.9, 2.3, -2.4, 0.4)
    end.closePath()
    for (const s of [-1, 1]) {
      const m = extrude(end, 0.7, 0.2, enamel)
      m.rotation.y = Math.PI / 2
      m.position.set(s > 0 ? 12.5 : -13.2, PLATEN_Y, PLATEN_Z)
      carriage.add(m)
      const axle = cyl(0.45, 1.6, chrome, 24)
      axle.rotation.z = Math.PI / 2
      axle.position.set(s * 14.0, PLATEN_Y, PLATEN_Z)
      carriage.add(axle)
      // Knobs with a milled edge and a bright cap.
      const g = new THREE.CylinderGeometry(1.5, 1.5, 1.3, 96, 1)
      const p = g.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i))
        const r = Math.hypot(p.getX(i), p.getZ(i))
        if (r > 0.1) {
          const k = 1.5 - 0.05 * (0.5 + 0.5 * Math.sign(Math.sin(a * 24)))
          p.setX(i, Math.cos(a) * k)
          p.setZ(i, Math.sin(a) * k)
        }
      }
      g.computeVertexNormals()
      geos.push(g)
      const knob = new THREE.Mesh(g, black)
      knob.castShadow = true
      knob.rotation.z = Math.PI / 2
      knob.position.set(s * 15.3, PLATEN_Y, PLATEN_Z)
      carriage.add(knob)
      const cap = cyl(0.95, 0.12, chrome, 40)
      cap.rotation.z = Math.PI / 2
      cap.position.set(s * 16.0, PLATEN_Y, PLATEN_Z)
      carriage.add(cap)
    }
    // A bed that joins the end plates behind the platen.
    rbox(25, 0.5, 2.0, 0.2, steel, 0, PLATEN_Y - 1.5, PLATEN_Z - 1.6, carriage)
    // The return lever: a chrome arm off the left end, bent forward to a flat paddle.
    const pts = [new THREE.Vector3(-13.0, PLATEN_Y + 2.2, PLATEN_Z + 0.2), new THREE.Vector3(-14.4, PLATEN_Y + 2.5, PLATEN_Z + 1.6), new THREE.Vector3(-15.7, PLATEN_Y + 2.3, PLATEN_Z + 4.0), new THREE.Vector3(-16.4, PLATEN_Y + 1.8, PLATEN_Z + 6.4)]
    const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.19, 14)
    geos.push(tg)
    const lever = new THREE.Mesh(tg, chrome)
    lever.castShadow = true
    carriage.add(lever)
    const paddle = rbox(1.0, 0.42, 2.3, 0.2, steel, -16.5, PLATEN_Y + 1.7, PLATEN_Z + 7.1, carriage)
    paddle.rotation.set(0.2, 0.28, 0)
    paddle.name = "lever"
    lever.name = "lever"
  }
  await breathe()
  // Fixed carriage rail behind it.
  {
    const rail = cyl(0.3, 32, chrome, 16)
    rail.rotation.z = Math.PI / 2
    rail.position.set(0, PLATEN_Y - 2.1, PLATEN_Z - 2.0)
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
  await breathe()
  blankSheet()
  const paperTex = new THREE.CanvasTexture(paperCv)
  paperTex.colorSpace = THREE.SRGBColorSpace
  paperTex.anisotropy = 8
  await breathe()
  paperTex.wrapT = THREE.ClampToEdgeWrapping
  let dStrike = 0
  await breathe()
  const paperGeo = (() => {
    const across = 24
    const along = 84
    const pos: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    const path: { y: number; z: number; d: number }[] = []
    const R = PLATEN_R + 0.04
    const phi0 = THREE.MathUtils.degToRad(-60)
    const phi1 = THREE.MathUtils.degToRad(30)
    const arcN = 40
    let d = 0
    let prev: { y: number; z: number } | null = null
    for (let i = 0; i <= arcN; i++) {
      const phi = phi0 + ((phi1 - phi0) * i) / arcN
      const p = { y: PLATEN_Y + R * Math.sin(phi), z: PLATEN_Z + R * Math.cos(phi) }
      if (prev) d += Math.hypot(p.y - prev.y, p.z - prev.z)
      path.push({ ...p, d })
      prev = p
    }
    dStrike = (STRIKE_PHI - phi0) * R
    // Then up and back, curling a little as a sheet does.
    const tail = along - arcN
    let dir = Math.atan2(Math.cos(phi1), -Math.sin(phi1))
    for (let i = 1; i <= tail; i++) {
      dir += 0.0045
      const step = 23 / tail
      const p = { y: prev!.y + Math.sin(dir) * step, z: prev!.z + Math.cos(dir) * step }
      d += step
      path.push({ ...p, d })
      prev = p
    }
    // The bail rides between two typed lines, just clear of the sheet, and the
    // table behind carries the paper's weight.
    const at = (want: number) => {
      const j = path.findIndex((p) => p.d >= want)
      const a = path[j - 1], b = path[j]
      const k = (want - a.d) / (b.d - a.d)
      const l = Math.hypot(b.y - a.y, b.z - a.z)
      return { y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, ty: (b.y - a.y) / l, tz: (b.z - a.z) / l }
    }
    {
      const p = at(dStrike + LH * 5.45)
      const y = p.y - p.tz * 0.2, z = p.z + p.ty * 0.2
      const bail = cyl(0.11, 24.6, chrome, 16)
      bail.rotation.z = Math.PI / 2
      bail.position.set(0, y, z)
      carriage.add(bail)
      for (const x of [-6.5, 6.5]) {
        const roll = cyl(0.27, 1.0, rubber, 24)
        roll.rotation.z = Math.PI / 2
        roll.position.set(x, y + 0.02, z + 0.06)
        carriage.add(roll)
      }
      const t = at(dStrike + 3.9)
      const table = rbox(20.2, 0.24, 3.6, 0.1, enamel, 0, t.y + t.tz * 0.35, t.z - t.ty * 0.35, carriage)
      table.rotation.x = Math.atan2(t.ty, -t.tz) - Math.PI + Math.PI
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
  await breathe()
  paperTex.repeat.set(1, 1 / SHEET_CM)
  // The sheet ends at its top edge: nothing above the top of the canvas.
  paperMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "if (vMapUv.y > 1.0) discard;\n#include <map_fragment>")
  }
  const paper = new THREE.Mesh(paperGeo, paperMat)
  paper.castShadow = true
  // Its shadow ends where the sheet does.
  const paperShade = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: paperTex, side: THREE.DoubleSide })
  paperShade.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "if (vMapUv.y > 1.0) discard;")
  }
  paper.customDepthMaterial = paperShade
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
    keyDown[RET] = 1
    sound.ret()
  }

  // The machine types by itself when left alone.
  let autoLine = 0
  let autoCol = 0
  let autoNext = 0.8
  let lastUser = -99

  await breathe()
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
  await breathe()
  for (const ch of POEM[3].slice(0, 14)) {
    stamp(ch)
    col++
  }
  autoCol = 14
  carX = -colX(col)

  // ---- Post.
  const out = smoothOut(renderer)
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
  const camTarget = new THREE.Vector3(MX - 2.5, 9, -1)
  let follow = 0
  let camDist = 80
  let tall = 0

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
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    camera.fov = 30
    camera.updateProjectionMatrix()
    // Wide screens hold the whole machine and most of its sheet; a tall one
    // stands closer and higher, over the keys and the line being typed.
    const tanV = Math.tan(THREE.MathUtils.degToRad(15))
    tall = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.6, 1.2)
    camTarget.set(MX - 2.5 * (1 - tall) + 0.4 * tall, 7.6 + tall * 1.4, -0.6 + tall * 7)
    camDist = Math.max(20.4 / tanV, 23.5 / (tanV * camera.aspect))
  }

  function placeKeys() {
    for (let k = 0; k < NCAP; k++) {
      const p = keyPos[k]
      const down = keyDown[k] * 0.8
      m4.compose(v3.set(p.x, p.y - down, p.z), q.identity(), one)
      caps.setMatrixAt(k, m4)
      m4.compose(v3.set(p.x, p.y - down - 0.06, p.z), q.identity(), one)
      rings.setMatrixAt(k, m4)
      m4.compose(v3.set(p.x, p.y - down - 0.16, p.z), q.identity(), v3.clone().set(1, p.y - down - 0.16 - (2.5 - down * 0.7), 1))
      stems.setMatrixAt(k, m4)
      // It hinges at the back, so its front end drops with the key.
      const reach = p.z - 1.6
      m4.compose(v3.set(p.x, 2.55 - down * 0.7, p.z), q.setFromAxisAngle(X, -(down * 0.7) / reach), v3.clone().set(1, 1, reach))
      levers.setMatrixAt(k, m4)
    }
    for (let k = 0; k < KEYS.length; k++) {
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
    for (const im of [caps, rings, stems, levers, bars, slugs]) im.instanceMatrix.needsUpdate = true
    spaceBar.position.y = SPACE_Y - spaceDown * 0.4
  }

  placeKeys()

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [
        [scene, camera, hdr],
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
      const pace = inputs.controls.pace ?? 1
      clock += dt
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // Camera: in front and above, to the right, leaning a little with the hand.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.08) * 0.3
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : 0
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.2))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.2))
      const az = THREE.MathUtils.degToRad(16 - tall * 7 + sway.x * 4)
      const el = THREE.MathUtils.degToRad(35 + tall * 10 - sway.y * 3)
      camera.position.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(camDist).add(camTarget)
      // On a phone the view slides along with the carriage, so neither end leaves the screen.
      follow += (carX * 0.6 * tall - follow) * (1 - Math.exp(-dt * 2.5))
      camera.position.x += follow
      camera.lookAt(v3.set(camTarget.x + follow, camTarget.y, camTarget.z))
      camera.updateMatrixWorld()

      // A press on a key types it; on the space bar, a space; on the lever, a return.
      if (pressed && !wasPressed) {
        armed = true
        sound.wake()
        ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
        ray.setFromCamera(ndc, camera)
        // Caps, their rings and their levers all answer for the same key.
        for (const im of [caps, rings, stems]) im.computeBoundingSphere()
        const targets: THREE.Object3D[] = [caps, rings, stems, spaceBar]
        carriage.traverse((o) => {
          if (o.name === "lever") targets.push(o)
        })
        const hits = ray.intersectObjects(targets, false)
        if (hits.length) {
          const hobj = hits[0].object
          lastUser = clock
          const id = hits[0].instanceId
          if ((hobj === caps || hobj === rings || hobj === stems) && id === RET) doReturn()
          else if ((hobj === caps || hobj === rings || hobj === stems) && hits[0].instanceId !== undefined) press(KEYS[hits[0].instanceId].toLowerCase(), hits[0].instanceId)
          else if (hobj === spaceBar) press(" ", -1)
          else if (hobj.name === "lever") doReturn()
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
      let struck = 0
      for (let k = 0; k < KEYS.length; k++) {
        struck = Math.max(struck, barT[k])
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
      keyDown[RET] = Math.max(0, keyDown[RET] - dt / 0.25)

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
      spools[0].rotation.y = spools[1].rotation.y = -(line * COLS + col) * 0.05
      carriage.position.x = carX
      const feedTarget = line + (returning > 0 ? 1 - returning / 0.4 : 0)
      feed += (feedTarget - feed) * (1 - Math.exp(-dt * 14))
      // The current line sits at the printing point; earlier lines ride up the sheet.
      // The ribbon drops back after each letter, so the line being typed is in plain view.
      ribbon.position.y = 1.15 * THREE.MathUtils.smoothstep(struck, 0.45, 0.9)
      liftRibbon(ribbon.position.y)
      paperTex.offset.set(0, 1 - lineY(feed) / SHEET_CM - dStrike / SHEET_CM + 0.14 / SHEET_CM)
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
      pass(finalMat, out.target)
      out.draw()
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
      out.dispose()
      renderer.dispose()
    },
  }
}

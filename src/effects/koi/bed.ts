import * as THREE from "three"
import { FULL_VERT } from "../ice/sky"
import { FIELD, LIGHT } from "./light"

type Shared = Record<string, THREE.IUniform>

/**
 * The bottom: silt, gravel and river stones, thousands of them. None of it ever
 * moves and neither does the eye, so it is drawn once in full, with its own
 * shadows and hollows, into two pictures: how it answers to the sky and how it
 * answers to the sun. Each frame only has to light those.
 */
const SPREAD = { x: 5.4, z: 5.8 }

const depthAt = (x: number, z: number) => -0.70 - 0.05 * Math.sin(x * 1.1 + 0.4) * Math.cos(z * 0.9) - 0.03 * Math.sin(x * 2.7 + z * 1.9) + 0.02 * Math.cos(z * 3.1 - x * 1.3)

/** Four rounded stones, worn differently. */
function pebble(kind: number, detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    // Worn along a few flat faces, then rounded again.
    let r = 1
    for (let k = 0; k < 6; k++) {
      const a = kind * 2.1 + k * 2.4
      const y = Math.sin(kind * 1.3 + k * 1.9) * 0.8
      const c = Math.sqrt(1 - y * y)
      const d = v.x * Math.cos(a) * c + v.y * y + v.z * Math.sin(a) * c
      const cut = 0.80 + 0.13 * Math.sin(kind * 3.7 + k * 5.1)
      if (d > 0) r = Math.min(r, cut / Math.max(d, 1e-3) + 0.10 * (1 - d))
    }
    r = 0.5 * r + 0.5 * Math.min(r, 1) + 0.035 * Math.sin(v.x * 3.1 + kind * 2) * Math.cos(v.z * 2.7 + kind) + 0.02 * Math.sin(v.y * 5.3 + v.x * 4.1 + kind * 5)
    p.setXYZ(i, v.x * r, v.y * r, v.z * r)
  }
  // Smooth across faces: the corners are not shared, so a point's normal comes from the shape round it.
  g.deleteAttribute("uv")
  g.computeVertexNormals()
  const at = new Map<string, THREE.Vector3>()
  const key = (i: number) => `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`
  const n = g.attributes.normal
  for (let i = 0; i < p.count; i++) {
    const k = key(i)
    const sum = at.get(k) ?? new THREE.Vector3()
    at.set(k, sum.add(v.fromBufferAttribute(n, i)))
  }
  for (const s of at.values()) s.normalize()
  for (let i = 0; i < p.count; i++) {
    const s = at.get(key(i))!
    n.setXYZ(i, s.x, s.y, s.z)
  }
  return g
}

const VERT = /* glsl */ `
attribute vec4 aStone;
varying vec3 vP; varying vec3 vN; varying vec3 vO; varying vec4 vStone;
void main() {
  #ifdef USE_INSTANCING
  vec4 w = instanceMatrix * vec4(position, 1.0);
  mat3 m = mat3(instanceMatrix);
  vec3 s = vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]));
  vN = normalize(m * (normal / s)); vO = position * sqrt(s); vStone = aStone;
  #else
  vec4 w = vec4(position, 1.0); vN = normal; vO = position; vStone = vec4(0.0);
  #endif
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAG = /* glsl */ `
layout(location = 0) out vec4 oSky; layout(location = 1) out vec4 oSun;
#define texture2D texture
${LIGHT}
uniform sampler2D tBedCast;
varying vec3 vP; varying vec3 vN; varying vec3 vO; varying vec4 vStone;
float hAt(vec2 q) { return textureLod(tBedCast, onField(q), 0.0).x; }
/** Grains lying about: x how much of one is here, y which one. */
vec2 grit(vec2 q, float some) {
  vec2 i = floor(q), best = vec2(0.0);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
    vec2 g = i + vec2(a, b);
    vec4 h = fract(sin(vec4(dot(g, vec2(127.1, 311.7)), dot(g, vec2(269.5, 183.3)), dot(g, vec2(419.2, 371.9)), dot(g, vec2(71.7, 213.1)))) * 43758.5453);
    if (h.z > some) continue;
    float r = 0.16 + 0.30 * h.w * h.w, d = length(q - g - h.xy);
    float in_ = 1.0 - smoothstep(r - 0.14, r + 0.14, d);
    if (in_ > best.x) best = vec2(in_, fract(h.z * 91.7 + h.w * 7.0));
  }
  return best;
}
vec3 rock(float k) {
  if (k < 0.22) return vec3(0.190, 0.185, 0.185);
  if (k < 0.44) return vec3(0.370, 0.305, 0.230);
  if (k < 0.58) return vec3(0.075, 0.072, 0.075);
  if (k < 0.74) return vec3(0.330, 0.190, 0.120);
  if (k < 0.88) return vec3(0.270, 0.250, 0.215);
  return vec3(0.560, 0.520, 0.455);
}
void main() {
  vec3 n = normalize(vN); vec3 c; float size = vStone.y;
  if (vStone.w > 0.5) {
    vec2 o = vO.xz + vO.y * vec2(0.7, -0.4) + vStone.x * 17.0;
    vec4 a = nz(o * 2.2), b = nz(o * 7.0);
    c = rock(vStone.x) * (0.75 + 0.5 * vStone.z);
    // Bedding that runs through the whole stone, grain, and here and there a vein.
    float bed = nz(vec2(dot(vO, normalize(vec3(0.3, 1.0, 0.5))) * 6.0 + a.x * 0.5, vStone.x * 7.0)).x;
    c *= 0.68 + 0.36 * bed + 0.34 * (nz(o * 4.0).w - 0.5) + 0.14 * (b.w - 0.5) + 0.36 * a.x;
    // Speckled with darker and paler minerals, some stones far more than others.
    vec2 f1 = grit(o * 74.0, 0.60), f2 = grit(o * 34.0 + 9.0, 0.26);
    float speck = 0.25 + 0.75 * fract(vStone.x * 13.7);
    c = mix(c, f1.y < 0.55 ? c * 0.42 : c * 1.7 + 0.04, f1.x * speck * 0.75);
    c = mix(c, f2.y < 0.5 ? c * 0.55 : c * 1.5 + 0.03, f2.x * speck * 0.6);
    vec2 e = vec2(0.02, 0.0);
    vec2 g = vec2(nz((o + e.xy) * 2.6).w - nz((o - e.xy) * 2.6).w, nz((o + e.yx) * 2.6).w - nz((o - e.yx) * 2.6).w);
    n = normalize(n + vec3(g.x, 0.0, g.y) * 0.55);
  } else {
    vec4 a = nz(vP.xz * 0.6);
    vec2 g1 = mat2(0.8, 0.6, -0.6, 0.8) * vP.xz, g2 = mat2(0.28, 0.96, -0.96, 0.28) * vP.xz;
    float sand = nz(g1 * 4.3 + 0.2).w * 0.5 + nz(g2 * 7.9).w * 0.5, silt = nz(g2 * 1.3).x;
    c = mix(vec3(0.120, 0.098, 0.066), vec3(0.255, 0.212, 0.150), a.x * 0.5 + silt * 0.5) * (0.84 + 0.32 * sand);
    // Sand proper: coarse grains of every stone there is, thick in some places and thin in others.
    float drift = smoothstep(0.36, 0.62, nz(vP.xz * 0.9 + 0.3).x);
    vec2 s1 = grit(vP.xz * 118.0, 0.35 + 0.6 * drift), s2 = grit(g1 * 66.0, 0.10 + 0.34 * drift);
    c = mix(c, rock(s1.y) * 0.80, s1.x * 0.62);
    c = mix(c, rock(s2.y) * 0.95, s2.x * 0.80);
    n = normalize(vec3((nz(g1 * 5.1 + 0.4).w - 0.5) * 1.3, 1.0, (nz(g2 * 5.1 + 0.8).w - 0.5) * 1.3));
  }
  // A felt of algae over whatever has lain still, thickest on top and in the hollows.
  float hollow = 0.0;
  for (int i = 0; i < 28; i++) {
    float f = (float(i) + 0.5) / 28.0, a = float(i) * 2.39996, r = 0.005 + 0.075 * f;
    hollow += clamp((hAt(entry(vP) + vec2(cos(a), sin(a)) * r) - vP.y - 0.002) / (r * 1.1), 0.0, 1.0);
  }
  float open = 1.0 - hollow / 28.0;
  open = open * open * (0.55 + 0.45 * smoothstep(-0.5, 0.6, n.y));
  float felt = smoothstep(0.38, 0.72, nz(vP.xz * 0.45 + 0.6).x * 0.6 + nz(vP.xz * 2.4).x * 0.4 + 0.16 * n.y - 0.02 + 0.06 * (1.0 - open));
  c = mix(c, mix(vec3(0.058, 0.060, 0.026), vec3(0.125, 0.118, 0.050), nz(vP.xz * 5.0).w), felt * (vStone.w < 0.5 ? 0.55 : size > 0.045 ? 0.66 : 0.40));
  // The sun, unless another stone is in the way.
  float s = 0.0;
  for (int i = 0; i < 16; i++) {
    float f = (float(i) + 0.5) / 16.0, a = float(i) * 2.39996;
    s += smoothstep(0.003, 0.010, hAt(entry(vP) + vec2(cos(a), sin(a)) * sqrt(f) * 0.007) - vP.y);
  }
  float sun = clamp((dot(n, RAY) + 0.08) / 1.08, 0.0, 1.0) * (1.0 - s / 16.0);
  // Round things show it: dim towards their feet, whichever way the light comes.
  float stand = mix(1.0, 0.30 + 0.70 * smoothstep(0.05, 0.85, n.y), vStone.w);
  oSky = vec4(c * open * (0.5 + 0.5 * n.y) * stand, -vP.y);
  oSun = vec4(c * (sun * (0.35 + 0.65 * stand) * 1.12 + 0.04 * open), 1.0);
}`

const CAST_VERT = /* glsl */ `
${FIELD}
varying float vY;
void main() {
  #ifdef USE_INSTANCING
  vec3 p = (instanceMatrix * vec4(position, 1.0)).xyz;
  #else
  vec3 p = position;
  #endif
  vY = p.y; gl_Position = vec4(onField(entry(p)) * 2.0 - 1.0, clamp(0.5 - p.y * 0.5, 0.0, 1.0) * 2.0 - 1.0, 1.0);
}`
const CAST_FRAG = "varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }"

const LIT_FRAG = /* glsl */ `
${LIGHT}
uniform sampler2D tBedSky; uniform sampler2D tBedSun; uniform vec3 uEye; uniform mat4 uRay;
varying vec2 vUv;
void main() {
  vec4 a = texture2D(tBedSky, vUv); vec3 b = texture2D(tBedSun, vUv).rgb;
  vec4 far = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = far.xyz / far.w - uEye;
  vec3 p = uEye + d * ((-a.a - uEye.y) / d.y);
  gl_FragColor = vec4(through(a.rgb * skyAt(p) + b * sunAt(p, 0.02), p, 1.0), a.a);
}`

export function createBed(shared: Shared, random: () => number) {
  const scene = new THREE.Scene()
  const casts = new THREE.Scene()
  const pictures = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.HalfFloatType, samples: 4 })
  const heights = new THREE.WebGLRenderTarget(2560, 2560, { type: THREE.HalfFloatType, format: THREE.RedFormat })
  const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, glslVersion: THREE.GLSL3, uniforms: { ...shared, tBedCast: { value: heights.texture } } })
  const castMat = new THREE.ShaderMaterial({ vertexShader: CAST_VERT, fragmentShader: CAST_FRAG, uniforms: shared, side: THREE.DoubleSide })
  const stones: { x: number; z: number; r: number }[] = []
  const cells = new Map<number, number[]>()
  const cell = 0.2
  const slot = (x: number, z: number) => Math.floor(x / cell) * 1000 + Math.floor(z / cell)
  const free = (x: number, z: number, r: number, squeeze: number) => {
    const w = Math.ceil((r + 0.24) / cell)
    for (let i = -w; i <= w; i++)
      for (let j = -w; j <= w; j++)
        for (const k of cells.get(slot(x + i * cell, z + j * cell)) ?? []) {
          const s = stones[k]
          if ((s.x - x) ** 2 + (s.z - z) ** 2 < ((s.r + r) * squeeze) ** 2) return false
        }
    return true
  }
  const made: THREE.InstancedMesh[] = []
  const geometries: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const tilt = new THREE.Euler()
  type Lot = { p: THREE.Vector3; s: THREE.Vector3; e: [number, number, number]; look: [number, number, number, number] }[]
  /** `n` stones between two sizes, small ones far the more common. One step to place them, one for each shape. */
  const scatter = (n: number, small: number, large: number, detail: number, squeeze: number, tries: number, clump: number) => {
    const lots: Lot[] = [[], [], [], []]
    return [() => place(lots, n, small, large, squeeze, tries, clump), ...lots.map((lot, kind) => () => shape(lot, kind, detail))]
  }
  const place = (lots: Lot[], n: number, small: number, large: number, squeeze: number, tries: number, clump: number) => {
    for (let i = 0; i < n; i++) {
      const r = small * Math.pow(large / small, random() ** 1.7)
      for (let k = 0; k < tries; k++) {
        const [x, z] = [(random() - 0.5) * SPREAD.x, (random() - 0.5) * SPREAD.z]
        // They gather in drifts and leave silt between.
        const drift = Math.sin(x * 2.3 + 1.0) * Math.cos(z * 2.0 - 0.7) + 0.7 * Math.sin(x * 5.1 - z * 4.3) + 0.5 * Math.sin(x * 9.7 + z * 8.1 + 2.0)
        if (drift < random() * 2 * clump - clump - 0.4 * clump) continue
        if (!free(x, z, r, squeeze)) continue
        stones.push({ x, z, r })
        const c = slot(x, z)
        cells.set(c, [...(cells.get(c) ?? []), stones.length - 1])
        const flat = 0.42 + 0.3 * random()
        lots[Math.floor(random() * 4)].push({
          p: new THREE.Vector3(x, depthAt(x, z) + r * flat * (0.12 + 0.45 * random()), z),
          s: new THREE.Vector3(r * (0.95 + 0.35 * random()), r * flat, r * (0.75 + 0.2 * random())),
          e: [(random() - 0.5) * 0.5, random() * 6.283, (random() - 0.5) * 0.5],
          look: [random(), r, random(), 1],
        })
        break
      }
    }
  }
  const shape = (lot: Lot, kind: number, detail: number) => {
    if (!lot.length) return
    const g = pebble(kind, detail)
    geometries.push(g)
    g.setAttribute("aStone", new THREE.InstancedBufferAttribute(new Float32Array(lot.flatMap((l) => l.look)), 4))
    const mesh = new THREE.InstancedMesh(g, material, lot.length)
    lot.forEach((l, i) => mesh.setMatrixAt(i, m.compose(l.p, q.setFromEuler(tilt.set(...l.e)), l.s)))
    mesh.frustumCulled = false
    made.push(mesh)
  }
  const ground = new THREE.PlaneGeometry(SPREAD.x + 1.5, SPREAD.z + 1.5, 90, 90).rotateX(-Math.PI / 2)
  const gp = ground.attributes.position
  for (let i = 0; i < gp.count; i++) gp.setY(i, depthAt(gp.getX(i), gp.getZ(i)))
  geometries.push(ground)
  const floor = new THREE.Mesh(ground, material)
  floor.frustumCulled = false

  const lit = new THREE.ShaderMaterial({
    vertexShader: FULL_VERT,
    fragmentShader: LIT_FRAG,
    uniforms: { ...shared, tBedSky: { value: pictures.textures[0] }, tBedSun: { value: pictures.textures[1] } },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lit)
  quad.frustumCulled = false
  quad.renderOrder = -10

  /** In steps, so the page can breathe between them. */
  const steps = [
    ...scatter(16, 0.13, 0.24, 6, 1.05, 30, 0.5),
    ...scatter(170, 0.05, 0.11, 5, 0.92, 24, 1.1),
    ...scatter(900, 0.024, 0.055, 3, 0.88, 16, 1.2),
    ...scatter(900, 0.018, 0.034, 3, 0.86, 16, 1.2),
    ...scatter(2200, 0.010, 0.022, 2, 0.84, 11, 1.1),
    ...scatter(2200, 0.010, 0.018, 2, 0.84, 11, 1.1),
    ...scatter(3000, 0.005, 0.011, 1, 0.82, 4, 0.4),
    ...scatter(3000, 0.005, 0.010, 1, 0.82, 4, 0.4),
    () => {
      scene.add(floor, ...made)
      for (const o of [floor, ...made]) {
        const c = o.clone()
        c.material = castMat
        casts.add(c)
      }
    },
  ]
  return {
    steps,
    scene,
    casts,
    pictures,
    heights,
    quad,
    dispose() {
      pictures.dispose()
      heights.dispose()
      for (const g of geometries) g.dispose()
      for (const mesh of made) mesh.dispose()
      for (const x of [material, castMat, lit]) x.dispose()
      quad.geometry.dispose()
    },
  }
}

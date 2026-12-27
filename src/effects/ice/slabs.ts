import * as THREE from "three"
import { MOST_PLANES, solid, type Cut } from "../kaleido/stones"
import { NOISE, PACK, SKY, SUN } from "./sky"
import { SNOW } from "./snow"
import { SOAK } from "./under"

/**
 * The pressure ridge: plates the lake has broken and stood on end. Each is a
 * list of planes, so a ray can be followed through it from face to face.
 */
const SHAPES = 7

function plate(random: () => number, chunky: boolean): Cut {
  const planes: THREE.Vector4[] = []
  const put = (x: number, y: number, z: number, w: number) => {
    const l = Math.hypot(x, y, z)
    planes.push(new THREE.Vector4(x / l, y / l, z / l, w))
  }
  const thick = chunky ? 0.34 + random() * 0.12 : 0.13 + random() * 0.09
  put((random() - 0.5) * 0.07, (random() - 0.5) * 0.07, 1, thick)
  put((random() - 0.5) * 0.07, (random() - 0.5) * 0.07, -1, thick)
  const n = 5 + Math.floor(random() * 2)
  const a0 = random() * 6.28
  for (let i = 0; i < n; i++) {
    const a = a0 + ((i + (random() - 0.5) * 0.6) / n) * 6.283
    put(Math.cos(a), Math.sin(a), (random() - 0.5) * 0.7, 0.5 + random() * 0.5)
  }
  // Corners knocked off.
  for (let i = 0; i < 6; i++) {
    const a = random() * 6.283, s = random() < 0.5 ? -1 : 1
    put(Math.cos(a), Math.sin(a), s * (0.7 + random() * 1.4), 0.46 + random() * 0.22)
  }
  return solid(planes)
}

const ROT = "vec3 rot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }"
const PLACE = /* glsl */ `
attribute vec4 iAt; attribute vec4 iTurn; attribute float iSeed; uniform float uFlip;
varying vec3 vPos; varying vec3 vW; flat varying vec3 vN; flat varying vec4 vTurn; flat varying vec2 vKind;
${ROT}
void place() { vPos = position; vN = normal; vTurn = iTurn; vKind = vec2(iAt.w, iSeed); vW = rot(iTurn, position) * iAt.w + iAt.xyz; }
`
const VERT = /* glsl */ `
${PLACE} uniform vec3 uEye;
void main() {
  place();
  vec3 eye = vec3(uEye.x, uEye.y * uFlip, uEye.z);
  if (iAt.w <= 0.0 || dot(rot(iTurn, normal), eye - vW) <= 0.0) { gl_Position = vec4(0.0, 0.0, 9.0, 1.0); return; }
  gl_Position = projectionMatrix * viewMatrix * vec4(vW.x, vW.y * uFlip, vW.z, 1.0);
}`

const FRAG = /* glsl */ `
${PACK} ${NOISE} ${SKY} ${SOAK} ${ROT} ${SNOW}
uniform vec3 uEye; uniform float uFlip; uniform vec4 uPlane[${MOST_PLANES}]; uniform int uPlanes;
varying vec3 vPos; varying vec3 vW; flat varying vec3 vN; flat varying vec4 vTurn; flat varying vec2 vKind;
float leave(vec3 p, vec3 d, out vec3 n) {
  float t = 1e3; n = vec3(0.0, 0.0, 1.0);
  for (int i = 0; i < uPlanes; i++) {
    float s = dot(uPlane[i].xyz, d);
    if (s < 1e-4) continue;
    float h = max(uPlane[i].w - dot(uPlane[i].xyz, p), 0.0) / s;
    if (h < t) { t = h; n = uPlane[i].xyz; }
  }
  return t;
}
vec2 lay(vec3 p, vec3 n) { vec3 a = abs(n); return a.z > max(a.x, a.y) ? p.xy : a.x > a.y ? p.yz : p.xz + 3.3; }
// A face that broke is never flat: shallow scoops, and finer ones in them.
vec3 rough(vec3 p, vec3 n, float k) {
  vec2 q = lay(p, n) * vKind.x + vKind.y * 9.0;
  vec3 a = vec3(nz(q * 0.30).xy, nz(q * 0.30 + 0.5).x) - 0.5, b = vec3(nz(q * 1.1).xy, nz(q * 1.1 + 0.5).y) - 0.5;
  return normalize(n + (a * 0.80 + b * 0.34 + (vec3(nz(q * 3.4).xy, 0.5) - 0.5) * 0.16) * k);
}
// Through the ice, from face to face.
vec3 through(vec3 from, vec3 v, vec3 face, vec3 sun, float k) {
  // No two plates froze in the same water.
  float thick = 0.9 + 2.2 * fract(vKind.y * 7.31);
  vec3 d = refract(v, face, 1.0 / 1.31), p = from, got = vec3(0.0), left = vec3(1.0);
  float way = 0.0;
  // Two old breaks run through each plate, seen where a ray crosses them.
  vec4 r1 = fract(vec4(12.9, 78.2, 37.7, 91.3) * (vKind.y + 0.13) * 3.7), r2 = fract(r1.yzwx * 5.31 + 0.17);
  vec3 b1 = normalize(r1.xyz - 0.5), b2 = normalize(r2.xyz - 0.5);
  for (int j = 0; j < 4; j++) {
    vec3 n; float t = leave(p, d, n);
    vec3 mid = p + d * t * 0.5;
    // Tiny air bubbles hold some of the sun that has come this far through.
    vec3 m; float in_ = leave(mid, sun, m) * vKind.x, step_ = t * vKind.x;
    float haze = 0.05 + 0.60 * smoothstep(0.48, 0.75, nz(vec2(mid.z * vKind.x * 1.7, dot(mid.xy, vec2(0.13, 0.09)) * vKind.x) + vKind.y * 5.0).x);
    got += left * exp(-SOAK * thick * (way + step_ * 0.5)) * (1.0 - exp(-haze * step_)) * (exp(-SOAK * in_ * 1.1 * thick) * vec3(1.5, 1.42, 1.3) * smoothstep(-0.3, 0.6, rot(vTurn, mid).y * vKind.x + vW.y + 0.35) + vec3(0.10, 0.22, 0.28));
    for (int b = 0; b < 2; b++) {
      vec3 bn = b == 0 ? b1 : b2; float w0 = (b == 0 ? r1.w : r2.w) * 0.5 - 0.25;
      float den = dot(bn, d), at = (w0 - dot(bn, p)) / (abs(den) < 1e-3 ? 1e-3 : den);
      if (at <= 0.0 || at >= t) continue;
      vec3 h = p + d * at; vec2 hq = lay(h, bn) * vKind.x + vKind.y * 3.0;
      vec4 g = nz(hq * 0.55);
      // The break opened in tongues: a bright lip where each one stopped, faint arcs behind it, clear ice beyond.
      float tuft = nz(hq * 2.3 + 0.2).z, open = g.x + (nz(hq * 1.7).y - 0.5) * 0.35 - 0.56, ow = max(fwidth(open), 0.004);
      float in3 = smoothstep(0.0, min(ow, 0.08), open);
      float film = in3 * (0.10 + 0.75 * exp(-max(open, 0.0) * 34.0) + 0.16 * smoothstep(0.3, 1.0, sin(open * 70.0)) * (1.0 - smoothstep(0.02, 0.06, ow)) + 0.30 * smoothstep(0.66, 0.86, tuft)) * (0.35 + 0.65 * (1.0 - abs(den)));
      // Strings of small bubbles, caught along it.
      vec2 cell = floor(hq * 16.0), in2 = fract(hq * 16.0) - 0.5;
      float pick = fract(sin(dot(cell, vec2(12.9898, 78.233)) + vKind.y * 60.0) * 43758.5453);
      film = max(film, 0.9 * (1.0 - smoothstep(0.10, 0.24, length(in2) / (0.4 + pick))) * step(0.80, pick) * smoothstep(0.35, 0.6, g.y));
      got += left * film * 0.75 * exp(-SOAK * thick * (way + at * vKind.x)) * (vec3(0.62, 0.80, 0.90) + vec3(0.9, 0.8, 0.6) * exp(-SOAK * in_ * 1.5));
      left *= 1.0 - film * 0.5;
    }
    way += step_; left *= exp(-haze * step_ * 0.8);
    p += d * t;
    n = rough(p, n, 0.8 * k);
    if (dot(n, d) < 0.05) n = normalize(n + d * 0.3);
    vec3 o = refract(d, -n, 1.31);
    if (dot(o, o) > 0.0) {
      float T = 1.0 - (0.02 + 0.98 * pow(max(1.0 - dot(o, n), 0.0), 5.0));
      got += left * T * room(rot(vTurn, o)) * exp(-SOAK * thick * way);
      left *= 1.0 - T;
      if (left.x < 0.05) break;
    }
    d = reflect(d, n);
  }
  return got + left * exp(-SOAK * thick * way) * vec3(0.05, 0.24, 0.30);

}
void main() {
  if (vW.y < -0.01) discard;
  vec4 back = vec4(-vTurn.xyz, vTurn.w);
  vec3 eye = vec3(uEye.x, uEye.y * uFlip, uEye.z);
  vec3 w = normalize(vW - eye), v = rot(back, w), sun = rot(back, SUN);
  vec2 q = lay(vPos, vN) * vKind.x + vKind.y * 9.0;
  float far = length(vW - eye), k = 1.0 - smoothstep(20.0, 50.0, far);
  vec3 face = rough(vPos, vN, k);
  // Rims are chipped, scoop by scoop.
  float brink0 = 9.0;
  for (int i = 0; i < uPlanes; i++) {
    float c = dot(uPlane[i].xyz, vN);
    if (c < 0.9999) brink0 = min(brink0, (uPlane[i].w - dot(uPlane[i].xyz, vPos)) / sqrt(1.0 - c * c));
  }
  float brink = brink0 * vKind.x;
  vec4 bite = nz(q * 0.9 + 0.7);
  float gone = 1.0 - smoothstep(0.0, 0.02, brink - 0.13 * max(bite.x - 0.46, 0.0) * 2.0);
  face = normalize(face + (vec3(bite.yz, bite.x) - vec3(0.5, 0.35, 0.5)) * 1.7 * gone * k);
  if (dot(face, v) > -0.02) face = normalize(face - v * (dot(face, v) + 0.03));
  float c0 = max(-dot(v, face), 0.0);
  float F = 0.02 + 0.98 * pow(max(1.0 - c0, 0.0), 5.0);
  float px = max(length(fwidth(vW)) * 0.7, 1e-4);

  // Two rays a pixel, or the far edges seen through it are stepped.
  vec3 slip = (dFdx(vPos) + dFdy(vPos) * 0.4) * 0.25;
  vec3 got = through(vPos + slip, v, face, sun, k);
  if (far < 24.0) got = 0.5 * (got + through(vPos - slip, v, face, sun, k));
  vec3 N = rot(vTurn, face), r = reflect(w, N);
  vec3 c = got * (1.0 - F) + room(r) * F;
  vec3 H = normalize(SUN - w);
  c += vec3(1.0, 0.9, 0.75) * pow(max(dot(N, H), 0.0), 260.0) * 16.0 * step(0.0, dot(rot(vTurn, vN), SUN));
  // Crushed white along the edges, rime on the faces, snow on whatever looks up.
  float crumb = nz(q * 1.3).w, big = nz(q * 0.35 + 0.2).x;
  float edge = (1.0 - smoothstep(0.0, 0.006 + 0.07 * max(crumb - 0.35, 0.0) + px, brink)) * (0.35 + 0.65 * crumb);
  // Old melt runs, scrapes, and frost feathering in from the rims.
  float scrape = nz(vec2(q.x * 0.35 + q.y * 0.12, q.y * 2.3)).z, grit = nz(q * 2.7).z;
  float rime = smoothstep(0.54, 0.86, big + (scrape - 0.59) * 0.25 + (grit - 0.59) * 0.6 + 0.20 * (1.0 - smoothstep(0.0, 0.30, brink))) * 0.50 + 0.05 * smoothstep(0.74, 0.90, scrape);
  float up = rot(vTurn, vN).y;
  float snow = smoothstep(0.52, 0.72, up + (big - 0.5) * 0.9 + (crumb - 0.5) * 0.35);
  // Blown snow has banked up against its foot.
  if (vKind.x > 0.3) snow = max(snow, 1.0 - smoothstep(0.0, 0.10, vW.y - 0.10 - 0.75 * max(nz(vW.xz * 0.45 + 0.3).x - 0.35, 0.0) - 0.05 * crumb));
  float lit = max(dot(N, SUN), 0.0);
  vec3 white = vec3(0.40, 0.58, 0.76) * (0.55 + 0.35 * N.y) + vec3(1.35, 1.15, 0.92) * lit;
  c = mix(c, white + got * 0.35, clamp(max(edge * 0.75, rime), 0.0, 1.0));
  float grain = (nz(q * 4.7).z - 0.59) * 0.8 + (nz(q * 11.0).w - 0.5) * 0.35 * (1.0 - smoothstep(0.004, 0.02, px));
  // It thins to nothing at its border, in grains.
  snow = smoothstep(0.25, 0.75, snow + grain * 0.9);
  c = mix(c, snowy(vW, normalize(mix(N, vec3(0.0, 1.0, 0.0), 0.25) + (vec3(nz(q * 1.1).x, 0.5, nz(q * 1.1 + 0.3).x) - 0.5) * 1.3 + (vec3(nz(q * 3.3).x, 0.5, nz(q * 3.3 + 0.3).x) - 0.5) * 0.8), 1.0, w) * (1.0 + grain * 0.6), snow);
  // Little light gets down between them.
  if (vKind.x > 0.09) c *= mix(vec3(0.20, 0.36, 0.46), vec3(1.0), smoothstep(-0.03, 0.07 + 0.30 * vKind.x, vW.y));
  // A chip is too thin to have a colour of its own: it shows the lake's.
  if (vKind.x < 0.09) c = c * mix(vec3(0.42, 0.74, 0.80), vec3(0.85, 0.95, 0.97), fract(vKind.y * 13.7)) + vec3(0.0, 0.08, 0.10) * (1.0 - fract(vKind.y * 13.7));
  c = mix(sky(vec3(w.x, 0.03, w.z)), c, exp(-far * 0.0042));
  gl_FragColor = pack(c);
}`

/** The sun through the ridge, laid out flat on the lake. What each plate lets by is multiplied together. */
export const SPAN = { x: -20, z: -30, size: 36 }
const CAST_VERT = /* glsl */ `
${PLACE}
void main() {
  place();
  vec3 s = ${`vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)})`};
  if (iAt.w <= 0.0 || dot(rot(iTurn, normal), s) <= 0.0) { gl_Position = vec4(0.0, 0.0, 9.0, 1.0); return; }
  vec3 p = vW - s * (vW.y / s.y);
  gl_Position = vec4((p.x - ${SPAN.x.toFixed(1)}) / ${(SPAN.size / 2).toFixed(1)} - 1.0, (p.z - ${SPAN.z.toFixed(1)}) / ${(SPAN.size / 2).toFixed(1)} - 1.0, 0.0, 1.0);
}`
const CAST_FRAG = /* glsl */ `
${NOISE} ${SOAK} ${ROT}
uniform vec4 uPlane[${MOST_PLANES}]; uniform int uPlanes;
varying vec3 vPos; varying vec3 vW; flat varying vec3 vN; flat varying vec4 vTurn; flat varying vec2 vKind;
void main() {
  if (vW.y < -0.02) discard;
  vec3 d = -rot(vec4(-vTurn.xyz, vTurn.w), vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)}));
  float t = 1e3;
  for (int i = 0; i < uPlanes; i++) { float s = dot(uPlane[i].xyz, d); if (s > 1e-4) t = min(t, max(uPlane[i].w - dot(uPlane[i].xyz, vPos), 0.0) / s); }
  float milk = 0.45 + 0.5 * nz(vPos.xy * 0.4 + vKind.y * 9.0).x;
  gl_FragColor = vec4(exp(-SOAK * t * vKind.x * 1.4) * milk, 1.0);
}`

/** The line the ridge follows over the lake, right to left. */
const LINE = [[13, -8.5], [7.5, -9.5], [3.4, -9.4], [0.2, -11.5], [-4.5, -15.5], [-11, -21], [-24, -33]].map(([x, z]) => new THREE.Vector3(x, 0, z))
export const ridge = new THREE.CatmullRomCurve3(LINE)
/** Where it is highest, in front of the sun. */
const PEAK = new THREE.Vector3(3.3, 0, -9.6)

export function createSlabs(shared: Record<string, THREE.IUniform>, random: () => number, chipCount: number) {
  const scene = new THREE.Scene()
  const cast = new THREE.Scene()
  const made: { dispose(): void }[] = []
  const lists: number[][][] = Array.from({ length: SHAPES }, () => [])
  const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3()
  const put = (shape: number, x: number, y: number, z: number, s: number) => lists[shape].push([x, y, z, s, q.x, q.y, q.z, q.w, random()])

  for (let i = 0; i < 58; i++) {
    const near = i < 24
    const u = near ? 0.22 + random() * 0.24 : random()
    ridge.getPoint(u, p)
    const high = Math.exp(-((p.distanceTo(PEAK) / 3.4) ** 2))
    const s = (0.42 + random() * 0.5) * (0.72 + 0.72 * high)
    // Standing on edge, faces more or less towards us, leaning on each other.
    e.set(-0.2 + (random() - 0.5) * 1.15, (random() - 0.5) * 1.9, random() * 6.28, "YXZ")
    q.setFromEuler(e)
    put(i % 5, p.x + (random() - 0.5) * 1.3, s * (0.16 + random() * 0.30), p.z + (random() - 0.5) * 1.7, s)
  }
  for (let i = 0; i < 210; i++) {
    const near = i < 90
    ridge.getPoint(near ? 0.16 + random() * 0.36 : random(), p)
    const s = 0.095 + random() ** 2 * 0.235
    q.setFromEuler(e.set(random() * 6.28, random() * 6.28, random() * 6.28))
    const out = (random() + random() + random() - 1.5) * 2.1
    put(5 + (i % 2), p.x + (random() - 0.5) * 1.5, s * 0.18, p.z + out + 0.35, s)
  }
  // More ridges, far out.
  for (let i = 0; i < 60; i++) {
    const row = i % 3
    const x = -50 + random() * 100
    q.setFromEuler(e.set((random() - 0.5) * 1.4, (random() - 0.5) * 2.4, random() * 6.28, "YXZ"))
    const s = 0.5 + random() * 0.9
    put(i % 5, x, s * 0.3, -38 - row * 17 + Math.sin(x * 0.1 + row * 2) * 5, s)
  }

  const chips = new THREE.InstancedBufferAttribute(new Float32Array(chipCount * 4), 4)
  const spins = new THREE.InstancedBufferAttribute(new Float32Array(chipCount * 4), 4)
  chips.setUsage(THREE.DynamicDrawUsage)
  spins.setUsage(THREE.DynamicDrawUsage)

  const shapes = Array.from({ length: SHAPES }, (_, i) => plate(random, i >= 5))
  const mesh = (cut: Cut, at: THREE.InstancedBufferAttribute, turn: THREE.InstancedBufferAttribute, seed: THREE.InstancedBufferAttribute, n: number, casts: boolean) => {
    const g = new THREE.InstancedBufferGeometry()
    for (const k of ["position", "normal"]) g.setAttribute(k, cut.geometry.attributes[k])
    g.setAttribute("iAt", at)
    g.setAttribute("iTurn", turn)
    g.setAttribute("iSeed", seed)
    g.instanceCount = n
    const uniforms = { ...shared, uPlane: { value: Array.from({ length: MOST_PLANES }, (_, i) => cut.planes[i] ?? new THREE.Vector4(0, 0, 1, 99)) }, uPlanes: { value: cut.planes.length } }
    const add = (to: THREE.Scene, m: THREE.ShaderMaterial) => {
      const o = new THREE.Mesh(g, m)
      o.frustumCulled = false
      to.add(o)
      made.push(m)
    }
    add(scene, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.DoubleSide }))
    if (casts) add(cast, new THREE.ShaderMaterial({ vertexShader: CAST_VERT, fragmentShader: CAST_FRAG, uniforms, side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor }))
    made.push(g)
  }
  const attr = (rows: number[][], from: number, size: number) => new THREE.InstancedBufferAttribute(new Float32Array(rows.flatMap((r) => r.slice(from, from + size))), size)
  shapes.forEach((cut, i) => mesh(cut, attr(lists[i], 0, 4), attr(lists[i], 4, 4), attr(lists[i], 8, 1), lists[i].length, true))
  mesh(shapes[5], chips, spins, new THREE.InstancedBufferAttribute(Float32Array.from({ length: chipCount }, () => random()), 1), chipCount, false)

  // Where the loose pieces touch the ice.
  const feet = attr([...lists[5], ...lists[6]].map((r) => [r[0], 0, r[2], r[3] * 0.75]), 0, 4)

  return {
    scene,
    cast,
    feet,
    chips,
    spins,
    dispose() {
      for (const m of made) m.dispose()
    },
  }
}

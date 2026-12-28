import * as THREE from "three"
import { breathe, meanwhile } from "@/lib/breathe"
import { PACK } from "../ice/sky"
import load from "./foil.bake.ts?baked"
import { DIGITS, type Digit, FILLS } from "./foil"
import { LIGHT, ROOM } from "./room"

/** How tall a numeral is, in metres. */
export const TALL = 1.52
const WIDE = 128
const STEPS = FILLS.length

/** One cut and welded shape at every fill, ready for the GPU. */
export interface Shape {
  readonly geometry: THREE.BufferGeometry
  readonly tAt: THREE.DataTexture
  readonly tTurn: THREE.DataTexture
  readonly rows: number
  /** Where the ribbon is tied, and the lowest and highest point, at each fill. Metres from the middle. */
  readonly tie: readonly [number, number][]
  readonly low: readonly number[]
}

/** Which kept steps a fill lies between: 0 to STEPS - 1. */
export function stepOf(fill: number) {
  let i = 0
  while (i < STEPS - 2 && fill > FILLS[i + 1]) i++
  return i + Math.min(1, Math.max(0, (fill - FILLS[i]) / (FILLS[i + 1] - FILLS[i])))
}
export const along = (list: readonly number[], step: number) => {
  const i = Math.min(list.length - 2, Math.floor(step))
  return list[i] + (list[i + 1] - list[i]) * (step - i)
}

async function shape(d: Digit, data: Record<string, Float32Array | Uint16Array>): Promise<Shape> {
  const index = data[`index${d}`] as Uint16Array, flat = data[`flat${d}`] as Float32Array, at = data[`at${d}`] as Float32Array
  const n = flat.length / 3
  // The weld: a flat strip outside the seam, as real ones have.
  const seen = new Map<number, [number, number]>()
  for (let t = 0; t < index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = index[t + k], b = index[t + ((k + 1) % 3)], key = Math.min(a, b) * 65536 + Math.max(a, b)
      if (seen.has(key)) seen.delete(key)
      else seen.set(key, [a, b])
    }
  const rim = [...seen.values()]
  const place = new Map<number, number>()
  for (const [a, b] of rim) for (const v of [a, b]) if (!place.has(v)) place.set(v, place.size)
  const m = place.size, all = n + m * 2
  const rows = Math.ceil(all / WIDE)
  const pos = new Float32Array(WIDE * rows * STEPS * 4), turn = new Float32Array(WIDE * rows * STEPS * 4)
  const tie: [number, number][] = [], low: number[] = []
  let tied = -1
  for (let s = 0; s < STEPS; s++) {
    await breathe()
    const from = s * n * 3, to = s * rows * WIDE * 4
    const nrm = new Float32Array(n * 3)
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3]
      const ux = at[from + b] - at[from + a], uy = at[from + b + 1] - at[from + a + 1], uz = at[from + b + 2] - at[from + a + 2]
      const vx = at[from + c] - at[from + a], vy = at[from + c + 1] - at[from + a + 1], vz = at[from + c + 2] - at[from + a + 2]
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx
      for (const i of [a, b, c]) {
        nrm[i] += x
        nrm[i + 1] += y
        nrm[i + 2] += z
      }
    }
    // Smoothed over the neighbours twice, or a sharp fold shows the lattice it was worked out on.
    for (let r = 0; r < 2; r++) {
      const old = nrm.slice(), l = (i: number) => Math.hypot(old[i], old[i + 1], old[i + 2]) || 1
      for (let i = 0; i < n * 3; i += 3) { const k = 2 / l(i); nrm[i] = old[i] * k; nrm[i + 1] = old[i + 1] * k; nrm[i + 2] = old[i + 2] * k }
      for (let t = 0; t < index.length; t += 3)
        for (let k = 0; k < 3; k++) {
          const a = index[t + k] * 3, b = index[t + ((k + 1) % 3)] * 3, w = 1 / l(b)
          nrm[a] += old[b] * w; nrm[a + 1] += old[b + 1] * w; nrm[a + 2] += old[b + 2] * w
        }
    }
    let least = 9
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]) || 1
      for (let k = 0; k < 3; k++) {
        pos[to + i * 4 + k] = at[from + i * 3 + k] * TALL
        turn[to + i * 4 + k] = nrm[i * 3 + k] / l
      }
      pos[to + i * 4 + 3] = flat[i * 3 + 2] * TALL
      least = Math.min(least, at[from + i * 3 + 1] * TALL)
    }
    low.push(least)
    const out = new Float32Array(m * 2)
    for (const [a, b] of rim) {
      // Which way is out comes from the flat pattern: blown up, the rim folds back on itself.
      const dx = flat[b * 3] - flat[a * 3], dy = flat[b * 3 + 1] - flat[a * 3 + 1]
      for (const v of [a, b]) {
        out[place.get(v)! * 2] += dy
        out[place.get(v)! * 2 + 1] -= dx
      }
    }
    for (const [v, j] of place) {
      const l = Math.hypot(out[j * 2], out[j * 2 + 1]) || 1
      for (let e = 0; e < 2; e++) {
        const i = to + (n + j * 2 + e) * 4, w = e * 0.0125
        pos[i] = at[from + v * 3] * TALL + (out[j * 2] / l) * w
        pos[i + 1] = at[from + v * 3 + 1] * TALL + (out[j * 2 + 1] / l) * w
        pos[i + 2] = 0.0006
        pos[i + 3] = -0.001 - w
        turn[i + 2] = 1
      }
    }
    if (tied < 0) {
      // Tied at the lowest place near the middle.
      let best = 1e9
      for (const [v] of place) {
        const score = flat[v * 3 + 1] + Math.abs(flat[v * 3] + (d === "7" ? 0.1 : 0)) * 1.5
        if (score < best) {
          best = score
          tied = v
        }
      }
    }
    tie.push([at[from + tied * 3] * TALL, at[from + tied * 3 + 1] * TALL])
  }
  const tris = [...index]
  for (const [a, b] of rim) {
    const i = n + place.get(a)! * 2, j = n + place.get(b)! * 2
    tris.push(i, i + 1, j, j, i + 1, j + 1)
  }
  const lay = new Float32Array(all * 3)
  lay.set(flat)
  for (const [v, j] of place) for (let e = 0; e < 2; e++) lay.set([flat[v * 3], flat[v * 3 + 1], -1], (n + j * 2 + e) * 3)
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(lay, 3))
  geometry.setIndex(tris)
  geometry.instanceCount = 2
  const tex = (a: Float32Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(a, WIDE, rows * STEPS, THREE.RGBAFormat, THREE.FloatType)
    t.needsUpdate = true
    return t
  }
  return { geometry, tAt: tex(pos), tTurn: tex(turn), rows, tie, low }
}

/** Finds a corner of the foil at its present fill, hangs its limp end and stands it in the room. */
const BODY = /* glsl */ `
uniform highp sampler2D tAt; uniform highp sampler2D tTurn; uniform int uRows; uniform float uStep; uniform mat4 uPlace; uniform vec4 uHang;
varying vec3 vP; varying vec3 vN; varying vec3 vL; varying vec3 vFlat;
// Long folds down the length of it, and a few small ones.
float crumple(vec2 q) {
  float a = q.x * 21.0 + 1.3 * sin(q.y * 6.0) + 1.7 * q.y, b = q.x * 47.0 - 9.0 * q.y + 1.5 * sin(q.y * 11.0 + q.x * 5.0), c = q.y * 31.0 + 2.2 * sin(q.x * 13.0) + 6.0 * q.x;
  return 0.5 + 0.17 * sin(a) + 0.058 * sin(b) * (0.6 + 0.4 * sin(q.y * 9.0)) + 0.036 * sin(c);
}
void body(float side_) {
  float fold = 0.0;
  int l = min(int(uStep), ${STEPS - 2}); float f = uStep - float(l);
  ivec2 at = ivec2(gl_VertexID % ${WIDE}, gl_VertexID / ${WIDE});
  vec4 a = texelFetch(tAt, at + ivec2(0, l * uRows), 0), b = texelFetch(tAt, at + ivec2(0, (l + 1) * uRows), 0);
  vec3 n = normalize(mix(texelFetch(tTurn, at + ivec2(0, l * uRows), 0).xyz, texelFetch(tTurn, at + ivec2(0, (l + 1) * uRows), 0).xyz, f));
  vec4 p = mix(a, b, f);
  // Empty foil keeps the shape it was crumpled into, both sheets together.
  if (uHang.z > 0.0005) {
    vec2 q = position.xy; float e = 0.004, h = crumple(q), empty = uHang.z * (1.0 - smoothstep(0.004, 0.05, p.z)) * smoothstep(-0.05, 0.12, uHang.w - p.y);
    vec2 g = (vec2(crumple(q + vec2(e, 0.0)), crumple(q + vec2(0.0, e))) - h) / e / ${TALL.toFixed(2)} * empty;
    fold = max(h - 0.5, 0.0) * empty; p.z = p.z * side_ + (h - 0.5) * empty; n = normalize(vec3(n.xy - g * n.z * side_, n.z)); n.z *= side_;
  } else { p.z *= side_; n.z *= side_; }
  // The part with no gas in it hangs like a cloth and trails behind.
  float k = max(uHang.w - p.y, 0.0), slack = uHang.z * 3.85;
  // And it buckles: folds over itself, and so is shorter than when it was cut.
  float arm = max(-0.04 - p.x, 0.0); p.y -= slack * 0.50 * arm * arm; n.x -= slack * arm * n.y; p.y += slack * 0.26 * k; p.z += slack * 0.075 * (1.0 - cos(k * 10.5)); n.y += slack * 0.79 * sin(k * 10.5) * n.z; p.x += slack * 0.05 * sin(k * 5.0);
  p.z += uHang.y * k * k; float dz = -2.0 * uHang.y * k;
  p.x += uHang.x * k * k; float dx = -2.0 * uHang.x * k;
  n = normalize(vec3(n.x, n.y - dz * n.z - dx * n.x, n.z));
  vec4 w = uPlace * vec4(p.xyz, 1.0);
  // Whatever would go through the floor lies down on it.
  float dip = 0.03 - w.y, soft = sqrt(dip * dip + 0.0016), under = 0.5 * (dip + soft), g_ = 0.5 * (1.0 + dip / soft);
  w.z += under * 0.9; w.y += under * 1.10 + g_ * (0.008 * side_ + 0.35 * fold);
  vec3 m = mat3(uPlace) * n; vP = w.xyz; vN = vec3(m.x, m.y * (1.0 - 1.10 * g_) + 0.9 * g_ * m.z, m.z * (1.0 - 1.10 * g_) - 0.9 * g_ * m.y); vL = p.xyz; vFlat = vec3(position.xy, p.w);
}
`
const VERT = `${BODY} uniform float uFlip; void main() { body(gl_InstanceID == 0 ? 1.0 : -1.0); gl_Position = projectionMatrix * viewMatrix * vec4(vP.x, vP.y * uFlip, vP.z, 1.0); }`

const FRAG = /* glsl */ `
${LIGHT} ${PACK}
uniform vec3 uEye; uniform float uFlip; uniform vec3 uTint; uniform float uTight; uniform float uMe; uniform sampler2D tMap; uniform mat4 uBack[4]; uniform vec3 uTints[4];
varying vec3 vP; varying vec3 vN; varying vec3 vL; varying vec3 vFlat;
// Another numeral, met by a ray: a flat picture of it that knows which way it faces.
void others(vec3 p, vec3 d, float lod, inout vec3 c) {
  float near = 1e3;
  for (int i = 0; i < 4; i++) {
    if (abs(float(i) - uMe) < 0.5) continue;
    vec3 o = (uBack[i] * vec4(p, 1.0)).xyz, r = mat3(uBack[i]) * d;
    float t = -o.z / r.z; if (t < 0.02 || t > near) continue;
    vec2 q = (o + r * t).xy / ${(TALL * 1.12).toFixed(3)} + 0.5; if (q.x < 0.02 || q.x > 0.98 || q.y < 0.02 || q.y > 0.98) continue;
    vec4 m = textureLod(tMap, vec2((q.x + float(i)) * 0.25, q.y), min(lod - log2(max(abs(r.z), 0.1)) * 0.5, 6.5)); if (m.a < 0.05) continue;
    vec3 n = vec3(m.xy / m.a, 0.0); n.z = sqrt(max(1.0 - dot(n.xy, n.xy), 0.02)); n = normalize(n);
    if (r.z > 0.0) n.z = -n.z;
    vec3 R = normalize(transpose(mat3(uBack[i])) * reflect(normalize(r), n)), P = p + d * t;
    vec3 s = seen(P, R, 2.0 + lod * 0.6) * uTints[i];
    c = mix(c, s, smoothstep(0.1, 0.9, m.a) * smoothstep(0.10, 0.40, abs(r.z)) * smoothstep(0.02, 0.34, t)); near = t;
  }
}
void main() {
  vec3 eye = vec3(uEye.x, uEye.y * uFlip, uEye.z), v = normalize(vP - eye), n = normalize(vN);
  float weld = 1.0 - smoothstep(-0.0009, -0.0002, vFlat.z), px = length(fwidth(vP));
  if (dot(n, v) > 0.0) n = reflect(n, v);
  // Foil keeps the marks of every fold it has had: flat facets with sharp borders, pulled out as it tightens.
  vec2 q = vFlat.xy;
  vec4 a = nz(q * 0.55 + uMe * 0.31), b = nz(q * 1.7 + uMe * 0.17);
  vec3 crease = vec3((a.z - 0.59) * 0.9 + (b.z - 0.59) * 0.5, (nz(q.yx * 0.6 + 0.4).z - 0.59) * 0.9 + (nz(q.yx * 1.8 + 0.7).z - 0.59) * 0.5, 0.0);
  n = normalize(n + crease * mix(0.22, 0.020, uTight) * (1.0 + 2.2 * (1.0 - smoothstep(0.03, 0.12, vP.y))) * (1.0 - weld) * (1.0 - smoothstep(0.004, 0.02, length(fwidth(q)))));
  // The weld is pressed in fine ribs.
  float rib = sin((q.x + q.y * 0.6) * 1100.0 + 9.0 * a.x + 14.0 * b.y) * (0.25 + 1.3 * smoothstep(0.35, 0.7, b.x)) * (1.0 - smoothstep(0.0008, 0.0022, px));
  n = normalize(n + weld * vec3(rib * 0.10 + (a.x - 0.5) * 0.8, (b.y - 0.5) * 0.9, 0.0));
  if (dot(n, v) > -0.02) n = normalize(n - v * (dot(n, v) + 0.03));
  vec3 r = reflect(v, n);
  float c0 = clamp(-dot(v, n), 0.0, 1.0);
  // Curved foil squeezes the whole room into a few pixels.
  float bend = length(fwidth(r));
  float edge = 1.0 - smoothstep(0.0, 0.42, c0);
  float lod = max(log2(bend * 420.0 + 1.0), 0.9 + weld * 2.4 + edge * 3.6 + (1.0 - uTight) * 1.5);
  vec3 c = seen(vP, r, lod);
  others(vP + r * 0.01, r, clamp(log2(bend * 340.0 + 3.0) + edge * 1.5, 2.8, 6.5), c);
  vec3 F = uTint + (1.0 - uTint) * pow(1.0 - c0, 5.0);
  c *= F * mix(0.93, 0.7, weld);
  float s = sunlit(vP); if (s > 0.0) s *= shade(vP + n * 0.012 + SUN * 0.02);
  vec3 h = normalize(SUN - v); float nh = max(dot(n, h), 0.0), al = 0.0035 + bend * 0.004 + weld * 0.05, D = al / (3.1416 * pow(nh * nh * (al - 1.0) + 1.0, 2.0));
  c += SUNLIGHT * s * F * min(D, 30.0) * (1.0 - 0.7 * edge) * mix(0.4, 1.0, uTight) * 0.25 * step(0.0, dot(n, SUN));
  // A breath of haze on the surface scatters a little of it.
  c += uTint * (SUNLIGHT * s * max(dot(n, SUN), 0.0) * 0.012 + ambient(vP, n) * 0.02);
  // Down on the boards it sees little but itself.
  c *= 0.42 + 0.58 * smoothstep(0.0, 0.16, vP.y);
  gl_FragColor = pack(c);
}`

const MAP_VERT = `${BODY} uniform float uMe;
void main() { body(1.0); vN = vec3(0.0); 
  vec2 q = vL.xy / ${(TALL * 0.56).toFixed(4)};
  int l = min(int(uStep), ${STEPS - 2}); ivec2 at = ivec2(gl_VertexID % ${WIDE}, gl_VertexID / ${WIDE});
  vN = mix(texelFetch(tTurn, at + ivec2(0, l * uRows), 0).xyz, texelFetch(tTurn, at + ivec2(0, (l + 1) * uRows), 0).xyz, uStep - float(l));
  gl_Position = vec4((q.x + uMe * 2.0 - 3.0) * 0.25, q.y, 0.5 - vL.z, 1.0); }`
const MAP_FRAG = "varying vec3 vN; void main() { gl_FragColor = vec4(normalize(vN).xy, 0.0, 1.0); }"

/** Sun thrown back off the foil, laid where it lands. The tighter a triangle ends up, the brighter it is. */
const dazzleVert = (floor: boolean) => `${BODY} ${LIGHT}
varying vec3 vFrom; varying vec3 vTo; varying float vOn;
void main() {
  body(dot(mat3(uPlace) * vec3(0.0, 0.0, 1.0), SUN) > 0.0 ? 1.0 : -1.0);
  vec3 r = reflect(-SUN, normalize(vN));
  float t = ${floor ? "-vP.y / min(r.y, -1e-4)" : `(${ROOM.back.toFixed(2)} - vP.z) / min(r.z, -1e-4)`};
  vTo = vP + r * t; vFrom = vP;
  bool ok = dot(vN, SUN) > 0.02 && ${floor ? "r.y < -0.05" : "r.z < -0.05"} && t < 7.0;
  vOn = ok ? sunlit(vP) * (1.0 - smoothstep(3.0, 7.0, t)) : -9.0;
  gl_Position = ${floor ? "vec4((vTo.x + 4.2) / 4.2 - 1.0, (vTo.z + 1.7) / 2.6 - 1.0, 0.0, 1.0)" : "vec4((vTo.x + 4.2) / 4.2 - 1.0, vTo.y / 2.1 - 1.0, 0.0, 1.0)"};
  if (!ok) gl_Position = vec4(0.0, 0.0, 9.0, 1.0);
}`
const DAZZLE_FRAG = (floor: boolean) => /* glsl */ `${LIGHT}
uniform vec3 uTint; varying vec3 vFrom; varying vec3 vTo; varying float vOn;
void main() {
  if (vOn <= 0.0) discard;
  float a = abs(dot(cross(dFdx(vFrom), dFdy(vFrom)), SUN)), b = length(cross(dFdx(vTo), dFdy(vTo)));
  gl_FragColor = vec4(SUNLIGHT * uTint * vOn * min(a / max(b, 1e-9), 1.6) * ${floor ? "1.5" : "1.8"}, 1.0);
}`

export async function createBalloons(shared: Record<string, THREE.IUniform>, tints: THREE.Vector3[]) {
  const data = await meanwhile(load())
  const shapes = {} as Record<Digit, Shape>
  for (const d of DIGITS) shapes[d] = await shape(d, data)
  const order: Digit[] = ["2", "0", "2", "7"]
  const scenes = { main: new THREE.Group(), shade: new THREE.Scene(), map: new THREE.Scene(), wall: new THREE.Scene(), floor: new THREE.Scene() }
  const mats: THREE.Material[] = []
  const each = order.map((d, i) => {
    const s = shapes[d]
    const own = {
      tAt: { value: s.tAt },
      tTurn: { value: s.tTurn },
      uRows: { value: s.rows },
      uStep: { value: STEPS - 1 },
      uPlace: { value: new THREE.Matrix4() },
      uHang: { value: new THREE.Vector4() },
      uTint: { value: tints[i] },
      uTight: { value: 1 },
      uMe: { value: i },
    }
    const uniforms = { ...shared, ...own }
    const one = new THREE.InstancedBufferGeometry()
    one.setAttribute("position", s.geometry.attributes.position)
    one.setIndex(s.geometry.index)
    one.instanceCount = 1
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}) => {
      const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, side: THREE.DoubleSide, forceSinglePass: true, ...more })
      const mesh = new THREE.Mesh(g, m)
      mesh.frustumCulled = false
      to.add(mesh)
      mats.push(m)
    }
    const light = { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false } as const
    add(scenes.main, s.geometry, VERT, FRAG)
    add(scenes.shade, s.geometry, VERT, "void main() { gl_FragColor = vec4(1.0); }")
    add(scenes.map, one, MAP_VERT, MAP_FRAG)
    add(scenes.wall, one, dazzleVert(false), DAZZLE_FRAG(false), light)
    add(scenes.floor, one, dazzleVert(true), DAZZLE_FRAG(true), light)
    return { digit: d, shape: s, own }
  })
  return {
    each,
    scenes,
    dispose() {
      for (const m of mats) m.dispose()
      for (const s of Object.values(shapes)) {
        s.geometry.dispose()
        s.tAt.dispose()
        s.tTurn.dispose()
      }
    },
  }
}

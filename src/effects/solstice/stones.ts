import * as THREE from "three"
import { LIGHT_GLSL, NOISE_GLSL, SKY_GLSL } from "./light"

/** Value noise in 3D, for shaping stone on the CPU. */
function hash3(x: number, y: number, z: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
export function noise3(x: number, y: number, z: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  const fx = x - xi, fy = y - yi, fz = z - zi
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz)
  let r = 0
  for (let k = 0; k < 8; k++) {
    const dx = k & 1, dy = (k >> 1) & 1, dz = (k >> 2) & 1
    r += (dx ? ux : 1 - ux) * (dy ? uy : 1 - uy) * (dz ? uz : 1 - uz) * hash3(xi + dx, yi + dy, zi + dz, s)
  }
  return r
}

export interface StoneShape {
  /** How much narrower it is at the top. */
  taper?: number
  /** How rough it has been left, 1 being a field stone. */
  rough?: number
  /** Lying down: no shoulder, a flatter top. */
  slab?: boolean
}

/**
 * A sarsen: a block with rounded corners, split flat along a few planes,
 * then worn hollow and fluted by five thousand years of rain. Snow is piled
 * on everything that faces up; `snow` says how deep, 0 to 1.
 */
export function stoneGeometry(w: number, h: number, d: number, seed: number, { taper = 0.2, rough = 1, slab = false }: StoneShape = {}) {
  const per = (m: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(m / 0.115)))
  // Shared vertices, so the surface runs on round the corners.
  const box = new THREE.BoxGeometry(2, 2, 2, per(w, 10, 34), per(h, 10, 52), per(d, 8, 22))
  const src = box.attributes.position as THREE.BufferAttribute
  const keyOf = new Map<string, number>()
  const points: number[] = []
  const remap = new Uint32Array(src.count)
  for (let i = 0; i < src.count; i++) {
    const k = `${src.getX(i).toFixed(4)},${src.getY(i).toFixed(4)},${src.getZ(i).toFixed(4)}`
    let n = keyOf.get(k)
    if (n === undefined) {
      n = points.length / 3
      points.push(src.getX(i), src.getY(i), src.getZ(i))
      keyOf.set(k, n)
    }
    remap[i] = n
  }
  const boxIndex = box.index as THREE.BufferAttribute
  const index = new Uint32Array(boxIndex.count)
  for (let i = 0; i < index.length; i++) index[i] = remap[boxIndex.getX(i)]
  box.dispose()

  const pick = (k: number) => hash3(seed, k, 7, 11)
  // Planes the block has split along, leaning any way but mostly upright.
  const splits: { n: THREE.Vector3; off: number }[] = []
  for (let i = 0; i < 9; i++) {
    const a = pick(i) * Math.PI * 2
    const up = (pick(i + 20) - (slab ? 0.5 : 0.25)) * 1.1
    const n = new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize()
    const reach = Math.abs(n.x) * w * 0.5 + Math.abs(n.y) * h * 0.5 + Math.abs(n.z) * d * 0.5
    splits.push({ n, off: reach * (0.70 + 0.22 * pick(i + 40)) })
  }
  const v = new THREE.Vector3()
  const pos = new Float32Array(points.length)
  const lopsided = (pick(60) - 0.5) * 0.22
  for (let i = 0; i < points.length / 3; i++) {
    v.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2])
    const round = 7
    v.divideScalar(Math.pow(Math.abs(v.x) ** round + Math.abs(v.y) ** round + Math.abs(v.z) ** round, 1 / round))
    const up = (v.y + 1) / 2
    const narrow = 1 - taper * Math.pow(up, 1.6)
    v.x *= w * 0.5 * narrow
    v.z *= d * 0.5 * (1 - taper * 0.55 * up)
    v.y *= h * 0.5
    // One shoulder stands lower than the other.
    if (!slab) v.y += v.x * lopsided * up * up * (h / Math.max(w, 1)) * 0.6
    for (const s of splits) {
      const over = v.dot(s.n) - s.off
      if (over > 0) v.addScaledVector(s.n, -over * 0.88)
    }
    const { x, y, z } = v
    const ax = Math.hypot(x, z) || 1
    const broad = (noise3(x * 0.62, y * 0.5, z * 0.62, seed) - 0.5) * 0.46
    const hollow = -Math.pow(noise3(x * 1.5 + 9, y * 1.15, z * 1.5, seed + 1), 3) * 0.42
    const flute = (noise3(x * 3.1, y * 0.55, z * 3.1, seed + 2) - 0.5) * (slab ? 0.05 : 0.14)
    const lumps = (noise3(x * 4.2, y * 4.2, z * 4.2, seed + 3) - 0.5) * 0.085 + (noise3(x * 9, y * 9, z * 9, seed + 4) - 0.5) * 0.036
    const k = (broad + hollow + flute + lumps) * rough
    v.x += (x / ax) * k
    v.z += (z / ax) * k
    if (Math.abs(y) > h * 0.4) v.y += (broad * 0.6 + lumps) * Math.sign(y) * rough
    pos.set([v.x, v.y, v.z], i * 3)
  }
  const g = new THREE.BufferGeometry()
  const attr = new THREE.BufferAttribute(pos, 3)
  g.setAttribute("position", attr)
  g.setIndex(new THREE.BufferAttribute(index, 1))
  g.computeVertexNormals()
  // The snow: a pillow on every ledge, thickest away from its edges.
  const snow = new Float32Array(pos.length / 3)
  const nrm = g.attributes.normal
  for (let i = 0; i < snow.length; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]
    const s = THREE.MathUtils.smoothstep(nrm.getY(i) + (noise3(x * 2.2, y * 2.2, z * 2.2, seed + 6) - 0.5) * 0.35, 0.42, 0.86)
    snow[i] = s
    const deep = s * (0.15 + 0.10 * noise3(x * 1.3, 0, z * 1.3, seed + 7))
    pos[i * 3 + 1] += deep
    pos[i * 3] += nrm.getX(i) * deep * 0.45
    pos[i * 3 + 2] += nrm.getZ(i) * deep * 0.45
  }
  g.setAttribute("snow", new THREE.BufferAttribute(snow, 1))
  g.computeVertexNormals()
  return g
}

export function stoneMaterial(uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
attribute float snow;
varying vec3 vP; varying vec3 vN; varying vec3 vL; varying float vSnow;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  // Every stone is cut from a different part of the noise.
  vL = position + modelMatrix[3].xyz * 1.7;
  vN = normalize(mat3(modelMatrix) * normal);
  vSnow = snow;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
${LIGHT_GLSL}
uniform float uGround;
varying vec3 vP; varying vec3 vN; varying vec3 vL; varying float vSnow;
float relief(vec3 p) {
  float a = n3(p * vec3(3.4, 2.2, 3.4)) * 0.050;
  float b = n3(p * 9.0) * 0.026 + n3(p * 21.0 + 5.0) * 0.012;
  // Solution pits: small round holes, thick in places and missing in others.
  float where = smoothstep(0.48, 0.72, n3(p * 1.3 + 30.0));
  float pit = smoothstep(0.60, 0.86, n3(p * 12.0 + 11.0)) * where;
  // Cracks run where two sheets of noise meet.
  float cr = abs(n3(p * vec3(1.5, 0.7, 1.5) + 40.0) - 0.5) + 0.12 * n3(p * 7.0);
  return a + b - pit * 0.030 - 0.028 * (1.0 - smoothstep(0.0, 0.10, cr));
}
void main() {
  vec3 N = normalize(vN);
  float dist = length(vP - uCam);
  float fp = dist * 0.0011;
  // Grain finer than the pixel is left out.
  float e = max(0.012, fp * 1.5);
  float r0 = relief(vL);
  vec3 g = vec3(relief(vL + vec3(e, 0, 0)) - r0, relief(vL + vec3(0, e, 0)) - r0, relief(vL + vec3(0, 0, e)) - r0) / e;
  g -= N * dot(g, N);
  float snowy = smoothstep(0.30, 0.55, vSnow + (n3(vL * 5.0) - 0.5) * 0.5);
  // Dry snow blown into the hollows on the windward side.
  vec3 wind = normalize(vec3(0.75, 0.15, -0.65));
  // Turned out of true, so its edge never runs along the grid of the noise.
  vec3 sl = mat3(0.80, 0.36, -0.48, -0.60, 0.48, -0.64, 0.0, 0.80, 0.60) * (vL + 0.10 * (vec3(n3(vL * 7.0), n3(vL * 7.0 + 9.0), n3(vL * 7.0 + 5.0)) - 0.5));
  float caught = smoothstep(0.10, 0.75, dot(N, wind)) * smoothstep(0.545, 0.665, n3(sl * vec3(1.7, 2.6, 1.7) + 7.0) * 0.42 + n3(sl.zxy * 5.3 + 2.0) * 0.26 + n3(sl.yzx * 14.0) * 0.17 + n3(vL * 41.0) * 0.15);
  float drifted = smoothstep(0.55, 0.0, vP.y - uGround - 0.32 * n3(vL * 2.0)) * smoothstep(0.30, 0.70, n3(vL * 4.0) * 0.6 + n3(vL * 13.0) * 0.4 + 0.15);
  snowy = max(snowy, max(caught * 0.88, drifted * 0.8));
  N = normalize(N - g * mix(1.0, 0.12, snowy) * smoothstep(0.10, 0.02, fp));

  // Sarsen: grey silica, warm where it is fresh and dark where it stays damp.
  float broad = n3(vL * 0.8) * 0.6 + n3(vL * 2.3) * 0.4;
  float grain = n3(vL * 34.0) * 0.6 + n3(vL * 75.0) * 0.4;
  vec3 base = mix(vec3(0.225, 0.215, 0.205), vec3(0.42, 0.385, 0.33), smoothstep(0.25, 0.75, broad));
  base *= 0.80 + 0.40 * mix(grain, 0.5, smoothstep(0.02, 0.05, fp));
  // Rain has washed long pale and dark runs down the faces.
  float run = n3(vec3(vL.x * 4.6, vL.y * 0.42, vL.z * 4.6) + 3.0);
  base *= mix(0.70, 1.12, smoothstep(0.28, 0.68, run));
  // Lichen: grey-green crusts broken up at their edges, a little ochre.
  float crust = n3(vL * 1.9 + 14.0) * 0.55 + n3(vL * 6.5 + 2.0) * 0.30 + n3(vL * 24.0) * 0.15;
  base = mix(base, vec3(0.44, 0.47, 0.37), smoothstep(0.56, 0.66, crust) * 0.55);
  float ochre = n3(vL * 2.6 + 50.0) * 0.6 + n3(vL * 15.0 + 8.0) * 0.4;
  base = mix(base, vec3(0.48, 0.29, 0.10), smoothstep(0.62, 0.70, ochre) * 0.45);
  float hollow = clamp(0.5 + (r0 - 0.045) * 14.0, 0.0, 1.0);
  base *= mix(0.62, 1.08, hollow);
  // Damp at the foot.
  base *= mix(0.66, 1.0, smoothstep(0.0, 1.1, vP.y - uGround + 0.4 * n3(vL * 1.6)));
  vec3 alb = mix(base, vec3(0.82, 0.85, 0.90), snowy);

  float nl = dot(N, uKey);
  float sh = nl > -0.15 ? sunlit(vP, normalize(vN)) : 0.0;
  // Snow lets light in and passes it round the corner.
  float dif = mix(max(nl, 0.0), max((nl + 0.18) / 1.18, 0.0), snowy);
  float ao = mix(0.42, 1.0, smoothstep(0.0, 1.6, vP.y - uGround)) * mix(0.70, 1.0, hollow);
  vec3 c = alb * (uKeyCol * dif * sh + around(N) * ao);
  // Frost on the grain glitters along the lit edge.
  vec3 V = normalize(uCam - vP);
  vec3 H = normalize(V + uKey);
  c += uKeyCol * sh * pow(max(dot(N, H), 0.0), 26.0) * 0.10 * max(nl, 0.0);
  c += around(reflect(-V, N)) * 0.10 * pow(1.0 - max(dot(N, V), 0.0), 4.0) * ao;
  gl_FragColor = vec4(hazed(c, vP), 1.0);
}`,
  })
}

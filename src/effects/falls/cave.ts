import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { NOISE_GLSL } from "./noise"
import { floorSheet, wall, wallSheet } from "./shape"
import { MOUTH_GLSL } from "./water"

/** The cave round the viewer: a displaced arch of wet limestone, a rocky floor, ferns and hanging roots at the mouth. */

const ROCK_VERT = /* glsl */ `
attribute float aAo;
varying vec3 vW; varying vec3 vN; varying float vAo;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vAo = aAo; gl_Position = projectionMatrix * viewMatrix * w; }
`

// Light from the mouth on a surface: six patches of it, each with the colour now standing in it.
const LIGHT_GLSL = /* glsl */ `
vec3 mouthLight(vec3 p, vec3 n, float wrap) {
  vec3 e = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec3 q = vec3((mod(fi, 3.0) - 1.0) * 3.4, 1.0 + floor(fi / 3.0) * 2.4, 0.0);
    vec3 l = q - p; float d2 = dot(l, l); l /= sqrt(d2);
    vec3 c = mouthCol(q.xy, vec3(q.x * 0.09, (q.y - 2.1) * 0.09, -1.0), 6.0);
    e += c * max((dot(n, l) + wrap) / (1.0 + wrap), 0.0) * max(-l.z + 0.08, 0.0) * 8.0 / (3.14 * d2 + 4.0);
  }
  return e;
}
`

const ROCK_FRAG = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying float vAo;
${NOISE_GLSL}
${MOUTH_GLSL}
${LIGHT_GLSL}
float bumpH(vec3 p) {
  float r = abs(vn3(p * vec3(2.3, 4.6, 2.3) + 4.0) * 2.0 - 1.0); // cracks
  float r2 = abs(vn3(p.yzx * vec3(9.7, 5.1, 5.1) + 9.0) * 2.0 - 1.0), r3 = abs(vn3(p.zxy * vec3(13.0, 13.0, 23.0) + 2.0) * 2.0 - 1.0); // finer breaks, sharp at the bottom
  return vn3(p * vec3(3.0, 5.0, 3.0)) * 0.034 + smoothstep(0.0, 0.16, r) * 0.012 + smoothstep(0.0, 0.3, r2) * 0.010 + r3 * 0.010 + vn3(p * 14.0 + 5.0) * 0.016 + vn3(p * 31.0) * 0.012 + vn3(p * 78.0) * 0.005;
}
void main() {
  vec3 p = vW; vec3 v = normalize(cameraPosition - p);
  float px = length(fwidth(p));
  float e = max(0.012, px * 0.7);
  float h0 = bumpH(p);
  vec3 g = vec3(bumpH(p + vec3(e, 0, 0)) - h0, bumpH(p + vec3(0, e, 0)) - h0, bumpH(p + vec3(0, 0, e)) - h0) / e;
  vec3 N = normalize(vN);
  g -= N * dot(g, N);
  vec3 n = normalize(N - g * 0.85);
  // Limestone in beds, stained by the water that runs down it.
  float bed = vn(vec2(p.y * 5.0 + vn3(p * 0.8) * 3.0, 1.0));
  vec3 alb = mix(vec3(0.105, 0.085, 0.066), vec3(0.23, 0.195, 0.15), bed * 0.6 + 0.4 * vn3(p * 2.1));
  float stain = vn3(vec3(p.x * 2.6, p.y * 0.35, p.z * 2.6));
  alb = mix(alb, vec3(0.045, 0.042, 0.04), smoothstep(0.5, 0.75, stain) * 0.75);
  alb = mix(alb, vec3(0.20, 0.125, 0.07), smoothstep(0.62, 0.8, vn3(p * 1.3 + 9.0)) * 0.35);
  float cav = smoothstep(0.026, 0.062, h0);
  float ao = vAo * mix(0.45, 1.0, cav);
  // Moss where the daylight reaches and the spray lands.
  float reach = exp(-p.z * 0.42);
  float tuft = vn3(p * 46.0) * 0.6 + vn3(p * 110.0) * 0.4;
  float mossy = smoothstep(0.42, 0.56, vn3(p * 1.7 + 3.0) * 0.5 + vn3(p * 6.0) * 0.2 + tuft * 0.12 + cav * 0.03 + N.y * 0.22 + reach * 0.32 - 0.08) * smoothstep(-0.02, 0.12, p.y);
  vec3 moss = mix(vec3(0.045, 0.08, 0.014), vec3(0.15, 0.185, 0.03), vn3(p * 9.0)) * (0.45 + 1.1 * tuft);
  alb = mix(alb * 0.62, moss * 1.35, mossy);
  vec3 lightE = mouthLight(p, mix(n, N, mossy * 0.4), mossy * 0.35);
  float s = sunSoft(p) * step(0.02, p.z);
  vec3 sunE = vec3(3.0, 2.6, 1.95) * s * max(dot(n, uSun), 0.0);
  // Light thrown up off the pool, rippling over the roof and the undersides.
  vec2 cq = p.xz * 1.15 + n.xz * 0.8;
  float rip = pow(1.0 - abs(vn(cq + vec2(uTime * 0.22, uTime * 0.31)) * 2.0 - 1.0), 3.0) + pow(1.0 - abs(vn(cq * 1.9 - vec2(uTime * 0.27, 0.0) + 7.0) * 2.0 - 1.0), 3.0);
  float open = sunSoft(vec3(p.x * 0.6, 0.0, 2.2));
  lightE += vec3(0.42, 0.52, 0.46) * (0.20 + 0.36 * rip) * (0.35 + 1.1 * open) * smoothstep(0.35, -0.7, n.y) * exp(-p.z * 0.075) * 1.5;
  vec3 c = alb * (lightE * ao * 1.5 + sunE * ao + vec3(0.115, 0.135, 0.14) * ao);
  // The wet film mirrors the mouth, broken by the roughness of the stone.
  vec3 r = reflect(-v, n);
  float wet = (1.0 - mossy * 0.85) * smoothstep(0.25, 0.6, vn3(p * 0.9 + 21.0) + 0.25);
  if (r.z < -0.03) {
    r = reflect(-v, normalize(mix(n, N, 0.6)));
    r.z = min(r.z, -0.12);
    vec2 P = p.xy - r.xy * (p.z / r.z);
    float F = 0.03 + 0.07 * pow(1.0 - max(dot(v, normalize(mix(n, N, 0.5))), 0.0), 5.0);
    c += mouthRough(P, r) * F * wet * ao * ao * smoothstep(0.03, 0.7, -r.z) * (0.4 + 0.9 * cav) * 0.62;
  }
  c += vec3(3.0, 2.6, 1.95) * s * wet * pow(max(dot(r, uSun), 0.0), 24.0) * 0.16;
  // Underwater and at the waterline the stone goes dark.
  float dry = smoothstep(0.03, 0.26, p.y + 0.14 * (vn3(p * 3.0) - 0.5) + 0.05 * vn3(p * 11.0));
  c *= mix(0.2, 1.0, dry);
  gl_FragColor = vec4(pack(c), 1.0);
}
`

const LEAF_VERT = /* glsl */ `
attribute vec4 aSeed; // phase, hue, stiffness, -
attribute float aS; // 0 at the root, 1 at the tip
uniform float uTime; uniform vec2 uHalf; // half the picture, in pixels
varying vec3 vW; varying vec3 vN; varying float vS; varying float vHue;
void main() {
  vec4 w = instanceMatrix * vec4(position, 1.0);
  float k = aS * aS * aSeed.z;
  w.x += (sin(uTime * 1.7 + aSeed.x + w.y) + 0.5 * sin(uTime * 3.9 + aSeed.x * 2.0)) * 0.022 * k;
  w.y += sin(uTime * 2.3 + aSeed.x * 1.7) * 0.02 * k;
  vW = w.xyz; vN = normalize(mat3(instanceMatrix) * normal); vS = aS; vHue = aSeed.y;
  gl_Position = projectionMatrix * viewMatrix * w;
  // A leaflet seen edge on is thinner than a pixel and breaks into dots: each edge steps out half a pixel.
  vec4 c = projectionMatrix * viewMatrix * (w + vec4(normalize(mat3(instanceMatrix) * vec3(0.0, 1.0, 0.0)) * 0.01, 0.0));
  vec2 side = (c.xy / c.w - gl_Position.xy / gl_Position.w) * uHalf;
  gl_Position.xy += side / max(length(side), 1e-4) * sign(normal.y) * 0.6 / uHalf * gl_Position.w;
}
`
const LEAF_FRAG = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying float vS; varying float vHue;
${NOISE_GLSL}
${MOUTH_GLSL}
${LIGHT_GLSL}
void main() {
  vec3 v = normalize(cameraPosition - vW);
  vec3 n = normalize(vN); if (dot(n, v) < 0.0) n = -n;
  vec3 green = mix(vec3(0.05, 0.12, 0.016), vec3(0.15, 0.21, 0.03), vHue);
  green = mix(green, vec3(0.22, 0.13, 0.04), smoothstep(0.93, 1.0, vHue) * 0.8);
  vec3 front = mouthLight(vW, n, 0.2);
  vec3 back = mouthLight(vW, -n, 0.2);
  float s = sunSoft(vW);
  float nl = dot(n, uSun);
  vec3 sun = vec3(3.0, 2.6, 1.95) * s;
  // Daylight comes through the blade yellower than it bounces off.
  vec3 c = green * mix(0.55, 1.25, smoothstep(-0.7, 0.7, vN.y)) * (front * 1.3 + sun * max(nl, 0.0)) + green * vec3(1.5, 1.35, 0.45) * (back * 1.1 + sun * max(-nl, 0.0) * 0.5);
  vec3 r = reflect(-v, n);
  if (r.z < -0.05) c += mouthCol(vW.xy - r.xy * (vW.z / r.z), r, 6.0) * 0.045;
  gl_FragColor = vec4(pack(c), 1.0);
}
`

async function lit(g: THREE.BufferGeometry, ao: Float32Array) {
  await breathe()
  g.computeVertexNormals()
  g.setAttribute("aAo", new THREE.BufferAttribute(ao, 1))
  return g
}

/** A fern frond, one unit long: a drooping rib with pairs of tapering leaflets. */
function frondGeo() {
  const pos: number[] = []
  const nor: number[] = []
  const ss: number[] = []
  const tri = (a: number[], b: number[], c: number[], s: number, n: number[], m = n, o = n) => {
    pos.push(...a, ...b, ...c)
    nor.push(...n, ...m, ...o)
    ss.push(s, s, s)
  }
  const rib = (s: number) => [0, s * (1 - 0.18 * s), 0.12 * s - 0.55 * s * s]
  const N = 19
  for (let i = 0; i < N; i++) {
    const s = 0.1 + (0.9 * i) / N
    const o = rib(s)
    const len = 0.27 * Math.pow(Math.sin(Math.PI * Math.min(1, s * 0.86 + 0.17)), 0.8) + 0.012
    const w = 0.018 * (0.66 + len * 2.4)
    for (const sd of [-1, 1]) {
      // Three joints along the leaflet, angled forward and curling down.
      const at = (t: number) => [sd * len * t, o[1] + len * t * 0.42, o[2] - len * t * t * 0.4 + 0.012 * t]
      const J = [0, 0.18, 0.42, 0.68, 0.88, 1]
      const W = [0.45, 0.95, 1, 0.82, 0.55, 0]
      const wide = (p: number[], k: number) => [
        [p[0], p[1] - w * k, p[2]],
        [p[0], p[1] + w * k, p[2]],
      ]
      const jit = Math.sin(i * 12.9 + sd * 4.1) * 0.16
      for (let j = 0; j < 5; j++) {
        const a = wide(at(J[j]), W[j])
        const b = wide(at(J[j + 1]), W[j + 1])
        // Arched across its width, so each leaflet has a light side and a dark one.
        const lo = [sd * (0.15 + J[j] * 0.5), jit - 0.75, 0.8]
        const hi = [sd * (0.15 + J[j] * 0.5), jit + 0.75, 0.8]
        tri(a[0], b[0], a[1], s, lo, lo, hi)
        if (j < 4) tri(a[1], b[0], b[1], s, hi, lo, hi)
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    const a = rib(i / 12)
    const b = rib((i + 1) / 12)
    const w = 0.013 * (1.25 - i / 12)
    tri([-w, a[1], a[2]], [w, a[1], a[2]], [0, b[1], b[2]], i / 12, [0, 0, 1])
    tri([w, a[1], a[2]], [w * 0.8, b[1], b[2]], [0, b[1], b[2]], i / 12, [0, 0, 1])
  }
  const g = new THREE.InstancedBufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute("aS", new THREE.Float32BufferAttribute(ss, 1))
  return g
}

/** A small pointed leaf folded along its middle, for the hanging creepers. */
function leafGeo() {
  const g = new THREE.InstancedBufferGeometry()
  const P = [0, 0, 0, -0.32, 0.4, 0.1, 0, 0.42, 0, 0, 0, 0, 0, 0.42, 0, 0.32, 0.4, 0.1, -0.32, 0.4, 0.1, 0, 1, -0.12, 0, 0.42, 0, 0, 0.42, 0, 0, 1, -0.12, 0.32, 0.4, 0.1]
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute("aS", new THREE.Float32BufferAttribute([0, 0.5, 0.5, 0, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 1, 0.5], 1))
  g.computeVertexNormals()
  return g
}

/** What `cave.bake.ts` has worked out. */
export type Baked = Record<"floor" | "floorAo" | "wall" | "wallAo", Float32Array>

export async function buildCave(scene: THREE.Scene, uniforms: Record<string, THREE.IUniform>, baked: Baked) {
  const trash: { dispose(): void }[] = []
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  const rock = new THREE.ShaderMaterial({ vertexShader: ROCK_VERT, fragmentShader: ROCK_FRAG, uniforms, side: THREE.DoubleSide })
  await breathe()
  const wallG = await lit(wallSheet(baked.wall), baked.wallAo)
  await breathe()
  const floorG = await lit(floorSheet(baked.floor), baked.floorAo)
  await breathe()
  for (const g of [wallG, floorG]) {
    const m = new THREE.Mesh(g, rock)
    m.frustumCulled = false
    scene.add(m)
    trash.push(g)
  }
  trash.push(rock)

  // ---- Plants.
  const leaf = new THREE.ShaderMaterial({ vertexShader: LEAF_VERT, fragmentShader: LEAF_FRAG, uniforms, side: THREE.DoubleSide })
  trash.push(leaf)
  const instanced = (g: THREE.BufferGeometry, ms: THREE.Matrix4[], stiff: number) => {
    const s = new Float32Array(ms.length * 4)
    for (let i = 0; i < ms.length; i++) s.set([rnd() * 6.28, rnd(), stiff * (0.6 + rnd() * 0.8), 0], i * 4)
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(s, 4))
    const m = new THREE.InstancedMesh(g, leaf, ms.length)
    ms.forEach((x, i) => m.setMatrixAt(i, x))
    m.frustumCulled = false
    scene.add(m)
    trash.push(g)
  }
  const mFrom = (at: THREE.Vector3, along: THREE.Vector3, size: number) => {
    // y runs along the blade, z is its upper face.
    const y = along.clone().normalize()
    const x = new THREE.Vector3().crossVectors(y, new THREE.Vector3(0, 1, 0.001)).normalize()
    const z = new THREE.Vector3().crossVectors(x, y)
    return new THREE.Matrix4().makeBasis(x, y, z).scale(new THREE.Vector3(size, size, size)).setPosition(at)
  }

  const fronds: THREE.Matrix4[] = []
  const crown = (at: THREE.Vector3, out: THREE.Vector3, n: number, size: number) => {
    const t1 = new THREE.Vector3(out.y, -out.x, 0.3).normalize()
    const t2 = new THREE.Vector3().crossVectors(out, t1)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.28 + rnd()
      const dir = out
        .clone()
        .multiplyScalar(0.55 + rnd() * 0.6)
        .addScaledVector(t1, Math.cos(a))
        .addScaledVector(t2, Math.sin(a) * 0.8)
      dir.y += 0.25
      fronds.push(mFrom(at, dir, size * (0.65 + rnd() * 0.6)))
    }
  }
  const p = new THREE.Vector3()
  const q = new THREE.Vector3()
  for (let i = 0; i < 40; i++) {
    const a = i < 15 ? 0.03 + rnd() * 0.3 : i < 31 ? 0.68 + rnd() * 0.29 : 0.33 + rnd() * 0.34
    const z = 0.15 + Math.pow(rnd(), 1.6) * 2.6
    wall(a, z, p)
    const mid = q.set(p.x * 0.25, 2.2, z + 0.5)
    const out = mid.sub(p).normalize().clone()
    if (p.y < 0.15 || (i >= 31 && Math.abs(p.x) < 0.9)) continue
    crown(p.clone().addScaledVector(out, -0.13), out, 6 + Math.floor(rnd() * 5), 0.55 + rnd() * 0.6)
  }
  instanced(frondGeo(), fronds, 1)

  // Creepers hanging from the lip of the roof, leaves in pairs down each stem.
  const leaves: THREE.Matrix4[] = []
  const stems: number[] = []
  for (let i = 0; i < 26; i++) {
    const side = rnd() < 0.5 ? 0.2 + rnd() * 0.17 : 0.63 + rnd() * 0.17
    wall(i % 5 === 0 ? 0.36 + rnd() * 0.28 : side, 0.2 + rnd() * 1.1, p)
    const L = 0.5 + rnd() * rnd() * 2.4
    const bend = (rnd() - 0.5) * 0.3
    const n = Math.floor(L * (9 + rnd() * 9))
    let prev = p.clone()
    prev.y += 0.1
    for (let k = 1; k <= n; k++) {
      const s = k / n
      const c = new THREE.Vector3(p.x + bend * s * s + Math.sin(s * 9 + i) * 0.025, p.y + 0.1 - L * s, p.z + Math.cos(s * 7 + i) * 0.025)
      const w = (0.0075 + (i % 4) * 0.0015) * (1.12 - s * 0.5)
      stems.push(prev.x - w, prev.y, prev.z, prev.x + w, prev.y, prev.z, c.x + w, c.y, c.z, prev.x - w, prev.y, prev.z, c.x + w, c.y, c.z, c.x - w, c.y, c.z)
      const a = k * 2.4 + i
      const dir = new THREE.Vector3(Math.cos(a), -0.5 - rnd() * 0.5, Math.sin(a) * 0.8)
      leaves.push(mFrom(c, dir, (0.085 + rnd() * rnd() * 0.12) * (1.1 - s * 0.5)))
      prev = c
    }
  }
  instanced(leafGeo(), leaves, 0.4)
  const sg = new THREE.BufferGeometry()
  sg.setAttribute("position", new THREE.Float32BufferAttribute(stems, 3))
  sg.setAttribute("normal", new THREE.Float32BufferAttribute(stems.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3))
  sg.setAttribute("aAo", new THREE.Float32BufferAttribute(new Float32Array(stems.length / 3).fill(0.5), 1))
  const stemMesh = new THREE.Mesh(sg, rock)
  stemMesh.frustumCulled = false
  scene.add(stemMesh)
  trash.push(sg)

  return () => trash.forEach((x) => x.dispose())
}

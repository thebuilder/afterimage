import * as THREE from "three"
import { NODES, SLOTS } from "./cracks"
import { NOISE, SKY, SUN_IN, v3 } from "./sky"

/**
 * Everything inside the ice, drawn where it appears to be. The lake is flat, so
 * for any point under it the place on the surface where its light comes out can
 * be solved for; each corner is drawn there. Bends exactly as real ice does and
 * costs no more than drawing it straight.
 */
export const BEND = /* glsl */ `
uniform vec3 uEye;
vec3 out_(vec3 p) {
  vec2 to = p.xz - uEye.xz; float L = length(to), h = uEye.y, d = -p.y;
  if (d < 1e-4) return vec3(p.x, 0.0, p.z);
  float lo = 0.0, hi = L;
  for (int i = 0; i < 6; i++) { float m = 0.5 * (lo + hi), r = L - m; if (m / sqrt(m * m + h * h) > 1.31 * r / sqrt(r * r + d * d)) hi = m; else lo = m; }
  float s = 0.5 * (lo + hi);
  for (int i = 0; i < 5; i++) {
    float r = L - s, a = s * s + h * h, b = r * r + d * d;
    s -= (s / sqrt(a) - 1.31 * r / sqrt(b)) / (h * h / (a * sqrt(a)) + 1.31 * d * d / (b * sqrt(b)));
    s = clamp(s, lo, hi);
  }
  vec2 q = uEye.xz + to / max(L, 1e-5) * s;
  return vec3(q.x, 0.0, q.y);
}
`
/** What a metre of this ice takes out of light. */
export const SOAK = "const vec3 SOAK = vec3(1.75, 0.34, 0.26);"

const CRACK = /* glsl */ `
uniform highp sampler2D tNodes; uniform highp sampler2D tSlots; uniform float uTime;
struct Node { vec2 p; vec2 along; float s; };
Node node(int i, int n) {
  int j = min(i, n - 1);
  vec4 c = texelFetch(tNodes, ivec2(j, gl_InstanceID), 0);
  vec2 a = texelFetch(tNodes, ivec2(max(j - 1, 0), gl_InstanceID), 0).xy, b = texelFetch(tNodes, ivec2(min(j + 1, n - 1), gl_InstanceID), 0).xy;
  vec2 d = b - a; float l = length(d);
  return Node(c.xy, l > 1e-6 ? d / l : vec2(1.0, 0.0), c.z);
}
`

const SHEET_VERT = /* glsl */ `
${BEND} ${CRACK} ${NOISE}
varying vec3 vP; varying vec3 vS; varying vec3 vSide; varying vec4 vAt; flat varying vec4 vAge;
void main() {
  vec4 a = texelFetch(tSlots, ivec2(0, gl_InstanceID), 0), b = texelFetch(tSlots, ivec2(1, gl_InstanceID), 0);
  int n = int(b.x + 0.5);
  float front = (uTime - a.x) * a.y;
  if (n < 2 || front <= 0.0) { gl_Position = vec4(0.0, 0.0, 9.0, 1.0); return; }
  Node o = node(int(position.x + 0.5), n);
  vec2 side = vec2(-o.along.y, o.along.x);
  float seed = mod(a.w, 1000.0);
  // How deep it goes here: less towards its ends, and never level.
  float ends = sqrt(clamp(o.s / (b.y * 0.22 + 0.02) + 0.03, 0.0, 1.0)) * smoothstep(0.0, b.y * 0.6 + 0.02, b.y - o.s);
  // While it runs, the depth comes after the line.
  ends *= 1.0 - exp(-max(front - o.s, 0.0) * 0.55);
  float deep = min(a.z, b.y * 0.32) * ends * (0.45 + 0.9 * texture2D(tN, vec2(o.s * 0.13 + seed, seed * 0.7)).x);
  float d = position.y * deep;
  float lean = b.z + 0.5 * sin(o.s * 0.9 + seed) + 0.22 * sin(o.s * 3.1 + seed * 2.0);
  float off = lean * d + 0.035 * sin(d * 9.0 + o.s * 1.7 + seed) * smoothstep(0.0, 0.15, d);
  vec3 p = vec3(o.p.x + side.x * off, -d, o.p.y + side.y * off);
  vP = p; vS = out_(p);
  vSide = normalize(vec3(side.x, lean, side.y));
  vAt = vec4(o.s, d, position.y, deep);
  vAge = vec4(front, uTime - a.x, b.w > 0.0 ? 1.0 - (uTime - b.w) / 3.5 : 1.0, seed);
  gl_Position = projectionMatrix * viewMatrix * vec4(vS, 1.0);
}`

const SHEET_FRAG = /* glsl */ `
${NOISE} ${SKY} ${SOAK}
varying vec3 vP; varying vec3 vS; varying vec3 vSide; varying vec4 vAt; flat varying vec4 vAge;
void main() {
  float s = vAt.x, d = vAt.y, seed = vAge.w;
  // It opens from the top, the lower edge trailing behind.
  float ahead = vAge.x - s - d * 2.2;
  if (ahead < 0.0) discard;
  vec2 q = vec2(s, d);
  vec4 broad = nz(q * vec2(0.37, 0.61) + seed), mid = nz(q * vec2(1.1, 1.9) + seed * 1.7);
  // Ribs the front left behind, bowed the way it ran, and the fine hackle across them.
  float bow = s + d * d * 1.1 / max(vAt.w, 0.1) + (broad.y - 0.5) * 0.5;
  float w = fwidth(bow);
  float rib = sin(bow * 95.0) * (1.0 - smoothstep(0.010, 0.030, w)) * 0.6 + sin(bow * 31.0 + 2.0) * (1.0 - smoothstep(0.03, 0.09, w));
  // Fine plumes fanning down from the lip, the way glass tears.
  float plume = nz(vec2((s + d * 0.45 + (broad.w - 0.5) * 0.1) * 2.6, d * 0.42 + seed)).z;
  float fine = nz(vec2((s + d * 0.7) * 7.0, d * 1.1 + seed)).z;
  vec3 along = normalize(cross(vSide, vec3(0.0, 1.0, 0.0)));
  vec3 n = normalize(vSide + along * (rib * 0.10 + (mid.x - 0.5) * 0.7 + (plume - 0.59) * 0.9 + (fine - 0.59) * 0.4) + vec3(0.0, 1.0, 0.0) * ((mid.y - 0.5) * 0.9 + (broad.z - 0.59) * 0.5));
  vec3 v = normalize(vP - vS);
  if (dot(n, v) > 0.0) n = -n;
  float c = -dot(v, n);
  // Air in the crack: past the angle at which light cannot leave the ice it is a perfect mirror.
  float total = 1.0 - smoothstep(0.55, 0.80, c);
  vec3 r = reflect(v, n);
  vec3 up = r.y > 0.0 ? refract(r, vec3(0.0, -1.0, 0.0), 1.31) : vec3(0.0);
  vec3 seen = dot(up, up) > 0.0 ? sky(up) * 1.15 : vec3(0.02, 0.16, 0.20) + vec3(0.05, 0.13, 0.15) * (1.0 + r.y);
  float spark = pow(max(dot(r, -${v3(SUN_IN)}), 0.0), 60.0);
  // Where the two sides have closed up again there is nothing to see.
  float film = smoothstep(0.44, 0.76, broad.x * 0.62 + plume * 0.34 + fine * 0.16);
  float edge = 1.0 - smoothstep(0.50, 1.0, vAt.z + (plume - 0.59) * 0.8 + (fine - 0.59) * 0.4);
  float top = exp(-d * 34.0);
  // Crushed along the ribs and at its lips, it scatters what sun it gets.
  float torn = smoothstep(0.58, 0.92, plume * 0.7 + fine * 0.45 + 0.08 * rib);
  float frost = (0.035 + 0.40 * film * torn * torn + 0.10 * max(rib, 0.0) * film) * edge * (0.45 + 0.55 * exp(-d * 5.0)) + top * 0.30 * film;
  // A shallow one is a hairline with hardly a face to it.
  frost *= smoothstep(0.08, 0.60, vAt.w);
  float a = (0.035 + film * (0.17 + 0.72 * total)) * edge * smoothstep(0.01, 0.22, vAt.w);
  vec3 col = seen * a + vec3(0.62, 0.72, 0.76) * frost + vec3(1.0, 0.95, 0.85) * spark * film * 3.0 * edge;
  float way = length(vP - vS);
  col *= exp(-SOAK * (way + d * 0.9));
  col *= 1.0 + 1.6 * exp(-ahead * 1.4) * exp(-vAge.y * 1.5);
  float far = 1.0 - smoothstep(16.0, 34.0, length(vS - cameraPosition));
  gl_FragColor = vec4(min(col, vec3(1.6)) * clamp(vAge.z, 0.0, 1.0) * far * smoothstep(0.0, 0.06, ahead), 0.0);
}`

const LINE_VERT = /* glsl */ `
${CRACK}
varying vec3 vAt; flat varying vec4 vAge; flat varying vec2 vLong;
void main() {
  vec4 a = texelFetch(tSlots, ivec2(0, gl_InstanceID), 0), b = texelFetch(tSlots, ivec2(1, gl_InstanceID), 0);
  int n = int(b.x + 0.5);
  float front = (uTime - a.x) * a.y;
  if (n < 2 || front <= 0.0) { gl_Position = vec4(0.0, 0.0, 9.0, 1.0); return; }
  Node o = node(int(position.x + 0.5), n);
  vec2 side = vec2(-o.along.y, o.along.x);
  float wide = 0.075 + 0.0012 * length(o.p - cameraPosition.xz);
  vAt = vec3(o.s, position.y * wide, a.z);
  vAge = vec4(front, uTime - a.x, (b.w > 0.0 ? 1.0 - (uTime - b.w) / 3.5 : 1.0) * smoothstep(0.0, 0.05, b.y), mod(a.w, 1000.0));
  // How far to its end, unless that is on another crack, and whether it has a start.
  vLong = vec2(mod(a.w, 2000.0) > 500.0 ? 1e4 : b.y, a.w >= 2000.0 ? 1.0 : 0.0);
  vec2 p = o.p + side * position.y * wide;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, 0.0, p.y, 1.0);
}`
const LINE_FRAG = /* glsl */ `
${NOISE}
varying vec3 vAt; flat varying vec4 vAge; flat varying vec2 vLong;
void main() {
  if (vAt.x > vAge.x) discard;
  float s = vAt.x, e = vAt.y + (nz(vec2(s * 1.6, vAge.w)).w - 0.5) * 0.010;
  float px = max(fwidth(vAt.y), 1e-5);
  float left = vLong.x - s;
  float tip = clamp(left / (vLong.x * 0.7 + 0.01), 0.0, 1.0) * mix(1.0, smoothstep(0.0, 1.2, s), vLong.y);
  // Fresh, it is open and full of splinters; it settles in a while.
  float fresh = exp(-max(vAge.y, 0.0) * 0.22);
  float w = (0.0005 + 0.0021 * vAt.z * vAt.z) * (0.15 + 1.5 * smoothstep(0.30, 0.75, nz(vec2(s * 0.9, vAge.w * 1.3)).x)) * (0.7 + 0.8 * nz(vec2(s * 5.0, vAge.w)).z) * (1.0 + 1.3 * fresh) * (1.0 + 1.3 * fresh * exp(-s * 16.0) * (1.0 - 0.6 * vAt.z)) * sqrt(tip);
  float line = (1.0 - smoothstep(max(w - px, 0.0), w + px, abs(e))) * smoothstep(0.0, 0.45, tip) * min(1.0, w / px * 1.5 + 0.10);
  // Flakes lifted along its lips, on one side and then the other.
  float lip = texture2D(tN, vec2(s * 0.31 + vAge.w, 0.3)).y - 0.5;
  float reach = max(abs(lip) - 0.05, 0.0) * 0.20 * smoothstep(0.35, 0.9, tip) * smoothstep(0.25, 0.6, vAt.z);
  float inside = e * sign(lip);
  float chip = nz(vec2(s, e) * mat2(0.8, 0.6, -0.6, 0.8) * 1.3 + vAge.w).x;
  float flake = (1.0 - smoothstep(reach * 0.2, reach + 1e-4, inside)) * step(0.0, inside) * smoothstep(0.42, 0.60, chip);
  // Bridged here and there, and brighter where it is crushed.
  line *= 0.45 + 0.75 * smoothstep(0.42, 0.72, nz(vec2(s * 2.1, vAge.w * 0.7 + e * 3.0)).z);
  float a = max(line * (0.72 + 0.28 * fresh), flake * 0.20 * step(1e-3, reach)) * clamp(vAge.z, 0.0, 1.0);
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`

const GAS_VERT = /* glsl */ `
${BEND}
attribute vec4 iAt; attribute vec2 iKind;
varying vec2 vQ; varying vec3 vP; varying vec3 vS; flat varying vec2 vKind;
void main() {
  float a = atan(position.y, position.x);
  float R = iAt.w * (1.0 + 0.11 * sin(a * 2.0 + iKind.x * 40.0) + 0.06 * sin(a * 3.0 + iKind.x * 90.0));
  float l = length(position.xy);
  // A pancake of gas, its upper side a low dome.
  vP = vec3(iAt.x + position.x * R, iAt.y + iAt.w * 0.13 * (1.0 - l * l), iAt.z + position.y * R);
  vS = out_(vP); vQ = position.xy; vKind = iKind;
  gl_Position = projectionMatrix * viewMatrix * vec4(vS, 1.0);
}`
const GAS_FRAG = /* glsl */ `
${NOISE} ${SKY} ${SOAK}
varying vec2 vQ; varying vec3 vP; varying vec3 vS; flat varying vec2 vKind;
void main() {
  float l = length(vQ), px = fwidth(l);
  vec3 n = normalize(vec3(vQ.x * 0.55 * l, 1.0, vQ.y * 0.55 * l));
  vec3 v = normalize(vP - vS), r = reflect(v, n);
  vec3 up = refract(r, vec3(0.0, -1.0, 0.0), 1.31);
  vec3 seen = dot(up, up) > 0.0 ? sky(up) : vec3(0.10, 0.34, 0.42);
  vec2 turn = vQ / max(l, 1e-3);
  // The rim is thick on one side and all but gone on another; the middle is clouded by frost.
  float rim = smoothstep(0.45, 0.95, l) * smoothstep(0.25, 0.75, nz(turn * 0.09 + vKind.x * 5.0).x);
  // Hoar grows in from the rim in needles, and the ice above is not clean either.
  float grain = nz(vQ * 1.1 * vKind.x + vP.xz * 1.9).z - 0.59, hoar = nz(vec2(atan(vQ.y, vQ.x) * 1.9 + vKind.x * 9.0, l * 0.22)).z;
  rim *= 0.55 + 1.3 * smoothstep(0.45, 0.85, hoar);
  float milk = 0.42 * grain + 0.24 + 0.40 * rim + 0.75 * (nz(vQ * 0.12 + vKind.x * 7.0).x - 0.42) + 0.30 * (nz(vQ * 0.5 + vKind.x * 3.0).z - 0.59);
  // The side towards the sun is dimmer than the side it shines through to.
  float through = 0.75 + 0.45 * dot(normalize(vQ + 1e-5), -SUN.xz) * l;
  vec3 col = seen * (0.30 + 0.3 * rim) + vec3(0.80, 0.84, 0.86) * max(milk, 0.0) * through * 1.05;
  // The dome catches the sky on one flank and shades the other.
  float flank = dot(turn, normalize(vec2(-0.5, 0.86))) * smoothstep(0.35, 0.9, l);
  col += vec3(0.55, 0.62, 0.64) * pow(max(flank, 0.0), 3.0) * (1.0 - smoothstep(0.90, 1.0, l));
  col *= 1.0 - 0.45 * max(-flank, 0.0);
  milk += 0.5 * pow(max(flank, 0.0), 3.0);
  float way = length(vP - vS) - 0.9 * vP.y;
  // White near the top, bluer and dimmer the deeper it lies.
  col *= exp(-SOAK * vec3(0.62, 1.0, 1.0) * way) * exp(-0.55 * way);
  float a = (1.0 - smoothstep(1.0 - px * 1.5 - 0.10 * smoothstep(0.4, 0.8, hoar) - 0.02, 1.0, l)) * clamp(milk * 1.25, 0.06, 0.80) * vKind.y;
  a *= 1.0 - smoothstep(12.0, 24.0, length(vS - cameraPosition));
  gl_FragColor = vec4(col, a);
}`

export function createUnder(shared: Record<string, THREE.IUniform>, random: () => number) {
  const scene = new THREE.Scene()
  const add = (g: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, order: number, blend: Partial<THREE.ShaderMaterialParameters>) => {
    const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: shared, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...blend })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    scene.add(mesh)
    return mesh
  }
  // Light laid over light, the same in any order: 1 - (1 - a)(1 - b).
  const screen = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor } as const
  const strip = (rows: readonly number[]) => {
    const g = new THREE.InstancedBufferGeometry()
    const pos: number[] = []
    const index: number[] = []
    rows.forEach((y, j) => {
      for (let i = 0; i < NODES; i++) {
        pos.push(i, y, 0)
        if (i + 1 < NODES && j + 1 < rows.length) {
          const a = j * NODES + i
          index.push(a, a + 1, a + NODES, a + 1, a + NODES + 1, a + NODES)
        }
      }
    })
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setIndex(index)
    g.instanceCount = SLOTS
    return g
  }

  // Gas from the lake bed, caught as it rose: stacks of pancakes, one over another.
  const gas: number[][] = []
  for (let k = 0; k < 74; k++) {
    const [cx, cz, spread] = [[0.05, -3.7, 0.75], [1.75, -2.7, 0.8], [2.4, -5.2, 1.3], [-3.4, -6.2, 1.6], [0.3, -8.4, 2.2]][k % 5]
    const a = random() * 6.283, r = Math.sqrt(random()) * spread
    const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r]
    const size = 0.016 + random() ** 3 * 0.17
    let y = -0.05 - random() * 0.25
    const n = 2 + Math.floor(random() * 8)
    for (let i = 0; i < n; i++) {
      gas.push([x + (random() - 0.5) * size * 0.8, y, z + (random() - 0.5) * size * 0.8, size * (0.3 + random() * 0.8), random(), 0.65 + random() * 0.35])
      y -= 0.035 + random() * 0.11
    }
  }
  // And a sprinkling of single small ones.
  for (let k = 0; k < 520; k++) {
    const z = -1.4 - random() ** 1.5 * 11
    gas.push([(random() - 0.5) * (3 - z * 1.3), -0.04 - random() * 0.8, z, 0.004 + random() ** 3 * 0.02, random(), 0.8])
  }
  gas.sort((a, b) => a[1] - b[1])
  const disc = new THREE.CircleGeometry(1, 44)
  const ring = new THREE.InstancedBufferGeometry()
  ring.setIndex(disc.index)
  ring.setAttribute("position", disc.attributes.position)
  ring.setAttribute("iAt", new THREE.InstancedBufferAttribute(new Float32Array(gas.flatMap((g) => g.slice(0, 4))), 4))
  ring.setAttribute("iKind", new THREE.InstancedBufferAttribute(new Float32Array(gas.flatMap((g) => g.slice(4))), 2))
  ring.instanceCount = gas.length

  const meshes = [
    add(ring, GAS_VERT, GAS_FRAG, 0, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }),
    add(strip([0, 0.05, 0.12, 0.22, 0.34, 0.48, 0.64, 0.82, 1]), SHEET_VERT, SHEET_FRAG, 1, screen),
    add(strip([-1, 0, 1]), LINE_VERT, LINE_FRAG, 2, screen),
  ]
  return {
    scene,
    dispose() {
      for (const m of meshes) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}

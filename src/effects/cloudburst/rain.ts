import * as THREE from "three"
import { FOUNTAIN, LIGHT } from "./square"

/** Falling drops and what they throw up, a tile of each that follows its shower but stands still in the world. */
const DROPS = 3400, CROWNS = 900, TILE = 15
const WHERE = /* glsl */ `in vec4 aId; uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uPixel; ${LIGHT}
vec3 rnd(float n) { return fract(sin(vec3(n, n + 1.7, n + 3.1) * vec3(12.9898, 78.233, 39.425)) * 43758.5453); }
vec2 place(vec2 h, vec2 c) { return c + mod(h * ${TILE.toFixed(1)} - c + ${(TILE / 2).toFixed(1)}, ${TILE.toFixed(1)}) - ${(TILE / 2).toFixed(1)}; }
`
const DROP_VERT = /* glsl */ `${WHERE} out vec2 vQ; out float vA;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = position.xy; vA = 0.0; vec4 r = uRain[int(aId.w)]; if (r.w < 0.02) return;
  float speed = 9.5 + 2.5 * aId.z, t = uNow * speed / 13.0 + aId.z * 7.0, n = floor(t); vec3 h = rnd(aId.x * 91.0 + n * 3.7 + aId.y); vec2 at = place(h.xy, r.xy); float m = pour(at); if (h.z * 1.6 > m) return;
  float y = 13.0 * (1.0 - fract(t)); vec3 slant = normalize(vec3(0.07, -1.0, 0.03)), p = vec3(at.x, y, at.y) - slant * 0.0 + vec3(-0.07, 0.0, -0.03) * y, side = normalize(cross(slant, uEye - p)); float d = length(uEye - p), w = max(0.0045, uPixel.x * d * 0.62), l = 0.42 + 0.72 * aId.y * aId.y;
  vec3 q = p + side * position.x * w - slant * l * position.y; if (q.y < 0.0) q.y = 0.0; vA = (0.20 + 0.46 * aId.z * aId.z) * min(1.0, 0.0045 / w * 1.8) * smoothstep(13.0, 10.5, y); gl_Position = uVP * vec4(q, 1.0);
}`.replace("smoothstep(13.0, 10.5, y)", "(1.0 - smoothstep(10.5, 13.0, y))")
const DROP_FRAG = /* glsl */ `precision highp float; in vec2 vQ; in float vA; out vec4 o; void main() { float a = vA * (1.0 - vQ.x * vQ.x) * smoothstep(0.0, 0.3, vQ.y) * (1.0 - smoothstep(0.35, 1.0, vQ.y)); o = vec4(vec3(1.85, 1.66, 1.40) * a, a * 0.7); }`
const CROWN_VERT = /* glsl */ `${WHERE} out vec2 vQ; out float vT; out float vS;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = position.xy; vT = vS = 0.0; vec4 r = uRain[int(aId.w)]; if (r.w < 0.02) return;
  float t = uNow * (3.2 + aId.z) + aId.z * 9.0, n = floor(t); vec3 h = rnd(aId.x * 57.0 + n * 2.3 + aId.y * 5.0); vec2 at = place(h.xy, r.xy); if (h.z * 1.5 > pour(at)) return;
  vT = fract(t); vS = h.z; float size = 0.05 + 0.05 * fract(h.z * 17.0); vec3 p = vec3(at.x, 0.01, at.y), side = normalize(cross(vec3(0.0, 1.0, 0.0), uEye - p)); p += side * position.x * size * (0.5 + 0.9 * vT) + vec3(0.0, 1.0, 0.0) * position.y * size * 1.7; gl_Position = uVP * vec4(p, 1.0);
}`
const CROWN_FRAG = /* glsl */ `precision highp float; in vec2 vQ; in float vT; in float vS; out vec4 o;
void main() {
  // Beads thrown outward, up and over.
  float a = 0.0; for (int i = 0; i < 5; i++) { float k = float(i) / 4.0 * 2.0 - 1.0, s = fract(vS * 31.0 + float(i) * 0.37); vec2 c = vec2(k * (0.25 + 0.65 * vT), (0.55 + 0.5 * s) * 4.0 * vT * (1.0 - vT) * (1.0 - 0.4 * k * k)); vec2 d = (vQ - c) * vec2(1.0, 1.3); a += 1.0 - smoothstep(0.05, 0.19, length(d)); }
  a = min(a, 1.0) * 0.65 * (1.0 - vT * vT); o = vec4(vec3(1.35, 1.30, 1.22) * a, a);
}`

/** The body of the rain: a few thin sheets across each shower, streaked, lit by the low sun. */
const SHEET_VERT = /* glsl */ `${WHERE} out vec2 vQ; out vec3 vP; out float vA;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vQ = vec2(0.0); vP = vec3(0.0); vA = 0.0; vec4 r = uRain[int(aId.w)]; if (r.w < 0.02) return;
  float k = aId.x * 2.0 - 1.0, w = r.z * sqrt(1.0 - 0.8 * k * k); vQ = position.xy; vA = r.w; vP = vec3(r.x + position.x * w, position.y * 12.0, r.y + k * r.z * 0.85); vP.xz -= vec2(0.07, 0.03) * vP.y; gl_Position = uVP * vec4(vP, 1.0);
}`
const SHEET_FRAG = /* glsl */ `precision highp float; in vec2 vQ; in vec3 vP; in float vA; out vec4 o; uniform sampler2D tGrain; uniform float uNow;
void main() {
  float x = vP.x + 0.07 * vP.y, a = texture(tGrain, vec2(x * 1.3 + vP.z, vP.y * 0.028 + uNow * 0.42)).x * texture(tGrain, vec2(x * 3.4 + vP.z * 3.0, vP.y * 0.05 + uNow * 0.75)).y, soft = (1.0 - smoothstep(0.45, 1.0, abs(vQ.x))) * (1.0 - smoothstep(0.5, 1.0, vQ.y));
  a = smoothstep(0.10, 0.46, a) * soft * smoothstep(0.2, 4.5, vP.y) * min(vA, 1.5) * 0.045; o = vec4(vec3(1.50, 1.36, 1.16) * a, a);
}`

/** The fountain: beads on their way from a mouth to the water, each a short streak along its own path. */
const JETS = 1500
const JET_VERT = /* glsl */ `in vec4 aId; uniform mat4 uVP; uniform vec3 uEye; uniform vec2 uPixel; uniform float uNow; out vec2 vQ; out float vA;
vec3 path(float t, float a, float kind, float s) {
  vec3 d = vec3(cos(a), 0.0, sin(a)); float r, y;
  if (kind < 0.5) { r = 1.27 + 0.42 * t; y = 1.90 - 1.44 * t * t; } else if (kind < 1.5) { r = mix(2.42, 1.0, t); y = 0.55 + 2.05 * 4.0 * t * (1.0 - t) * 0.62 + 1.33 * t; } else if (kind < 2.5) { r = 0.58 + 0.30 * t; y = 2.80 - 0.90 * t * t; } else { r = (0.05 + 0.30 * s) * t; y = 3.15 + 3.0 * t * (1.0 - t) * (0.55 + 0.3 * s) - 0.34 * t; }
  return vec3(${FOUNTAIN.x.toFixed(2)}, 0.0, ${FOUNTAIN.z.toFixed(2)}) + d * r + vec3(0.0, y, 0.0);
}
void main() {
  float kind = aId.w, a = kind > 0.5 && kind < 1.5 ? (floor(aId.x * 12.0) + 0.5) / 12.0 * 6.2832 + (aId.y - 0.5) * 0.025 : kind < 0.5 || kind < 2.5 ? (floor(aId.x * 64.0) + 0.5 * aId.y) / 64.0 * 6.2832 : aId.x * 6.2832, rate = kind < 0.5 ? 1.85 : kind < 1.5 ? 0.95 : kind < 2.5 ? 2.2 : 1.3, t = fract(uNow * rate + aId.z * 17.0 + aId.y);
  vec3 p = path(t, a, kind, aId.y), q = path(min(t + 0.10, 1.0), a, kind, aId.y), way = normalize(q - p + vec3(0.0, 1e-4, 0.0)), side = normalize(cross(way, uEye - p)); float d = length(uEye - p), w = max(0.009 + 0.016 * t * aId.y, uPixel.x * d * 0.6);
  vQ = position.xy; vA = (0.14 + 0.34 * aId.z) * min(1.0, 0.02 / w); vec3 o = mix(p - way * 0.02, q, position.y) + side * position.x * w; gl_Position = uVP * vec4(o, 1.0);
}`
const JET_FRAG = /* glsl */ `precision highp float; in vec2 vQ; in float vA; out vec4 o; void main() { float a = vA * (1.0 - vQ.x * vQ.x) * (0.4 + 0.6 * sin(vQ.y * 3.14)); o = vec4(vec3(1.7, 1.66, 1.56) * a, a); }`

export function createRain(shared: Record<string, THREE.IUniform>, random: () => number) {
  const group = new THREE.Group(), trash: { dispose(): void }[] = []
  for (const [n, vert, frag, low] of [[CROWNS, CROWN_VERT, CROWN_FRAG, 0], [DROPS, DROP_VERT, DROP_FRAG, 0], [2, SHEET_VERT, SHEET_FRAG, 0], [JETS / 3, JET_VERT, JET_FRAG, 0]] as const) {
    const g = new THREE.InstancedBufferGeometry(), id = new Float32Array(n * 3 * 4)
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, low, 0, 1, low, 0, 1, 1, 0, -1, 1, 0], 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    for (let i = 0; i < n * 3; i++) id.set([vert === SHEET_VERT ? (Math.floor(i / 3) + 0.5) / n : random(), random(), random(), vert === JET_VERT ? [0, 1, 1, 0, 2, 1, 0, 3][i % 8] : i % 3], i * 4)
    g.setAttribute("aId", new THREE.InstancedBufferAttribute(id, 4))
    g.instanceCount = n * 3
    const m = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader: frag, uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    group.add(mesh)
    trash.push(g, m)
  }
  return {
    group,
    dispose() {
      for (const t of trash) t.dispose()
    },
  }
}

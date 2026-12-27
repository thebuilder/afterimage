import * as THREE from "three"
import { NOISE, PACK, SKY } from "./sky"
import { ridge, SPAN } from "./slabs"
import { SNOW } from "./snow"
import { SOAK } from "./under"

const LIT = /* glsl */ `
uniform sampler2D tCast;
vec3 light(vec2 p) {
  vec2 q = (p - vec2(${SPAN.x.toFixed(1)}, ${SPAN.z.toFixed(1)})) / ${SPAN.size.toFixed(1)};
  vec2 e = 1.0 - smoothstep(vec2(0.44), vec2(0.5), abs(q - 0.5));
  return mix(vec3(1.0), textureLod(tCast, q, 1.0).rgb * 0.5 + textureLod(tCast, q, 2.5).rgb * 0.5, e.x * e.y);
}
`
const VERT = /* glsl */ `
varying vec3 vW;
void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`

const FRAG = /* glsl */ `
${PACK} ${NOISE} ${SKY} ${SOAK} ${SNOW} ${LIT}
uniform sampler2D tUnder; uniform sampler2D tMirror; uniform vec3 uEye; uniform vec2 uRes; uniform float uTime; uniform float uWind;
varying vec3 vW;
vec3 open_(vec4 c) { return c.rgb / max(1.0 - max(c.r, max(c.g, c.b)), 0.03); }
void main() {
  vec2 p = vW.xz; vec3 v = normalize(vW - uEye);
  float far = length(vW - uEye), px = length(fwidth(p)) * 0.7;
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 lit = light(p);

  // Scoured by the wind into shallow hollows; smooth, not flat.
  vec2 e = vec2(0.02 + px, 0.0);
  float s0 = nz(p * 0.16).x + 0.16 * nz(p * 0.9).y;
  vec2 slope = vec2(nz((p + e.xy) * 0.16).x + 0.16 * nz((p + e.xy) * 0.9).y - s0, nz((p + e.yx) * 0.16).x + 0.16 * nz((p + e.yx) * 0.9).y - s0) / e.x;
  vec3 n = normalize(vec3(-slope.x * 0.045, 1.0, -slope.y * 0.045));

  // Into the ice.
  vec3 d = refract(v, n, 1.0 / 1.31);
  float along = max(dot(normalize(d.xz), normalize(SUN.xz)), 0.0);
  float glow = 0.35 + 0.65 * pow(along, 3.0);
  vec3 c = mix(vec3(0.001, 0.014, 0.027), vec3(0.005, 0.090, 0.125), glow * (1.0 - smoothstep(0.68, 1.0, -d.y)));
  c *= 0.75 + 0.6 * nz(p * 0.045 + d.xz * 0.05).y;
  // Clouds of fine bubbles, each layer at its own depth.
  vec3 milk = vec3(0.0);
  for (int i = 0; i < 5; i++) {
    float deep = 0.05 + 0.13 * float(i) * (1.0 + 0.2 * float(i)), way = deep / -d.y;
    vec2 q = p + d.xz * way;
    float o = float(i) * 0.237;
    float m = (0.55 + 1.1 * smoothstep(0.50, 0.85, nz(q * 2.6 + o).z)) * smoothstep(0.55, 0.88, nz(q * 0.12 + o).x + (nz(q * 0.45 + o * 2.0).y - 0.5) * 0.5) * (0.6 + 0.5 * smoothstep(0.5, 0.8, nz(q * 0.9 + o).z));
    milk += m * exp(-SOAK * (way + deep)) * vec3(0.060, 0.118, 0.142);
  }
  // Clear black ice where the page has its title.
  milk *= 1.0 - 0.75 * exp(-dot((p - vec2(-1.3, -2.0)) * vec2(0.8, 1.0), (p - vec2(-1.3, -2.0)) * vec2(0.8, 1.0)) * 0.8);
  milk *= mix(vec3(0.45, 0.85, 1.0), vec3(1.0), smoothstep(-2.0, 1.5, p.x));
  c += milk * (0.35 + 0.65 * lit);
  vec4 under = textureLod(tUnder, uv + slope * 0.0011 / max(px * 120.0, 1.0), 0.0);
  vec3 inside = min(under.rgb, vec3(1.0));
  c = c * (1.0 - inside) + under.rgb;
  c *= mix(vec3(0.42, 0.58, 0.64), vec3(1.06), lit);

  // Hairline scratches, every way.
  float marks = 0.0;
  for (int i = 0; i < 3; i++) {
    float a = 0.4 + float(i) * 1.9; vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p * (1.3 + 0.5 * float(i));
    float row = floor(q.y), h = fract(sin(row * 127.1 + float(i) * 311.7) * 43758.5453);
    float y = fract(q.y) - 0.2 - 0.6 * h - 0.30 * sin(q.x * (0.3 + 0.5 * h) + h * 40.0) - 0.25 * (nz(vec2(q.x * 0.10, h)).y - 0.5);
    float w = fwidth(q.y);
    marks += (1.0 - smoothstep(0.0, max(w * 1.2, 0.004), abs(y))) * min(1.0, 0.0035 / w) * smoothstep(0.50, 0.70, nz(vec2(q.x * 0.17 + h * 7.0, h)).x);
  }
  // And the short fine ones that sand and skates leave, in patches, with pits between them.
  float near = 1.0 - smoothstep(0.004, 0.022, px);
  // Hardly any where the title stands.
  near *= 1.0 - 0.7 * exp(-dot(p - vec2(-1.2, -2.1), p - vec2(-1.2, -2.1)) * 1.1);
  if (near > 0.0) {
    float worn = smoothstep(0.40, 0.70, nz(p * 0.21 + 0.3).x), nicks = 0.0;
    for (int i = 0; i < 3; i++) {
      float a = 0.9 + float(i) * 1.27 + 0.5 * nz(p * 0.05 + float(i) * 0.3).x; vec2 q = mat2(cos(a), sin(a), -sin(a), cos(a)) * p * vec2(2.3, 19.0);
      vec2 g = floor(q), f = fract(q) - 0.5; float h = fract(sin(dot(g, vec2(127.1, 311.7)) + float(i) * 74.7) * 43758.5453), w = fwidth(q.y);
      nicks += step(0.87, h) * (1.0 - smoothstep(0.0, max(w, 0.05), abs(f.y - (h - 0.9) * 2.0 - f.x * (fract(h * 57.0) - 0.5) * 0.7))) * min(1.0, 0.10 / w) * (1.0 - smoothstep(0.15, 0.5, abs(f.x))) * fract(h * 91.0);
    }
    vec2 pit = p * 46.0, pg = floor(pit), pf = fract(pit) - 0.5; float ph = fract(sin(dot(pg, vec2(12.9898, 78.233))) * 43758.5453);
    float dot_ = step(0.90, ph) * (1.0 - smoothstep(0.03, 0.10 + 0.12 * fract(ph * 77.0) + px * 46.0, length(pf - (vec2(fract(ph * 31.0), fract(ph * 53.0)) - 0.5) * 0.6)));
    under.a = max(under.a, near * (min(nicks, 1.0) * (0.05 + 0.24 * worn) + dot_ * (0.02 + 0.20 * worn) * (0.3 + 0.7 * fract(ph * 19.0))));
  }
  under.a = max(under.a, min(marks, 1.0) * 0.17);

  // A bloom of frost, and everything that has ever been dragged over it.
  float frost = smoothstep(0.50, 0.78, nz(p * 0.23 + 0.6).y + (nz(p * 1.1).z - 0.59) * 0.30);
  vec3 white = vec3(0.36, 0.50, 0.66) + vec3(0.62, 0.52, 0.40) * lit;
  c = mix(c, white, frost * 0.07);
  c = mix(c, white * 1.25, under.a);

  float F = 0.02 + 0.98 * pow(1.0 - max(-dot(v, n), 0.0), 5.0);
  F = min(F, 0.86) * (1.0 - 0.35 * frost) * (1.0 - 0.6 * under.a);
  float blur = 1.5 + 2.0 * frost + 0.8 * nz(p * 0.5).x;
  // Ice is not water: what it mirrors is drawn out and dulled, not broken into waves.
  vec2 calm = vec2(nz(p * 0.10).x, nz(p * 0.10 + 0.5).x) - 0.5;
  vec2 at = uv + calm * vec2(0.012, 0.05) / (1.0 + far * 0.05);
  vec3 seen = open_(textureLod(tMirror, at, blur));
  c = c * (1.0 - F) + seen * F;
  // The sun on it, broken up by every scratch.
  vec3 h = normalize(SUN - v);
  vec3 fine = normalize(n + (vec3(nz(p * 3.1).w, 0.5, nz(p * 3.1 + 0.4).w) - 0.5) * 0.10 * (1.0 - smoothstep(0.01, 0.06, px)));
  float a2 = 0.0016 + 0.004 * frost, nh = max(dot(fine, h), 0.0), k = nh * nh * (a2 - 1.0) + 1.0;
  c += vec3(1.0, 0.86, 0.68) * lit * min(a2 / (3.14 * k * k), 40.0) * 0.045;

  // Snow.
  float t = drift(p);
  float edge = 0.006 + px * 0.25;
  float on = smoothstep(-edge, edge, t);
  // It stands a finger high, so the ice beyond it is in its shade.
  float shade = smoothstep(-0.004, 0.05, drift(p + SUN.xz * 0.10)) * (1.0 - smoothstep(0.02, 0.08, px));
  c *= 1.0 - 0.45 * shade * (1.0 - on);
  if (on > 0.0) {
    float g = 0.03 + px * 1.5;
    vec2 q = p * mat2(0.94, 0.34, -0.34, 0.94);
    float r0 = nz(q * vec2(0.26, 0.70)).x, rx = nz((p + vec2(g, 0)) * mat2(0.94, 0.34, -0.34, 0.94) * vec2(0.26, 0.70)).x, rz = nz((p + vec2(0, g)) * mat2(0.94, 0.34, -0.34, 0.94) * vec2(0.26, 0.70)).x;
    vec2 up = (vec2(drift(p + vec2(g, 0)), drift(p + vec2(0, g))) - t) * 0.95 * (1.0 - smoothstep(0.0, 0.10, t)) + vec2(rx - r0, rz - r0) * 0.16;
    vec3 sn = normalize(vec3(-up.x / g, 1.0, -up.y / g));
    c = mix(c, snowy(vec3(p.x, 0.0, p.y), normalize(sn + (vec3(nz(p * 2.2).x, 0.5, nz(p * 2.2 + 0.4).x) - 0.5) * 0.7), 1.0, v) * (1.0 + (nz(p * 5.7).z - 0.59) * 0.5) * mix(vec3(0.62, 0.74, 0.86), vec3(1.0), lit), on * smoothstep(-0.01, 0.035, t + 0.012));
  }

  // Powder snaking over the ice, low and fast.
  vec2 w = vec2(p.x * 0.94 + p.y * 0.34, p.y * 0.94 - p.x * 0.34);
  float run = uTime * 1.5;
  float s = nz(vec2(w.x * 0.045 - run * 0.045, w.y * 0.23 + 0.05 * sin(w.x * 0.5 - run * 0.4))).x * 0.6 + nz(vec2(w.x * 0.13 - run * 0.17, w.y * 0.85)).y * 0.4;
  float gust = nz(vec2(w.x * 0.012 - run * 0.02, w.y * 0.03 + 0.7)).x;
  float veil = smoothstep(0.52, 0.80, s + (gust - 0.5) * 0.55) * smoothstep(3.0, 11.0, far) * uWind;
  c = mix(c, vec3(0.62, 0.74, 0.88) + vec3(0.75, 0.6, 0.42) * lit * pow(max(dot(v, SUN), 0.0), 3.0), veil * 0.5);

  c = mix(sky(vec3(v.x, 0.03, v.z)) * 0.96, c, exp(-far * 0.0042));
  gl_FragColor = pack(c);
}`

/** Crushed ice and snow heaped along the foot of the ridge, so that nothing stands on bare ice. */
const HEAP_VERT = /* glsl */ `
${NOISE} attribute vec2 aSide; attribute float aHigh; uniform float uFlip;
varying vec3 vW; varying vec3 vN;
float high(vec3 p, float x) { return (0.62 * exp(-x * x * 4.6) * (0.45 + 1.0 * texture2D(tN, p.xz * 0.11).x) + (0.46 * (texture2D(tN, p.xz * 0.42).y - 0.5) + 0.16 * (texture2D(tN, p.xz * 1.3).z - 0.59)) * exp(-x * x * 2.5)) * aHigh - 0.075; }
void main() {
  vec3 p = position; float x = uv.y;
  float h = high(p, x), e = 0.06;
  vec3 a = vec3(aSide.x, 0.0, aSide.y), b = vec3(-aSide.y, 0.0, aSide.x);
  float dx = (high(p + a * e, x + e / 1.9) - h) / e, dz = (high(p + b * e, x) - h) / e;
  vN = normalize(vec3(0.0, 1.0, 0.0) - a * dx - b * dz);
  p.y = h; vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, p.y * uFlip, p.z, 1.0);
}`
const HEAP_FRAG = /* glsl */ `
${PACK} ${NOISE} ${SKY} ${SNOW} ${LIT}
uniform vec3 uEye; varying vec3 vW; varying vec3 vN;
void main() {
  if (vW.y < 0.0) discard;
  vec3 v = normalize(vW - uEye);
  vec2 q = vW.xz + vW.y * 0.6;
  vec3 b = vec3(nz(q * 0.8).x, 0.5, nz(q * 0.8 + 0.4).x) + 0.45 * vec3(nz(q * 2.9).y, 0.5, nz(q * 2.9 + 0.4).y) - 0.725;
  vec3 n = normalize(vN + b * 1.7);
  vec3 lit = light(vW.xz - SUN.xz * (vW.y / SUN.y) * 0.5);
  // Lumps and hollows, and the broken bits lying in it.
  float hollow = nz(q * 0.62 + 0.2).z * 0.6 + nz(q * 2.1).z * 0.4;
  float lump = smoothstep(0.66, 0.84, nz(q * 1.3).z);
  vec3 c = snowy(vW, n, 1.0, v) * mix(vec3(0.50, 0.64, 0.80), vec3(1.0), lit);
  c = mix(c, vec3(0.16, 0.44, 0.54) + 0.4 * lit * max(dot(n, SUN), 0.0), lump * 0.35);
  // Grains, down to a crystal, and dark gaps between the lumps.
  float crumbs = nz(q * 5.3).z - 0.59, sand = nz(q * 13.0).w - 0.5, pw = length(fwidth(q));
  c *= 1.0 + crumbs * 0.9 * (1.0 - smoothstep(0.01, 0.05, pw)) + sand * 0.35 * (1.0 - smoothstep(0.004, 0.02, pw));
  c *= (0.62 + 0.80 * smoothstep(0.40, 0.80, hollow)) * (0.72 + 0.28 * smoothstep(0.0, 0.12, vW.y));
  c = mix(sky(vec3(v.x, 0.03, v.z)), c, exp(-length(vW - uEye) * 0.0042));
  gl_FragColor = pack(c);
}`

export function createLake(shared: Record<string, THREE.IUniform>) {
  const ground = new THREE.BufferGeometry()
  const R = 2500
  ground.setAttribute("position", new THREE.Float32BufferAttribute([-R, 0, 8, R, 0, 8, -R, 0, -R, R, 0, -R], 3))
  ground.setIndex([0, 1, 2, 2, 1, 3])
  const lake = new THREE.Mesh(ground, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: shared, side: THREE.DoubleSide }))
  lake.frustumCulled = false

  const [N, M] = [260, 26]
  const heap = new THREE.PlaneGeometry(1, 1, N, M)
  const sides = new Float32Array((N + 1) * (M + 1) * 2)
  const highs = new Float32Array((N + 1) * (M + 1))
  const p = new THREE.Vector3(), t = new THREE.Vector3()
  for (let i = 0; i <= N; i++) {
    const u = (i / N) ** 1.25
    ridge.getPoint(u, p)
    ridge.getTangent(u, t)
    const [sx, sz] = [-t.z, t.x]
    for (let j = 0; j <= M; j++) {
      const k = j * (N + 1) + i
      const x = (j / M) * 2 - 1
      heap.attributes.position.setXYZ(k, p.x + sx * x * 1.9, 0, p.z + sz * x * 1.9)
      heap.attributes.uv.setXY(k, u, x)
      sides.set([sx, sz], k * 2)
      highs[k] = 0.75 + 0.65 * Math.exp(-(((p.x - 3.3) / 3.5) ** 2))
    }
  }
  heap.setAttribute("aSide", new THREE.BufferAttribute(sides, 2))
  heap.setAttribute("aHigh", new THREE.BufferAttribute(highs, 1))
  const mound = new THREE.Mesh(heap, new THREE.ShaderMaterial({ vertexShader: HEAP_VERT, fragmentShader: HEAP_FRAG, uniforms: shared, side: THREE.DoubleSide }))
  mound.frustumCulled = false
  return {
    lake,
    mound,
    dispose() {
      for (const m of [lake, mound]) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}

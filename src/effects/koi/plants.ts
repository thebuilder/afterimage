import * as THREE from "three"
import { FULL_VERT, NOISE, PACK } from "../ice/sky"
import { FIELD, LIGHT } from "./light"
import type { Shore } from "./swim"

type Shared = Record<string, THREE.IUniform>

/** What grows and floats: lily pads on their stems, a flower and a bud, a few fallen bamboo leaves, the food. */

/** Across and down the view, radius, turn, tint. The last few ride half under the others. */
type Spot = readonly [number, number, number, number, number]
const PADS_WIDE: readonly Spot[] = [
  [0.80, -0.44, 0.205, 2.5, 0.2],
  [0.985, -0.18, 0.225, 0.6, 0.45],
  [0.66, -0.80, 0.175, 4.2, 0.1],
  [0.98, -0.78, 0.215, 5.4, 0.55],
  [0.835, -0.03, 0.12, 1.3, 0.95],
  [0.83, -1.02, 0.15, 3.3, 0.35],
  [0.69, -0.16, 0.085, 2.9, 0.75],
  [0.44, -0.97, 0.14, 0.2, 0.3],
  [1.03, 0.24, 0.15, 3.9, 0.15],
  [-0.93, -0.90, 0.2, 0.4, 0.3],
  [-0.73, -1.03, 0.14, 2.2, 0.6],
  [-1.01, -0.52, 0.12, 4.6, 0.85],
]
const PADS_TALL: readonly Spot[] = [
  [0.74, -0.62, 0.19, 2.5, 0.2],
  [1.0, -0.42, 0.18, 0.6, 0.45],
  [0.28, -0.80, 0.15, 4.2, 0.1],
  [1.0, -0.84, 0.19, 5.4, 0.7],
  [0.60, -0.42, 0.09, 1.3, 0.95],
  [0.62, -0.93, 0.13, 3.3, 0.35],
  [-0.95, -0.92, 0.17, 0.4, 0.3],
  [-0.55, -0.99, 0.11, 2.2, 0.6],
]
const MOST_PADS = 12
const LEAVES = 6

const LYING = /* glsl */ `
uniform sampler2D tSurf;
/** Lies on the water and rides it. */
vec3 afloat(vec3 p, float give) { vec4 s = textureLod(tSurf, onField(p.xz), 0.0); p.y += s.z * give; return p; }
`

/** A pad's veins, drawn once: they leave the notch, fork, and fork again before the rim. */
const VEINS_FRAG = /* glsl */ `
${NOISE}
varying vec2 vUv;
void main() {
  vec2 q = (vUv - 0.5) * 2.04; float r = length(q), a = atan(q.y, q.x);
  a += (nz(q * 0.35).x - 0.5) * 0.10 * r;
  const float N = 17.0; float seg = 6.2831853 / N;
  float best = 1.0, wide = 0.0;
  float k0 = floor(a / seg + 0.5);
  for (int i = -1; i <= 1; i++) {
    float k = k0 + float(i), h = fract(sin(mod(k, N) * 91.7) * 437.5);
    float at_ = (k + (h - 0.5) * 0.28) * seg;
    float one = 0.40 + 0.12 * h, two = 0.68 + 0.10 * fract(h * 7.0);
    float f1 = max(r - one, 0.0) * 0.30, f2 = max(r - two, 0.0) * 0.26;
    float d = abs(a - at_);
    d = r > one ? abs(d - f1) : d;
    d = r > two ? abs(d - f2) : d;
    float w = 0.020 * (1.0 - r * 0.72) + 0.003;
    float e = d * r / w;
    if (e < best * 8.0) { best = min(best, e / 8.0); }
  }
  float vein = exp(-best * 8.0 * best * 8.0 * 0.35);
  float broad = exp(-best * 8.0 * 0.42);
  // A fine net between them.
  vec2 g = q * 17.0 + (nz(q * 0.9).xy - 0.5) * 3.0; vec2 c = floor(g); float f1 = 9.0, f2 = 9.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 o = c + vec2(float(i), float(j)); vec2 s = fract(sin(vec2(dot(o, vec2(127.1, 311.7)), dot(o, vec2(269.5, 183.3)))) * 43758.5);
    float d = length(o + s - g); if (d < f1) { f2 = f1; f1 = d; } else f2 = min(f2, d);
  }
  float net = 1.0 - smoothstep(0.0, 0.10, f2 - f1);
  gl_FragColor = vec4(vein, broad, net, clamp((f2 - f1) * 1.4, 0.0, 1.0));
}`

const PAD_VERT = /* glsl */ `
${FIELD} ${LYING}
attribute vec4 aPad; attribute vec4 aLook;
varying vec3 vP; varying vec3 vN; varying vec2 vQ; varying vec4 vLook; varying float vTurn;
vec3 pad(vec2 q) {
  float r = length(q), a = atan(q.y, q.x), s = aLook.x * 40.0;
  float wave = sin(a * 3.0 + s) * 0.6 + sin(a * 5.0 - s * 1.7) * 0.4;
  float rim = smoothstep(0.80, 1.0, r);
  float y = 0.012 + 0.020 * wave * r * r + rim * rim * (0.045 + 0.040 * sin(a * 2.0 + s * 2.3) + 0.018 * sin(a * 9.0 + s));
  // The edges of the notch lift a little.
  y += 0.035 * smoothstep(0.35, 0.0, abs(a)) * r * r;
  float c = cos(aPad.w), d = sin(aPad.w);
  float out_ = 1.0 + 0.018 * sin(a * 6.0 + s) + 0.010 * sin(a * 13.0 - s);
  q *= out_;
  vec3 p = vec3(aPad.x + (q.x * c - q.y * d) * aPad.z, 0.0, aPad.y + (q.x * d + q.y * c) * aPad.z);
  p = afloat(p, 0.55);
  p.y += y * aPad.z + aLook.z;
  return p;
}
void main() {
  vec2 q = position.xz;
  vP = pad(q);
  vec2 e = vec2(0.02, 0.0);
  vN = normalize(cross(pad(q + e.yx) - pad(q - e.yx), pad(q + e.xy) - pad(q - e.xy)));
  vQ = q; vLook = aLook; vTurn = aPad.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`

/** What the garden above looks like in something shiny, roughly. */
const SHEEN = /* glsl */ `
uniform vec3 uEye;
vec3 overhead(vec3 r) {
  vec2 q = r.xz / max(r.y, 0.2) * 5.0;
  float n = textureLod(tN, q * 0.045 + 0.37, 5.0).x * 0.8 + textureLod(tN, q * 0.12 + 0.1, 5.0).y * 0.2;
  return mix(vec3(1.2, 1.4, 1.5), vec3(0.10, 0.16, 0.07), smoothstep(0.36, 0.60, n));
}`

const PAD_FRAG = /* glsl */ `
${PACK} ${LIGHT} ${SHEEN}
uniform sampler2D tVeins;
varying vec3 vP; varying vec3 vN; varying vec2 vQ; varying vec4 vLook; varying float vTurn;
void main() {
  float r = length(vQ), a = atan(vQ.y, vQ.x), s = vLook.x * 7.0, tint = vLook.y;
  vec2 uv = vQ / 2.04 + 0.5;
  vec4 k = texture2D(tVeins, uv);
  vec2 e = vec2(1.0 / 512.0, 0.0);
  float hx = texture2D(tVeins, uv + e.xy).y - texture2D(tVeins, uv - e.xy).y, hy = texture2D(tVeins, uv + e.yx).y - texture2D(tVeins, uv - e.yx).y;
  float bx = texture2D(tVeins, uv + e.xy).w - texture2D(tVeins, uv - e.xy).w, by = texture2D(tVeins, uv + e.yx).w - texture2D(tVeins, uv - e.yx).w;
  vec2 g = vec2(hx, hy) * 0.8 + vec2(bx, by) * 0.10;
  vec2 w0 = (nz(vQ * 1.3 + s * 0.7).xy - 0.5) * 0.30, w1 = mat2(0.8, 0.6, -0.6, 0.8) * vQ + w0;
  g += (nz(w1 * 0.5 + s).xy - 0.5) * 0.35;
  float c = cos(vTurn), d = sin(vTurn);
  g = vec2(g.x * c - g.y * d, g.x * d + g.y * c);
  vec3 n = normalize(vN); if (n.y < 0.0) n = -n;
  n = normalize(n + vec3(g.x, 0.0, g.y));
  vec3 v = normalize(uEye - vP);

  float m = nz(vQ * 0.42 + s).x, m2 = nz(vQ * 1.9 + s * 1.3).y;
  vec3 col = mix(vec3(0.020, 0.068, 0.016), vec3(0.062, 0.135, 0.026), smoothstep(0.28, 0.72, m * 0.7 + m2 * 0.3 + 0.18 * r));
  col = mix(col, vec3(0.17, 0.045, 0.028), smoothstep(0.45, 0.95, tint) * smoothstep(0.30, 0.75, m2 * 0.5 + r * 0.55));
  // Age: yellow creeping in from the rim, brown where it has died.
  float old = smoothstep(0.62, 0.86, r * 0.62 + nz(w1 * 0.7 + s * 2.0).y * 0.62 - 0.06);
  col = mix(col, vec3(0.23, 0.17, 0.03), old * (0.35 + 0.5 * tint));
  // Some pads are nearly clean, some far gone. It browns from the outside of each patch of yellow inwards.
  float gone = r * 0.50 + nz(w1 * 0.9 + s * 3.0).x * 0.46 + 0.05 * (nz(w1 * 4.0).w - 0.5) - 0.10 + 0.13 * tint;
  col = mix(col, vec3(0.25, 0.17, 0.030), smoothstep(0.58, 0.70, gone) * 0.75);
  float dead = smoothstep(0.66, 0.78, gone);
  col = mix(col, mix(vec3(0.150, 0.080, 0.026), vec3(0.060, 0.034, 0.016), nz(w1 * 3.0).w), dead * 0.9);
  float spot = smoothstep(0.735, 0.76, nz(w1 * 1.9 + s * 5.0).x);
  col = mix(col, vec3(0.10, 0.055, 0.020), spot * 0.8);
  col = mix(col, col * 1.2 + vec3(0.035, 0.050, 0.014), k.x * 0.75 * (1.0 - dead));
  col *= 0.90 + 0.18 * k.w;
  // The rim itself, thin and turned up, red underneath.
  float lip = smoothstep(0.965, 0.985, r);
  col = mix(col, mix(vec3(0.20, 0.24, 0.05), vec3(0.24, 0.07, 0.035), 0.35 + 0.5 * tint), lip * 0.85);
  // Nibbled holes.
  float bite = nz(w1 * 0.8 + s * 9.0).x * 0.75 + nz(vQ * 5.0 + s).x * 0.25;
  if (bite > 0.765 && r > 0.3) discard;
  col = mix(col, vec3(0.08, 0.045, 0.02), smoothstep(0.72, 0.765, bite) * step(0.3, r) * 0.8);

  float sh = 0.0; vec2 q0 = vP.xz;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, w = float(i) * 2.39996;
    sh += smoothstep(0.006, 0.016, textureLod(tCast, onField(q0 - SUN.xz / SUN.y * vP.y + vec2(cos(w), sin(w)) * sqrt(f) * 0.009), 0.0).x - vP.y);
  }
  vec3 sun = SUNLIGHT * uLight * (0.05 + 0.95 * shade(vP.xz)) * (1.0 - sh / 14.0);
  vec3 sky = SKYLIGHT * 1.15 * (0.45 + 0.55 * uLight);
  // The bloom of wax on it scatters light, then the garden shows in the shine.
  vec3 o = col * (sun * clamp((dot(n, SUN) + 0.10) / 1.10, 0.0, 1.0) + sky * (0.55 + 0.45 * n.y));
  float fres = 0.035 + 0.965 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  float wax = 0.75 + 0.5 * m2;
  o += overhead(reflect(-v, n)) * fres * 1.15 * wax * (1.0 - 0.6 * dead);
  vec3 h = normalize(SUN + v); float nh = max(dot(n, h), 0.0);
  o += sun * (0.10 * pow(nh, 18.0) + 0.28 * pow(nh, 90.0)) * wax * (1.0 - 0.7 * dead);
  // Rain left on it: beads that gather the light at their far side.
  vec2 b = vQ * 6.5 + s; vec2 id = floor(b); vec2 hh = fract(sin(vec2(dot(id, vec2(12.7, 78.2)), dot(id, vec2(39.3, 11.1)))) * 43758.5);
  float size = 0.09 + 0.20 * hh.x * hh.x; vec2 bo = (fract(b) - 0.5 - (hh - 0.5) * 0.5) / size;
  if (hh.y > 0.80 && r < 0.9 && length(id / 6.5 - s / 6.5) < 0.8) {
    vec2 w = vec2(bo.x * c - bo.y * d, bo.x * d + bo.y * c); float q2 = dot(w, w);
    vec2 away = normalize(SUN.xz);
    float drop = smoothstep(1.0, 0.86, q2);
    o *= 1.0 - 0.5 * smoothstep(1.7, 0.9, length(w + away * 0.35)) * (1.0 - drop);
    vec3 wet = o * (0.55 + 0.9 * smoothstep(0.7, -0.9, dot(w, away))) + sun * 0.22 * smoothstep(0.1, -0.8, dot(w, away)) * col;
    vec3 bn = normalize(vec3(w.x, sqrt(max(1.0 - q2, 0.0)) + 0.35, w.y));
    wet += overhead(reflect(-v, bn)) * 0.07 + sun * 5.0 * smoothstep(0.985, 0.997, dot(bn, h));
    o = mix(o, wet, drop);
  }
  gl_FragColor = pack(o);
}`

const PAD_CAST = /* glsl */ `
${FIELD}
attribute vec4 aPad; attribute vec4 aLook; varying float vY;
void main() {
  vec2 q = position.xz; float c = cos(aPad.w), d = sin(aPad.w);
  vec2 p = aPad.xy + vec2(q.x * c - q.y * d, q.x * d + q.y * c) * aPad.z;
  vY = 0.004 + aLook.z; gl_Position = vec4(onField(p) * 2.0 - 1.0, 0.0, 1.0);
}`
const CAST_FRAG = "varying float vY; void main() { gl_FragColor = vec4(vY, 0.0, 0.0, 1.0); }"

const BLOOM_VERT = /* glsl */ `
${FIELD} ${LYING}
uniform vec4 uAt;
attribute vec4 aPart;
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec4 vPart; varying vec3 vL;
void main() {
  float c = cos(uAt.w), s = sin(uAt.w);
  mat3 m = mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
  vec3 root = afloat(vec3(uAt.x, 0.0, uAt.y), 0.8);
  vL = position; vP = root + m * position * uAt.z; vN = m * normal; vUv = uv; vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`
const BLOOM_FRAG = /* glsl */ `
${PACK} ${LIGHT} ${SHEEN}
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec4 vPart; varying vec3 vL;
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  if (dot(n, v) < 0.0) n = -n;
  float sh = 0.0;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, w = float(i) * 2.39996;
    sh += smoothstep(0.004, 0.014, textureLod(tCast, onField(vP.xz - SUN.xz / SUN.y * vP.y + vec2(cos(w), sin(w)) * sqrt(f) * 0.006), 0.0).x - vP.y);
  }
  float open = 1.0 - sh / 14.0;
  vec3 sun = SUNLIGHT * uLight * (0.05 + 0.80 * shade(vP.xz)), sky = SKYLIGHT * 1.05 * (0.45 + 0.55 * uLight);
  vec3 col, o; float d = dot(n, SUN);
  if (vPart.x < 0.5) {
    float across = abs(vUv.x - 0.5) * 2.0, along = vUv.y;
    col = mix(vec3(0.82, 0.36, 0.46), vec3(0.90, 0.72, 0.74), smoothstep(0.75, 0.10, along + vPart.y * 0.3));
    col = mix(col, vec3(0.92, 0.86, 0.80), smoothstep(0.30, 0.0, along));
    col = mix(col, vec3(0.80, 0.24, 0.38), smoothstep(0.72, 1.0, along) * 0.65);
    float vein = 0.5 + 0.5 * sin((vUv.x - 0.5) * 62.0 * (1.2 - along * 0.5) + nz(vUv * 0.7).x * 3.0);
    col *= 0.93 + 0.09 * vein; col *= 0.95 + 0.1 * vPart.z;
    // Thin enough for the sun to come through, and deep in the cup it bounces about.
    float deep = (0.26 + 0.74 * smoothstep(0.05, 0.75, along + vPart.y * 0.15)) * (0.62 + 0.38 * smoothstep(0.0, 0.5, vPart.y + 0.25 * along));
    o = col * (sun * max(d, 0.0) * open + sun * (0.17 + 0.20 * max(-d, 0.0)) * (0.35 + 0.65 * open) * col * 2.0 + sky * (0.45 + 0.55 * n.y)) * deep;
    o += (sun * open * 0.05 * pow(max(dot(n, normalize(SUN + v)), 0.0), 20.0)) + sky * 0.05 * pow(1.0 - max(dot(n, v), 0.0), 3.0);
  } else if (vPart.x < 1.5) {
    col = mix(vec3(0.80, 0.36, 0.015), vec3(0.95, 0.62, 0.06), vUv.y);
    o = col * (sun * (0.25 + 0.75 * max(d, 0.0)) * (0.45 + 0.55 * open) + sky * 0.6) * (0.16 + 0.84 * vUv.y * vUv.y) * (0.75 + 0.5 * vPart.z);
  } else {
    col = mix(vec3(0.10, 0.18, 0.035), vec3(0.26, 0.12, 0.06), smoothstep(0.3, 1.0, vUv.y));
    o = col * (sun * max(d, 0.0) * open + sky * (0.6 + 0.4 * n.y));
  }
  gl_FragColor = pack(o);
}`
const BLOOM_CAST = /* glsl */ `
${FIELD} uniform vec4 uAt; varying float vY;
void main() {
  float c = cos(uAt.w), s = sin(uAt.w); vec3 p = vec3(uAt.x, 0.0, uAt.y) + mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c) * position * uAt.z;
  vY = p.y; gl_Position = vec4(onField(p.xz - SUN.xz / SUN.y * p.y) * 2.0 - 1.0, clamp(0.5 - p.y * 0.5, 0.0, 1.0) * 2.0 - 1.0, 1.0);
}`

const LEAF_VERT = /* glsl */ `
${FIELD} ${LYING}
attribute vec4 aPad; attribute vec4 aLook;
varying vec3 vP; varying vec2 vUv; varying vec4 vLook; varying vec3 vN;
void main() {
  float c = cos(aPad.w), d = sin(aPad.w); vec2 q = position.xz;
  q.y += 0.16 * q.x * q.x * (aLook.x - 0.5) * 2.0;
  float y = 0.006 + 0.07 * q.x * q.x * aLook.y - 0.5 * abs(position.z) * 0.12;
  vP = afloat(vec3(aPad.x + (q.x * c - q.y * d) * aPad.z, 0.0, aPad.y + (q.x * d + q.y * c) * aPad.z), 0.9);
  vP.y += y * aPad.z + 0.001; vUv = uv; vLook = aLook;
  float roll = sign(position.z) * 0.30; vN = normalize(vec3(-d * roll, 1.0, c * roll));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`
const LEAF_FRAG = /* glsl */ `
${PACK} ${LIGHT} ${SHEEN}
varying vec3 vP; varying vec2 vUv; varying vec4 vLook; varying vec3 vN;
void main() {
  float across = vUv.y - 0.5;
  vec3 col = mix(vec3(0.38, 0.30, 0.070), vec3(0.46, 0.27, 0.095), vLook.x);
  col = mix(col, vec3(0.16, 0.24, 0.040), smoothstep(0.45, 0.70, nz(vec2(vUv.x * 0.6, vLook.x * 5.0)).x) * 0.8);
  col = mix(col, vec3(0.16, 0.085, 0.030), smoothstep(0.78, 1.0, vUv.x) * 0.8);
  col *= 0.86 + 0.18 * sin(across * 90.0) * 0.5 + 0.25 * (nz(vUv * vec2(1.5, 0.3) + vLook.x).w - 0.5);
  col = mix(col, col * 1.5, 1.0 - smoothstep(0.015, 0.045, abs(across)));
  vec3 n = normalize(vN), v = normalize(uEye - vP);
  vec3 sun = SUNLIGHT * uLight * (0.05 + 0.95 * shade(vP.xz)), sky = SKYLIGHT * 1.15;
  vec3 o = col * (sun * max(dot(n, SUN), 0.0) + sky) + sun * 0.12 * pow(max(dot(n, normalize(SUN + v)), 0.0), 24.0) + overhead(reflect(-v, n)) * 0.035;
  gl_FragColor = pack(o);
}`

const FOOD_VERT = /* glsl */ `
${FIELD} ${LYING}
attribute vec4 aPad; varying vec3 vN; varying vec3 vP; varying float vS;
void main() { vN = normal; vP = afloat(vec3(aPad.x, 0.0, aPad.y), 1.0) + (position * vec3(1.0, 0.8, 1.0) + vec3(0.0, 0.15, 0.0)) * aPad.z; vS = aPad.w; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`
const FOOD_CAST = /* glsl */ `
${FIELD} attribute vec4 aPad; varying float vY;
void main() { vY = 0.0; gl_Position = vec4(onField(aPad.xy + position.xz * aPad.z * 1.25) * 2.0 - 1.0, 0.0, 1.0); }`
const FOOD_FRAG = /* glsl */ `
${PACK} ${LIGHT} varying vec3 vN; varying vec3 vP; varying float vS;
void main() {
  vec3 n = normalize(vN);
  vec3 c = mix(vec3(0.17, 0.070, 0.030), vec3(0.42, 0.22, 0.080), fract(vS * 3.7)) * (0.45 + 1.1 * nz(vN.xz * 0.9 + vS).w);
  vec3 o = c * (SUNLIGHT * uLight * (0.10 + 0.90 * shade(vP.xz)) * max(dot(n, SUN), 0.0) + SKYLIGHT * (0.6 + 0.5 * n.y));
  gl_FragColor = pack(o);
}`

const STEM_VERT = "varying vec3 vP; varying vec3 vN; void main() { vP = position; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }"
const STEM_FRAG = /* glsl */ `
${LIGHT} varying vec3 vP; varying vec3 vN;
void main() {
  vec3 n = normalize(vN), c = mix(vec3(0.16, 0.085, 0.035), vec3(0.12, 0.17, 0.045), nz(vP.xz * 2.0 + vP.y).x);
  gl_FragColor = vec4(through(c * (sunAt(vP, 0.03) * max(dot(n, RAY), 0.0) + skyAt(vP) * (0.6 + 0.4 * n.y)), vP, 1.0), max(-vP.y, 0.0));
}`
const STEM_CAST = /* glsl */ `
${FIELD} varying float vY;
void main() { vec3 p = position; vY = p.y; gl_Position = vec4(onField(entry(p)) * 2.0 - 1.0, clamp(0.5 - p.y * 0.5, 0.0, 1.0) * 2.0 - 1.0, 1.0); }`

/** A round leaf with a notch to its middle. */
function padGeometry() {
  const [rings, round] = [14, 180]
  const p: number[] = []
  const index: number[] = []
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= round; j++) {
      const r = Math.pow(i / rings, 0.7)
      const open = 0.03 + 0.10 * r
      const a = open + (j / round) * (2 * Math.PI - 2 * open)
      // The corners of the notch are rounded off.
      const near = Math.min(j, round - j) / round
      const rr = r * (1 - 0.13 * Math.exp(-near * 55) * r * r)
      p.push(Math.cos(a) * rr, 0, Math.sin(a) * rr)
      if (i < rings && j < round) {
        const k = i * (round + 1) + j
        index.push(k, k + round + 1, k + 1, k + 1, k + round + 1, k + round + 2)
      }
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
  g.setIndex(index)
  return g
}

/** A water lily, one unit from the middle to its widest petal. `open` 0 is a bud, 1 full out. */
function flowerGeometry(open: number, random: () => number) {
  const p: number[] = []
  const nn: number[] = []
  const uv: number[] = []
  const part: number[] = []
  const index: number[] = []
  const v = new THREE.Vector3()
  const petal = (turn: number, lift: number, long: number, wide: number, cup: number, kind: number, layer: number, tone: number) => {
    const [nu, nv] = [8, 14]
    const from = p.length / 3
    const at = (i: number, j: number) => {
      const s = j / nv
      const u = (i / nu) * 2 - 1
      // Out at a slant, then curling up towards the tip.
      const bend = lift + cup * s * s
      const mid = 0.04 + long * s
      const w = wide * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(s, 0.82) * 0.985 + 0.012)), 0.72) * (1 - 0.25 * s)
      const [x, y] = [mid * Math.cos(bend * 0.8), mid * Math.sin(bend * 0.8) + 0.42 * w * u * u * (0.6 + 0.4 * s)]
      const z = u * w
      const tw = turn + 0.04 * Math.sin(tone * 9)
      return new THREE.Vector3(x * Math.cos(tw) - z * Math.sin(tw), y, x * Math.sin(tw) + z * Math.cos(tw))
    }
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const c = at(i, j)
        const e = 0.05
        const du = at(i + e, j).sub(at(i - e, j))
        const dv = at(i, Math.min(j + e, nv - 0.01)).sub(at(i, Math.max(Math.min(j, nv - 0.06) - e, 0.01)))
        v.crossVectors(dv, du).normalize()
        if (v.y < 0) v.negate()
        p.push(c.x, c.y, c.z)
        nn.push(v.x, v.y, v.z)
        uv.push(i / nu, j / nv)
        part.push(kind, layer, tone, 0)
        if (i < nu && j < nv) {
          const k = from + j * (nu + 1) + i
          index.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1)
        }
      }
  }
  const layers = [
    [8, 0.16, 1.0, 0.235, 0.22],
    [8, 0.36, 0.95, 0.225, 0.30],
    [8, 0.60, 0.86, 0.200, 0.36],
    [7, 0.86, 0.72, 0.165, 0.38],
    [6, 1.12, 0.56, 0.120, 0.36],
  ]
  layers.forEach(([n, lift, long, wide, cup], l) => {
    for (let i = 0; i < n; i++) {
      const turn = ((i + (l % 2) * 0.5 + (random() - 0.5) * 0.24) / n) * 2 * Math.PI + l * 0.13
      petal(turn, THREE.MathUtils.lerp(1.66 - l * 0.02, lift + (random() - 0.5) * 0.10, open), long * (0.93 + 0.12 * random()), wide * (0.92 + 0.16 * random()) * (0.62 + 0.38 * open), THREE.MathUtils.lerp(0.18, cup, open), 0, l / 4, random())
    }
  })
  for (let i = 0; i < 4; i++) petal((i / 4) * 2 * Math.PI + 0.4, THREE.MathUtils.lerp(1.2, 0.05, open), 0.98, 0.2, 0.2, 2, 0, random())
  // Stamens: a crowd of small curved tongues, leaning in.
  if (open > 0.5)
    for (let i = 0; i < 190; i++) {
      const k = i / 190
      const a = i * 2.39996
      const r = 0.02 + 0.165 * Math.sqrt(k)
      const from = p.length / 3
      const tall = 0.17 + 0.15 * k + 0.05 * random()
      const w = 0.019
      for (let j = 0; j <= 4; j++) {
        const s = j / 4
        const out = r + (0.06 + 0.10 * k) * Math.sin(s * 2.2) - 0.05 * s * s
        for (const u of [-1, 1]) {
          const z = u * w * (1 - 0.55 * s * s)
          p.push(out * Math.cos(a) - z * Math.sin(a), 0.03 + tall * s, out * Math.sin(a) + z * Math.cos(a))
          nn.push(Math.cos(a) * 0.55, 0.75, Math.sin(a) * 0.55)
          uv.push(u * 0.5 + 0.5, s)
          part.push(1, 0, random(), 0)
        }
        if (j < 4) {
          const q = from + j * 2
          index.push(q, q + 1, q + 2, q + 1, q + 3, q + 2)
        }
      }
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nn, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute("aPart", new THREE.Float32BufferAttribute(part, 4))
  g.setIndex(index)
  return g
}

/** A long narrow leaf lying along x, pointed at both ends. */
function bladeGeometry() {
  const p: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const n = 20
  for (let i = 0; i <= n; i++) {
    const x = i / n
    const w = 0.085 * Math.pow(Math.sin(Math.PI * Math.min(1, Math.pow(x, 0.7) * 0.99 + 0.005)), 0.9)
    for (const u of [-1, 0, 1]) {
      p.push(x * 2 - 1, 0, u * w)
      uv.push(x, u * 0.5 + 0.5)
    }
    if (i < n) for (const u of [0, 1]) index.push(i * 3 + u, i * 3 + u + 1, i * 3 + u + 3, i * 3 + u + 1, i * 3 + u + 4, i * 3 + u + 3)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}

interface Afloat {
  home: [number, number] | null
  x: number
  z: number
  r: number
  turn: number
  vx: number
  vz: number
  spin: number
}

export function createPlants(shared: Shared, random: () => number, mostFood: number) {
  const over = new THREE.Scene()
  const under = new THREE.Group()
  const casts = new THREE.Group()
  const trash: { dispose(): void }[] = []
  const keep = <T extends { dispose(): void }>(x: T) => {
    trash.push(x)
    return x
  }
  const veins = keep(new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }))
  const veinsMat = keep(new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader: VEINS_FRAG, uniforms: { tN: shared.tN }, depthTest: false, depthWrite: false }))
  const uniforms = { ...shared, tVeins: { value: veins.texture } }
  const shader = (vertexShader: string, fragmentShader: string, own: Shared = uniforms, side: THREE.Side = THREE.DoubleSide) => keep(new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: own, side }))
  const many = (shape: THREE.BufferGeometry, n: number, material: THREE.Material, look?: THREE.InstancedBufferAttribute) => {
    const g = keep(new THREE.InstancedBufferGeometry())
    g.index = shape.index
    for (const [k, a] of Object.entries(shape.attributes)) g.setAttribute(k, a)
    const place = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage)
    g.setAttribute("aPad", place)
    if (look) g.setAttribute("aLook", look)
    g.instanceCount = n
    const mesh = new THREE.Mesh(g, material)
    mesh.frustumCulled = false
    return { mesh, g, place }
  }
  const looks = (n: number, f: (i: number) => [number, number, number, number]) => new THREE.InstancedBufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => f(i)).flat()), 4)

  const pads: Afloat[] = []
  const padLook = looks(MOST_PADS, () => [random(), 0, 0, 0])
  const padShape = keep(padGeometry())
  const pad = many(padShape, MOST_PADS, shader(PAD_VERT, PAD_FRAG), padLook)
  const padCast = new THREE.Mesh(pad.g, shader(PAD_CAST, CAST_FRAG))
  padCast.frustumCulled = false
  over.add(pad.mesh)
  casts.add(padCast)

  const blooms = [1, 0.12].map((open) => {
    const g = keep(flowerGeometry(open, random))
    const at = { value: new THREE.Vector4(0, 0, 1, 0) }
    const own = { ...uniforms, uAt: at }
    const mesh = new THREE.Mesh(g, shader(BLOOM_VERT, BLOOM_FRAG, own))
    const shadow = new THREE.Mesh(g, shader(BLOOM_CAST, CAST_FRAG, own))
    for (const m of [mesh, shadow]) m.frustumCulled = false
    over.add(mesh)
    casts.add(shadow)
    return at.value
  })

  const leaves: Afloat[] = []
  const leaf = many(keep(bladeGeometry()), LEAVES, shader(LEAF_VERT, LEAF_FRAG), looks(LEAVES, () => [random(), random(), 0, 0]))
  over.add(leaf.mesh)

  const pellet = many(keep(new THREE.IcosahedronGeometry(1, 2)), mostFood, shader(FOOD_VERT, FOOD_FRAG, uniforms, THREE.FrontSide))
  over.add(pellet.mesh)
  const pelletCast = new THREE.Mesh(pellet.g, shader(FOOD_CAST, CAST_FRAG))
  pelletCast.frustumCulled = false
  casts.add(pelletCast)

  const stemMat = shader(STEM_VERT, STEM_FRAG)
  const stemCast = shader(STEM_CAST, CAST_FRAG)
  let stems: THREE.Mesh[] = []

  const write = (to: THREE.InstancedBufferAttribute, from: readonly Afloat[]) => {
    for (let i = 0; i < to.count; i++) {
      const f = from[i]
      if (f) to.setXYZW(i, f.x, f.z, f.r, f.turn)
      else to.setXYZW(i, 0, 0, 0, 0)
    }
    to.needsUpdate = true
  }

  return {
    over,
    under,
    casts,
    veins,
    veinsMat,
    settle(shore: Shore) {
      const at = (u: number, v: number): [number, number] => {
        const z = shore.far + (shore.near - shore.far) * (v * 0.5 + 0.5)
        return [u * shore.half(z), z]
      }
      pads.length = 0
      const spots = shore.tall ? PADS_TALL : PADS_WIDE
      spots.forEach(([u, v, r, turn, tint], i) => {
        const [x, z] = at(u, v)
        pads.push({ home: [x, z], x, z, r, turn, vx: 0, vz: 0, spin: 0 })
        padLook.setXYZW(i, padLook.getX(i), tint, 0.004 * ((i * 3) % 5), 0)
      })
      padLook.needsUpdate = true
      leaves.length = 0
      for (let i = 0; i < LEAVES; i++) {
        const [x, z] = at([-0.55, 0.2, 0.62, -0.15, 0.36, -0.82][i], [-0.72, -0.86, 0.66, 0.44, 0.12, 0.1][i])
        leaves.push({ home: null, x, z, r: 0.055 + 0.03 * random(), turn: random() * 6.28, vx: 0, vz: 0, spin: 0 })
      }
      const [fx, fz] = at(...((shore.tall ? [0.46, -0.62] : [0.625, -0.42]) as [number, number]))
      blooms[0].set(fx, fz, 0.128, 0.4)
      const [bx, bz] = at(...((shore.tall ? [0.86, -0.18] : [0.88, 0.22]) as [number, number]))
      blooms[1].set(bx, bz, 0.105, 1.4)
      for (const m of stems) m.geometry.dispose()
      under.clear()
      for (const m of stems) casts.remove(m)
      stems = []
      const roots = [...pads.map((p) => [p.x, p.z]), [fx, fz], [bx, bz]]
      roots.forEach(([x, z], i) => {
        const lean = i * 2.4
        const g = new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3([new THREE.Vector3(x, -0.004, z), new THREE.Vector3(x + 0.03 * Math.cos(lean), -0.2, z + 0.03), new THREE.Vector3(x + 0.14 * Math.cos(lean), -0.45, z + 0.10 * Math.sin(lean) + 0.02), new THREE.Vector3(x + 0.2 * Math.cos(lean), -0.8, z + 0.2 * Math.sin(lean))]),
          20, 0.0042, 6
        )
        const m = new THREE.Mesh(g, stemMat)
        const c = new THREE.Mesh(g, stemCast)
        for (const o of [m, c]) o.frustumCulled = false
        under.add(m)
        casts.add(c)
        stems.push(m, c)
      })
    },
    /** `stir`: the hand, and how it moves. */
    step(t: number, dt: number, shore: Shore, stir: readonly [number, number, number, number] | null, food: readonly { p: [number, number]; born: number }[]) {
      for (const f of [...pads, ...leaves]) {
        if (stir) {
          const [ox, oz] = [f.x - stir[0], f.z - stir[1]]
          const wide = f.home ? f.r * f.r * 1.2 : 0.02
          const k = Math.exp(-(ox * ox + oz * oz) / wide) * (f.home ? 0.10 : 0.45)
          f.vx += stir[2] * k
          f.vz += stir[3] * k
          f.spin += (ox * stir[3] - oz * stir[2]) * k * (f.home ? 2.5 : 22)
        }
        const slow = Math.exp(-dt * (f.home ? 1.6 : 0.8))
        f.vx *= slow
        f.vz *= slow
        f.spin *= slow
        if (f.home) {
          // Its stem brings it back.
          f.vx += (f.home[0] + 0.008 * Math.sin(t * 0.3 + f.r * 90) - f.x) * dt * 1.4
          f.vz += (f.home[1] + 0.008 * Math.cos(t * 0.23 + f.r * 70) - f.z) * dt * 1.4
        } else {
          f.vx += 0.0035 * dt
          f.vz += 0.0025 * Math.sin(t * 0.2 + f.r * 300) * dt
          const half = shore.half(f.z) + 0.15
          if (f.x > half) f.x = -half
          if (f.x < -half) f.x = half
          f.z = THREE.MathUtils.clamp(f.z, shore.far - 0.1, shore.near + 0.1)
        }
        f.x += f.vx * dt
        f.z += f.vz * dt
        f.turn += f.spin * dt
      }
      write(pad.place, pads)
      write(leaf.place, leaves)
      write(pellet.place, food.filter((c) => c.born <= t).map((c) => ({ home: null, x: c.p[0], z: c.p[1], r: 0.0052 + 0.0062 * ((c.born * 91) % 1), turn: c.born * 7, vx: 0, vz: 0, spin: 0 })))
    },
    dispose() {
      for (const m of stems) m.geometry.dispose()
      for (const t of trash) t.dispose()
    },
  }
}

import * as THREE from "three"
import { type Growth, type Kind, SHOOTS, WIDE } from "./grow"
import { LIGHT, SHADE } from "./light"

const GROW = /* glsl */ `precision highp float; precision highp sampler2DShadow;
uniform mat4 uVP; uniform float uNow; uniform sampler2D tCut; uniform vec4 uHand[8]; uniform vec4 uPush[8]; uniform vec3 uEye;
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
vec3 any3(float s) { return vec3(hash(s), hash(s + 0.31), hash(s + 0.67)) - 0.5; }
/** Since the shoot was cut, or under nought while it lives. */
float since(float slot) { float c = texelFetch(tCut, ivec2(int(slot) - 1, 0), 0).r; return c > 0.0 ? uNow - c : -1.0; }
/** The air: a breeze that comes along the wall in gusts, and whatever your hand stirs up. */
vec3 air(vec3 p, float s) {
  float g = sin(p.x * 1.7 - uNow * 1.1) * 0.5 + 0.5; g *= 0.5 + 0.5 * sin(p.x * 0.6 + p.y * 0.9 - uNow * 0.43);
  vec3 w = vec3(sin(uNow * (2.1 + s) + s * 40.0 + p.x * 3.0), sin(uNow * (2.7 + s) + s * 70.0), cos(uNow * (1.9 + s) + s * 20.0)) * (0.035 + 0.15 * g);
  for (int i = 0; i < 8; i++) { vec3 d = p - uHand[i].xyz; float t = uPush[i].w; w += uPush[i].xyz * exp(-dot(d, d) * 26.0) * exp(-t * 2.4) * cos(t * (8.0 + 5.0 * s)); }
  return w;
}
float spring(float t) { return t <= 0.0 ? 0.0 : 1.0 - exp(-t * 3.6) * (cos(t * 5.0) + 0.3 * sin(t * 5.0)); }
`
const WET = /* glsl */ `
/** Light on something thin and green, or thin and blue: from the front, and through it. */
vec3 thin(vec3 p, vec3 n, vec3 v, vec3 c, vec3 through, float deep, float gloss, float rough) {
  float ndl = dot(n, SUN), s = lit(p + n * sign(ndl) * 0.004), front = max(ndl, 0.0), back = max(-ndl, 0.0);
  float shut = cover(p) * (1.0 - deep);
  vec3 sky = mix(vec3(0.44, 0.31, 0.20), heaven(vec3(0.0, 0.8, 0.5)) * 1.5, 0.5 + 0.5 * n.y) + vec3(0.34, 0.17, 0.09) * max(-n.z, 0.0);
  sky *= mix(vec3(1.0), vec3(0.20, 0.26, 0.15), shut);
  vec3 o = c * (SUNLIT * front * s + sky * 0.95) + through * (SUNLIT * (back * 0.85 + 0.10 * front) * s + 0.25 * sky);
  vec3 h = normalize(SUN + v); float nh = max(dot(n, h), 0.0), f = 0.04 + 0.96 * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 5.0);
  o += SUNLIT * s * front * gloss * pow(nh, rough) * 0.24 + heaven(reflect(-v, n)) * f * gloss * 0.26 * (1.0 - 0.8 * shut);
  return o;
}`
const STEM_VERT = /* glsl */ `${GROW} in vec4 a0; in vec4 a1; in vec4 a2; in vec4 a3; out vec3 vP; out vec3 vN; out float vYoung;
void main() {
  // a0 from, born; a1 to, how long it took; a2 way in, thickness; a3 way out, slot.
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vN = vec3(0.0); vYoung = 0.0; float age = uNow - a0.w; if (a3.w < 0.5 || age < 0.0) return;
  float dead = since(a3.w), run = clamp(age / a1.w, 0.0, 1.0), t = position.y * run, l = length(a1.xyz - a0.xyz); if (dead > 2.6) return;
  vec3 m0 = a2.xyz * l, m1 = a3.xyz * l; float t2 = t * t, t3 = t2 * t;
  vec3 p = (2.0 * t3 - 3.0 * t2 + 1.0) * a0.xyz + (t3 - 2.0 * t2 + t) * m0 + (3.0 * t2 - 2.0 * t3) * a1.xyz + (t3 - t2) * m1;
  vec3 way = normalize(mix(a2.xyz, a3.xyz, t)), u = normalize(cross(way, abs(way.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), v = cross(way, u);
  float r = a2.w * (0.34 + 0.66 * (1.0 - exp(-max(age - t * a1.w, 0.0) * 0.8))) * (1.0 - smoothstep(1.2, 2.6, dead));
  vN = u * cos(position.x) + v * sin(position.x); vP = p + vN * r; vYoung = exp(-age * 0.45); gl_Position = uVP * vec4(vP, 1.0);
}`
const STEM_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in float vYoung; out vec4 o; uniform vec3 uEye; ${LIGHT} ${SHADE} ${WET}
void main() { vec3 v = normalize(uEye - vP), c = mix(vec3(0.15, 0.19, 0.05), vec3(0.16, 0.30, 0.05), vYoung); o = vec4(thin(vP, normalize(vN), v, c, c * 0.1, 0.0, 0.3, 30.0), 1.0); }`

const LEAF_VERT = /* glsl */ `${GROW} in vec2 aOn; in vec4 a0; in vec4 a1; in vec4 a2; in vec2 a3; out vec3 vP; out vec3 vN; out vec2 vU; out vec4 vS; out float vKind;
const vec3 SUN_ = vec3(-0.457, 0.736, 0.497);
void main() {
  // a0 foot, born; a1 off the wall, size; a2 sideways, seed; a3 slot, lift. aOn: how far across and along, or the stalk.
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vN = vec3(0.0); vU = aOn; vS = vec4(0.0); vKind = position.z; float age = uNow - a0.w - 0.12; if (a3.x < 0.5 || age < 0.0) return;
  float s = a2.w, dead = since(a3.x), g = spring(age * (0.8 + 0.5 * hash(s + 0.1))), size = a1.w * g, wide = 1.0 - exp(-age * 1.9);
  vec3 N = a1.xyz, B = a2.xyz, r = any3(s), w = air(a0.xyz, s), up = vec3(0.0, 1.0, 0.0);
  vec3 stalk = normalize(B * (0.55 + 0.7 * hash(s + 0.2)) + N * (0.34 + 1.05 * hash(s + 0.5)) + up * 0.30 + r * 0.5 + w * 0.35);
  float reach = min(a1.w * (0.42 + 0.95 * hash(s + 0.9)), 0.085 / max(0.3, dot(stalk, N))) * g;
  vec3 foot = a0.xyz + stalk * reach - up * reach * 0.12;
  vec3 face = normalize(N * 0.80 + SUN_ * 0.62 + r * 1.05 + w * vec3(1.5, 0.8, 0.8));
  vec3 down = normalize(-up * 0.95 + B * (0.30 + 0.5 * r.x) + r.zxy * 1.55 + N * 0.12 + w * 0.5); down = normalize(down - face * dot(down, face)); vec3 X = cross(down, face);
  float fall = 0.0;
  if (dead > 0.0) {
    // Cut: it yellows, lets go, and rocks its way down.
    float t = max(0.0, dead - 2.6 * hash(s + 0.4)); fall = t; float a = t * (3.0 + 3.0 * s); foot += vec3(sin(a) * 0.10 * min(t, 1.0), -0.62 * t * t / (0.35 + t), 0.10 * min(t, 1.0) + 0.05 * cos(a));
    face = normalize(face + vec3(sin(a * 1.3), 0.6 * t, cos(a)) * min(t, 1.0)); down = normalize(down - face * dot(down, face)); X = cross(down, face); size *= 1.0 - smoothstep(1.5, 2.4, t); if (foot.y < 0.01) foot.y = 0.01;
  }
  if (position.z > 0.5) {
    // The stalk: a thin round thing from the stem to the blade, sagging a little.
    float t = aOn.y; vec3 p = mix(a0.xyz, foot, t) + up * reach * 0.16 * t * (1.0 - t) * 2.0, u = normalize(cross(stalk, vec3(0.3, 0.2, 1.0))), v = cross(stalk, u);
    vN = u * cos(aOn.x) + v * sin(aOn.x); float rad = 0.00135 * min(1.0, g * 1.5); if (fall > 0.0) rad = 0.0; vP = p + vN * rad; vS = vec4(s, 0.0, 0.0, 1.0); gl_Position = uVP * vec4(vP, 1.0); return;
  }
  vec2 q = position.xy; float y0 = (q.y - 0.10) / 0.15, y1 = (q.y - 0.43) / 0.13; if (hash(s + 0.57) > 0.58) q.x *= 1.0 + 0.24 * exp(-y0 * y0) - 0.15 * exp(-y1 * y1); q.x *= 0.80 + 0.36 * hash(s + 0.63); float fold = mix(1.25, 0.10 + 0.62 * hash(s + 0.8) * hash(s + 0.81), wide), droop = 0.10 + 0.62 * hash(s + 0.6), wave = 0.05 + 0.09 * hash(s + 0.3), ph = s * 30.0;
  vec3 l = vec3(q.x * cos(fold), q.y, abs(q.x) * sin(fold) - droop * q.y * abs(q.y) + wave * sin(q.y * 7.0 + ph) * abs(q.x) * 1.6);
  vec3 m = normalize(vec3(-sign(q.x) * tan(fold) * smoothstep(0.0, 0.06, abs(q.x)) - wave * 1.6 * sin(q.y * 7.0 + ph) * sign(q.x), 2.0 * droop * abs(q.y) - wave * 11.0 * cos(q.y * 7.0 + ph) * abs(q.x), 1.0));
  vP = foot + (X * l.x + down * l.y + face * l.z) * size; vN = X * m.x + down * m.y + face * m.z;
  // How deep in the foliage it sits, its age, and whether it has turned.
  vS = vec4(s, clamp((a3.y + reach * max(dot(stalk, N), 0.0)) / 0.11, 0.0, 1.0), exp(-age * 0.5), dead > 0.0 ? smoothstep(0.0, 1.2, dead) : 0.0);
  gl_Position = uVP * vec4(vP, 1.0);
}`
const LEAF_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in vec2 vU; in vec4 vS; in float vKind; out vec4 o; uniform vec3 uEye; ${LIGHT} ${SHADE} ${WET}
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vec3 v = normalize(uEye - vP), n = normalize(vN);
  if (vKind > 0.5) { o = vec4(thin(vP, n, v, vec3(0.20, 0.25, 0.07), vec3(0.05, 0.07, 0.01), 0.0, 0.2, 30.0), 1.0); return; }
  float under = step(dot(n, v), 0.0); n *= 1.0 - 2.0 * under;
  float s = vS.x, x = abs(vU.x), y = vU.y, px = fwidth(vU.x) + fwidth(vU.y);
  // Veins: one down the middle, others leaving it from near the stalk and bending to the tip.
  float mid = exp(-x * x / (0.0005 + px * px * 0.35)), k = (y - x * 0.62 + 0.9 * x * x) * 5.2, r = abs(fract(k + 0.5) - 0.5) / 5.2, vein = exp(-r * r / (0.00022 + px * px * 0.30)) * smoothstep(0.55, 0.10, x) * 0.6;
  float line = max(mid, vein) / (1.0 + px * 14.0), edge = smoothstep(0.0, 1.0, x);
  vec3 c = mix(vec3(0.030, 0.092, 0.018), vec3(0.070, 0.150, 0.026), hash(s + 0.7)); c = mix(c, vec3(0.026, 0.082, 0.038), hash(s + 0.15) * 0.5);
  c *= 0.86 + 0.28 * sin(k * 6.283) * 0.14 + 0.10 * edge; c = mix(c, vec3(0.22, 0.31, 0.11), line * 0.75); c = mix(c, vec3(0.115, 0.215, 0.035), vS.z * 0.6); c = mix(c, c * 1.15 + vec3(0.03, 0.045, 0.025), under);
  // A few are on their way out, and something has been eating some.
  vec2 bite = vU * vec2(4.2, 3.6) + s * 50.0, cell = floor(bite); if (hash(s + 0.91) > 0.91 && length(fract(bite) - 0.5 + 0.06 * sin(bite.yx * 9.0)) < 0.62 * hash(dot(cell, vec2(1.7, 9.1)) + s) - 0.36 && x > 0.05) discard;
  float tired = smoothstep(0.94, 1.0, hash(s + 0.39)) * smoothstep(0.1, 0.9, x * 1.4 + y * 0.5);
  vec3 gone = mix(vec3(0.50, 0.33, 0.045), vec3(0.34, 0.14, 0.04), hash(s + 0.45)); c = mix(c, gone, max(vS.w, tired));
  vec3 through = mix(vec3(0.23, 0.36, 0.014), vec3(0.32, 0.42, 0.02), vS.z) * (1.0 - 0.45 * line); through = mix(through, gone * 1.5, vS.w); c *= 1.0 + 0.5 * vS.w;
  o = vec4(thin(vP, n, v, c, through, vS.y, 0.42 * (1.0 - 0.6 * under), 38.0) + gone * 0.45 * vS.w, 1.0);
}`

const BLOOM_VERT = /* glsl */ `${GROW} in vec2 aOn; in vec4 a0; in vec4 a1; in vec4 a2; in vec2 a3; out vec3 vP; out vec3 vN; out vec2 vU; out vec4 vS; out float vKind;
const float TAU = 6.2831853;
vec3 form(float a, float v, float o, float s) {
  // Rolled up it is a twisted spindle, open it is a trumpet with a broad flat rim.
  float flare = pow(max(0.0, (v - 0.30) / 0.70), 1.75), five = cos(5.0 * a), wob = 1.5 * sin(a * 3.0 + s * 9.0) * 0.5 + sin(a * 2.0 + s * 21.0) * 0.5;
  float r = 0.0008 + 0.0052 * smoothstep(0.0, 0.16, v) + 0.0052 * smoothstep(0.0, 0.5, v) + 0.0385 * flare * (1.0 - 0.016 * flare * (1.0 - five) + 0.022 * flare * sin(a * 2.0 + s * 17.0) * hash(s + 0.13)), z = 0.062 * (1.0 - pow(1.0 - min(v, 1.0), 1.7)) - 0.0065 * flare * flare + 0.0032 * flare * wob + 0.0010 * flare * flare * (five - 0.4) + 0.0016 * flare * flare * sin(a * 7.0 + s * 30.0);
  float rb = 0.0046 + 0.0042 * sin(min(1.0, v * 1.15) * 3.1416) - 0.0042 * smoothstep(0.75, 1.0, v), zb = 0.064 * v;
  float k = smoothstep(0.0, 1.0, o * 1.5 - 0.5 * v), turn = a + (1.0 - o) * (v * 4.6 + 1.5);
  return vec3(cos(turn) * mix(rb * (1.0 + 0.14 * five), r, k), sin(turn) * mix(rb * (1.0 + 0.14 * five), r, k), mix(zb, z, k));
}
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = vN = vec3(0.0); vU = aOn; vS = vec4(0.0); vKind = position.z; float age = uNow - a0.w; if (a3.x < 0.5 || age < 0.0) return;
  float s = a2.w, dead = since(a3.x), g = 1.0 - exp(-age * 2.6), o = spring((age - 0.55 - 0.5 * hash(s)) * 0.62); if (dead > 0.0) { o *= 1.0 - smoothstep(0.0, 1.1, dead); g *= 1.0 - smoothstep(1.4, 2.6, dead); } if (hash(s + 0.77) < 0.12) o = min(o, 0.0); else if (hash(s + 0.72) < 0.28) o *= 0.40 + 0.9 * hash(s + 0.33);
  vec3 N = a1.xyz, B = a2.xyz, r = any3(s + 0.5), w = air(a0.xyz, s), up = vec3(0.0, 1.0, 0.0);
  vec3 stalk = normalize(N * 0.95 + B * 0.45 + up * 0.45 + r * 0.5 + w * 0.25); float reach = (0.088 + 0.05 * hash(s + 0.3)) * g; vec3 foot = a0.xyz + stalk * reach;
  vec3 ax = normalize(N * 0.95 + vec3(-0.457, 0.736, 0.497) * 0.30 + B * 0.35 + r * 1.8 + vec3(-0.12, -0.02, 0.35) + w * 0.9), X = normalize(cross(vec3(0.1, 1.0, 0.05), ax)), Y = cross(ax, X);
  if (position.z > 1.5) {
    float t = aOn.y; vec3 u = normalize(cross(stalk, vec3(0.3, 0.2, 1.0))), v = cross(stalk, u); vN = u * cos(aOn.x) + v * sin(aOn.x); vP = mix(a0.xyz, foot, t) + vN * 0.0025 * g; vS = vec4(s, 0.0, o, 1.0); gl_Position = uVP * vec4(vP, 1.0); return;
  }
  float size = a1.w * g; vec3 l, m;
  if (position.z > 0.5) {
    // Five green sepals hold it.
    float a = aOn.x, v = aOn.y; l = vec3(cos(a), sin(a), 0.0) * (0.0066 + 0.0046 * sin(v * 2.3)) + vec3(0.0, 0.0, v * 0.021 * (0.62 + 0.38 * cos(5.0 * a)) - 0.003); m = vec3(cos(a), sin(a), -0.15);
  } else {
    float e = 0.03; l = form(aOn.x, aOn.y, o, s); m = normalize(cross(form(aOn.x + e, aOn.y, o, s) - l, form(aOn.x, aOn.y + e, o, s) - l));
  }
  vP = foot + (X * l.x + Y * l.y + ax * l.z) * size; vN = X * m.x + Y * m.y + ax * m.z; vS = vec4(s, 1.0, o, dead > 0.0 ? smoothstep(0.0, 1.2, dead) : 0.0); gl_Position = uVP * vec4(vP, 1.0);
  // A leaf that would cut through a flower gives way to it.
  vec4 near = uVP * vec4(vP + normalize(uEye - vP) * 0.05, 1.0); gl_Position.z = near.z / near.w * gl_Position.w;
}`
const BLOOM_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in vec2 vU; in vec4 vS; in float vKind; out vec4 o; uniform vec3 uEye; ${LIGHT} ${SHADE} ${WET}
float hash(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  vec3 v = normalize(uEye - vP), n = normalize(vN); if (dot(n, v) < 0.0) n = -n;
  if (vKind > 0.5) { o = vec4(thin(vP, n, v, vec3(0.19, 0.30, 0.07), vec3(0.09, 0.14, 0.01), 0.6, 0.3, 30.0), 1.0); return; }
  float a = vU.x, y = vU.y, s = vS.x, ray = pow(abs(cos(2.5 * a)), 18.0), fine = 0.5 + 0.5 * sin(a * 70.0 + sin(a * 11.0) * 2.0);
  vec3 blue = mix(vec3(0.060, 0.215, 0.80), vec3(0.17, 0.13, 0.72), hash(s + 0.2) * hash(s + 0.2)); blue = mix(blue, vec3(0.13, 0.34, 0.90), smoothstep(0.7, 1.0, hash(s + 0.52)) * 0.7); blue *= 0.90 + 0.16 * fine * smoothstep(0.5, 0.8, y); blue = mix(blue, vec3(0.42, 0.42, 0.92), ray * (1.0 - 0.45 * smoothstep(0.6, 1.0, y)) * 0.85); blue = mix(blue, blue * vec3(1.9, 1.7, 1.15), 1.0 - smoothstep(0.5, 0.9, y));
  vec3 c = mix(vec3(0.84, 0.86, 0.84), blue, smoothstep(0.36, 0.72, y - ray * 0.07)); c = mix(vec3(0.95, 0.66, 0.10), c, smoothstep(0.30, 0.53, y));
  // Rolled up it is wine red, striped with white.
  vec3 bud = mix(vec3(0.66, 0.50, 0.66), vec3(0.36, 0.045, 0.34), smoothstep(-0.3, 0.4, cos(5.0 * a))); c = mix(bud, c, smoothstep(0.15, 0.75, vS.z)); c = mix(c, vec3(0.34, 0.16, 0.30), vS.w);
  // The throat is lit by what comes through its own wall.
  float deep = (1.0 - smoothstep(0.28, 0.62, y)) * smoothstep(0.3, 0.8, vS.z);
  o = vec4(thin(vP, n, v, c * (1.0 - 0.5 * deep), c * c * 0.9 + c * 0.25, 0.9, 0.12, 12.0) * (1.0 - 0.4 * deep) + c * deep * (0.18 + 0.75 * lit(vP + v * 0.05)), 1.0);
}`
const DEPTH = "precision highp float; out vec4 o; void main() { o = vec4(1.0); }"

/** Coarse ones are for the shadow map, where nobody can count the corners. */
function shapes(coarse = false) {
  const made = (pos: number[], on: number[], index: number[]) => {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    if (on.length) g.setAttribute("aOn", new THREE.Float32BufferAttribute(on, 2))
    g.setIndex(index)
    return g
  }
  const grid = (index: number[], start: number, w: number, h: number) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = start + j * (w + 1) + i, b = a + w + 1
      index.push(a, a + 1, b + 1, a, b + 1, b)
    }
  }
  // Stem: a tube of five sides in three lengths.
  const sp: number[] = [], si: number[] = []
  const [N, K] = coarse ? [1, 3] : [2, 5]
  for (let j = 0; j <= N; j++) for (let i = 0; i <= K; i++) sp.push((i / K) * Math.PI * 2, j / N, 0)
  grid(si, 0, K, N)
  // Leaf: a heart, its lobes reaching back past the stalk.
  const lp: number[] = [], lo: number[] = [], li: number[] = [], W = coarse ? 2 : 4, H = coarse ? 3 : 7
  for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) {
    const u = (i / W) * 2 - 1, t = j / H, k = Math.abs(u), half = 0.56 * Math.pow(Math.sin(Math.PI * Math.pow(0.17 + 0.83 * t, 0.62)), 0.85) * (1 - 0.16 * t)
    const x = u * half, back = 0.30 * Math.sin(Math.min(1, k * 1.25) * Math.PI * 0.62) * (1 - t) ** 2.4
    const y = t * (1 - 0.05 * k) - back
    lp.push(x, y, 0)
    lo.push(x, y)
  }
  grid(li, 0, W, H)
  const stalk = (pos: number[], on: number[], index: number[], kind: number) => {
    const at = pos.length / 3
    for (let j = 0; j <= 1; j++) for (let i = 0; i <= 3; i++) {
      pos.push(0, 0, kind)
      on.push((i / 3) * Math.PI * 2, j)
    }
    grid(index, at, 3, 1)
  }
  if (!coarse) stalk(lp, lo, li, 1)
  const bp: number[] = [], bo: number[] = [], bi: number[] = [], A = coarse ? 6 : 30, V = coarse ? [0.1, 0.62, 1] : [0, 0.22, 0.46, 0.66, 0.84, 1]
  for (const y of V) for (let i = 0; i <= A; i++) {
    bp.push(0, 0, 0)
    bo.push((i / A) * Math.PI * 2, y)
  }
  grid(bi, 0, A, V.length - 1)
  if (coarse) return { stem: made(sp, [], si), leaf: made(lp, lo, li), bloom: made(bp, bo, bi) }
  const at = bp.length / 3
  for (const y of [0, 0.5, 1]) for (let i = 0; i <= 10; i++) {
    bp.push(0, 0, 1)
    bo.push((i / 10) * Math.PI * 2, y)
  }
  grid(bi, at, 10, 2)
  stalk(bp, bo, bi, 2)
  return { stem: made(sp, [], si), leaf: made(lp, lo, li), bloom: made(bp, bo, bi) }
}

export function createPlant(growth: Growth, shared: Record<string, THREE.IUniform>) {
  const shape = shapes(), plain = shapes(true), cutTex = new THREE.DataTexture(growth.cut, SHOOTS, 1, THREE.RedFormat, THREE.FloatType)
  cutTex.needsUpdate = true
  const u = { ...shared, tCut: { value: cutTex } }
  const code: Record<Kind, [string, string]> = { stem: [STEM_VERT, STEM_FRAG], leaf: [LEAF_VERT, LEAF_FRAG], bloom: [BLOOM_VERT, BLOOM_FRAG] }
  const buffers = {} as Record<Kind, THREE.InstancedInterleavedBuffer>
  const seen = new THREE.Group(), dark = new THREE.Group(), mats: THREE.Material[] = []
  // Nearest the eye first, so that what is hidden costs little.
  for (const kind of ["bloom", "leaf", "stem"] as const) {
    const g = shape[kind], b = new THREE.InstancedInterleavedBuffer(growth.data[kind], WIDE[kind])
    b.setUsage(THREE.DynamicDrawUsage)
    for (const q of [g, plain[kind]]) {
      for (let i = 0; i < 4; i++) q.setAttribute(`a${i}`, new THREE.InterleavedBufferAttribute(b, Math.min(4, WIDE[kind] - i * 4), i * 4))
      q.instanceCount = 0
    }
    buffers[kind] = b
    const mat = (fragmentShader: string) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: code[kind][0], fragmentShader, uniforms: u, side: kind === "stem" ? THREE.FrontSide : THREE.DoubleSide })
    const [a, c] = [mat(code[kind][1]), mat(DEPTH)]
    c.side = THREE.DoubleSide
    // The sun's own view, and the one from straight ahead that says how thick the foliage is.
    c.uniforms = { ...u, uVP: shared.uSunVP }
    mats.push(a, c)
    const [m, d] = [new THREE.Mesh(g, a), new THREE.Mesh(plain[kind], c)]
    m.frustumCulled = d.frustumCulled = false
    m.renderOrder = seen.children.length
    seen.add(m)
    dark.add(d)
  }
  return {
    seen,
    dark,
    flush() {
      for (const { kind, from, to } of growth.take()) {
        buffers[kind].addUpdateRange(from * WIDE[kind], (to - from + 1) * WIDE[kind])
        buffers[kind].needsUpdate = true
        // Draw no further than the last shoot there is.
        for (const g of [shape[kind], plain[kind]]) g.instanceCount = Math.max(g.instanceCount, to + 1)
      }
    },
    cut() {
      cutTex.needsUpdate = true
    },
    dispose() {
      for (const m of [...mats, cutTex, ...Object.values(shape), ...Object.values(plain)]) m.dispose()
    },
  }
}

import { NOISE_GLSL } from "./noise"
import { BG_RECT, EYE } from "./valley"

/**
 * The fall. Water leaves the lip at LIP and is in free fall, so everything is
 * laid out in fall time: tau = sqrt(2 (LIP - y) / g). In that coordinate the
 * whole curtain moves down at one steady rate, the pattern stretches as real
 * falling water does, and the simulation moves by a plain shift.
 *
 * The simulation holds what a hand does to the curtain: r how far it is
 * parted, g how far strands are pushed sideways, b their sideways speed,
 * a the broken white water.
 */
export const LIP = 6.4
export const TAU_MAX = 1.3
export const HALF_W = 8

const f = (n: number) => n.toFixed(4)

export const MOUTH_GLSL = /* glsl */ `
uniform sampler2D tBg; uniform sampler2D tSim; uniform float uTime; uniform vec3 uSun; uniform float uFlow;
// Written squeezed into 0..1 so MSAA averages edges against the bright water cleanly; undone after the resolve.
vec3 pack(vec3 c) { return c / (1.0 + max(c.r, max(c.g, c.b))); }
const vec3 WLIGHT = vec3(1.06, 1.05, 0.98);
// The same mouth seen in a rough mirror: its edge spreads out instead of cutting off.
float insideSoft(vec2 P) {
  float e = pow(abs(P.x) / 6.0, 2.0) + pow(abs(P.y - 2.2) / 3.4, 2.0);
  return exp(-max(e - 0.35, 0.0) * 1.1);
}
float tauOf(float y) { return sqrt(max(${f(LIP)} - y, 0.0) / 4.9); }
vec2 simUV(vec2 P) { return vec2(P.x / ${f(HALF_W * 2)} + 0.5, tauOf(P.y) / ${f(TAU_MAX)}); }
vec2 bgUV(vec3 d) {
  vec2 P = vec2(${f(EYE[0])}, ${f(EYE[1])}) + d.xy * (${f(-EYE[2])} / min(d.z, -0.05));
  return (P - vec2(${f(BG_RECT.x)}, ${f(BG_RECT.y)})) / vec2(${f(BG_RECT.w)}, ${f(BG_RECT.h)});
}
float inside(vec2 P) { // the arch
  float e = pow(abs(P.x) / 6.0, 2.6) + pow(max(P.y + 0.3, 0.0) / 5.7, 2.6);
  return (1.0 - smoothstep(0.72, 1.0, e)) * smoothstep(-0.3, 0.05, P.y);
}
// How much water comes over the lip at x: heavy ropes, thin places, all of it drifting.
float supply(float x, float ft) {
  float s = vn(vec2(x * 0.75 + 3.0, ft * 0.5)) * 0.62 + vn(vec2(x * 2.1, ft * 1.3 + 40.0)) * 0.38;
  return s * uFlow;
}
// Spray where the fall lands: how high it stands at x, how thick it is, and its colour.
// The curtain, the pool and the clouds between all use these, so the line where they meet is lost in it.
float sprayH(float x) { return 0.30 + 1.25 * vn(vec2(x * 0.62 + uTime * 0.11, uTime * 0.21)) * (0.45 + 0.9 * vn(vec2(x * 1.7 - uTime * 0.2, uTime * 0.5 + 8.0))); }
vec3 sprayCol(float n) { return WLIGHT * mix(vec3(0.50, 0.57, 0.59), vec3(0.88, 0.90, 0.90), n); }
// Parted water lets the bank sink a little; it closes in from both sides, so the dip has no edges.
float sprayOpen(float x) {
  x += (vn(vec2(x * 1.3 - uTime * 0.15, uTime * 0.3)) - 0.5) * 0.7;
  float r = 0.0;
  for (int i = -3; i <= 3; i++) r += texture2D(tSim, simUV(vec2(x + float(i) * 0.34, 0.12))).r * (1.0 - abs(float(i)) * 0.25);
  return 1.0 - 0.5 * smoothstep(0.0, 1.0, r / 4.0);
}
// The mouth as a light: what comes from direction d through point P, softened to a mip.
vec3 mouthCol(vec2 P, vec3 d, float lod) {
  vec3 c = textureLod(tBg, bgUV(d), lod).rgb;
  float gap = texture2D(tSim, simUV(P)).r;
  float ft = uTime - tauOf(P.y);
  float w = smoothstep(0.25, 0.7, supply(P.x, ft)) * (0.55 + 0.45 * vn(vec2(P.x * 6.0, ft * 3.0)));
  return mix(c, WLIGHT * (0.62 + 0.4 * smoothstep(4.0, -4.0, P.x)), w * (1.0 - gap) * 0.75) * inside(P);
}
vec3 mouthRough(vec2 P, vec3 d) {
  vec2 Q = clamp(P, vec2(-4.5, 0.4), vec2(4.5, 4.4));
  float gap = texture2D(tSim, simUV(Q)).r;
  return mix(textureLod(tBg, clamp(bgUV(d), 0.1, 0.9), 6.5).rgb, WLIGHT * 0.62, 0.6 * (1.0 - gap)) * insideSoft(P);
}
// Sunlight after the spray has spread it: broad moving pools, bright under a gap.
float sunSoft(vec3 p) {
  vec2 P = p.xy - uSun.xy * (p.z / uSun.z);
  if (P.y > ${f(LIP)}) return 0.0;
  float gap = smoothstep(0.05, 0.8, texture2D(tSim, simUV(P)).r);
  float s = supply(P.x, uTime - tauOf(P.y) * 0.5);
  return mix(0.2 + 0.55 * smoothstep(0.62, 0.25, s), 1.25, gap) * inside(P);
}
// Sunlight reaching p through the curtain: full through a gap, broken into moving bars by the water.
float sunThrough(vec3 p) {
  vec2 P = p.xy - uSun.xy * (p.z / uSun.z);
  if (P.y > ${f(LIP)}) return 0.0;
  float gap = smoothstep(0.15, 0.8, texture2D(tSim, simUV(P)).r);
  float ft = uTime - tauOf(P.y);
  float s = supply(P.x, ft);
  float c = vn(vec2(P.x * 8.0, ft * 3.5)) * vn(vec2(P.x * 19.0 + 5.0, ft * 6.0));
  float water = 0.05 + 0.42 * smoothstep(0.52, 0.28, s) + 0.7 * smoothstep(0.32, 0.6, c);
  return mix(water, 1.15, gap) * inside(P);
}
`

export const SIM_FRAG = /* glsl */ `
uniform sampler2D tPrev; uniform float uDt; uniform vec4 uHand; uniform float uRad; uniform float uOn; uniform float uClock;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float tau = vUv.y * ${f(TAU_MAX)};
  float x = (vUv.x - 0.5) * ${f(HALF_W * 2)};
  float y = ${f(LIP)} - 4.9 * tau * tau;
  vec2 up = vec2(vUv.x, vUv.y - uDt / ${f(TAU_MAX)});
  float u = texture2D(tPrev, up).b;
  up.x -= u * uDt / ${f(HALF_W * 2)};
  vec4 s = up.y > 0.0 ? texture2D(tPrev, up) : vec4(0.0);
  // Water holds together: what one strand is pushed, its neighbours above, below and beside it are pushed too,
  // so the curtain bends in long curves and never tears across.
  vec2 e1 = vec2(2.5 / 384.0, 0.0), e2 = vec2(0.0, 7.0 / 320.0);
  vec2 near = (texture2D(tPrev, up + e1).gb + texture2D(tPrev, up - e1).gb + texture2D(tPrev, up + e2).gb + texture2D(tPrev, max(up - e2, 0.0)).gb) * 0.25;
  if (up.y > 0.0) s.gb = mix(s.gb, near, 1.0 - exp(-uDt * 36.0));
  s.r *= exp(-uDt * 0.3);
  s.b *= exp(-uDt * 0.7);
  s.g += s.b * uDt;
  s.a *= exp(-uDt * 2.2);
  // The hand: a rounded obstacle swept from where it was to where it is.
  vec2 a = uHand.zw, b = uHand.xy, p = vec2(x, y);
  vec2 ab = b - a;
  float k = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec2 q = (p - a - ab * k) / uRad;
  // A hand is no disc: its upper edge is knuckles, and the water jumps about on it.
  float an = atan(q.x, q.y);
  float e = length(q) * (1.0 + 0.16 * sin(an * 5.0 + 0.6) * smoothstep(-0.2, 0.7, q.y) + 0.3 * (vn(vec2(an * 1.6, uClock * 1.6)) - 0.5));
  float m = (1.0 - smoothstep(0.5, 1.08, e)) * uOn;
  float rim = (1.0 - smoothstep(1.0, 1.55, e)) * uOn;
  s.r = max(s.r, m);
  s.b = mix(s.b, clamp(q.x, -1.1, 1.1) * 0.46, rim);
  s.a = max(s.a, rim * (1.0 - m) * smoothstep(-0.9, 0.5, q.y));
  gl_FragColor = s;
}
`

export const CURTAIN_VERT = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
`

export const CURTAIN_FRAG = /* glsl */ `
varying vec3 vW;
${NOISE_GLSL}
${MOUTH_GLSL}
uniform vec4 uHandNow;
// One sheet of falling strands: x how solid it is, y how white.
vec2 sheet(float x, float tau, float seed, float px, float gap, float foam, float pile) {
  float ft = uTime - tau;
  float s = supply(x + seed, ft + seed) + pile * 0.34;
  // Strands swing and gather a little more the farther they have fallen.
  x += ((vn(vec2(x * 1.6 + seed, ft * 2.6)) - 0.5) * 0.34 + (vn(vec2(x * 5.0, ft * 6.0 + seed)) - 0.5) * 0.1) * tau;
  float rope = vn(vec2(x * 3.1 + seed, ft * 1.2 + seed));
  float mid = vn(vec2(x * 9.0 + rope * 1.6 + seed, ft * 2.3));
  float fine = vn(vec2(x * 31.0 + mid * 2.0, ft * 4.0 + seed));
  float hair = mix(vn(vec2(x * 88.0 + fine * 2.0, ft * 6.5)), 0.5, smoothstep(0.35, 0.9, px * 88.0));
  float th = s * 1.05 + (rope - 0.5) * 0.55 + (mid - 0.5) * 0.5 + (fine - 0.5) * 0.42 + (hair - 0.5) * 0.3;
  // The sheet leaves the lip whole and tears into strands and drops as it falls.
  float tear = mix(0.30, 0.62, smoothstep(0.1, 1.15, tau));
  float cut = smoothstep(0.3, 0.62, gap * 1.25 + ((mid - 0.5) * 0.5 + (fine - 0.5) * 0.9 + (hair - 0.5) * 0.6) * smoothstep(0.0, 0.1, gap));
  // The fall comes in pulses: each rope is a string of torn clumps, not one long ribbon.
  float brk = vn(vec2(x * 3.7 + seed, ft * 3.4 + seed * 2.0)) * 0.6 + vn(vec2(x * 11.0, ft * 6.5 + seed)) * 0.4;
  th -= (0.62 - brk) * 0.75 * smoothstep(0.12, 0.8, tau);
  float cov = smoothstep(tear - 0.18, tear + 0.52, th) * (1.0 - cut);
  // Thin water breaks into beads, so strands end in drops and not in points.
  float bead = vn(vec2(x * 42.0, ft * 26.0 + seed)) * 0.6 + vn(vec2(x * 95.0, ft * 44.0)) * 0.4;
  cov *= mix(1.0, smoothstep(0.30, 0.66, bead), 0.7 * (1.0 - smoothstep(0.2, 0.75, cov)) * smoothstep(0.25, 0.8, tau));
  // Close to, it is drops: thousands, crowded where the water is thick.
  float grain = vn(vec2(x * 66.0, ft * 25.0 + seed)) * 0.55 + vn(vec2(x * 128.0 + 3.0, ft * 49.0)) * 0.45;
  grain = mix(0.5, grain, 1.0 - smoothstep(0.006, 0.018, px));
  cov *= mix(1.0, 0.25 + 1.5 * smoothstep(0.25, 0.75, grain), 0.7 * smoothstep(0.05, 0.5, tau) * (1.0 - 0.5 * cov));
  cov = min(cov, 1.0);
  float white = smoothstep(0.42, 1.16, fine * 0.5 + hair * 0.45 + mid * 0.35 + (s - 0.5) * 0.7 + (tau - 0.55) * 0.35);
  white = max(white, foam * (0.5 + 0.7 * hair));
  cov = max(cov, foam * smoothstep(0.35, 0.8, fine * 0.6 + hair * 0.6) * (1.0 - cut));
  return vec2(cov, white);
}
// The push read smoothly between its cells, or strands bent aside show them as stairs.
vec4 simSmooth(vec2 uv) {
  vec2 R = vec2(384.0, 320.0), q = uv * R - 0.5, i = floor(q), f = q - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = 2.0 / 3.0 - f * f * (1.0 - 0.5 * f), w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, A = (i - 0.5 + w1 / a) / R, B = (i + 1.5 + w3 / b) / R;
  return (texture2D(tSim, vec2(A.x, A.y)) * a.x + texture2D(tSim, vec2(B.x, A.y)) * b.x) * a.y + (texture2D(tSim, vec2(A.x, B.y)) * a.x + texture2D(tSim, B) * b.x) * b.y;
}
void main() {
  vec3 d = normalize(vW - cameraPosition);
  vec2 P = vW.xy;
  float px = fwidth(P.x);
  float tau = tauOf(P.y);
  vec4 S = simSmooth(simUV(P));
  S.g = 0.26 * tanh(S.g / 0.26); // a strand leans aside only so far before it falls straight again
  // Water pushed aside piles up beside the opening; where it is sheared hard it goes to spray instead of bending.
  float pile = smoothstep(0.12, 0.5, abs(S.b)) * (1.0 - smoothstep(0.35, 0.7, S.r));
  vec2 dv = vec2(0.0, 0.024);
  float shear = abs(texture2D(tSim, simUV(P) + dv).g - texture2D(tSim, simUV(P) - dv).g);
  // Pulled apart sideways, a single strand would smear out into a flat patch.
  vec2 dh = vec2(0.009, 0.0);
  float pull = (texture2D(tSim, simUV(P) + dh).g - texture2D(tSim, simUV(P) - dh).g) / ${f(HALF_W * 2 * 0.018)};
  float whole = (1.0 - smoothstep(0.025, 0.12, shear)) * (1.0 - smoothstep(0.15, 0.5, pull));
  vec2 a = sheet(P.x - S.g, tau, 0.0, px, S.r, S.a, pile);
  // Where it would have to bend hard it breaks up into spray that falls straight on.
  vec2 burst = sheet(P.x, tau, 5.1, px, S.r, 0.0, 0.0) * vec2(0.8, 0.9);
  a = mix(burst, a, whole);
  // A second, thinner sheet a little farther out.
  vec2 P2 = P + d.xy * (0.55 / -d.z);
  vec4 S2 = simSmooth(simUV(P2));
  S2.g = 0.26 * tanh(S2.g / 0.26);
  vec2 b = sheet(P2.x - S2.g, tauOf(P2.y), 13.7, px, S2.r, S2.a * 0.5, 0.0);
  b.x *= 0.7 * mix(0.35, 1.0, whole);
  // Water bends the valley sideways, more where the strand is steep.
  float gt = uTime - tau;
  float g = (vn(vec2((P.x - S.g) * 13.0, gt * 4.0)) - 0.5) * 0.045 + (vn(vec2((P.x - S.g) * 37.0, gt * 8.0)) - 0.5) * 0.02;
  float g2 = (vn(vec2(P.x * 9.0, gt * 9.0)) - 0.5) * 0.03;
  vec2 buv = bgUV(d);
  // The sill the water lands on: wet stones, with the valley dropping away behind them.
  float sill = 0.05 + 0.3 * pow(vn(vec2(P2.x * 1.5 + 4.0, 2.0)), 2.0) + 0.09 * vn(vec2(P2.x * 6.0, 5.0)) + 0.02 * vn(vec2(P2.x * 21.0, 5.0));
  float rock = 1.0 - smoothstep(sill - 0.012, sill + 0.012, P.y);
  float solid = max(a.x, b.x * 0.8);
  vec3 bg = textureLod(tBg, buv + vec2(g, g2) * solid, solid * 1.6).rgb;
  vec3 wide = textureLod(tBg, buv, 6.5).rgb;
  float rt = vn(P2 * vec2(9.0, 22.0)) * 0.6 + vn(P2 * vec2(31.0, 50.0)) * 0.4;
  bg = mix(bg, mix(vec3(0.035, 0.045, 0.03), vec3(0.16, 0.2, 0.07), rt * smoothstep(-0.12, 0.0, P.y - sill)) + wide * 0.35 * smoothstep(0.62, 0.8, rt), rock);
  // Sun low behind the water: strands glow, most toward the sun.
  vec3 toSun = normalize(vec3(uSun.x, uSun.y * 0.6, uSun.z));
  float fwd = pow(max(dot(d, toSun), 0.0), 3.0);
  // Air whipped into the strands breaks them up along their length.
  float ax = P.x - S.g;
  float air = vn(vec2(ax * 26.0, gt * 5.0)) * 0.5 + vn(vec2(ax * 60.0, gt * 11.0)) * 0.5;
  air = mix(0.5, air, 1.0 - smoothstep(0.006, 0.02, px));
  float tone = (0.5 + 0.72 * air) * (0.62 + 0.62 * vn(vec2(P.x * 1.9 - S.g, (uTime - tau) * 1.4 + 60.0)));
  vec3 lit = (WLIGHT * (0.26 + 0.6 * fwd) + wide * 0.2) * tone;
  // Each strand is a bundle of threads, clear between them.
  float thread = vn(vec2(ax * 48.0 + 3.0, gt * 3.0)) * 0.55 + vn(vec2(ax * 115.0, gt * 5.0)) * 0.45;
  thread = mix(0.5, smoothstep(0.28, 0.68, thread), 1.0 - smoothstep(0.006, 0.02, px));
  vec3 body = mix(wide, vec3(0.27, 0.40, 0.47), 0.75) * (0.55 + 0.4 * fwd);
  vec3 c = bg;
  c = mix(c, mix(body, lit * 0.8, b.y * b.y), b.x * (0.14 + 0.4 * b.y));
  c = mix(c, body, a.x * 0.34);
  c = mix(c, lit * (0.55 + 0.9 * a.y * a.y), a.x * smoothstep(0.15, 1.0, a.y) * (0.26 + 0.66 * thread) * (0.72 + 0.4 * vn(vec2(ax * 2.7 + 9.0, gt * 1.8))));
  // Beads that catch the sun.
  float glint = vn(vec2(ax * 70.0, gt * 34.0)) * vn(vec2(ax * 31.0 + 7.0, gt * 15.0));
  c += vec3(1.5, 1.35, 1.05) * smoothstep(0.46, 0.68, glint) * a.x * (0.25 + 0.75 * fwd) * (1.0 + 1.5 * pile);
  // Bright rims on the strands, where they act as lenses for the sun.
  c += vec3(1.3, 1.15, 0.9) * smoothstep(0.05, 0.5, a.x) * (1.0 - smoothstep(0.5, 0.95, a.x)) * (0.06 + 0.3 * fwd) * (1.0 - smoothstep(0.02, 0.25, S.r));
  // Loose drops, streaked by their speed.
  float ft = uTime - tau;
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 dq = vec2((P.x + fi * 0.37) * (24.0 + 17.0 * fi), ft * (7.0 + 4.0 * fi));
    vec2 cell = floor(dq); float hs = h21(cell + fi * 9.0);
    vec2 o = fract(dq) - vec2(0.25 + 0.5 * h21(cell + 3.0), 0.5);
    float dr = (1.0 - smoothstep(0.05, 0.13, abs(o.x))) * (1.0 - smoothstep(0.1, 0.38, abs(o.y)));
    dr *= step(0.87, hs) * smoothstep(0.35, 1.0, tau) * (1.0 - 0.9 * S.r);
    c = mix(c, lit * 1.5, dr * 0.5);
  }
  // Spray hanging where the fall lands.
  float opened = sprayOpen(P.x);
  float mist = exp(-max(P.y - 0.02, 0.0) / (0.34 + 0.85 * supply(P.x, uTime * 0.7))) * (0.5 + 0.75 * vn(vec2(P.x * 1.7 + uTime * 0.35, P.y * 2.2 - uTime * 0.9)));
  c = mix(c, lit * 0.85, clamp(mist * opened, 0.0, 0.7));
  float sh = sprayH(P.x);
  float bank = exp(-max(P.y, 0.0) / (0.12 + 0.42 * sh)) * (0.75 + 0.5 * vn(vec2(P.x * 1.9 - uTime * 0.2, P.y * 2.4 - uTime * 0.8)));
  bank *= 0.6 + 0.4 * exp(-P.y * 5.0);
  c = mix(c, sprayCol(0.62 + 0.3 * fwd), clamp(bank * 1.05 * opened, 0.0, 0.97));
  gl_FragColor = vec4(pack(c), 1.0);
}
`

export const POOL_FRAG = /* glsl */ `
varying vec3 vW;
${NOISE_GLSL}
${MOUTH_GLSL}
uniform sampler2D tFloor;
float floorAt(vec2 p) { return texture2D(tFloor, vec2(p.x / 15.0 + 0.5, (p.y + 0.5) / 11.0)).r; }
float wave(vec2 p) {
  // Rings running in from where the fall lands, crossed by small chop.
  float w = length(vec2(p.x * 0.35, p.y)) + (vn(p * 0.9) - 0.5) * 1.6;
  float near = exp(-p.y * 0.28);
  float h = sin(w * 7.0 - uTime * 5.0) * 0.011 * near;
  h += (vn(p * vec2(2.2, 3.4) + vec2(0.0, -uTime * 1.1)) - 0.5) * 0.06 * (0.25 + near);
  p = mat2(0.80, 0.60, -0.60, 0.80) * p; // each finer chop turned, so no grid shows
  h += (vn(p * vec2(6.0, 8.0) + vec2(uTime * 0.7, -uTime * 1.9)) - 0.5) * 0.02 * (0.15 + near);
  h += (vn(mat2(0.28, 0.96, -0.96, 0.28) * p * vec2(13.0, 17.0) + vec2(-uTime * 0.9, -uTime * 2.6)) - 0.5) * 0.007 * (0.3 + near);
  p = mat2(0.80, -0.60, 0.60, 0.80) * p;
  // A drip from the roof now and then.
  for (int i = 0; i < 3; i++) {
    float fi = float(i); float T = uTime * 0.31 + fi * 0.37; float n = floor(T); float a = fract(T) * 3.2;
    vec2 o = vec2(h21(vec2(n, fi)) * 7.0 - 3.5, 2.5 + 5.5 * h21(vec2(n, fi + 5.0)));
    float r = length(p - o);
    h += sin((r - a * 0.9) * 24.0) * 0.007 * exp(-abs(r - a * 0.9) * 5.0) * exp(-a * 1.3);
  }
  // Lapping rings round the stones.
  float dep = -floorAt(p);
  h += sin(dep * 42.0 - uTime * 3.0) * 0.0028 * smoothstep(0.32, 0.03, dep);
  return h;
}
void main() {
  vec3 d = normalize(vW - cameraPosition);
  vec2 p = vW.xz;
  float dep = max(-floorAt(p), 0.0);
  float e = 0.02;
  float h0 = wave(p);
  vec2 g = vec2(wave(p + vec2(e, 0.0)) - h0, wave(p + vec2(0.0, e)) - h0) / e;
  g *= 1.0 - smoothstep(0.03, 0.16, fwidth(vW.z));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  // Ripples that would mirror what is under the water mirror the far bank instead, with no crease between.
  vec3 r = reflect(d, n); r.y = sqrt(r.y * r.y + 0.010); r = normalize(r);
  float F = 0.03 + 0.97 * pow(1.0 - max(dot(-d, n), 0.0), 5.0);
  vec3 c = vec3(0.004, 0.009, 0.008);
  vec3 roof = vec3(0.13, 0.17, 0.12);
  c += roof * F * smoothstep(-0.30, -0.10, r.z);
  if (r.z < -0.10) {
    vec2 P = vW.xy - r.xy * (vW.z / r.z);
    // Rough water sees a wide patch of the mouth at once, so its edge is soft down here.
    float me = pow(abs(P.x) / 6.0, 2.2) + pow(max(P.y + 0.3, 0.0) / 5.7, 2.2);
    float seen = 1.0 - smoothstep(0.35, 1.45, me);
    float mft = uTime - tauOf(P.y), mw = smoothstep(0.15, 0.8, vn(vec2(P.x * 0.55 + 3.0, mft * 0.5))) * 0.8; // broad only: finer strands fold into contour lines here
    vec3 m = textureLod(tBg, clamp(bgUV(r), 0.02, 0.98), 4.4 + vW.z * 0.2).rgb;
    m = mix(m, WLIGHT * (0.62 + 0.4 * smoothstep(4.0, -4.0, P.x)), mw * (1.0 - texture2D(tSim, simUV(P)).r) * 0.75) * seen;
    // Stones standing in the way are mirrored too.
    float block = 0.0;
    for (int i = 1; i <= 12; i++) {
      vec3 q = vW + r * (float(i) * 0.11 + float(i * i) * 0.012);
      block = max(block, smoothstep(-0.18, 0.42 + 0.08 * float(i), floorAt(q.xz) - q.y));
    }
    m = mix(m, vec3(0.075, 0.095, 0.035) * (0.4 + 2.0 * vn(p * vec2(5.0, 1.6) + g * 3.0)) * (0.7 + 2.2 * sunSoft(vW + vec3(0.0, 0.5, -0.4))), block * 0.9);
    c += (m + roof * (1.0 - seen)) * F * 1.15 * smoothstep(-0.10, -0.30, r.z);
  }
  // Sun patches: a glow in the clear green water and a hard glint on top.
  float s = sunSoft(vW + vec3(g.x, 0.0, g.y) * 0.5);
  float caus = pow(1.0 - abs(vn(p * 3.2 + g * 2.0 + uTime * 0.25) * 2.0 - 1.0), 3.0) + 0.6 * pow(1.0 - abs(vn(p * 6.1 - uTime * 0.3) * 2.0 - 1.0), 3.0);
  c += vec3(0.075, 0.16, 0.12) * s * (0.25 + 0.9 * caus);
  // The bottom shows through where it is shallow, darkest right under a stone.
  float shallow = exp(-dep * 5.0);
  c += vec3(0.05, 0.05, 0.028) * shallow * (0.25 + s);
  c *= mix(0.35, 1.0, smoothstep(0.0, 0.16, dep));
  c += vec3(4.4, 3.8, 2.8) * s * pow(max(dot(r, uSun), 0.0), 130.0) * smoothstep(0.35, 0.8, vn(p * vec2(26.0, 38.0) + g * 5.0));
  float fn = vn(p * vec2(2.4, 4.0) + vec2(0.0, -uTime * 1.3)) * 0.6 + vn(p * 9.0 + vec2(uTime * 0.6, -uTime * 1.6)) * 0.3 + vn(p * 27.0 - uTime * 1.5) * 0.2;
  float reachF = 0.5 + 1.9 * vn(vec2(p.x * 0.9, uTime * 0.25));
  float foam = smoothstep(0.0, 0.42, fn - 0.20 - 0.42 * p.y / reachF) + 0.8 * exp(-p.y * 2.2) * (0.5 + fn);
  float landed = 1.0 - 0.75 * texture2D(tSim, simUV(vec2(p.x, 0.02))).r;
  c = mix(c, WLIGHT * 0.62, clamp(foam, 0.0, 1.0) * 0.85 * landed * landed * smoothstep(5.0, 1.0, p.y));
  // Foam torn loose drifts in on the ripples, thinning to lace.
  vec2 fq = p * vec2(1.0, 1.35) + g * 0.5 + vec2(0.0, -uTime * 0.32);
  fq += (vec2(vn(p * 1.3 + uTime * 0.1), vn(p * 1.3 + 9.0 - uTime * 0.1)) - 0.5) * 0.9;
  float cellA = abs(vn(fq * 2.6) * 2.0 - 1.0), cellB = abs(vn(fq * 5.7 + 4.0) * 2.0 - 1.0);
  float lace = (1.0 - smoothstep(0.0, 0.34, cellA)) * 0.7 + (1.0 - smoothstep(0.0, 0.4, cellB)) * 0.5;
  float raft = smoothstep(0.30, 0.8, vn(fq * 0.55 + 3.0) + 0.75 * exp(-p.y * 0.42) - 0.28);
  float laceK = clamp(lace * raft, 0.0, 1.0) * exp(-p.y * 0.16) * (1.0 - smoothstep(0.02, 0.09, fwidth(p.y)) * 0.6);
  c = mix(c, WLIGHT * (0.34 + 0.4 * s), laceK * 0.55);
  // And the spray bank rolls out over it.
  float vh = sprayH(p.x);
  float veil = exp(-p.y / (0.22 + 0.95 * vh)) * (0.75 + 0.5 * vn(vec2(p.x * 1.9 - uTime * 0.2, p.y * 1.3 - uTime * 0.8)));
  float fwdP = pow(max(dot(d, normalize(vec3(uSun.x, uSun.y * 0.6, uSun.z))), 0.0), 3.0);
  c = mix(c, sprayCol(0.62 + 0.3 * fwdP), clamp(veil * 1.15 * sprayOpen(p.x), 0.0, 0.97));
  // A broken bright line where the water laps the stone.
  float lap = 0.045 + 0.03 * sin(uTime * 1.6 + p.x * 3.0 + p.y * 2.0);
  float line = smoothstep(0.035, 0.0, abs(dep - lap)) * smoothstep(0.48, 0.72, vn(p * 7.0 + uTime * 0.3) * 0.7 + vn(p * 23.0 - uTime * 0.4) * 0.3);
  c = mix(c, WLIGHT * (0.16 + 0.45 * s), line * 0.45);
  gl_FragColor = vec4(pack(c), 1.0);
}
`

// Water thrown up where the fall lands: clouds of it, one behind another, that boil up, lean out and thin away.
export const SPLASH_FRAG = /* glsl */ `
varying vec3 vW;
${NOISE_GLSL}
${MOUTH_GLSL}
void main() {
  float z = vW.z;
  vec2 p = vec2(vW.x * 0.95 + z * 7.0, vW.y * 1.25 - uTime * (0.5 - 0.12 * z));
  float a = 0.5, f = 0.0, k = 1.0;
  for (int i = 0; i < 4; i++) {
    f += a * vn3(vec3(p, uTime * 0.35 * k + z * 9.0));
    p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(3.1, -uTime * 0.25); a *= 0.5; k *= 1.5;
  }
  f /= 0.94;
  float top = (0.35 + 1.5 * sprayH(vW.x + z * 1.7)) * (1.15 - 0.36 * z);
  float y = vW.y / top;
  float dens = max(f - 0.30 - 0.50 * y, 0.0) * exp(-y * 0.9);
  float al = 1.0 - exp(-dens * 5.0);
  // The foot melts into the bank on the water, so no plane shows its edge; so do the sides.
  al *= smoothstep(0.0, 0.10 + 0.14 * z, vW.y) * (1.0 - smoothstep(3.5 - 0.7 * z, 5.0 - 0.7 * z, abs(vW.x))) * sprayOpen(vW.x);
  float mu = max(dot(normalize(vW - cameraPosition), normalize(vec3(uSun.x, uSun.y * 0.6, uSun.z))), 0.0);
  vec3 c = sprayCol(clamp(0.15 + 0.95 * f + 0.35 * mu * mu * mu, 0.0, 1.2));
  gl_FragColor = vec4(pack(c), al * (0.80 - 0.18 * z));
}
`

// Sunlight standing in the spray: a short march through the cave, at quarter size.
export const SHAFT_FRAG = /* glsl */ `
varying vec2 vUv;
uniform mat4 uInvPV; uniform vec3 uCam;
${NOISE_GLSL}
${MOUTH_GLSL}
void main() {
  vec4 q = uInvPV * vec4(vUv * 2.0 - 1.0, 0.5, 1.0);
  vec3 d = normalize(q.xyz / q.w - uCam);
  float dz = max(-d.z, 0.2);
  float t0 = (uCam.z - 6.2) / dz, t1 = (uCam.z - 0.05) / dz;
  if (d.y < -0.001) t1 = min(t1, uCam.y / -d.y);
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float sum = 0.0;
  float st = max(t1 - t0, 0.0) / 14.0;
  for (int i = 0; i < 14; i++) {
    vec3 p = uCam + d * (t0 + (float(i) + j) * st);
    float dens = exp(-max(p.y, 0.0) * 0.32) * exp(-p.z * 0.24) * (0.5 + vn(p.xy * 0.9 + vec2(uTime * 0.12 + p.z, -uTime * 0.2)));
    sum += sunThrough(p) * dens * st;
  }
  float mu = max(dot(d, uSun), 0.0);
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.74) * sum * (0.013 + 0.075 * pow(mu, 3.0)), 1.0);
}
`

export const DROP_VERT = /* glsl */ `
attribute vec3 aPos; attribute vec4 aVel; // w: size, 0 when idle
varying vec2 vQ; varying float vB;
void main() {
  vec4 a = viewMatrix * vec4(aPos, 1.0);
  vec4 b = viewMatrix * vec4(aPos + aVel.xyz * 0.016, 1.0);
  vec2 dir = b.xy - a.xy;
  float l = length(dir);
  vec2 u = l > 1e-4 ? dir / l : vec2(0.0, 1.0);
  vec2 v = vec2(-u.y, u.x);
  float s = aVel.w;
  vec4 c = a;
  c.xy += u * position.y * (s + l * 0.5) + v * position.x * s;
  vQ = position.xy; vB = clamp(s * 60.0, 0.0, 1.0);
  gl_Position = s > 0.0 ? projectionMatrix * c : vec4(2.0, 2.0, 2.0, 1.0);
}
`
export const DROP_FRAG = /* glsl */ `
varying vec2 vQ; varying float vB;
void main() {
  float r = dot(vQ, vQ);
  if (r > 1.0) discard;
  // A drop is a small lens: bright at its lower edge, clear in the middle.
  float a = smoothstep(1.0, 0.7, r) * (0.35 + 0.65 * smoothstep(0.1, 0.8, r + vQ.y * -0.4));
  gl_FragColor = vec4(vec3(1.35, 1.28, 1.12) / 2.35, a * 0.8 * vB);
}
`

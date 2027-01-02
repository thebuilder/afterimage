import * as THREE from "three"
import { BIRDS, MOVES, PEOPLE, type Crowd } from "./crowd"
import { AIR, LIGHT, SHADE } from "./square"

/** How a body stands: every joint worked out from the step it is in. */
const POSE = /* glsl */ `in vec4 m0; in vec4 m1; in vec4 c0;
uniform mat4 uVP;
struct Body { vec3 hipL, kneeL, footL, hipR, kneeR, footR, shoL, elbL, hanL, shoR, elbR, hanR; float bob, lean; };
vec3 leg(float a) { return vec3(0.0, -cos(a), sin(a)); }
Body pose() {
  Body b; float s = m0.w, k = m1.x, run = max(0.0, k - 1.0), A = (0.31 + 0.13 * fract(c0.w * 713.0) + 0.25 * run) * min(k, 1.2); b.bob = 0.022 * k * cos(2.0 * s) - 0.01; b.lean = 0.05 * k + 0.16 * run;
  float tl = A * sin(s), tr = -tl, kl = 0.10 * k + A * 1.0 * max(0.0, sin(s + 1.9)), kr = 0.10 * k + A * 1.0 * max(0.0, sin(s + 1.9 + 3.1416));
  b.hipL = vec3(-0.085, 0.90 + b.bob, 0.0); b.hipR = vec3(0.085, 0.90 + b.bob, 0.0); b.kneeL = b.hipL + 0.43 * leg(tl); b.kneeR = b.hipR + 0.43 * leg(tr); b.footL = b.kneeL + 0.43 * leg(tl - kl); b.footR = b.kneeR + 0.43 * leg(tr - kr);
  float z = 0.5 * b.lean, hang = 0.10 + 0.30 * k; b.shoL = vec3(-0.185, 1.40 + b.bob, z); b.shoR = vec3(0.185, 1.40 + b.bob, z);
  b.elbL = b.shoL + 0.29 * normalize(leg(tr * 0.9 - 0.05) + vec3(-0.16, 0.0, 0.0)); b.elbR = b.shoR + 0.29 * normalize(leg(tl * 0.9 - 0.05) + vec3(0.16, 0.0, 0.0)); b.hanL = b.elbL + 0.26 * leg(tr * 0.9 + hang); b.hanR = b.elbR + 0.26 * leg(tl * 0.5 + hang);
  // The hand that holds the umbrella, and both of them when it is a bag over the head.
  float up = smoothstep(0.0, 1.0, m1.y), cov = m1.w; b.elbR = mix(b.elbR, b.shoR + vec3(0.07, -0.25, 0.10), up); b.hanR = mix(b.hanR, b.shoR + vec3(-0.06, -0.10, 0.29), up);
  b.elbL = mix(b.elbL, b.shoL + vec3(-0.12, 0.16, 0.16), cov); b.elbR = mix(b.elbR, b.shoR + vec3(0.12, 0.16, 0.16), cov); b.hanL = mix(b.hanL, vec3(-0.13, 1.80, 0.10 + z), cov); b.hanR = mix(b.hanR, vec3(0.13, 1.80, 0.10 + z), cov);
  // Somebody always has a phone to look at.
  float ph = step(0.55, fract(c0.w * 533.0)) * (1.0 - smoothstep(0.05, 0.3, k)) * (1.0 - cov); b.elbL = mix(b.elbL, b.shoL + vec3(-0.05, -0.27, 0.05), ph); b.hanL = mix(b.hanL, b.shoL + vec3(0.13, -0.17, 0.26), ph);
  return b;
}
vec3 world(vec3 p) { float c = cos(m0.z), s = sin(m0.z); p.xz *= 0.88 + 0.30 * fract(c0.w * 377.0); return vec3(m0.x + (p.x * c + p.z * s) * c0.w, p.y * c0.w, m0.y + (p.z * c - p.x * s) * c0.w); }
vec3 aim(vec3 n) { float c = cos(m0.z), s = sin(m0.z); return vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s); }
`
const SKINLIGHT = /* glsl */ `
vec3 cloth_(vec3 p, vec3 n, vec3 v, vec3 c, vec3 through, float gloss) {
  float ndl = dot(n, SUN), g = air(p.xz).a, s = (1.0 - 0.78 * g) * lit(p + n * 0.03 + SUN * 0.02);
  vec3 sky = mix(vec3(0.60, 0.48, 0.35) * 0.8, vec3(0.62, 0.74, 0.94) * 1.15, 0.5 + 0.5 * n.y) * (1.0 - 0.25 * g); sky *= 0.55 + 0.45 * smoothstep(0.0, 1.2, p.y);
  vec3 h = normalize(SUN + v); float f = 0.04 + 0.5 * pow(clamp(1.0 - dot(n, v), 0.0, 1.0), 5.0);
  return c * (SUNLIT * max(ndl, 0.0) * s + sky) + through * (SUNLIT * max(-ndl, 0.0) * s + 0.3 * sky) + gloss * (f * heaven(reflect(-v, n)) * 0.6 + SUNLIT * s * max(ndl, 0.0) * pow(max(dot(n, h), 0.0), 40.0) * 0.7);
}`
const BODY_VERT = /* glsl */ `${POSE} in float aPart; in vec3 aN; in vec4 c1; in vec4 c2; out vec3 vP; out vec3 vN; out vec3 vC; out float vG; out vec4 vL; flat out vec2 vK;
void main() {
  vL = vec4(position, aPart); vK = vec2(c2.y, c1.w); Body b = pose(); vec3 p = position, n = aN, c = c0.rgb; int k = int(aPart + 0.5); float long_ = c2.x, hair = c1.w; vG = 0.05;
  vec3 skin = mix(mix(vec3(0.58, 0.36, 0.26), vec3(0.42, 0.24, 0.155), c2.w), vec3(0.14, 0.072, 0.045), smoothstep(0.6, 1.0, c2.w));
  vec3 mane = hair < 0.44 ? vec3(0.020, 0.014, 0.012) : hair < 0.70 ? vec3(0.085, 0.042, 0.020) : hair < 0.82 ? vec3(0.36, 0.22, 0.095) : hair < 0.95 ? vec3(0.34, 0.33, 0.32) : vec3(0.20, 0.062, 0.022);
  if (k == 0) { p.z += (p.y - 0.9) * b.lean; p.y += b.bob; float twist = 0.10 * m1.x * sin(m0.w); p.x += p.z * twist * (p.y - 0.9); }
  else if (k == 1 || k == 2) { p.y += b.bob; p.z += 0.60 * b.lean; if (k == 1) c = skin; else { c = mane; if (c2.z > 0.5) { c = mix(c1.rgb, c0.rgb, 0.5) * 0.9; p.y += 0.012; } else p = vec3(p.x, p.y - 0.10 * step(0.5, fract(hair * 7.0)) * smoothstep(1.64, 1.56, p.y), p.z); vG = 0.12; } }
  else if (k <= 6) {
    vec3 a, e, h; float r0, r1, r2; if (k == 3) { a = b.hipL; e = b.kneeL; h = b.footL; } else if (k == 4) { a = b.hipR; e = b.kneeR; h = b.footR; } else if (k == 5) { a = b.shoL; e = b.elbL; h = b.hanL; } else { a = b.shoR; e = b.elbR; h = b.hanR; }
    bool isLeg = k < 5; if (isLeg) { r0 = 0.092; r1 = 0.062; r2 = 0.052; c = c1.rgb; if (long_ > 0.5 && c2.y > 0.5) { c *= 0.6; r1 *= 0.9; r2 *= 0.85; } } else { r0 = 0.062; r1 = 0.050; r2 = 0.040; }
    float t = p.y; vec3 q = t < 0.5 ? mix(a, e, t * 2.0) : mix(e, h, t * 2.0 - 1.0), d = normalize(t < 0.45 ? e - a : t > 0.55 ? h - e : h - a), u = normalize(cross(d, vec3(0.02, 0.05, 1.0))), w = cross(u, d); n = u * p.x + w * p.z; float r = t < 0.5 ? mix(r0, r1, t * 2.0) : mix(r1, r2, t * 2.0 - 1.0); p = q + n * r;
  }
  else if (k == 7) { p = (k == 7 ? b.footL : b.footR) + p; c = vec3(0.035, 0.025, 0.02); vG = 0.25; }
  else if (k == 8) { p = b.footR + p; c = vec3(0.035, 0.025, 0.02); vG = 0.25; }
  else if (k == 9) { p = b.hanL + p; c = skin; }
  else if (k == 10) { p = b.hanR + p; c = skin; }
  else if (k == 13) { if (c2.z + fract(hair * 29.0) < 0.62) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } p.y += b.bob; p.z += 0.5 * b.lean; float q = fract(hair * 53.0); c = q < 0.25 ? vec3(0.34, 0.055, 0.045) : q < 0.45 ? vec3(0.46, 0.40, 0.31) : q < 0.6 ? vec3(0.05, 0.09, 0.19) : q < 0.75 ? vec3(0.36, 0.22, 0.05) : q < 0.9 ? vec3(0.13, 0.15, 0.14) : vec3(0.10, 0.20, 0.17); }
  else if (k == 11) { // The skirt of a long coat, swinging with the knees.
    if (long_ < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } float t = (0.95 - p.y) / 0.5; p.z += t * 0.10 * m1.x * sin(m0.w * 2.0) * 0.4; p.xz *= 1.0 + 0.10 * t * m1.x; p.y += b.bob; }
  else { // A bag: on the back, or held overhead.
    if (c2.y < 0.5 && m1.w < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } vec3 over = vec3(p.x * 1.45, 1.87 + (p.z + 0.2) * 0.75 - 0.9 * p.x * p.x, 0.10 + (p.y - 1.17) * 1.25); p = mix(p + vec3(0.0, b.bob, (p.y - 0.9) * b.lean), over, m1.w); float q = fract(hair * 13.0); c = q < 0.3 ? vec3(0.060, 0.066, 0.085) : q < 0.5 ? vec3(0.19, 0.085, 0.035) : q < 0.68 ? vec3(0.14, 0.15, 0.09) : q < 0.84 ? vec3(0.23, 0.045, 0.04) : vec3(0.30, 0.22, 0.13); vG = 0.15; }
  vP = world(p); vN = aim(n); vC = c; gl_Position = uVP * vec4(vP, 1.0);
}`
const BODY_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in vec3 vC; in float vG; in vec4 vL; flat in vec2 vK; out vec4 o; uniform vec3 uEye; uniform sampler2D tGrain; uniform float uFlip; ${LIGHT} ${SHADE} ${AIR} ${SKINLIGHT}
void main() { vec3 n = normalize(vN + vec3(0.0, 1e-5, 0.0)); if (vP.y < -0.02) discard; vec3 c = vC; float k = vL.w, a = atan(vL.x, vL.z), girth = fract(dot(vC, vec3(37.0, 91.0, 53.0)));
  // Cloth hangs in folds and is never one even colour; hair lies in strands.
  bool hair = k > 1.5 && k < 2.5, wool = k < 0.5 || (k > 2.5 && k < 6.5) || (k > 10.5 && k < 11.5) || k > 12.5;
  if (wool && uFlip < 0.5) {
    vec2 q = k > 2.5 && k < 6.5 ? vec2(a * 0.10 + k, vL.y * 0.9) : vec2(a * 0.16, vL.y * 0.55); vec2 e = vec2(0.02, 0.0); q += girth * 7.0; float h0 = textureLod(tGrain, q, 1.5).x, hx = textureLod(tGrain, q + e.xy, 1.5).x - h0, hy = textureLod(tGrain, q + e.yx, 1.5).x - h0;
    float deep = k > 10.5 && k < 11.5 ? 1.5 : 1.0; vec3 along = normalize(vec3(n.z, 0.001, -n.x)); n = normalize(n - along * hx * 6.0 * deep - vec3(0.0, 1.0, 0.0) * hy * 2.6); c *= 0.50 + 0.94 * h0; c *= 1.0 - 0.35 * min(air(vP.xz).b, 1.0);
    if (k > 10.5 && k < 11.5) c *= 1.0 - 0.45 * pow(0.5 + 0.5 * cos(a * 7.0 + girth * 6.0), 6.0) * (1.0 - smoothstep(0.5, 0.95, vL.y));
    if (k > 2.5 && k < 6.5) c *= 1.0 - 0.35 * smoothstep(0.93, 0.95, vL.y) * step(4.5, k);
  }
  if (hair) { float s = textureLod(tGrain, vec2(a * 0.9 + girth, vL.y * 0.7), 0.0).y; c *= 0.45 + 1.15 * s; n = normalize(n + vec3(n.z, 0.0, -n.x) * (s - 0.5) * 0.9); }
  if (k < 0.5 && vK.x > 0.5 && vL.y > 1.08) c = mix(c, vec3(0.03), 1.0 - smoothstep(0.012, 0.018, abs(abs(vL.x) - 0.095)));
  if (k > 0.5 && k < 1.5 && vL.z > 0.05) { vec2 e = vec2((abs(vL.x) - 0.031) / 0.014, (vL.y - 1.668) / 0.009), m = vec2(vL.x / 0.022, (vL.y - 1.598) / 0.006); c *= 1.0 - 0.75 * exp(-dot(e, e)) - 0.4 * exp(-dot(m, m)); c *= 1.0 - 0.25 * smoothstep(0.012, 0.03, abs(vL.x)) * (1.0 - smoothstep(0.02, 0.05, abs(vL.y - 1.67))); }
  if (k > 11.5 && k < 12.5) { float flap = 1.0 - smoothstep(0.004, 0.010, abs(vL.y - 1.24 + 0.25 * vL.x * vL.x)), pocket = 1.0 - smoothstep(0.004, 0.009, abs(max(abs(vL.x) - 0.085, abs(vL.y - 1.09) - 0.06))); c *= 1.0 - 0.6 * max(flap, vL.z < -0.22 ? pocket : 0.0); c = mix(c, vec3(0.35, 0.27, 0.15), step(abs(vL.x), 0.012) * step(abs(vL.y - 1.225), 0.016) * step(vL.z, -0.2)); c *= 0.75 + 0.5 * texture(tGrain, vL.xy * 2.5).x; }
  // A front that buttons, a belt, a hem.
  if (vL.w < 0.5 || (vL.w > 10.5 && vL.w < 11.5)) { c *= 1.0 - 0.55 * step(abs(vL.x), 0.008) * step(0.0, vL.z); c *= 1.0 - 0.4 * (1.0 - smoothstep(0.012, 0.018, abs(vL.y - 1.03))) * step(vL.w, 0.5); if (vL.w < 0.5 && vL.y > 1.22 && vL.z > 0.0 && abs(vL.x) < (vL.y - 1.22) * 0.28) c = mix(c, vec3(0.50, 0.48, 0.44), 0.75); }
  o = vec4(cloth_(vP, n, normalize(uEye - vP), c, vec3(0.0), vG), 1.0); }`

const BROLLY_VERT = /* glsl */ `${POSE} in float aPart; in vec4 u0; in vec4 u1; out vec3 vP; out vec3 vN; out vec2 vU; out vec4 vA; out vec4 vB; out float vK;
void main() {
  Body b = pose(); vU = position.xy; vK = aPart; vA = u0; vB = u1; vP = vN = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if (u0.w < 0.0) return;
  float up = smoothstep(0.0, 1.0, m1.y), open = clamp(m1.z, 0.0, 1.35), a = mix(-1.42, 1.571, up) - 0.10 * m1.x * up, side = 0.05 * sin(m0.w) * m1.x;
  // Its stick swings from hanging by the leg to upright, past the front.
  vec3 ax = normalize(vec3(-0.04 * up + side, sin(a), cos(a))), ux = normalize(cross(ax, vec3(0.0, 0.3, -1.0) + 0.0001)), uz = cross(ux, ax); float R = 0.60 * u1.w, stick = mix(0.60, 0.72 + 0.24 * fract(c0.w * 911.0), up); vec3 apex = b.hanR + ax * stick;
  if (aPart > 0.5) { float t = position.y; vec3 n = ux * cos(position.x) + uz * sin(position.x); vP = mix(b.hanR - ax * 0.10, apex + ax * 0.07, t) + n * (t < 0.12 ? 0.020 : 0.0125); vN = n; }
  else {
    float s = position.y, th = position.x, gore = cos(th * 8.0) * 0.5 + 0.5, bow = mix(1.0, 0.955 + 0.045 * gore, s), A = mix(0.05, 1.47, min(open, 1.0)) + 0.35 * max(0.0, open - 1.0), B = mix(0.002, 0.72, min(open, 1.0)), f = A - B * s;
    float r = R * bow * (cos(f) - cos(A)) / B, y = -R * (sin(A) - sin(f)) / B; if (open < 0.05) y = -R * s; r += mix(0.022 * (0.5 + 0.5 * s) * (0.7 + 0.5 * gore), 0.0, min(open * 2.0, 1.0)); y += 0.020 * (1.0 - gore) * s * open;
    vec3 rad = ux * cos(th) + uz * sin(th), tan_ = uz * cos(th) - ux * sin(th); vP = apex + rad * r + ax * y; vN = normalize(rad * cos(f) + ax * sin(f) + tan_ * sin(th * 8.0) * 0.30 * s * open);
  }
  vP = world(vP); vN = aim(vN); gl_Position = uVP * vec4(vP, 1.0);
}`
const BROLLY_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in vec2 vU; in vec4 vA; in vec4 vB; in float vK; out vec4 o; uniform vec3 uEye; ${LIGHT} ${SHADE} ${AIR} ${SKINLIGHT}
void main() {
  if (vP.y < -0.02) discard; vec3 v = normalize(uEye - vP), n = normalize(vN + vec3(0.0, 1e-5, 0.0)); if (vK > 0.5) { o = vec4(cloth_(vP, n, v, vU.y < 0.12 ? vec3(0.10, 0.045, 0.02) : vec3(0.085, 0.08, 0.075), vec3(0.0), 0.6), 1.0); return; }
  if (dot(n, v) < 0.0) n = -n; float a = vU.x * 1.27324, s = vU.y, gore = floor(a), e = abs(fract(a) - 0.5), w = min(0.4, fwidth(a) + 0.001), ws = fwidth(s) + 0.001; int kind = int(vA.w + 0.5); vec3 c = vA.rgb;
  float other = kind == 1 ? mod(gore, 2.0) : kind == 2 ? smoothstep(0.79 - ws, 0.79 + ws, s) : kind == 3 ? smoothstep(-ws, ws, (0.25 - abs(fract(s * 3.0) - 0.75)) / 3.0) : 0.0; c = mix(c, vB.rgb, other);
  if (kind == 4) { float h = gore / 8.0; c = clamp(abs(fract(h + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); c = mix(vec3(0.03), c, 0.72) * vec3(0.72, 0.62, 0.70); }
  // Seams over the ribs, and the hem.
  c *= 1.0 - 0.30 * smoothstep(0.5 - 0.035 - w, 0.5, e); c *= 1.0 - 0.15 * smoothstep(0.95, 0.99, s); c *= 0.94 + 0.06 * cos(e * 6.28);
  float g = air(vP.xz).b; o = vec4(cloth_(vP, n, v, c * 0.86, c * 0.42, 0.22 + 0.5 * min(g, 1.0)), 1.0);
}`

const BIRD_VERT = /* glsl */ `in vec4 m0; in vec4 m1; in float aPart; in vec3 aN; uniform mat4 uVP; out vec3 vP; out vec3 vN; out vec3 vC;
void main() {
  vec3 p = position, n = aN; float fly = m1.y, k = m1.w; vec3 grey = mix(vec3(0.125, 0.137, 0.165), vec3(0.42, 0.41, 0.40), step(0.8, fract(k * 37.0))); vC = grey;
  if (aPart > 0.5 && aPart < 2.5) { float s = aPart < 1.5 ? -1.0 : 1.0, t = p.x, f = sin(m1.x) * 0.72 + 0.14, g = f * (1.0 + 0.45 * t); float lead = 0.055 + 0.075 * smoothstep(0.0, 0.42, t) - 0.22 * pow(max(t - 0.38, 0.0) / 0.62, 1.3), fan = mix(lead - mix(0.17, 0.012, pow(t, 1.9)), lead, step(0.0, p.z)); vec3 open = vec3(s * (0.035 + cos(g) * t * 0.33), 0.03 + sin(g) * t * 0.33, fan), shut = vec3(s * (0.05 + 0.012 * t), 0.045 - 0.03 * t, p.z * 0.5 - 0.04 - 0.10 * t); p = mix(shut, open, fly); n = mix(vec3(s * 0.6, 0.8, 0.0), vec3(-s * sin(g), cos(g), 0.0), fly); vC = mix(grey * 1.25, vec3(0.04), max(smoothstep(0.72, 1.0, t), 0.75 * step(position.z, 0.0) * step(0.1, t))); }
  else if (aPart > 2.5) { float peck = m1.z * (1.0 - fly); p = vec3(p.x, p.y - peck * 0.11, p.z + peck * 0.05); vC = mix(vec3(0.03, 0.115, 0.085), vec3(0.075, 0.08, 0.105), step(0.085, position.y)); }
  p *= 0.84; p.y += 0.085; float c = cos(m0.w), s = sin(m0.w); vP = m0.xyz + vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); vN = vec3(n.x * c + n.z * s, n.y, n.z * c - n.x * s); gl_Position = uVP * vec4(vP, 1.0);
}`
const BIRD_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; in vec3 vC; out vec4 o; uniform vec3 uEye; ${LIGHT} ${SHADE} ${AIR} ${SKINLIGHT}
void main() { vec3 v = normalize(uEye - vP), n = normalize(vN + vec3(0.0, 1e-5, 0.0)); if (dot(n, v) < 0.0) n = -n; if (vP.y < -0.02) discard; o = vec4(cloth_(vP, n, v, vC, vC * 0.3, 0.1), 1.0); }`

/** Where the sky is kept off the ground by whoever stands on it. */
const FOOT_VERT = /* glsl */ `in vec4 m0; in vec4 m1; in vec4 c0; uniform mat4 uVP; out vec2 vQ; out float vO; void main() { vQ = position.xy; vO = m1.z * step(0.0, c0.w); vec2 p = position.xy * mix(0.42, 1.0, clamp(vO, 0.0, 1.0)); gl_Position = uVP * vec4(m0.x + p.x, 0.012, m0.y + p.y, 1.0); }`
const FOOT_FRAG = "precision highp float; in vec2 vQ; in float vO; out vec4 o; void main() { float l = length(vQ), a = mix(0.55 * exp(-l * l * 5.5), 0.55 * exp(-l * l * 26.0) + 0.30 * (1.0 - smoothstep(0.15, 1.0, l)), clamp(vO, 0.0, 1.0)); o = vec4(0.0, 0.0, 0.0, a * smoothstep(1.0, 0.8, l)); }".replace("smoothstep(1.0, 0.8, l)", "(1.0 - smoothstep(0.8, 1.0, l))")
const DEPTH = "precision highp float; out vec4 o; void main() { o = vec4(1.0); }"

class Shape {
  pos: number[] = []
  nor: number[] = []
  part: number[] = []
  index: number[] = []
  /** A grid of points, closed by the caller. */
  grid(w: number, h: number, part: number, at: (u: number, v: number) => [number[], number[]]) {
    const a = this.pos.length / 3
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const [p, n] = at(i / w, j / h)
      this.pos.push(...p)
      this.nor.push(...n)
      this.part.push(part)
    }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const q = a + j * (w + 1) + i, t = q + w + 1
      this.index.push(q, t, t + 1, q, t + 1, q + 1)
    }
  }
  /** Something round with a squashed section: height, half width, half depth, how far forward. */
  blob(rings: readonly (readonly [number, number, number, number])[], part: number, w = 10, box = 1) {
    const sq = (v: number) => Math.sign(v) * Math.abs(v) ** box
    const h = rings.length - 1
    this.grid(w, h, part, (u, v) => {
      const j = Math.round(v * h), [y, rx, rz, f] = rings[j], a = u * Math.PI * 2, [p, q] = [rings[Math.max(0, j - 1)], rings[Math.min(h, j + 1)]], pole = rx + rz === 0, slope = ((p[1] + p[2] - q[1] - q[2]) / 2) / (Math.abs(q[0] - p[0]) || 1e-3) * Math.sign(q[0] - p[0] || 1)
      const n = pole ? [0, j ? 1 : -1, 0] : [Math.cos(a) * rz, slope * 0.5 * (rx + rz), Math.sin(a) * rx], l = Math.hypot(...n) || 1
      return [[sq(Math.cos(a)) * rx, y, sq(Math.sin(a)) * rz + f], [n[0] / l, n[1] / l, n[2] / l]]
    })
  }
  tube(part: number, w = 6, h = 4) {
    this.grid(w, h, part, (u, v) => [[Math.cos(u * 6.2832), v, Math.sin(u * 6.2832)], [0, 0, 1]])
  }
  make(per: Record<string, [THREE.InterleavedBuffer, number, number]>, count: number) {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute("aN", new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute("aPart", new THREE.Float32BufferAttribute(this.part, 1))
    g.setIndex(this.index)
    for (const [k, [b, size, at]] of Object.entries(per)) g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, size, at))
    g.instanceCount = count
    return g
  }
}

const COATS = [[0.030, 0.034, 0.045], [0.050, 0.065, 0.11], [0.22, 0.155, 0.09], [0.40, 0.33, 0.24], [0.11, 0.115, 0.12], [0.26, 0.045, 0.035], [0.075, 0.105, 0.07], [0.52, 0.49, 0.44], [0.035, 0.11, 0.16], [0.44, 0.24, 0.05], [0.28, 0.17, 0.18], [0.018, 0.018, 0.02]]
const LEGS = [[0.030, 0.045, 0.085], [0.020, 0.020, 0.024], [0.075, 0.095, 0.14], [0.20, 0.165, 0.115], [0.09, 0.09, 0.095]]
/** The colours that burst open. */
const SILKS = [[0.72, 0.030, 0.035], [0.86, 0.47, 0.010], [0.015, 0.13, 0.58], [0.010, 0.33, 0.30], [0.80, 0.10, 0.26], [0.84, 0.19, 0.020], [0.16, 0.055, 0.40], [0.72, 0.70, 0.64], [0.025, 0.027, 0.032], [0.10, 0.42, 0.11], [0.10, 0.42, 0.68], [0.78, 0.66, 0.05]]

export function createFolk(crowd: Crowd, shared: Record<string, THREE.IUniform>, random: () => number) {
  const pick = <T,>(a: readonly T[]) => a[Math.floor(random() * a.length)]
  const moves = new THREE.InstancedInterleavedBuffer(crowd.moves, MOVES), wings = new THREE.InstancedInterleavedBuffer(crowd.wings, 8)
  moves.setUsage(THREE.DynamicDrawUsage)
  wings.setUsage(THREE.DynamicDrawUsage)
  const looks = new Float32Array(PEOPLE * 20)
  crowd.people.forEach((p, i) => {
    const long = random() < 0.42 ? 1 : 0, a = pick(SILKS)
    let b = pick(SILKS)
    while (b === a) b = pick(SILKS)
    const style = random(), kind = !p.has ? -1 : style < 0.60 ? 0 : style < 0.78 ? 1 : style < 0.91 ? 2 : style < 0.96 ? 3 : 4
    looks.set([...pick(COATS).map((c) => c * (0.8 + 0.5 * random())), 0.90 + 0.17 * random(), ...pick(LEGS), random(), long, random() < 0.34 || !p.has ? 1 : 0, random() < 0.16 ? 1 : 0, random() ** 1.6, ...a, kind, ...b, 0.94 + 0.16 * random()], i * 20)
  })
  const look = new THREE.InstancedInterleavedBuffer(looks, 20)
  const me: Record<string, [THREE.InterleavedBuffer, number, number]> = { m0: [moves, 4, 0], m1: [moves, 4, 4], c0: [look, 4, 0], c1: [look, 4, 4], c2: [look, 4, 8] }

  const body = (k: number) => {
    const s = new Shape(), w = k ? 7 : 12, limb = k ? 4 : 6
    s.blob([[0.82, 0.0, 0.0, 0], [0.83, 0.150, 0.105, 0], [0.95, 0.158, 0.112, 0], [1.10, 0.148, 0.104, 0], [1.26, 0.172, 0.118, 0], [1.37, 0.196, 0.108, -0.005], [1.43, 0.180, 0.090, -0.01], [1.465, 0.110, 0.066, -0.005], [1.49, 0.056, 0.054, 0.01], [1.55, 0.050, 0.050, 0.015]], 0, w)
    s.blob([[1.53, 0.03, 0.03, 0.03], [1.56, 0.062, 0.070, 0.03], [1.62, 0.076, 0.094, 0.022], [1.68, 0.080, 0.098, 0.015], [1.74, 0.066, 0.080, 0.01], [1.77, 0, 0, 0.01]], 1, w - 2)
    // Hair sits back from the face.
    s.blob([[1.555, 0.05, 0.030, -0.070], [1.60, 0.080, 0.062, -0.045], [1.66, 0.091, 0.090, -0.018], [1.71, 0.090, 0.102, -0.004], [1.755, 0.072, 0.086, -0.004], [1.785, 0.036, 0.042, -0.006], [1.79, 0, 0, -0.006]], 2, w - 2)
    for (const p of [3, 4, 5, 6]) s.tube(p, limb, k ? 2 : 4)
    for (const p of [7, 8]) s.blob([[-0.065, 0.040, 0.105, 0.055], [-0.03, 0.046, 0.112, 0.055], [0.005, 0.040, 0.075, 0.03], [0.03, 0.03, 0.03, 0]], p, limb + 2)
    if (!k) for (const p of [9, 10]) s.blob([[-0.05, 0, 0, 0], [-0.03, 0.028, 0.032, 0], [0.02, 0.03, 0.035, 0], [0.045, 0, 0, 0]], p, 6)
    s.blob([[0.96, 0.160, 0.114, 0], [0.80, 0.172, 0.128, 0], [0.62, 0.190, 0.150, 0], [0.47, 0.205, 0.170, 0]], 11, w)
    s.blob([[0.98, 0.0, 0.0, -0.20], [0.985, 0.130, 0.072, -0.20], [1.15, 0.145, 0.085, -0.205], [1.32, 0.130, 0.075, -0.195], [1.37, 0.08, 0.045, -0.185], [1.375, 0, 0, -0.185]], 12, k ? 8 : 16, 0.55)
    s.blob([[1.425, 0.10, 0.085, 0.0], [1.44, 0.118, 0.104, 0.005], [1.48, 0.108, 0.098, 0.012], [1.53, 0.088, 0.086, 0.02], [1.54, 0.07, 0.07, 0.02]], 13, w - 2)
    return s.make(me, PEOPLE)
  }
  const brolly = (k: number) => {
    const s = new Shape()
    s.grid(k ? 16 : 32, k ? 3 : 6, 0, (u, v) => [[u * Math.PI * 2, v, 0], [0, 1, 0]])
    s.grid(k ? 3 : 5, 4, 1, (u, v) => [[u * Math.PI * 2, [0, 0.11, 0.13, 0.9, 1][Math.round(v * 4)], 0], [0, 1, 0]])
    return s.make({ m0: me.m0, m1: me.m1, c0: me.c0, u0: [look, 4, 12], u1: [look, 4, 16] }, PEOPLE)
  }
  const bird = () => {
    const s = new Shape()
    s.grid(6, 5, 0, (u, v) => {
      const a = u * 6.2832, r = [0.004, 0.045, 0.060, 0.048, 0.030, 0.022][Math.round(v * 5)], z = [0.10, 0.075, 0.01, -0.07, -0.13, -0.21][Math.round(v * 5)], f = v > 0.75 ? 0.35 : 1
      return [[Math.cos(a) * r * (v > 0.9 ? 1.9 : 1), Math.sin(a) * r * f + 0.01, z], [Math.cos(a), Math.sin(a), v < 0.3 ? 0.6 : -0.2]]
    })
    for (const p of [1, 2]) s.grid(7, 1, p, (u, v) => [[u, 0, v ? 0.085 : -0.085], [0, 1, 0]])
    s.blob([[0.02, 0.030, 0.030, 0.075], [0.07, 0.022, 0.024, 0.10], [0.10, 0.024, 0.032, 0.115], [0.125, 0, 0, 0.11]], 3, 6)
    return s.make({ m0: [wings, 4, 0], m1: [wings, 4, 4] }, BIRDS)
  }
  const seen = new THREE.Group(), coarse = new THREE.Group(), dark = new THREE.Group(), trash: { dispose(): void }[] = []
  const put = (near: THREE.BufferGeometry, far: THREE.BufferGeometry, vert: string, frag: string) => {
    const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vert, fragmentShader, uniforms, side: THREE.DoubleSide })
    const a = mat(frag, shared), b = mat(DEPTH, { ...shared, uVP: shared.uShade }), m = new THREE.Mesh(near, a), d = new THREE.Mesh(far, b)
    const e = new THREE.Mesh(far, a)
    m.frustumCulled = d.frustumCulled = e.frustumCulled = false
    coarse.add(e)
    seen.add(m)
    dark.add(d)
    trash.push(near, far, a, b)
  }
  const pigeon = bird()
  put(brolly(0), brolly(1), BROLLY_VERT, BROLLY_FRAG)
  put(body(0), body(1), BODY_VERT, BODY_FRAG)
  put(pigeon, pigeon, BIRD_VERT, BIRD_FRAG)
  const pad = new Shape()
  pad.grid(1, 1, 0, (u, v) => [[u * 2 - 1, v * 2 - 1, 0], [0, 1, 0]])
  const padShape = pad.make({ m0: me.m0, m1: me.m1, c0: me.c0 }, PEOPLE)
  const feet = new THREE.Mesh(padShape, new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FOOT_VERT, fragmentShader: FOOT_FRAG, uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  feet.frustumCulled = false
  trash.push(padShape, feet.material)
  return {
    seen,
    far: coarse,
    dark,
    feet,
    flush() {
      moves.needsUpdate = wings.needsUpdate = true
    },
    dispose() {
      for (const t of trash) t.dispose()
    },
  }
}

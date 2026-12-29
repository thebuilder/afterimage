import * as THREE from "three"
import { NOISE, PACK } from "../ice/sky"
import { FLOW, LANES } from "./ice"

/** From the left, and low over the ring, so that whatever stands up throws a long shadow. */
export const SUN = new THREE.Vector3(-0.95, 0.165, 0.10).normalize()
const v = (a: THREE.Vector3) => `vec3(${a.x.toFixed(5)}, ${a.y.toFixed(5)}, ${a.z.toFixed(5)})`

const IN = 1.2
const OUT = 2.8
export const FLATTEN = 0.905

/** What lies in each lane, from the haze near the planet to the outer edge: colour, and how thick. */
export function lanes(rand: () => number) {
  const N = 8192
  const grid = Array.from({ length: 4 }, () => Float32Array.from({ length: 4096 }, rand))
  const wave = (x: number, k: number) => {
    const i = Math.floor(x), t = x - i, u = t * t * (3 - 2 * t), g = grid[k & 3]
    return g[(i + k * 97) & 4095] * (1 - u) + g[(i + 1 + k * 97) & 4095] * u
  }
  const rough = (r: number, from: number, n: number, keep: number) => {
    let s = 0, a = 1, all = 0, q = from
    for (let k = 0; k < n; k++, q *= 2.17, a *= keep) {
      s += a * wave(r * q + k * 13.7, k)
      all += a
    }
    return s / all
  }
  const between = (a: number, b: number, r: number) => THREE.MathUtils.smoothstep(r, a, b)
  const box = (a: number, b: number, r: number, e = 0.0012) => between(a - e, a + e, r) * (1 - between(b - e, b + e, r))
  // Trains of ripples that tighten outward, where a far moon tugs in step.
  const trains = [[2.075, 0.05], [2.165, 0.04], [2.41, 0.055], [2.545, 0.045]]
  const out = new Uint16Array(N * 4)
  for (let i = 0; i < N; i++) {
    const r = IN + ((i + 0.5) / N) * (OUT - IN)
    const fine = rough(r, 60, 7, 0.74), broad = rough(r, 11, 4, 0.6), hard = rough(r + 5, 150, 6, 0.86)
    let tau = 0
    tau += box(1.235, 1.45, r, 0.004) * (0.05 + 0.16 * between(1.25, 1.45, r) * (0.4 + 1.2 * broad) + 0.35 * Math.pow(Math.max(0, hard - 0.52) * 3, 2))
    tau += box(1.45, 1.925, r) * (0.55 + 2.3 * Math.pow(broad, 1.5) + 2.2 * (fine - 0.5) + 1.7 * (hard - 0.5))
    tau += box(1.925, 2.0, r) * (0.10 + 0.16 * Math.max(0, hard - 0.4) * 2) * (1 - box(1.93, 1.945, r)) * (1 - box(1.972, 1.977, r))
    let a = 0.86 + 0.75 * (broad - 0.5) + 0.62 * (fine - 0.5) + 0.62 * (hard - 0.5)
    for (const [at, long] of trains) {
      const x = (r - at) / long
      if (x > 0 && x < 1) a += 0.34 * Math.sin(260 * x * x + 24 * x) * Math.pow(1 - x, 0.7) * Math.min(1, x * 14)
    }
    tau += box(2.0, 2.735, r) * a * (1 - box(2.622, 2.63, r, 0.0008))
    tau += Math.exp(-Math.pow((r - 2.768) / 0.0016, 2)) * 0.5
    tau = Math.max(0, tau)
    // Clean ice is nearly white; dustier lanes go fawn and rose.
    const dust = THREE.MathUtils.clamp(0.46 + 1.5 * (rough(r + 9, 17, 5, 0.7) - 0.5) + 0.3 * (1 - between(1.4, 2.0, r)), 0, 1)
    const lit = (0.66 + 0.75 * (fine - 0.5) + 0.75 * (hard - 0.5) + 0.7 * (broad - 0.5)) * (1 - 0.52 * between(2.34, 2.56, r)) * (0.86 + 0.14 * between(2.05, 1.8, r))
    // And some keep to a cooler grey of their own.
    const cool = THREE.MathUtils.clamp((rough(r + 21, 23, 4, 0.6) - 0.52) * 5, 0, 1) * between(1.9, 2.05, r)
    // The outer ring is cleaner: colder in colour, and a shade darker than the broad bright one inside it.
    const clean = between(1.97, 2.12, r), shade = 1 - 0.20 * clean
    const warm = [0.95 - 0.04 * dust - 0.16 * cool, 0.90 - 0.22 * dust - 0.07 * cool, 0.87 - 0.27 * dust]
    const cold = [0.74 - 0.02 * dust - 0.12 * cool, 0.83 - 0.10 * dust - 0.08 * cool, 0.93 - 0.17 * dust - 0.02 * cool]
    const c = warm.map((x, k) => (x + (cold[k] - x) * clean * 0.85) * shade)
    for (let k = 0; k < 3; k++) out[i * 4 + k] = THREE.DataUtils.toHalfFloat(c[k] * 1.12 * Math.pow(Math.max(0.1, lit), 1.9))
    out[i * 4 + 3] = THREE.DataUtils.toHalfFloat(tau)
  }
  const t = new THREE.DataTexture(out, N, 1, THREE.RGBAFormat, THREE.HalfFloatType)
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.magFilter = THREE.LinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

/** Things anything sunlit needs to know. */
export const LIT = /* glsl */ `
const vec3 SUN = ${v(SUN)};
uniform sampler2D tLanes; uniform vec4 uBall; // the moon: where, how big
vec4 lanesAt(float r, float w) { return textureGrad(tLanes, vec2((r - ${IN.toFixed(2)}) / ${(OUT - IN).toFixed(2)}, 0.5), vec2(w / ${(OUT - IN).toFixed(2)}, 0.0), vec2(0.0)); }
// How much of the sun gets past the planet.
float past(vec3 p) {
  vec3 q = p * vec3(1.0, ${(1 / FLATTEN).toFixed(4)}, 1.0), d = normalize(SUN * vec3(1.0, ${(1 / FLATTEN).toFixed(4)}, 1.0));
  float b = dot(q, d);
  return b > 0.0 ? 1.0 : smoothstep(0.985, 1.022, length(q - d * b));
}
float pastMoon(vec3 p) {
  vec3 q = p - uBall.xyz; float b = dot(q, SUN);
  if (b > 0.0) return 1.0;
  float soft = uBall.w * 0.05 - b * 0.012;
  return smoothstep(-soft, soft, length(q - SUN * b) - uBall.w * 0.96);
}
`

const VERT = /* glsl */ `
${FLOW}
attribute vec2 aLane;
varying vec3 vP; varying vec2 vLane;
void main() {
  vLane = aLane;
  vec2 q = lane(aLane.x, aLane.y);
  vec4 s = texture2D(tIce, q) * known(q);
  float r = aLane.x + s.x;
  vP = vec3(r * sin(aLane.y), s.z, r * cos(aLane.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`

const FRAG = /* glsl */ `
${NOISE} ${PACK} ${FLOW} ${LIT}
uniform float uClock; uniform sampler2D tGone;
varying vec3 vP; varying vec2 vLane;
vec2 h22(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
// How far a lane has slid by now.
float gone(float r) { float x = clamp((r - ${LANES.r0.toFixed(2)}) / ${(LANES.r1 - LANES.r0).toFixed(3)}, 0.0, 1.0) * 1023.0; int i = int(min(x, 1022.0)); return mix(texelFetch(tGone, ivec2(i, 0), 0).x, texelFetch(tGone, ivec2(i + 1, 0), 0).x, x - float(i)); }
// Broken ice, each row of pieces sliding with its lane: which way a piece faces, how high it stands, and
// in 'on' how much of this pixel it fills. 'full' is how many places have a piece in them. Seen this low
// a flat piece is a dash, so 'tall' draws it out away from the eye, as if it stood up: how much, and how
// far that leans along the lane.
vec4 pieces(vec2 at, float s, float w, float full, vec2 tall, out float on) {
  float deep = s * tall.x, row = floor(at.x / deep); w /= tall.x; vec4 best = vec4(0.0, 0.0, 0.0, 0.5); on = 0.0;
  for (int j = -1; j <= 1; j++) {
    float R = row + float(j), lane = (R + 0.5) * deep, y = (at.y * lane / at.x - gone(lane)) / s, c0 = floor(y);
    for (int i = -1; i <= 1; i++) {
      vec2 id = vec2(R, c0 + float(i)), h = h22(id + s * 7919.0), h2 = h22(id.yx + 41.7 + s * 311.0);
      if (h2.x > full) continue;
      vec2 v = vec2(at.x / deep - R, y - id.y) - 0.12 - 0.76 * h;
      v.y -= v.x * tall.y;
      float big = (0.26 + 0.50 * h2.y * h2.y) * min(1.0, 0.25 + (full - h2.x) * 9.0), turn = h.x * 37.0, k = 1.2566, len = length(v);
      if (len > big * 1.3) continue;
      // Five or so flat sides, no two the same, round a flat top.
      float g = atan(v.y, v.x) + turn, side = floor(g / k), mid = (side + 0.5) * k, own = fract(sin(side * 12.9 + h2.y * 78.2) * 43758.5);
      float d = len * cos(g - mid) / (big * (0.72 + 0.28 * own));
      float in1 = 1.0 - smoothstep(1.0 - 1.1 * w / (s * big), 1.0 + 1.1 * w / (s * big), d);
      float z = big * (1.0 - 0.7 * d) + 0.2 * h.y;
      if (in1 > 0.02 && z > best.z) {
        float cap = smoothstep(0.50, 0.58, d + 0.2 * (own - 0.5));
        vec2 out1 = vec2(cos(mid - turn), sin(mid - turn)) * (0.75 + 0.6 * own);
        vec2 top = (vec2(h2.y, fract(h.y * 7.3)) - 0.5) * 1.25;
        best = vec4(mix(top, out1, cap), z, h2.x / full); on = in1;
      }
    }
  }
  return best;
}
vec4 iceAt(vec2 q) { return texture2D(tIce, q) * known(q); }
// Height of the ice over a place, not a lane.
float high(vec2 p) { float r = length(p), a = atan(p.x, p.y); vec2 q = lane(r, a); q.x -= iceAt(q).x / ${(LANES.r1 - LANES.r0).toFixed(3)}; return iceAt(q).z * texture2D(tLoad, q).x; }
void main() {
  vec3 p = vP, d = normalize(vP - cameraPosition);
  float r0 = vLane.x, a = vLane.y;
  vec2 q = lane(r0, a); vec4 s = iceAt(q);
  float w = max(fwidth(r0), 1e-5), wide = max(w, fwidth(a) * r0);
  float in1 = known(q);
  vec4 load = mix(vec4(1.0, 0.0, 0.0, 0.0), texture2D(tLoad, q), in1);
  vec2 e = 1.5 / vec2(textureSize(tIce, 0));
  vec4 rx = (iceAt(q + vec2(e.x, 0.0)) - iceAt(q - vec2(e.x, 0.0))) / (2.0 * e.x * ${(LANES.r1 - LANES.r0).toFixed(3)});
  vec4 ry = (iceAt(q + vec2(0.0, e.y)) - iceAt(q - vec2(0.0, e.y))) / (2.0 * e.y * ${(LANES.span * 2).toFixed(3)} * r0);
  // Lanes pushed together are thicker.
  float crowd = clamp(1.0 / max(1.0 + rx.x, 0.36), 0.45, 2.6);

  // Clumps, carried along at the speed of their lane. Two sets take turns, or they would wind up for ever.
  float close = 1.0 - smoothstep(0.0012, 0.006, wide), near = 1.0 - smoothstep(0.10, 0.30, wide / 0.0062);
  float go = drift(r0), arc = a * r0, grain = 0.0, blot = 0.0; vec2 tilt = vec2(0.0);
  // Only looked up where it shows, so the footprint has to be worked out beforehand.
  vec2 gx = dFdx(vec2(r0, arc)), gy = dFdy(vec2(r0, arc));
  if (close > 0.0) for (int i = 0; i < 2; i++) {
    float ph = fract(uClock / 9.0 + float(i) * 0.5), on = 1.0 - abs(ph * 2.0 - 1.0);
    vec2 u = vec2(r0, arc - go * (ph - 0.5) * 9.0 + float(i) * 0.37);
    // Long clots lying aslant, the way ice gathers and is pulled apart again.
    vec2 sl = vec2(u.x + u.y * 0.30, u.y - u.x * 0.30);
    vec4 n = textureGrad(tN, sl * vec2(26.0, 7.0), gx * vec2(26.0, 7.0), gy * vec2(26.0, 7.0)), m = textureGrad(tN, u * vec2(61.0, 33.0) + 0.3, gx * vec2(61.0, 33.0), gy * vec2(61.0, 33.0));
    // Long streaks are for the distance. Close by there are only grains.
    grain += on * ((n.w - 0.5) * 1.5 * (1.0 - near) + (textureGrad(tN, u * vec2(131.0, 117.0), gx * vec2(131.0, 117.0), gy * vec2(131.0, 117.0)).w - 0.5) * 3.0 * near + (m.w - 0.5) * 1.6 + (m.x - 0.5) * 0.8);
    blot += on * (textureGrad(tN, u * vec2(5.0, 1.1) + 0.6, gx * vec2(5.0, 1.1), gy * vec2(5.0, 1.1)).x - 0.5);
    tilt += on * ((textureGrad(tN, u * vec2(61.0, 33.0) + 0.3 + vec2(0.004, 0.0), gx * vec2(61.0, 33.0), gy * vec2(61.0, 33.0)).x - m.x) * vec2(1.0, 0.0) + (textureGrad(tN, u * vec2(61.0, 33.0) + 0.3 + vec2(0.0, 0.004), gx * vec2(61.0, 33.0), gy * vec2(61.0, 33.0)).x - m.x) * vec2(0.0, 1.0));
  }
  // Close to, the finest lanes blur into each other: the pieces are bigger than they are.
  vec4 what = lanesAt(r0, max(w * 1.4, 0.005 * (1.0 - smoothstep(0.10, 0.30, wide / 0.0062))));
  float crumb = 1.0 - smoothstep(0.10, 0.30, wide / 0.0062); // near enough to see the edge fall to pieces
  float some = load.x, broke = load.z;
  if (close > 0.0) {
    vec2 o = vec2(0.0046, 0.0060) * (2.2 - 1.2 * crumb);
    some = 0.25 * (texture2D(tLoad, q + o).x + texture2D(tLoad, q - o).x + texture2D(tLoad, q + o * vec2(1.0, -1.0)).x + texture2D(tLoad, q + o * vec2(-1.0, 1.0)).x);
    some = mix(load.x, min(some, load.x + 0.3), in1);
  }
  // Pulled apart, it is only so many pieces: it lets go rather than stretch.
  some -= 0.62 * smoothstep(0.5, 2.2, rx.x + abs(ry.x)) * in1;
  // Ice thins out in clumps, never along a line.
  float clump = 0.5, bunch = 0.5, bite = 0.5;
  if (some < 0.995) { clump = bunch = bite = 0.0; for (int i = 0; i < 2; i++) {
    float ph = fract(uClock / 9.0 + float(i) * 0.5);
    vec2 u = vec2(r0, arc - go * (ph - 0.5) * 9.0 + float(i) * 0.37);
    // Bites keep to rows of lanes that go at one speed, or the shear would comb them all one way.
    vec2 b = vec2(r0, arc - drift((floor(r0 / 0.013) + 0.5) * 0.013) * (ph - 0.5) * 9.0 + float(i) * 0.37 + floor(r0 / 0.013) * 0.618);
    bite += (1.0 - abs(ph * 2.0 - 1.0)) * (textureGrad(tN, b * vec2(7.0, 21.0) + 0.2, gx * vec2(7.0, 21.0), gy * vec2(7.0, 21.0)).x * 0.6 + textureGrad(tN, b * vec2(17.0, 47.0) + 0.6, gx * vec2(17.0, 47.0), gy * vec2(17.0, 47.0)).x * 0.4);
    bunch += (1.0 - abs(ph * 2.0 - 1.0)) * textureLod(tN, u * vec2(9.0, 5.0) + 0.8, 2.5).x;
    clump += (1.0 - abs(ph * 2.0 - 1.0)) * (textureGrad(tN, u * vec2(19.0, 3.0) + 0.17, gx * vec2(19.0, 3.0), gy * vec2(19.0, 3.0)).w * 0.30 + textureGrad(tN, u * vec2(11.0, 4.0) + 0.5, gx * vec2(11.0, 4.0), gy * vec2(11.0, 4.0)).x * 0.30 + textureGrad(tN, u * vec2(43.0, 29.0) + 0.7, gx * vec2(43.0, 29.0), gy * vec2(43.0, 29.0)).w * 0.40);
  }}
  float thin = some + (clump - 0.5) * 2.1 * (1.0 - smoothstep(0.88, 1.0, some)) * smoothstep(0.0, 0.12, some);
  float keep = mix(smoothstep(0.22, 0.86, thin), smoothstep(0.12, 0.62, thin), crumb);
  // Nearer than the horizon the sheet ends short and hard, and loose pieces take over from there.
  float loose = close * (1.0 - smoothstep(0.93, 0.99, some)) * step(0.02, some), whole = smoothstep(0.54, 0.62, some + (mix(clump, bite, 0.2 + 0.6 * smoothstep(0.02, 0.3, broke)) - 0.5) * 1.5);
  keep = mix(keep, whole, loose);
  float tau = what.a * crowd * keep * (1.0 + (grain * 0.9 + blot * 0.5) * close);
  tau = max(tau, 0.0) + load.y * 0.35 * keep;
  float look = max(-d.y, 0.05);
  float solid = 1.0 - exp(-tau * 2.3 - tau * 0.12 / look);

  // Which way the ice faces.
  vec2 out2 = normalize(p.xz), side = vec2(out2.y, -out2.x);
  vec2 g = vec2(rx.z / max(1.0 + rx.x, 0.4), ry.z) * 1.6 + tilt * 3.2 * close;
  vec3 n = normalize(vec3(-g.x * out2.x - g.y * side.x, 1.0, -g.x * out2.y - g.y * side.y));
  // Close by, the plain comes apart into the pieces it is made of, with the dark between them.
  float near1 = 1.0 - smoothstep(0.10, 0.30, wide / 0.0062), near2 = 1.0 - smoothstep(0.12, 0.34, wide / 0.0030), near3 = 1.0 - smoothstep(0.12, 0.34, wide / 0.0014);
  float shade = 1.0, deep = 1.0, thick = (1.0 - exp(-tau * 1.4)) * smoothstep(0.05, 0.95, thin);
  if (near1 > 0.0 && keep > 0.0) {
    vec2 me = vec2(r0, arc);
    float a2 = 1.0, a3 = 1.0;
    vec4 p2 = vec4(0.0, 0.0, 0.3, 0.5), p3 = p2;
    if (near2 > 0.0) p2 = pieces(me + 0.013, 0.0030, w, 0.74 * thick, vec2(1.0, 0.0), a2);
    if (near3 > 0.0) p3 = pieces(me + 0.029, 0.0014, w, 0.74 * thick, vec2(1.0, 0.0), a3);
    float rest = smoothstep(0.35, 0.75, thick);
    a2 = mix(rest, a2, near2); a3 = mix(rest, a3, near3);
    // From the bottom up: the fine stuff in half shade, then the middling. The big ones are real, see blocks.ts.
    vec2 lean = p3.xy * near3; deep = mix(0.05, 0.36, a3); shade = 0.85 + 0.3 * p3.w;
    deep = mix(deep, 1.0, 1.0 - near2);
    lean = mix(lean, p2.xy * near2, a2); deep = mix(deep, 1.0, a2); shade = mix(shade, 0.66 + 0.80 * p2.w * p2.w, a2 * near2);
    lean *= near1; deep = mix(1.0, deep, near1); shade = mix(1.0, shade, near1);
    solid *= mix(1.0, max(a2, a3), near1);
    n = normalize(n + vec3(lean.x * out2.x + lean.y * side.x, 0.0, lean.x * out2.y + lean.y * side.y) * 0.62);
  }
  if (loose > 0.0 && whole < 1.0) {
    vec2 me = vec2(r0, arc), up = vec2(2.4, clamp(2.4 * dot(d.xz, side) / min(dot(d.xz, out2), -0.05), -1.3, 1.3)); float a1, a2, full = min(what.a * 1.3, 1.0) * smoothstep(0.02, 0.75, some) * mix(0.25 + 1.5 * smoothstep(0.42, 0.62, bunch), 1.0, smoothstep(0.4, 0.7, some));
    // Big ones only where it has just been broken. An old edge is ground down to small stuff.
    float fresh = smoothstep(0.05, 0.4, broke);
    vec4 p1 = pieces(me + 0.05, 0.0090, w, 0.66 * full * fresh + 0.0001, up, a1), p2 = pieces(me + 0.09, 0.0046, w, 0.62 * full, up, a2);
    if (a1 < 0.02 || (a2 > 0.9 && p1.z * 1.9 < p2.z)) { p1 = p2; a1 = a2; }
    if (a1 < 0.02) { p1 = pieces(me + 0.03, 0.0024, w, 0.70 * full, up, a1); a1 *= 1.0 - smoothstep(0.2, 0.6, wide / 0.0024); }
    a1 *= loose * (1.0 - whole);
    n = normalize(mix(n, vec3(p1.x * out2.x + p1.y * side.x, 1.55, p1.x * out2.y + p1.y * side.y), a1));
    shade = mix(shade, 0.62 + 0.45 * p1.w, a1); deep = mix(deep, 1.0, a1); solid = max(solid, a1 * 0.97);
  }
  float face = max(dot(n, SUN), 0.0) / SUN.y;
  face = face / (1.0 + 0.26 * face) * 1.26 * deep * (1.0 + 0.36 * near1);
  float sun = past(p) * pastMoon(p);
  // Long shadows of whatever stands up between here and the sun.
  if (sun > 0.01 && in1 > 0.0) {
    vec2 to = SUN.xz; float open = 1.0;
    for (int i = 1; i <= 6; i++) {
      float x = float(i) / 6.0; x = x * x * 0.22 + 0.003;
      open = min(open, 1.0 - smoothstep(-0.0004, 0.0016 + x * 0.045, high(p.xz + to * x) - s.z - SUN.y * x));
    }
    sun *= mix(1.0, open, in1);
  }
  vec3 c = what.rgb * (1.0 + load.y * 0.5);
  c *= (1.0 + (grain * 0.42 + blot * 0.45) * close) * shade;
  vec3 light = vec3(1.0, 0.965, 0.91) * 0.86 * face * sun + (vec3(0.034, 0.034, 0.039) + vec3(0.088, 0.086, 0.088) * near1) * deep + vec3(0.075, 0.062, 0.050) * max(0.0, dot(normalize(-p), normalize(vec3(-0.8, 0.0, 0.4))) + 0.7);
  // Here and there a clean face throws the sun straight back.
  vec2 cell = vec2(r0 * 620.0, (arc - go * mod(uClock, 400.0)) * 620.0), id = floor(cell);
  float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5);
  float spark = step(0.980, h) * smoothstep(0.42, 0.0, length(fract(cell) - 0.5)) * (0.5 + 0.5 * sin(uClock * 1.7 + h * 900.0)) * (1.0 - smoothstep(0.0004, 0.0013, w));
  // Even far off no lane is the same all the way round.
  c *= 1.0 + 0.34 * (texture2D(tN, vec2(r0 * 13.0, (arc - go * mod(uClock, 4000.0) * 0.2) * 0.9)).x - 0.5) * (1.0 - close);
  c = c * light + spark * 3.2 * sun;
  if (solid < 0.05) discard;
  gl_FragColor = vec4(pack(c).rgb * solid, solid);
}`

/** Lanes across, places along: close together under the viewer, further apart round the back. */
function sheet() {
  const across: number[] = [], along: number[] = []
  for (let r = IN; r < 1.75; r += 0.022) across.push(r)
  for (let r = 1.75; r < 2.775; r += 0.0045) across.push(r)
  across.push(2.785)
  for (let a = 0; a < Math.PI; a += 0.0042 + 0.036 * THREE.MathUtils.smoothstep(a, 0.3, 1.1)) along.push(a)
  along.push(Math.PI)
  const round = [...along.slice(1).reverse().map((a) => -a), ...along]
  const n = round.length, at = new Float32Array(across.length * n * 2)
  across.forEach((r, i) => round.forEach((a, j) => at.set([r, a], (i * n + j) * 2)))
  const index = new Uint32Array((across.length - 1) * (n - 1) * 6)
  let k = 0
  // From the planet outward, which is from far to near.
  for (let i = 0; i < across.length - 1; i++)
    for (let j = 0; j < n - 1; j++) {
      const o = i * n + j
      index.set([o, o + n, o + 1, o + 1, o + n, o + n + 1], k)
      k += 6
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array((at.length / 2) * 3), 3))
  g.setAttribute("aLane", new THREE.BufferAttribute(at, 2))
  g.setIndex(new THREE.BufferAttribute(index, 1))
  return g
}

/** The whole ring as one fine sheet. The vertex shader puts every lane where its ice has gone. */
export function createRing(shared: Record<string, THREE.IUniform>) {
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: shared, transparent: true, depthWrite: true, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })
  const mesh = new THREE.Mesh(sheet(), mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  return mesh
}

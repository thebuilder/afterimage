import * as THREE from "three"
import { COURT } from "./court"

/** Everything here stands still, so what light does on the walls is worked out once per picture size. */
export const SUN = new THREE.Vector3(-0.46, 0.74, 0.50).normalize()
export const FULL = "out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"
const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`
export const LIGHT = /* glsl */ `
const vec3 SUN = ${v3(SUN)};
const vec3 SUNLIT = vec3(4.30, 3.55, 2.62);
vec3 heaven(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(vec3(0.34, 0.58, 0.86), vec3(0.045, 0.19, 0.55), 1.0 - exp(-h * 3.2));
  float s = max(dot(d, SUN), 0.0);
  return c * 0.92 + vec3(1.0, 0.86, 0.62) * (0.10 * pow(s, 6.0) + 0.25 * pow(s, 60.0));
}`
export const NOISE = /* glsl */ `uniform sampler2D tGrain;
// Three ways on, by where the surface faces.
vec4 cloth(vec3 p, vec3 n, float k) { vec3 w = abs(n); w *= w; w *= w; w /= w.x + w.y + w.z; return texture(tGrain, p.zy * k) * w.x + texture(tGrain, p.xz * k) * w.y + texture(tGrain, p.xy * k) * w.z; }
`
/** Four kinds of grain that tile: billows, finer billows, scratches of the trowel, sand. */
export function grain() {
  const n = 256, data = new Uint8Array(n * n * 4)
  const cell = (kx: number, ky: number, s: number) => {
    const g = new Float32Array(kx * ky)
    for (let i = 0; i < g.length; i++) { const v = Math.sin(i * 91.7 + s * 47.3) * 43758.5453; g[i] = v - Math.floor(v) }
    return (x: number, y: number) => {
      const u = (x / n) * kx, v = (y / n) * ky, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, p = a * a * (3 - 2 * a), q = b * b * (3 - 2 * b), i1 = (i + 1) % kx, j1 = ((j + 1) % ky) * kx, j0 = j * kx
      return (g[j0 + i] * (1 - p) + g[j0 + i1] * p) * (1 - q) + (g[j1 + i] * (1 - p) + g[j1 + i1] * p) * q
    }
  }
  const a = [cell(5, 5, 1), cell(11, 11, 2), cell(23, 23, 3), cell(47, 47, 4)], b = [cell(9, 9, 5), cell(19, 19, 6), cell(41, 41, 7), cell(83, 83, 8)], c = [cell(6, 40, 9), cell(44, 7, 10), cell(13, 90, 11)], d = cell(128, 128, 12)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, f = (l: ((x: number, y: number) => number)[]) => l.reduce((s, h, k) => s + h(x, y) * 0.5 ** (k + 1), 0) / 0.9375
    data[i] = 255 * f(a)
    data[i + 1] = 255 * f(b)
    data[i + 2] = 255 * (c[0](x, y) * 0.4 + c[1](x, y) * 0.35 + c[2](x, y) * 0.25)
    data[i + 3] = 255 * (d(x, y) * 0.6 + b[3](x, y) * 0.4)
  }
  const t = new THREE.DataTexture(data, n, n)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

const SKIN = /* glsl */ `
vec3 tone(float s) { return s < 0.5 ? vec3(0.52, 0.170, 0.070) : s < 1.5 ? vec3(0.37, 0.075, 0.048) : s < 2.5 ? vec3(0.52, 0.41, 0.30) : s < 3.5 ? vec3(0.66, 0.34, 0.075) : s < 5.5 ? vec3(0.50, 0.215, 0.115) : vec3(0.62, 0.70, 0.64); }`
const PLACE_VERT = "in float aSkin; uniform mat4 uVP; out vec3 vP; out vec3 vN; flat out float vS; void main() { vP = position; vN = normal; vS = aSkin; gl_Position = uVP * vec4(position, 1.0); }"
const PLACE_FRAG = "precision highp float; in vec3 vP; in vec3 vN; flat in float vS; layout(location = 0) out vec4 oP; layout(location = 1) out vec4 oN; void main() { oP = vec4(vP, 1.0); oN = vec4(normalize(vN), vS); }"

/** What reaches a wall other than by the sun itself: sky, and the sun off the other walls. */
const BOUNCE = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tP, tN; ${LIGHT} ${COURT} ${SKIN}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float march(vec3 p, vec3 d, float far) { float t = 0.01; for (int i = 0; i < 26; i++) { float g = court(p + d * t); if (g < 0.004) return t; t += max(g, 0.006); if (t > far) break; } return -1.0; }
void main() {
  vec4 p4 = texture(tP, vUv), n4 = texture(tN, vUv); if (p4.a < 0.5) { o = vec4(0.0); return; }
  vec3 n = n4.xyz, p = p4.xyz + n * (n4.w > 4.5 ? 0.03 : 0.012), sum = vec3(0.0), u = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), v = cross(n, u);
  float turn = hash(floor(gl_FragCoord.xy / 1.0)) * 6.283; const int N = 36;
  for (int i = 0; i < N; i++) {
    float r = (float(i) + 0.5) / float(N), a = float(i) * 2.399963 + turn, s = sqrt(r);
    vec3 d = normalize(u * cos(a) * s + v * sin(a) * s + n * sqrt(1.0 - r)); float t = march(p, d, 9.0);
    if (t < 0.0) { sum += d.z > 0.15 && d.y < 0.55 ? mix(vec3(0.62, 0.40, 0.25) * 0.85, heaven(d) * 2.3, smoothstep(0.35, 0.55, d.y)) : heaven(d) * 2.3; continue; }
    vec3 q = p + d * t; float kind = skin; vec3 c = tone(kind);
    vec2 e = vec2(0.004, -0.004); vec3 m = normalize(e.xyy * court(q + e.xyy) + e.yyx * court(q + e.yyx) + e.yxy * court(q + e.yxy) + e.xxx * court(q + e.xxx));
    float l = max(dot(m, SUN), 0.0); if (l > 0.0 && march(q + m * 0.01, SUN, 6.0) > 0.0) l = 0.0;
    sum += c * (SUNLIT * l * 0.9 + vec3(0.30, 0.34, 0.40) * 0.55);
  }
  o = vec4(sum / float(N), 1.0);
}`

/** Colour and relief of every surface, close up. */
const FACE = /* glsl */ `precision highp float; in vec2 vUv; layout(location = 0) out vec4 oC; layout(location = 1) out vec4 oA;
uniform sampler2D tP, tN, tB, tBP; uniform vec2 uPx; uniform vec3 uEye; ${NOISE} ${LIGHT} ${COURT} ${SKIN}
float high(vec3 p, vec3 n, float s) {
  vec4 a = cloth(p, n, 0.9), b = cloth(p + 0.3, n, 3.1), c = cloth(p, n, 9.0);
  if (s > 1.5 && s < 2.5) return b.y * 0.3 + c.y * 0.35 + c.w * 0.25;
  return a.y * 1.25 + b.y * 0.55 + b.z * 0.07 + c.y * 0.18 + c.w * 0.16 + texture(tGrain, (abs(n.z) > 0.5 ? p.xy : p.xz + p.yy) * 27.0).w * 0.07;
}
void main() {
  vec4 p4 = texture(tP, vUv), n4 = texture(tN, vUv); if (p4.a < 0.5) { oC = oA = vec4(0.0); return; }
  vec3 p = p4.xyz, n = n4.xyz; float s = n4.w, far = p.z < -3.0 ? 1.0 : 0.0;
  // Light is worked out on a coarser grid: take it from the neighbours that lie on the same face.
  vec3 b = vec3(0.0); float w = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec2 uv = vUv + vec2(i, j) * uPx; vec4 q = texture(tB, uv), r = texture(tBP, uv);
    float k = q.a * exp(-float(i * i + j * j) * 0.22) * (abs(dot(r.xyz - p, n)) < 0.02 ? 1.0 : 1e-4); b += q.rgb * k; w += k;
  }
  b /= max(w, 1e-6);
  // The sill lies in a box of lit plaster, closer than the rays can tell.
  if (p.z < 0.0 && n.y > 0.5 && p.y < 2.0) b = max(b, vec3(0.95, 0.60, 0.40));
  // Nobody's plaster has a sharp edge.
  if (s < 4.5 && far < 0.5) { float r = 0.011 + 0.006 * (cloth(p, n, 2.0).y - 0.5); vec3 k = vec3(court(p + vec3(r, 0, 0)) - court(p - vec3(r, 0, 0)), court(p + vec3(0, r, 0)) - court(p - vec3(0, r, 0)), court(p + vec3(0, 0, r)) - court(p - vec3(0, 0, r))); k -= min(k * n, 0.0) * 0.0; n = normalize(n * r + k * 0.8); }
  float R = 0.034, worn = 0.0; if (s < 4.5 && far < 0.5) { vec3 k = vec3(court(p + vec3(R, 0, 0)) - court(p - vec3(R, 0, 0)), court(p + vec3(0, R, 0)) - court(p - vec3(0, R, 0)), court(p + vec3(0, 0, R)) - court(p - vec3(0, 0, R))); worn = clamp(1.0 - dot(normalize(n4.xyz * R + k * 0.8), n4.xyz), 0.0, 0.3) * step(court(p + n4.xyz * R), R * 1.02) * step(court(p - n4.xyz * 0.01), -0.0001); }
  vec3 c = tone(s); float e = 0.0035, h = high(p, n, s), rough = 1.0;
  vec3 g = vec3(high(p + vec3(e, 0, 0), n, s), high(p + vec3(0, e, 0), n, s), high(p + vec3(0, 0, e), n, s)) - h; g -= n * dot(g, n);
  vec4 wide = cloth(p, n, 0.23), mid = cloth(p + 2.0, n, 0.8), fine = cloth(p, n, 5.0), sand = cloth(p, n, 21.0);
  float bump = s > 1.5 && s < 2.5 ? 0.5 : 0.62;
  if (s > 5.5) {
    // Enamel: a pale green, a dark rim, chipped where it has been knocked.
    float y = p.y - 0.44; c = mix(c, vec3(0.030, 0.075, 0.095), max(smoothstep(0.224, 0.226, y) * (1.0 - smoothstep(0.241, 0.243, y)), 1.0 - smoothstep(0.016, 0.018, y)) * step(length(p.xz - vec2(0.10, 0.20)), 0.14));
    float chip = smoothstep(0.645, 0.665, cloth(p * 1.3, n, 4.0).x * 0.6 + fine.y * 0.4); c = mix(c * (0.90 + 0.16 * mid.y), vec3(0.055, 0.038, 0.030), chip); c = mix(c, vec3(0.34, 0.13, 0.035), smoothstep(0.60, 0.645, cloth(p * 1.3, n, 4.0).x * 0.6 + fine.y * 0.4) * (1.0 - chip) * 0.6); c *= 1.0 - 0.28 * smoothstep(0.45, 0.75, cloth(vec3(p.x, p.y * 0.25, p.z), n, 6.0).y) * (1.0 - smoothstep(0.02, 0.16, y)); g *= 0.05;
    // The rose is full of holes.
    vec2 ro = vec2(dot(p.xy - vec2(-0.2697, 0.7683), vec2(0.76, 0.65)), p.z - 0.20); if (n.x < -0.35 && length(p.xy - vec2(-0.268, 0.765)) < 0.055) { vec2 ce = fract(ro * 95.0) - 0.5; c *= 1.0 - 0.85 * (1.0 - smoothstep(0.20, 0.32, length(ce))) * (1.0 - smoothstep(0.036, 0.040, length(ro))); }
  } else if (s > 4.5) {
    // Old clay, with lime coming out of it.
    c *= 0.72 + 0.56 * fine.y; c = mix(c, vec3(0.62, 0.54, 0.45), smoothstep(0.52, 0.72, cloth(p, n, 3.3).x) * 0.55); g *= 0.35;
  } else if (s < 1.5 || s > 2.5) {
    // Lime colour, laid on in passes that dried unevenly, and bleached where the sun sits longest.
    c *= 0.74 + 0.62 * wide.x; c = mix(c, c * vec3(1.16, 1.22, 1.3), smoothstep(0.50, 0.70, mid.x) * 0.55);
    c = mix(c, c * vec3(0.72, 0.66, 0.66), smoothstep(0.52, 0.72, mid.y) * 0.5);
    c *= 0.88 + 0.24 * fine.y; c *= 0.93 + 0.14 * sand.w;
    // Where rain has run: under the sill and down from the coping.
    float run = 0.5 * texture(tGrain, vec2(p.x * 0.55 + 0.01 * mid.y, p.y * 0.05)).y + 0.5 * texture(tGrain, vec2(p.x * 2.1 + 0.02 * mid.x, p.y * 0.11)).x; 
    float sill = (abs(p.x + 0.38) < 0.62 && p.y < 1.17 ? exp(-(1.17 - p.y) * 2.4) : 0.0), coping = n.z > 0.5 && s > 0.5 ? exp(-(2.02 - p.y) * 3.0) : 0.0;
    c *= 1.0 - 0.45 * clamp(sill + coping, 0.0, 1.0) * (1.0 - far) * smoothstep(0.40, 0.74, run);
    // Cracks run from the corners of the window, as they do.
    if (abs(p.z) < 0.02) for (int i = 0; i < 3; i++) {
      vec2 q = p.xy - (i == 0 ? vec2(0.22, 1.18) : i == 1 ? vec2(-0.98, 1.18) : vec2(-0.98, 2.38)), w = i == 0 ? vec2(0.62, -0.78) : i == 1 ? vec2(-0.80, -0.60) : vec2(-0.55, 0.83); float l = dot(q, w), o = dot(q, vec2(-w.y, w.x)) + (texture(tGrain, vec2(l * 0.5, float(i) * 0.3)).y - 0.5) * 0.16 * smoothstep(0.0, 0.1, l) + (texture(tGrain, vec2(l * 2.0, 0.5)).y - 0.5) * 0.035, lim = 0.55 + 0.2 * float(i);
      if (l > 0.0 && l < lim) c *= 1.0 - 0.62 * (1.0 - smoothstep(0.0008, 0.0034, abs(o))) * (1.0 - l / lim);
    }
    // Edges get knocked: bare render, paler.
    c = mix(c, vec3(0.50, 0.39, 0.28) * (0.8 + 0.4 * fine.w), smoothstep(0.715, 0.735, cloth(p + 5.0, n, 1.1).y * 0.62 + cloth(p + 1.0, n, 6.0).y * 0.38 + worn * 0.9) * step(0.02, worn) * 0.6 * (1.0 - far));
    // Splashes and old damp at the foot, and bare render where it has come off.
    float foot = exp(-max(p.y, 0.0) * 5.0); c = mix(c, vec3(0.36, 0.27, 0.19) * (0.7 + 0.5 * mid.y), foot * smoothstep(0.25, 0.85, mid.y + foot * 0.3) * 0.85 * (1.0 - far));
  } else {
    // Paving laid in a broken bond.
    vec2 q = p.xz / vec2(0.62, 0.46); float row = floor(q.y); q.x += 0.37 * row; vec2 id = vec2(floor(q.x), row), f = fract(q); vec2 d = min(f, 1.0 - f) * vec2(0.62, 0.46);
    float wob = (fine.y - 0.5) * 0.012, joint = smoothstep(0.004, 0.011, min(d.x, d.y) + wob), r = fract(sin(dot(id, vec2(12.9, 78.2))) * 43758.5);
    c *= (0.72 + 0.42 * r) * mix(vec3(1.0), vec3(1.08, 0.94, 0.82), fract(r * 7.0)); c *= 0.66 + 0.62 * mid.y; c *= 0.74 + 0.5 * fine.w; c *= 0.86 + 0.28 * sand.w; c = mix(c, vec3(0.40, 0.25, 0.15), smoothstep(0.50, 0.75, mid.x) * 0.4 + 0.35 * exp(-max(p.z - 0.47, 0.0) * 9.0)); c = mix(vec3(0.20, 0.145, 0.10) * (0.7 + 0.6 * sand.w), c, joint);
    rough = joint;
  }
  // Earth in the bed, sunk between its walls.
  if (s > 0.5 && s < 1.5 && n4.y > 0.5 && p.y < 0.4) { float lip = min(min(p.z - 0.565, 0.875 - p.z), p.x - 1.41) + (fine.y - 0.5) * 0.02, in_ = smoothstep(0.0, 0.008, lip); vec3 earth = vec3(0.105, 0.062, 0.038) * (0.45 + 1.1 * fine.y) * (0.6 + 0.8 * sand.w); earth *= 0.55 + 0.9 * smoothstep(0.3, 0.7, mid.y); c = mix(c, earth * (0.45 + 0.55 * smoothstep(0.0, 0.05, lip)), in_); bump = mix(bump, 1.6, in_); }
  vec3 m = normalize(n - g / e * 0.0075 * bump);
  vec3 shine = vec3(0.0);
  if (s > 5.5) { vec3 v = normalize(uEye - p), q = reflect(-v, m); float f = 0.05 + 0.95 * pow(1.0 - max(dot(m, v), 0.0), 5.0); shine = f * mix(vec3(0.30, 0.16, 0.08), heaven(q), smoothstep(-0.1, 0.5, q.y)) + SUNLIT * 1.6 * pow(max(dot(q, SUN), 0.0), 160.0); }
  // Behind the wall stands a tree, and its shade lies on the yellow one.
  float dapple = 1.0; if (far > 0.5) {
    // Shade of another climber, hanging over that wall: strands, and hearts on them.
    for (int i = 0; i < 6; i++) {
      float k = float(i); vec2 a = vec2(0.28 + 0.30 * k, 1.74), b = a + vec2(-0.30 - 0.05 * mod(k * 2.0, 5.0), -0.42 - 0.22 * mod(k * 3.0, 4.0)), ab = b - a; a.x += 0.05 * sin(k * 9.0);
      float t = clamp(dot(p.xy - a, ab) / dot(ab, ab), 0.0, 1.0); vec2 bend = vec2(0.05 * sin(t * 5.0 + k * 2.0), 0.0); dapple *= 1.0 - 0.45 * (1.0 - smoothstep(0.002, 0.016, length(p.xy - a - ab * t - bend)));
      for (int j = 0; j < 9; j++) {
        float m = k * 9.0 + float(j), h1 = fract(sin(m * 12.99) * 43758.5), h2 = fract(sin(m * 78.23) * 43758.5), u = (float(j) + h1) / 9.0, side = mod(float(j), 2.0) * 2.0 - 1.0, size = (0.14 + 0.09 * h1) * (1.0 - 0.45 * u); vec2 at = a + ab * u + vec2(0.05 * sin(u * 5.0 + k * 2.0) + side * 0.035, 0.0), d = (p.xy - at) / size; float r = side * 0.35 + 0.9 * (h2 - 0.5); d = vec2(d.x * cos(r) + d.y * sin(r), d.y * cos(r) - d.x * sin(r)); float y = -d.y, x = abs(d.x);
        float e = x - 0.62 * sqrt(max(0.0, y + 0.16 * smoothstep(0.0, 0.25, x))) * (1.0 - y); dapple *= 1.0 - 0.74 * (1.0 - smoothstep(-0.10, 0.10, e)) * step(-0.16, y) * (1.0 - smoothstep(0.9, 1.0, y));
      }
    }
    dapple *= 1.0 - smoothstep(1.595, 1.61, p.y) * step(p.y, 1.70);
  }
  oC = vec4(c, dapple * max(dot(m, SUN), 0.0) * step(0.0, dot(n, SUN) + 0.02));
  // Hollows keep a little less of the sky.
  oA = vec4(c * b * (0.86 + 0.28 * clamp(0.5 + (h - 0.95) * 0.9, 0.0, 1.0)) * (0.9 + 0.2 * max(dot(m, vec3(0.0, 0.6, 0.8)), 0.0)) + shine, 1.0);
}`

export const SHADE = /* glsl */ `uniform highp sampler2DShadow tShade; uniform mat4 uShade; uniform sampler2D tCover, tPalm; uniform vec4 uFrame;
float lit(vec3 p) {
  vec3 q = (uShade * vec4(p, 1.0)).xyz * 0.5 + 0.5; if (any(greaterThan(abs(q - 0.5), vec3(0.499)))) return 1.0;
  float s = 0.0, k = 1.3 / 2048.0;
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) s += texture(tShade, vec3(q.xy + (vec2(i, j) - 0.5) * k, q.z));
  return s / 4.0 * (1.0 - texture(tPalm, q.xy).r);
}
// How much foliage hangs in front of a place on the wall.
float cover(vec3 p) { return texture(tCover, (p.xy - uFrame.xy) / uFrame.zw).r; }
`
const WALL_FRAG = /* glsl */ `precision highp float; precision highp sampler2DShadow; in vec3 vP; in vec3 vN; flat in float vS; layout(location = 0) out vec4 o;
uniform sampler2D tC, tA, tN; ${LIGHT} ${SHADE}
bool same(ivec2 q) { vec4 n = texelFetch(tN, q, 0); return abs(n.w - vS) < 0.5 && dot(n.xyz, vN) > 0.6; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy); vec4 c = texelFetch(tC, at, 0), a = texelFetch(tA, at, 0);
  // At an edge the picture holds one of two surfaces. Each takes its own, and the edge comes out smooth.
  if (!same(at)) for (int i = 0; i < 4; i++) { ivec2 q = at + ivec2(i == 0 ? 1 : i == 1 ? -1 : 0, i == 2 ? 1 : i == 3 ? -1 : 0); if (same(q)) { a = texelFetch(tA, q, 0); c = texelFetch(tC, q, 0); break; } }
  float shut = vP.z > -0.55 && vP.y < 3.3 ? cover(vP + vec3(0.0, 0.02, 0.0)) * smoothstep(-0.12, 0.0, vP.z) : 0.0, s = vP.z < -3.0 ? 1.0 : c.a > 0.0 ? lit(vP + normalize(vN) * 0.004) : 0.0;
  // Under leaves the sky is mostly green.
  vec3 sky = a.rgb * mix(vec3(1.0), vec3(0.30, 0.36, 0.22), shut);
  o = vec4(c.rgb * SUNLIT * c.a * s + sky, 1.0);
}`
const SKY_FRAG = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform mat4 uInv; uniform vec3 uEye; ${NOISE} ${LIGHT}
void main() {
  vec4 a = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 d = normalize(a.xyz / a.w - uEye); vec3 c = heaven(d);
  vec2 q = d.xy / max(0.3, -d.z); float w = texture(tGrain, q * vec2(0.22, 0.60) + texture(tGrain, q * 0.3).xy * 0.14).x * 0.65 + texture(tGrain, q * vec2(0.9, 2.1) + 0.3).y * 0.35;
  c = mix(c, vec3(0.86, 0.90, 0.95), smoothstep(0.50, 0.78, w) * 0.5);
  // Hills, far off, blue with the air before them, and a nearer slope with olive trees standing in rows.
  float e = d.y / max(0.1, -d.z), x = d.x / max(0.1, -d.z), ahead = step(0.0, -d.z);
  for (int i = 0; i < 2; i++) { float k = float(i), top = 0.030 - 0.012 * k + 0.075 * texture(tGrain, vec2(x * (0.30 + 0.2 * k) + 0.37 + 0.3 * k, 0.6 + 0.2 * k)).x + 0.003 * texture(tGrain, vec2(x * 5.0, k)).y; vec3 g = mix(vec3(0.33, 0.47, 0.62), vec3(0.23, 0.35, 0.44), k); g *= 0.92 + 0.22 * smoothstep(0.35, 0.65, texture(tGrain, vec2(x * 1.3 - e * 2.0, e * 2.5)).x); c = mix(c, g, (1.0 - smoothstep(-0.0012, 0.0012, e - top)) * ahead); }
  float slope = -0.012 + 0.065 * texture(tGrain, vec2(x * 0.5, 0.2)).x - 0.06 * smoothstep(0.31, 0.36, x);
  vec3 field = mix(vec3(0.40, 0.36, 0.17), vec3(0.24, 0.30, 0.13), smoothstep(0.40, 0.60, texture(tGrain, vec2(x * 0.9 + e, e * 5.0)).x)); c = mix(c, mix(field, vec3(0.42, 0.54, 0.66), 0.22), (1.0 - smoothstep(-0.001, 0.001, e - slope)) * ahead);
  for (int j = 8; j >= 0; j--) {
    // Each row stands a little lower, a little nearer and a little larger.
    float k = float(j), big = 0.0052 + 0.0011 * (8.0 - k), base = slope - 0.004 - 0.0072 * (8.0 - k) * (1.0 + 0.05 * (8.0 - k)), q = x / (big * 2.7) + k * 0.43, id = floor(q), h = fract(sin(id * 12.9 + k * 78.2) * 43758.5), h2 = fract(h * 57.3); if (h2 < 0.25) continue;
    vec2 m = vec2((fract(q) - 0.5 - 0.3 * (h - 0.5)) * 2.7, (e - base) / big - 0.55); float n = texture(tGrain, vec2(x * 9.0, e * 9.0)).y - 0.5, l = length(m * vec2(1.0, 1.15)) + n * 0.55 + (texture(tGrain, vec2(x * 24.0, e * 24.0)).y - 0.5) * 0.7, on = (1.0 - smoothstep(0.62, 0.88, l * (0.85 + 0.4 * h2))) * ahead;
    float under = exp(-dot(m - vec2(0.5, -0.75), (m - vec2(0.5, -0.75)) * vec2(1.6, 14.0))); c = mix(c, vec3(0.13, 0.17, 0.13), under * 0.55 * ahead * step(e, slope)); c = mix(c, mix(mix(vec3(0.045, 0.085, 0.045), vec3(0.24, 0.29, 0.13), smoothstep(-0.5, 0.7, m.y * 0.8 - m.x * 0.7 + n * 2.2)), vec3(0.42, 0.54, 0.66), 0.10 + 0.012 * k), on);
  }
  // Cypresses, a street away: plumes of tufts, the sun on their left shoulders.
  for (int i = 0; i < 3; i++) {
    float z = -9.0 - float(i) * 2.5, t = (z - uEye.z) / d.z; vec3 p = uEye + d * t; float x0 = i == 0 ? 1.25 : i == 1 ? 2.15 : 0.35, top = i == 0 ? 3.5 : i == 1 ? 2.75 : 2.55, h = (top - p.y) / 2.2;
    vec4 a = texture(tGrain, p.xy * vec2(0.9, 0.45) + float(i) * 0.37), b = texture(tGrain, p.xy * vec2(2.6, 1.3)); vec4 t4 = texture(tGrain, vec2(p.x * 5.0 - p.y * 1.2 * sign(p.x - x0), p.y * 1.9) + a.xy * 0.2); float w = 0.36 * pow(clamp(h, 0.0, 1.0), 0.62) * (0.80 + 0.5 * a.y) + (b.y - 0.5) * 0.14 + (t4.y - 0.5) * 0.16, lean = (p.x - x0) / 0.36;
    float in_ = (1.0 - smoothstep(-0.012, 0.012, abs(p.x - x0) - w)) * step(0.0, h); vec3 g = mix(vec3(0.022, 0.050, 0.028), vec3(0.20, 0.25, 0.085), smoothstep(0.30, 0.85, b.x * 0.3 + b.y * 0.25 + t4.y * 0.45 - lean * 0.30)); c = mix(c, mix(g, vec3(0.40, 0.55, 0.75), 0.07 + 0.08 * float(i)), in_);
  }
  o = vec4(c, 1.0);
}`

export function createCourt(renderer: THREE.WebGLRenderer, geometry: THREE.BufferGeometry, shared: Record<string, THREE.IUniform>) {
  const half = THREE.HalfFloatType, near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }
  const place = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.FloatType, ...near })
  const coarse = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: THREE.FloatType, ...near }), bounce = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false, ...near })
  const face = new THREE.WebGLRenderTarget(4, 4, { count: 2, type: half, depthBuffer: false, ...near })
  const u: Record<string, THREE.IUniform> = {
    ...shared, uInv: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() },
    tP: { value: place.textures[0] }, tN: { value: place.textures[1] }, tB: { value: bounce.texture }, tBP: { value: coarse.textures[0] }, tC: { value: face.textures[0] }, tA: { value: face.textures[1] },
  }
  const mat = (vertexShader: string, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: u, ...more })
  const flat = { depthTest: false, depthWrite: false }
  const mats = { place: mat(PLACE_VERT, PLACE_FRAG), bounce: mat(FULL, BOUNCE, { ...flat, uniforms: { ...u, tP: { value: coarse.textures[0] }, tN: { value: coarse.textures[1] } } }), face: mat(FULL, FACE, flat), wall: mat(PLACE_VERT, WALL_FRAG), sky: mat(FULL.replace("0.0, 1.0)", "0.99999, 1.0)"), SKY_FRAG, { depthWrite: false }) }
  const cam = new THREE.Camera(), quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2)), walls = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, mats.place)
  quad.frustumCulled = walls.frustumCulled = false
  const quads = new THREE.Scene().add(quad), solo = new THREE.Scene().add(walls)
  const run = (scene: THREE.Scene, to: THREE.WebGLRenderTarget) => {
    renderer.setRenderTarget(to)
    renderer.setClearColor(0, 0)
    renderer.clear()
    renderer.render(scene, cam)
  }
  const wall = new THREE.Mesh(geometry, mats.wall), sky = new THREE.Mesh(quad.geometry, mats.sky)
  wall.renderOrder = 8
  sky.renderOrder = 9
  wall.frustumCulled = sky.frustumCulled = false
  return {
    wall,
    sky,
    passes: (): [THREE.Object3D | THREE.Material, THREE.Camera, THREE.WebGLRenderTarget][] => [[solo, cam, place], [mats.bounce, cam, bounce], [mats.face, cam, face]],
    settle(w: number, h: number, inv: THREE.Matrix4) {
      place.setSize(w, h)
      face.setSize(w, h)
      const [cw, ch] = [Math.ceil(w / 3), Math.ceil(h / 3)]
      coarse.setSize(cw, ch)
      bounce.setSize(cw, ch)
      u.uPx.value.set(1 / cw, 1 / ch)
      u.uInv.value.copy(inv)
      walls.material = mats.place
      run(solo, place)
      run(solo, coarse)
      quad.material = mats.bounce
      run(quads, bounce)
      quad.material = mats.face
      run(quads, face)
    },
    dispose() {
      for (const t of [place, coarse, bounce, face, quad.geometry, ...Object.values(mats)]) t.dispose()
    },
  }
}

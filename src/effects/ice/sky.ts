import * as THREE from "three"

/** Low and ahead, just out of the picture, so everything made of ice has the light behind it. */
export const SUN = new THREE.Vector3(0.3, 0.215, -0.93).normalize()
/** The sun's way on down once it is inside the ice. */
export const SUN_IN = SUN.clone().negate().divideScalar(1.31)
SUN_IN.y = -Math.sqrt(1 - SUN_IN.x ** 2 - SUN_IN.z ** 2)

export const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`

export const FULL_VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"

/** Bright light folded into 0..1, so that edges can be averaged without stepping. */
export const PACK = "vec4 pack(vec3 c) { c = max(c, vec3(0.0)); return vec4(c / (1.0 + max(c.r, max(c.g, c.b))), 1.0); }"

export const SKY = /* glsl */ `
const vec3 SUN = ${v3(SUN)};
vec3 sky(vec3 d) {
  float y = max(d.y, 0.0), s = max(dot(d, SUN), 0.0);
  vec3 c = mix(vec3(0.36, 0.58, 0.82), vec3(0.045, 0.17, 0.50), 1.0 - exp(-y * 4.6));
  c = mix(c, vec3(1.02, 0.80, 0.62), exp(-y * 13.0) * (0.10 + 0.90 * pow(s, 8.0)) * 0.85);
  return c + vec3(1.0, 0.88, 0.70) * (0.30 * pow(s, 20.0) + 1.3 * pow(s, 260.0) + 9.0 * pow(s, 4000.0));
}
// The far shore as something in the ice sees it.
vec3 room(vec3 d) {
  if (d.y > 0.0) return mix(vec3(0.37, 0.51, 0.67), sky(d), smoothstep(0.0, 0.16, d.y + 0.02 * sin(d.x * 21.0) + 0.012 * sin(d.x * 47.0)));
  return mix(vec3(0.37, 0.51, 0.67), vec3(0.03, 0.19, 0.25), smoothstep(0.0, 0.5, -d.y));
}
`

/** Four kinds of noise that repeat, made once: two broad, one creased, one fine. */
export const NOISE_FRAG = /* glsl */ `
varying vec2 vUv;
vec2 h2(vec2 p, float n, float k) { p = mod(p, n); vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973) + k * 0.137); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0; }
float g(vec2 p, float n, float k) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(dot(h2(i, n, k), f), dot(h2(i + vec2(1, 0), n, k), f - vec2(1, 0)), u.x), mix(dot(h2(i + vec2(0, 1), n, k), f - vec2(0, 1)), dot(h2(i + 1.0, n, k), f - 1.0), u.x), u.y);
}
float fbm(vec2 p, float n, float k) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * g(p * n, n, k + float(i)); n *= 2.0; a *= 0.5; } return s; }
void main() {
  float r = 0.0, a = 0.5, n = 5.0;
  for (int i = 0; i < 6; i++) { r += a * (1.0 - 2.0 * abs(g(vUv * n, n, 40.0 + float(i)))); n *= 2.0; a *= 0.5; }
  gl_FragColor = vec4(fbm(vUv, 4.0, 1.0) * 1.4 + 0.5, fbm(vUv, 4.0, 20.0) * 1.4 + 0.5, r, fbm(vUv, 32.0, 60.0) * 1.4 + 0.5);
}`
export const NOISE = "uniform sampler2D tN; vec4 nz(vec2 p) { return texture2D(tN, p); }"

/** How far up the painted shore reaches. */
const TOP = 0.26
/** And how far round, ahead of us: nobody looks back. */
const WIDE = 2.5
/** The mountains round the lake, looked at once: colour, and how much they cover. Kilometres. */
export const SHORE_FRAG = /* glsl */ `
${NOISE} ${SKY}
varying vec2 vUv;
float land(vec2 p, int fine) {
  float r = length(p);
  vec2 q = p + (nz(p * 0.02).xy - 0.5) * 5.0;
  float base = smoothstep(7.0, 15.0, r) * (0.35 + 0.65 * smoothstep(0.30, 0.72, nz(p * 0.011 + 0.31).x));
  float h = pow(max(texture2D(tN, q * 0.018).z, 0.0), 1.6) * 1.5;
  h += texture2D(tN, q * 0.055 + 0.4).z * 0.42;
  if (fine > 0) h += (texture2D(tN, q * 0.16 + 0.7).z * 0.17 + nz(q * 0.5).z * 0.06);
  return (h - 0.32) * 1.35 * base;
}
void main() {
  float az = (vUv.x - 0.5) * ${WIDE.toFixed(2)}, up = vUv.y * ${TOP.toFixed(3)} - 0.01;
  vec3 d = normalize(vec3(sin(az), up, -cos(az)));
  float t = 6.0; bool hit = false;
  for (int i = 0; i < 200; i++) {
    vec3 p = d * t; float h = land(p.xz, 1);
    if (p.y < h) { hit = true; break; }
    t += max(0.03, (p.y - h) * 0.32) + 0.02;
    if (t > 34.0) break;
  }
  vec3 air = sky(normalize(vec3(d.x, 0.035, d.z)));
  if (!hit) { gl_FragColor = vec4(air, 0.0); return; }
  vec2 p = d.xz * t; float e = 0.05;
  float h = land(p, 1);
  vec3 n = normalize(vec3(h - land(p + vec2(e, 0), 1), e, h - land(p + vec2(0, e), 1)));
  float lit = smoothstep(-0.1, 0.6, dot(n, SUN));
  vec3 snow = vec3(0.27, 0.40, 0.66) * (0.65 + 0.5 * n.y) + vec3(1.35, 1.12, 0.88) * lit;
  float rock = (1.0 - smoothstep(0.42, 0.62, n.y + (nz(p * 0.9).w - 0.5) * 0.5)) * smoothstep(0.1, 0.5, h);
  // A dark belt of larch along the foot.
  float wood = (1.0 - smoothstep(0.12, 0.45, h + (nz(p * 0.7).x - 0.5) * 0.6));
  vec3 c = mix(snow, vec3(0.10, 0.13, 0.20) + 0.25 * lit, rock * 0.75);
  c = mix(c, vec3(0.07, 0.12, 0.19), wood * 0.45 * smoothstep(0.3, 0.7, nz(vec2(az * 9.0, h * 2.0)).w));
  c = mix(air, c, exp(-t * 0.032) * smoothstep(-0.05, 0.75, h + 0.10));
  gl_FragColor = vec4(c, 1.0);
}`

/** What stands behind everything. `uFlip` is -1 while the ice's mirror is drawn. */
export const BACK_VERT = /* glsl */ `
uniform mat4 uRay; varying vec3 vD;
void main() { vec4 p = uRay * vec4(position.xy, 1.0, 1.0); vD = p.xyz / p.w - cameraPosition; gl_Position = vec4(position.xy, 1.0, 1.0); }`
export const BACK_FRAG = /* glsl */ `
${PACK} ${SKY} ${NOISE}
uniform sampler2D tShore; uniform float uFlip; uniform float uTime; varying vec3 vD;
void main() {
  vec3 d = normalize(vD); d.y *= uFlip;
  vec3 c = sky(d);
  // High thin cloud, combed one way.
  if (d.y > 0.01) {
    vec2 q = d.xz / (d.y + 0.12);
    q = vec2(q.x * 0.8 + q.y * 0.3, q.y - q.x * 0.35);
    float w = nz(q * vec2(0.022, 0.10) + vec2(uTime * 0.0004, 0.0)).x * 0.6 + nz(q * vec2(0.05, 0.31) + 0.3).y * 0.4;
    c = mix(c, vec3(1.0, 0.97, 0.95) * (0.85 + 0.8 * pow(max(dot(d, SUN), 0.0), 8.0)), smoothstep(0.50, 0.78, w) * 0.6 * smoothstep(0.01, 0.12, d.y));
  }
  c += vec3(60.0, 52.0, 40.0) * smoothstep(0.99988, 0.99999, dot(d, SUN));
  vec2 uv = vec2(clamp(atan(d.x, -d.z) / ${WIDE.toFixed(2)} + 0.5, 0.001, 0.999), (d.y / length(d.xz) + 0.01) / ${TOP.toFixed(3)});
  if (uv.y < 1.0) { vec4 m = textureLod(tShore, vec2(uv.x, max(uv.y, 0.042)), 0.0); c = mix(c, m.rgb, m.a); }
  gl_FragColor = pack(c);
}`

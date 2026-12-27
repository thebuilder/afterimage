import * as THREE from "three"
import { NOISE, v3 } from "../ice/sky"

/**
 * Light in the pond. Everything is in metres and the water's surface is y = 0.
 * Whatever the sun touches is looked up by where its ray came in through the
 * surface, so the shade of the trees, the shadows and the net of light all lie
 * in one flat picture and fall on fish and stones alike.
 */
const SUN = new THREE.Vector3(-0.44, 0.83, -0.34).normalize()
/** The way back to the sun once under water. */
const RAY = new THREE.Vector3(SUN.x / 1.33, 0, SUN.z / 1.33)
RAY.y = Math.sqrt(1 - RAY.x ** 2 - RAY.z ** 2)

/** How far down the net of light is worked out for. */
export const FOCUS = 0.62
/** Joints in a koi's spine, a tenth of its length apart. */
export const JOINTS = 13

export const FIELD = /* glsl */ `
uniform vec4 uField;
const vec3 SUN = ${v3(SUN)};
const vec3 RAY = ${v3(RAY)};
vec2 onField(vec2 p) { return (p - uField.xy) * uField.zw + 0.5; }
/** Where the sun's ray through here came in. */
vec2 entry(vec3 p) { return p.xz - RAY.xz / RAY.y * p.y; }
`

export const LIGHT = /* glsl */ `
${NOISE} ${FIELD}
uniform sampler2D tSurf; uniform sampler2D tCaus; uniform sampler2D tCast;
uniform float uTime; uniform float uLight; uniform vec4 uPool; uniform vec4 uCorner;
const vec3 SUNLIGHT = vec3(2.30, 2.05, 1.66);
const vec3 SKYLIGHT = vec3(0.17, 0.225, 0.235);
/** What a metre of this water takes out of light, and the green it gives back. */
const vec3 SOAK = vec3(0.62, 0.40, 0.50);
const vec3 MURK = vec3(0.0060, 0.0195, 0.0175);

/** Sun through the trees: one broad pool where the fish are, broken at its edges by leaves. */
float shade(vec2 q) {
  vec2 sway = vec2(sin(uTime * 0.31), cos(uTime * 0.23)) * 0.018;
  float n = (nz(q * 0.13 + 0.21 + sway * 0.2).x - 0.5) * 1.5 + (nz(q * 0.42 + sway).y - 0.5) * 0.8 + (nz(q * 1.25 - sway * 2.0).x - 0.5) * 0.34;
  vec2 o = (q - uPool.xy) / uPool.zw;
  // Deep shade where the name stands.
  vec2 k = (q - uCorner.xy) / uCorner.zw;
  return smoothstep(-0.16, 0.26, 0.52 - dot(o, o) * 0.62 + n - 1.1 * exp(-dot(k, k)));
}
/** What floats or swims above this point and keeps the sun off it. */
float covered(vec3 p, float bias) {
  vec2 q = entry(p);
  float r = 0.004 + 0.028 * clamp(-p.y, 0.0, 1.0);
  float s = 0.0;
  for (int i = 0; i < 16; i++) {
    float f = (float(i) + 0.5) / 16.0, a = float(i) * 2.39996;
    float h = textureLod(tCast, onField(q + vec2(cos(a), sin(a)) * sqrt(f) * r), 0.0).x;
    s += smoothstep(bias, bias + 0.02, h - p.y);
  }
  return s / 16.0;
}
/** Someone swimming close above keeps the sky off too, straight down. */
float beneath(vec3 p) {
  float s = 0.0;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, a = float(i) * 2.39996, y = p.y + 0.05 + 0.11 * fract(f * 5.0 + 0.1);
    float h = textureLod(tCast, onField(entry(vec3(p.x, y, p.z)) + vec2(cos(a), sin(a)) * sqrt(f) * 0.055), 0.0).x;
    s += smoothstep(0.035, 0.06, h - p.y) * (1.0 - smoothstep(0.20, 0.30, h - p.y));
  }
  return smoothstep(0.0, 0.55, s / 14.0);
}
vec3 net(vec3 p) {
  float k = clamp(-p.y / ${FOCUS.toFixed(2)}, 0.0, 1.25);
  vec2 uv = onField(entry(p)), e = uField.zw * 0.0009;
  float lod = 0.7 - 0.7 * min(k, 1.0);
  vec3 c = vec3(textureLod(tCaus, uv - e, lod).x, textureLod(tCaus, uv, lod).x, textureLod(tCaus, uv + e, lod).x);
  return mix(vec3(1.0), c, smoothstep(0.02, 0.50, k) * 0.95);
}
/** Sunlight that gets to a point in the water. The last number is how much of it a shadow keeps off. */
vec3 sunAt(vec3 p, float bias, float dark) {
  return SUNLIGHT * uLight * (0.07 + 0.93 * shade(entry(p))) * (1.0 - dark * covered(p, bias)) * net(p) * exp(SOAK * p.y * 1.1);
}
vec3 sunAt(vec3 p, float bias) { return sunAt(p, bias, 0.86); }
vec3 skyAt(vec3 p) { return SKYLIGHT * (0.45 + 0.55 * uLight) * exp(SOAK * p.y * 0.9) * (0.55 + 0.45 * shade(p.xz)); }
/** Seen through the water that lies over it. */
vec3 through(vec3 c, vec3 p, float thick) {
  float d = max(-p.y, 0.0) * 1.12 * thick;
  float lit = 0.30 + 0.70 * shade(p.xz + RAY.xz * 0.2);
  return c * exp(-SOAK * d) + MURK * (0.4 + 0.6 * uLight) * lit * (1.0 - exp(-2.3 * d));
}
`

/** A koi's own frame anywhere along it: `a` is 0 at the nose, 1 at the tip of its tail. */
export const SPINE = /* glsl */ `
uniform vec4 uSpine[${JOINTS}]; uniform float uL;
vec4 joint(int i) {
  if (i < 0) return 2.0 * uSpine[0] - uSpine[1];
  if (i > ${JOINTS - 1}) return 2.0 * uSpine[${JOINTS - 1}] - uSpine[${JOINTS - 2}];
  return uSpine[i];
}
void bones(float a, out vec3 c, out vec3 t, out vec3 up, out vec3 side) {
  float x = a * 10.0;
  float i = clamp(floor(x), 0.0, ${(JOINTS - 2).toFixed(1)}), f = clamp(x - i, 0.0, 1.0);
  int k = int(i);
  vec4 p0 = joint(k - 1), p1 = joint(k), p2 = joint(k + 1), p3 = joint(k + 2);
  vec4 m1 = 0.5 * (p2 - p0), m2 = 0.5 * (p3 - p1);
  float f2 = f * f, f3 = f2 * f;
  vec4 p = p1 * (2.0 * f3 - 3.0 * f2 + 1.0) + m1 * (f3 - 2.0 * f2 + f) + p2 * (3.0 * f2 - 2.0 * f3) + m2 * (f3 - f2);
  vec4 d = (p2 - p1) * 6.0 * (f - f2) + m1 * (3.0 * f2 - 4.0 * f + 1.0) + m2 * (3.0 * f2 - 2.0 * f);
  t = normalize(d.xyz);
  c = p.xyz + t * (x - i - f) * 0.1 * uL;
  vec3 s = normalize(cross(t, vec3(0.0, 1.0, 0.0)));
  vec3 u = cross(s, t);
  up = u * cos(p.w) + s * sin(p.w);
  side = s * cos(p.w) - u * sin(p.w);
}
`

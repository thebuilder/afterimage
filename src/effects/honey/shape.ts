import { NOISE_GLSL } from "./noise"

/**
 * The breakfast, as heights. Everything on the table that honey can run over
 * (two waffles, the plate, the cloth) is one height field over a square of
 * DOMAIN centimetres, so the honey, the light and the picture all agree on
 * where the surface is.
 */
export const DOMAIN = 32
/** Top of the stack, cm above the cloth. */
export const TOP = 5.75

/** Berries: x, z, radius, height of the centre. The first RASP are raspberries. */
export const RASP = 5
const onPlate = (x: number, z: number, r: number): [number, number, number, number] => {
  const k = Math.min(1, Math.max(0, (Math.hypot(x, z) - 7.6) / 3.2))
  return [x, z, r, 0.93 + 0.8 * k * k * (3 - 2 * k) + r * 0.94]
}
export const BERRIES: [number, number, number, number][] = [
  [2.7, -3.0, 1.02, 6.33],
  [4.5, -1.55, 0.98, 6.28],
  [4.35, -4.2, 0.95, 6.22],
  onPlate(8.3, 2.3, 1.0),
  onPlate(-8.0, -2.0, 0.96),
  [2.75, -5.0, 0.74, 6.15],
  [5.3, -2.95, 0.7, 6.15],
  [1.2, -4.35, 0.68, 5.95],
  [3.35, -1.5, 0.72, 6.2],
  onPlate(8.0, 4.9, 0.78),
  onPlate(9.3, 0.4, 0.66),
  onPlate(-8.1, -3.75, 0.72),
  [-12.6, 1.6, 0.72, 0.7],
  [-14.0, 0.5, 0.76, 0.74],
]

export const SHAPE_GLSL = /* glsl */ `
#define DOM ${DOMAIN.toFixed(1)}
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, c * p.y - s * p.x); }
vec2 upperP(vec2 p) { return rot(p - vec2(0.2, -0.2), 0.15); }
vec2 lowerP(vec2 p) { return rot(p - vec2(-0.1, 0.15), 0.07) * 0.955; }
float box(vec2 p, float b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
// Pressed in a little beside every pocket, as the iron leaves it.
float notch(vec2 p) { float t = abs(p.x) > abs(p.y) ? p.y : p.x; return 0.17 * smoothstep(-0.55, 0.75, cos(t * 2.95)); }
float outline(vec2 p, float seed) { return box(p, 5.98, 0.9) + notch(p) * (seed < 5.0 ? 0.35 : 1.0) + (vn(p * 0.9 + seed) - 0.5) * 0.34 + (vn(p * 3.1 + seed) - 0.5) * 0.08; }
// Distance to the nearest pocket's edge, negative inside it.
float pocket(vec2 p) {
  vec2 c = clamp(floor(p / 2.13 + 0.5), -2.0, 2.0);
  vec2 q = p - c * 2.13;
  return box(q, 0.80 + 0.05 * h21(c + 7.0), 0.24) + (vn(p * 2.3) - 0.5) * 0.10;
}
float waffle(vec2 p, float seed) {
  float d = outline(p, seed);
  if (d > 0.0) return 0.0;
  float e = clamp(-d / 0.62, 0.0, 1.0);
  float edge = pow(1.0 - pow(1.0 - e, 1.7), 0.62);
  float k = pocket(p);
  float h = 2.42 * edge;
  h -= 1.38 * smoothstep(0.03, -0.36, k);
  // Ridges are baked slightly domed, and nothing about batter is flat.
  h -= 0.10 * smoothstep(0.3, 0.0, k) * step(0.0, k);
  h += (vn(p * 1.1 + seed) - 0.5) * 0.16 + (vn(p * 3.7 + seed) - 0.5) * 0.07 + (vn(p * 9.0) - 0.5) * 0.03;
  return h;
}
float plate(vec2 p) {
  float r = length(p);
  float y = 0.95 + 0.8 * smoothstep(7.6, 10.8, r) + 0.012 * sin(r * 7.0) * smoothstep(10.8, 8.0, r);
  return y * (1.0 - smoothstep(10.75, 11.2, r) * smoothstep(10.75, 11.2, r));
}
float dish(vec2 p) {
  float y = plate(p);
  float a = waffle(lowerP(p), 3.0); if (a > 0.0) y = max(y, 0.98 + a);
  float b = waffle(upperP(p), 11.0); if (b > 0.0) y = max(y, 3.32 + b);
  return y;
}
`

/** r: what the honey stands on, berries included. g: the same without berries. */
export const BASE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec4 uBerry[${BERRIES.length}];
${NOISE_GLSL}
${SHAPE_GLSL}
void main() {
  vec2 p = (vUv - 0.5) * DOM;
  float y = dish(p), b = y;
  for (int i = 0; i < ${BERRIES.length}; i++) {
    vec2 q = p - uBerry[i].xy; float r = uBerry[i].z * 0.97; float d2 = r * r - dot(q, q);
    if (d2 > 0.0) b = max(b, uBerry[i].w + sqrt(d2));
  }
  // b: how level the ground is, 1 flat, near 0 on a wall.
  vec2 g = vec2(dish(p + vec2(0.06, 0.0)) - dish(p - vec2(0.06, 0.0)), dish(p + vec2(0.0, 0.06)) - dish(p - vec2(0.0, 0.06))) / 0.12;
  gl_FragColor = vec4(b, y, 1.0 / sqrt(1.0 + dot(g, g)), 1.0);
}
`

/** The same field ready to look up: height, slope, and how open to the sky it is. */
export const BAKE_FRAG = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tBase; uniform float uN;
float H(vec2 uv) { return texelFetch(tBase, ivec2(clamp(uv, 0.0, 0.9999) * uN), 0).r; }
float G(ivec2 c) { return texelFetch(tBase, clamp(c, ivec2(0), ivec2(uN) - 1), 0).g; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  float dx = ${DOMAIN.toFixed(1)} / uN;
  // Rounded by a hair, so no wall climbs in stairs.
  float y = 0.0, gx = 0.0, gz = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    float w = (i == 0 ? 6.0 : abs(i) == 1 ? 4.0 : 1.0) * (j == 0 ? 6.0 : abs(j) == 1 ? 4.0 : 1.0) / 256.0;
    float g = G(c + ivec2(i, j)); y += w * g; gx += w * g * float(i); gz += w * g * float(j);
  }
  gx /= dx; gz /= dx;
  float open = 0.0;
  for (int i = 0; i < 16; i++) {
    float a = (float(i) + 0.5) * 0.3927; vec2 d = vec2(cos(a), sin(a));
    float m = 0.0;
    for (int k = 1; k <= 14; k++) { float s = 0.05 * float(k * k) * 0.55 + 0.05; m = max(m, (H(vUv + d * s / ${DOMAIN.toFixed(1)}) - y) / s); }
    open += 1.0 - m / sqrt(1.0 + m * m);
  }
  gl_FragColor = vec4(y, gx, gz, open / 16.0);
}
`

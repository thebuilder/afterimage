/** Wind-packed snow with the sun behind it: blue where it is turned away, warm on the crests, a few grains alight. */
export const SNOW = /* glsl */ `
vec3 snowy(vec3 p, vec3 n, float lit, vec3 view) {
  float s = dot(n, SUN);
  vec3 c = vec3(0.30, 0.45, 0.70) * (0.62 + 0.38 * n.y);
  // The open sky behind us is brighter than the hill beside.
  c *= 0.74 + 0.48 * dot(n, vec3(-0.52, 0.62, 0.59));
  c += vec3(1.75, 1.45, 1.10) * lit * (smoothstep(-0.08, 0.75, s) * 0.95);
  // Light that comes through a thin edge.
  c += vec3(0.42, 0.52, 0.58) * lit * pow(max(dot(view, SUN), 0.0), 4.0) * 0.35;
  float px = length(fwidth(p.xz));
  vec2 g = floor(p.xz * 260.0);
  float k = fract(sin(dot(g, vec2(12.9898, 78.233))) * 43758.5453);
  c += vec3(2.2, 2.0, 1.8) * step(0.9965, k) * lit * (1.0 - smoothstep(0.0015, 0.006, px)) * step(0.5, fract(k * 911.0 + dot(view, vec3(9.0, 5.0, 7.0))));
  return c;
}
// How deep the snow lies on the open ice, drawn out along the wind. Below nothing there is none.
float drift(vec2 p) {
  vec2 q = vec2(p.x * 0.94 + p.y * 0.34, p.y * 0.94 - p.x * 0.34);
  float big = texture2D(tN, q * vec2(0.021, 0.050) + vec2(0.13, 0.42)).x;
  float mid = texture2D(tN, q * vec2(0.085, 0.24) + 0.37).y;
  float fine = texture2D(tN, q * vec2(0.40, 1.15) + 0.11).x;
  // Swept clean in front of us, more of it further out.
  float clear = 0.17 * exp(-dot((p - vec2(-0.3, -3.2)) * vec2(0.30, 0.34), (p - vec2(-0.3, -3.2)) * vec2(0.30, 0.34)));
  clear += 0.30 * exp(-dot(p - vec2(-1.5, -1.5), p - vec2(-1.5, -1.5)) * 0.9);
  float r = length(p);
  return big * 0.62 + mid * 0.38 + (fine - 0.5) * 0.04 + (nz(p * 1.3).z - 0.59) * 0.075 + (nz(p * 2.7).w - 0.5) * 0.05 + (nz(p * 6.1).z - 0.59) * 0.04 - 0.575 - clear + 0.05 * smoothstep(12.0, 60.0, r);
}
`

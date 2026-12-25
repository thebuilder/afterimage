/**
 * GLSL shared by every part of the reef: where the surface is, which way the
 * sun comes down, the caustic net it throws on everything below, the colour
 * of the water in any direction, and the pattern of the shafts. The sand, the
 * rocks, the grass, the fish, the beams in the water and the fog all ask the
 * same functions, so a bright web on the sand sits under the shaft that makes
 * it and the water fades to the colour the fog has.
 */

/** Height of the water surface (metres above the sand). */
export const SURF = 10.5

export const WATER_GLSL = /* glsl */ `
#define SURF ${SURF.toFixed(2)}
uniform vec3 uSun;
uniform float uTime;
uniform float uLight;

// The sea in a direction: dark below, lit teal above, a glow toward the sun.
vec3 waterCol(vec3 rd) {
  float up = rd.y;
  vec3 deep = vec3(0.0006, 0.007, 0.016);
  vec3 mid = vec3(0.0010, 0.034, 0.085);
  vec3 hi = vec3(0.008, 0.125, 0.20);
  vec3 c = mix(deep, mid, smoothstep(-0.55, 0.1, up));
  c = mix(c, hi, smoothstep(0.05, 0.95, up));
  float s = max(dot(rd, -uSun), 0.0);
  c += vec3(0.03, 0.15, 0.17) * pow(s, 10.0) * uLight;
  return c * (0.75 + 0.25 * uLight);
}

// Where the sun ray through p left the surface (xz).
vec2 toSurface(vec3 p) {
  vec3 l = -uSun;
  return p.xz + l.xz * ((SURF - p.y) / l.y);
}

// The bright net of focused light under moving waves.
float causticNet(vec2 uv, float t) {
  vec2 p = mod(uv * 6.2831853, 6.2831853) - 250.0;
  vec2 i = p;
  float c = 1.0;
  const float inten = 0.005;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 4.0;
  c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}

// Caustic light reaching a point under water: a multiplier on the sun, mean
// about one. Fine nets fade to their mean below their pixel footprint.
float caustic(vec3 wp) {
  vec2 q = toSurface(wp) * 0.3;
  float fw = length(fwidth(q));
  float c = causticNet(q, uTime * 0.55);
  float c2 = causticNet(q * 0.63 + 3.1, uTime * 0.4 + 1.7);
  float k = 0.5 * c + 0.5 * c2;
  k = mix(k, 0.11, smoothstep(0.05, 0.22, fw));
  // The net is sharpest a few metres under the surface and blurs with depth.
  float depth = SURF - wp.y;
  float con = mix(1.0, 0.55, smoothstep(4.0, 12.0, depth));
  return mix(1.0, 0.25 + 8.0 * k, con);
}

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}

// Shafts: the light let through by the surface, seen as streaks in the water.
float shaftPattern(vec3 p) {
  vec2 q = toSurface(p);
  float n = vnoise(q * 0.45 + vec2(uTime * 0.05, uTime * 0.03)) * 0.5 + vnoise(q * 1.1 - vec2(uTime * 0.07, -uTime * 0.04)) * 0.3 + vnoise(q * 2.7 + vec2(uTime * 0.09, 3.0)) * 0.2;
  return pow(smoothstep(0.50, 0.82, n), 1.8) * 2.0;
}
`

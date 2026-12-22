import { NOISE_GLSL } from "./noise"

/**
 * The valley outside the cave: limestone towers under rainforest, a river,
 * morning haze. It is drawn once, in tiles, into a texture that the water
 * refracts and the wet rock reflects. A height map comes first, so the march
 * reads one texel a step instead of the whole landscape formula.
 */

// The rectangle on the mouth's plane (z = 0) that the picture covers, seen from EYE.
export const BG_RECT = { x: -9.5, y: -1.8, w: 19, h: 9.5 }
export const EYE = [0, 2.1, 11] as const

export const HEIGHT_FRAG = /* glsl */ `
varying vec2 vUv;
${NOISE_GLSL}
float riverX(float z) { return 70.0 * sin(z * 0.0038 + 0.5) + 34.0 * sin(z * 0.0091 + 1.0) + 40.0; }
float towers(vec2 p, float size, float seed) {
  float best = 0.0;
  vec2 w = p + (vec2(fbm(p * 0.012 + seed), fbm(p * 0.012 + seed + 31.0)) - 0.5) * 90.0;
  vec2 c = floor(w / size);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(float(i), float(j));
    vec2 o = (g + 0.2 + 0.6 * vec2(h21(g + seed), h21(g + seed + 5.3))) * size;
    float r = size * (0.24 + 0.2 * h21(g + seed + 9.1));
    float clear = smoothstep(r * 0.9, r * 1.4, abs(o.x - riverX(o.y))) * smoothstep(-170.0, -330.0, o.y);
    float d = length(w - o) / r;
    float t = 1.0 - smoothstep(0.35, 1.0, d);
    t = mix(t, sqrt(max(1.0 - d * d, 0.0)), 0.35);
    best = max(best, t * clear * size * (0.45 + 0.65 * h21(g + seed + 2.7)));
  }
  return best;
}
void main() {
  vec2 p = vec2((vUv.x - 0.5) * 2600.0, -vUv.y * 3400.0);
  float d = abs(p.x - riverX(p.y));
  float bank = smoothstep(40.0 + 16.0 * vn(p * 0.02), 150.0, d);
  float h = -114.0 + smoothstep(34.0, 58.0, d) * 7.0 + bank * 26.0 * fbm(p * 0.01) + smoothstep(90.0, 900.0, d) * 60.0;
  h += max(towers(p, 330.0, 1.0), towers(p + 140.0, 210.0, 7.0) * 0.9) * (0.9 + 0.25 * fbm(p * 0.03));
  h += bank * (fbm(p * 0.05) - 0.5) * 16.0;
  h += smoothstep(1500.0, 3200.0, -p.y) * 90.0 * fbm(p * 0.004);
  gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
}
`

export const VALLEY_FRAG = /* glsl */ `
uniform sampler2D tHeight; uniform vec3 uSun; uniform vec4 uRect; uniform vec3 uEye;
varying vec2 vUv;
${NOISE_GLSL}
float ground(vec2 p) { return texture2D(tHeight, vec2(p.x / 2600.0 + 0.5, -p.y / 3400.0)).r; }
// Rounded crowns, one tree a cell: height and which tree.
vec2 canopy(vec2 p, float cell) {
  vec2 q = p / cell; vec2 c = floor(q); vec2 best = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = c + vec2(float(i), float(j));
    vec2 o = g + 0.15 + 0.7 * vec2(h21(g), h21(g + 17.0));
    float r = 0.55 + 0.4 * h21(g + 41.0);
    float d = length(q - o) / r;
    float h = sqrt(max(1.0 - d * d, 0.0)) * (0.55 + 0.6 * h21(g + 23.0));
    if (h > best.x) best = vec2(h, h21(g + 77.0));
  }
  return best;
}
const float RIVER = -110.5;
float map(vec2 p) {
  float h = ground(p);
  float t = canopy(p, 11.0).x * 10.0 + canopy(p + 40.0, 4.7).x * 2.6;
  t += (vn(p * 0.9) - 0.5) * 2.2 + (vn(p * 2.3) - 0.5) * 1.1;
  return h + t * smoothstep(RIVER, RIVER + 5.0, h);
}
vec3 sky(vec3 d) {
  float mu = max(dot(d, uSun), 0.0);
  float t = max(d.y, 0.0);
  vec3 c = mix(vec3(0.72, 0.82, 0.90), vec3(0.10, 0.30, 0.72), pow(t, 0.5));
  vec2 q = d.xz / (d.y + 0.16);
  float cl = fbm(q * 1.5 + 3.0) * 0.65 + fbm(q * 5.0) * 0.35;
  float k = smoothstep(0.52, 0.76, cl);
  c = mix(c, vec3(1.25, 1.2, 1.12) * (1.08 - 0.45 * smoothstep(0.55, 0.85, cl)), k * 0.8 * smoothstep(0.0, 0.1, t));
  return c + vec3(1.0, 0.86, 0.62) * (pow(mu, 6.0) * 0.3 + pow(mu, 40.0) * 0.8);
}
void main() {
  vec3 d = normalize(vec3(uRect.xy + vUv * uRect.zw, 0.0) - uEye);
  float t = 30.0; float hit = 0.0; float tp = t;
  for (int i = 0; i < 420; i++) {
    vec3 p = d * t;
    if (p.y > 330.0 && d.y > 0.0) break;
    if (t > 3300.0) break;
    float g = ground(p.xz);
    float h = p.y - g;
    if (h < 15.0) h = p.y - max(map(p.xz), RIVER);
    if (h < 0.0006 * t) { hit = 1.0; break; }
    tp = t;
    t += clamp(h * 0.32, 0.12 + t * 0.0005, 40.0);
  }
  vec3 col = sky(d);
  float dist = 3300.0;
  if (hit > 0.5) {
    for (int i = 0; i < 6; i++) { float m = 0.5 * (tp + t); vec3 p = d * m; if (p.y < max(map(p.xz), RIVER)) t = m; else tp = m; }
    dist = t;
    vec3 p = d * t;
    float g = ground(p.xz);
    float e = 0.25 + t * 0.0011;
    float h0 = map(p.xz);
    vec3 n = normalize(vec3(h0 - map(p.xz + vec2(e, 0.0)), e, h0 - map(p.xz + vec2(0.0, e))));
    float ge = 7.0;
    vec3 gn = normalize(vec3(g - ground(p.xz + vec2(ge, 0.0)), ge, g - ground(p.xz + vec2(0.0, ge))));
    // The towers and the hills shade one another.
    float sh = 1.0;
    for (int i = 1; i <= 36; i++) {
      float s = 5.0 + float(i * i) * 0.45;
      vec3 q = p + uSun * s;
      sh = min(sh, 0.5 + 0.5 * clamp((q.y - ground(q.xz) - 7.0) / (s * 0.06 + 2.0), -1.0, 1.0));
    }
    vec3 sunC = vec3(3.1, 2.65, 1.95) * sh;
    if (h0 < RIVER) {
      vec2 w = p.xz * vec2(0.5, 0.12);
      vec3 rn = normalize(vec3((vn(w * 2.0) - 0.5) * 0.09, 1.0, (vn(w * 2.0 + 9.0) - 0.5) * 0.09));
      vec3 r = reflect(d, rn);
      float f = 0.03 + 0.97 * pow(1.0 - max(dot(-d, rn), 0.0), 5.0);
      // What stands on the far bank darkens the reflection.
      float block = 0.0;
      for (int i = 1; i <= 14; i++) { vec3 q = p + r * float(i * i) * 2.2; block = max(block, smoothstep(-3.0, 8.0, ground(q.xz) + 9.0 - q.y)); }
      col = mix(vec3(0.045, 0.15, 0.13) * (0.5 + 0.6 * sh), mix(sky(r), vec3(0.05, 0.08, 0.04), block), clamp(f * 1.4 + 0.12, 0.0, 1.0));
      col += sunC * pow(max(dot(r, uSun), 0.0), 60.0) * 1.2;
    } else {
      vec2 tr = canopy(p.xz, 11.0);
      // On steep ground the trees are laid out on the slope itself, or their crowns would smear down it.
      vec2 wq = abs(gn.x) > abs(gn.z) ? p.zy : p.xy;
      float steep = smoothstep(0.12, 0.3, 1.0 - gn.y);
      vec2 crown = canopy(wq, 7.5);
      float ce = 0.5 + t * 0.0008;
      vec2 cg = vec2(canopy(wq + vec2(ce, 0.0), 7.5).x, canopy(wq + vec2(0.0, ce), 7.5).x) - crown.x;
      vec3 cn = abs(gn.x) > abs(gn.z) ? vec3(0.0, cg.y, cg.x) : vec3(cg.x, cg.y, 0.0);
      cn = normalize(gn + vec3(0.0, 0.35, 0.0) - cn * (3.0 / ce));
      n = normalize(mix(n, cn, steep));
      tr = mix(tr, crown, step(0.5, steep));
      vec3 leaf = mix(vec3(0.045, 0.085, 0.018), vec3(0.12, 0.15, 0.028), tr.y);
      leaf = mix(leaf, vec3(0.03, 0.07, 0.03), step(0.72, fract(tr.y * 7.3)));
      leaf *= 0.7 + 0.6 * mix(vn(p.xz * 1.7), vn(wq * 1.5), steep);
      float open = mix(smoothstep(0.0, 9.0, h0 - g), smoothstep(0.1, 0.8, crown.x), steep);
      float slope = 1.0 - gn.y;
      float bare = smoothstep(0.5, 0.68, slope + (vn(p.xy * vec2(0.05, 0.03) + p.z * 0.05) - 0.5) * 0.5);
      vec3 stone = mix(vec3(0.30, 0.27, 0.22), vec3(0.13, 0.12, 0.10), vn(vec2((p.x + p.z) * 0.35, p.y * 0.05)));
      stone = mix(stone, vec3(0.42, 0.30, 0.17), 0.5 * smoothstep(0.55, 0.8, vn(vec2(p.x + p.z, p.y) * 0.06)));
      // Beds and joints in the limestone, and ledges where bushes hold on.
      float beds = vn(vec2(p.y * 0.16 + vn(p.xz * 0.03) * 3.0, 3.0)) * 0.6 + vn(vec2(p.y * 0.5, (p.x + p.z) * 0.03)) * 0.4;
      float joint = 1.0 - abs(vn(vec2((p.x - p.z) * 0.13 + p.y * 0.01, p.y * 0.012)) * 2.0 - 1.0);
      stone *= (0.35 + 1.3 * beds) * (1.0 - 0.6 * smoothstep(0.8, 0.98, joint));
      bare *= 1.0 - 0.85 * smoothstep(0.5, 0.6, vn(vec2((p.x + p.z) * 0.05, p.y * 0.09)) * 0.7 + crown.x * 0.25);
      leaf *= 0.45 + 1.1 * smoothstep(0.25, 0.75, mix(vn(p.xz * 0.55), vn(wq * 0.6), steep) * 0.6 + mix(vn(p.xz * 2.6), vn(wq * 2.2), steep) * 0.4);
      vec3 nn = normalize(mix(n, gn, bare * 0.6));
      float ndl = max(dot(nn, uSun), 0.0);
      vec3 alb = mix(leaf, stone, bare);
      float ao = mix(0.35 + 0.65 * open, 0.85, bare);
      col = alb * (sunC * ndl + vec3(0.42, 0.56, 0.75) * (0.55 + 0.45 * nn.y) * ao);
      // Leaves let the light behind them through.
      col += leaf * sunC * (1.0 - bare) * pow(max(dot(d, uSun), 0.0), 2.0) * 0.55 * ao * vec3(1.3, 1.25, 0.5);
    }
  }
  // Haze: thicker low down, warm toward the sun.
  float mu = max(dot(d, uSun), 0.0);
  vec3 hz = mix(vec3(0.42, 0.60, 0.76), vec3(0.98, 0.86, 0.64), pow(mu, 3.0));
  float yy = d.y * dist;
  float low = exp(-clamp((yy + 112.0) / 42.0, 0.0, 9.0));
  float f = 1.0 - exp(-pow(dist / 2700.0, 1.25) - dist * low / 2600.0);
  if (hit > 0.5) col = mix(col, hz, clamp(f, 0.0, 0.93));
  // Another fall, far off, coming down the big wall.
  vec2 Q = uRect.xy + vUv * uRect.zw;
  float fy = clamp((3.22 - Q.y) / 1.05, 0.0, 1.0);
  float fx = Q.x - 1.86 - 0.02 * sin(Q.y * 9.0);
  float thread = (1.0 - smoothstep(0.3, 1.0, abs(fx) / (0.012 + 0.03 * fy))) * smoothstep(3.24, 3.18, Q.y) * smoothstep(2.12, 2.3, Q.y);
  col = mix(col, vec3(1.0, 0.98, 0.92), thread * (0.55 + 0.45 * vn(Q * vec2(70.0, 14.0))));
  col = mix(col, vec3(0.9, 0.9, 0.85), 0.5 * exp(-dot(vec2(fx, (Q.y - 2.27) * 1.2), vec2(fx, (Q.y - 2.27) * 1.2)) * 60.0) * step(0.5, hit));
  gl_FragColor = vec4(col, dist / 3300.0);
}
`

import * as THREE from "three"
import { breathe, meanwhile } from "@/lib/breathe"
import { compileAhead, openRenderer, pen, type Pass } from "../three/ahead"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"

/**
 * Daybreak. Drifting in a hot-air balloon over a valley of eroded tuff
 * canyons just after sunrise, mist lying in the valleys, two dozen other
 * balloons floating at their own heights across the light. Hold to fire the
 * burner: the flame roars up into the envelope, which glows, and the
 * balloon climbs as the air inside heats. Let go and it slowly sinks. The
 * wind blows a different way at each height, as it does at dawn, so
 * choosing your height is how you steer.
 *
 * The terrain is drawn by its vertex shader from a height function of world
 * position on two grids that follow the camera (a fine near patch over a
 * coarse far one), so the valley never ends; the low sun's shadows are
 * marched per vertex along the same function. Fairy chimneys and trees are
 * placed on the GPU from the same function, and a sun shadow map over the
 * near valley, redrawn only when they are re-placed, gives everything there
 * a crisp shadow.
 */

const TERRAIN_GLSL = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(th(i), th(i + vec2(1, 0)), u.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), u.x), u.y); }
// Value noise with its derivatives, for an fbm that erodes: each octave is
// damped where the octaves above it are steep, so slopes stay smooth and
// detail gathers in ridges and hollows, as water leaves it.
vec3 tnd(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f); vec2 du = 6.0 * f * (1.0 - f);
  float a = th(i), b = th(i + vec2(1, 0)), c = th(i + vec2(0, 1)), d = th(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y, du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx)); }
float tfbm(vec2 p, int oct) { float a = 0.5, s = 0.0; vec2 d = vec2(0.0); mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 8; i++) { if (i >= oct) break; vec3 n = tnd(p); d += n.yz; s += a * n.x / (1.0 + dot(d, d)); p = r * p * 2.02 + 7.3; a *= 0.5; } return s; }
// The wall factor: 0 on the floors of a winding valley network, 1 up on the plateau.
float walls(vec2 p) {
  vec2 q = p + (vec2(tn(p * 0.0006), tn(p * 0.0006 + 5.2)) - 0.5) * 900.0;
  float r1 = abs(tn(q * 0.0009 + 3.1) - 0.5) * 2.0;
  float r2 = abs(tn(q * 0.0024 + 8.7) - 0.5) * 2.0;
  return smoothstep(0.05, 0.32, r1) * mix(0.35, 1.0, smoothstep(0.04, 0.24, r2));
}
// Eroded tuff: a plateau cut by steep-walled valleys, its walls stepped into
// the strata of the ash beds, the valley floors gently rolling.
// The ash beds, thick and thin, cream to rose to rust: a colour for a height,
// each thickness fading out before it falls under a pixel (px, in metres).
// The beds are not level: the whole pile dips to one side, folds, and wavers.
float bedWarp(vec2 p) { return dot(p, vec2(0.050, -0.075)) + 46.0 * (tn(p * 0.0031 + 11.0) - 0.5) + 15.0 * (tn(p * 0.0105) - 0.5) + 2.6 * (tn(p * 0.047) - 0.5); }
vec3 beds(vec3 w, float px) {
  float y = w.y + bedWarp(w.xz);
  float a = tn(vec2(y * 0.040, 3.0)), b = tn(vec2(y * 0.15, 9.0)), c = tn(vec2(y * 0.62, 17.0)), d = tn(vec2(y * 1.7, 23.0));
  float fb = 1.0 - smoothstep(0.7, 2.6, px), fc = 1.0 - smoothstep(0.2, 0.7, px), fd = 1.0 - smoothstep(0.08, 0.28, px);
  // Each bed shows in some places and is weathered away in others.
  float show = 0.35 + 0.65 * smoothstep(0.35, 0.62, tn(w.xz * 0.013 + y * 0.02));
  fb *= show; fc *= show;
  vec3 col = mix(vec3(0.57, 0.41, 0.31), vec3(0.50, 0.265, 0.195), smoothstep(0.34, 0.68, a));
  col = mix(col, vec3(0.42, 0.17, 0.095), smoothstep(0.60, 0.78, b) * 0.65 * fb);
  col = mix(col, vec3(0.70, 0.56, 0.46), smoothstep(0.38, 0.22, b) * 0.6 * fb);
  return col * (1.0 + (c - 0.5) * 0.55 * fc + (d - 0.5) * 0.40 * fd);
}
float ridge(vec2 p) { return 1.0 - abs(2.0 * tn(p) - 1.0); }
float baseH(vec2 p) { return (40.0 + 300.0 * tfbm(p * 0.0016, 3)) * walls(p); }
// Which way is across the slope here: its length says how steep the ground is.
vec2 across(vec2 p) {
  float e = 14.0, h = baseH(p);
  vec2 g = vec2(baseH(p + vec2(e, 0.0)) - h, baseH(p + vec2(0.0, e)) - h) / e;
  return vec2(-g.y, g.x) / (length(g) + 0.22);
}
// Rain-cut channels: waves laid across the slope, a new one to each cell and
// blended, so they run downhill, fork and join. 1 on the ribs, 0 in the channels.
float gully(vec2 p, vec2 side) {
  vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  #define GW(o) cos(dot(f - o, side) * 9.4 + th(i + o) * 6.2832)
  float c = mix(mix(GW(vec2(0.0)), GW(vec2(1.0, 0.0)), u.x), mix(GW(vec2(0.0, 1.0)), GW(vec2(1.0)), u.x), u.y);
  return 1.0 - sqrt(clamp(0.5 - 0.5 * c, 0.0, 1.0) + 0.004);
}
float terrainS(vec2 p, int oct, vec2 side) {
  float w = walls(p);
  float h = (40.0 + 300.0 * tfbm(p * 0.0016, oct)) * w;
  // Gullies down every slope, where the tuff weathers fastest: big ones, and
  // smaller ones feeding them.
  if (oct >= 5) {
    float st = smoothstep(0.35, 0.85, length(side));
    vec2 q = p + (vec2(tn(p * 0.021), tn(p * 0.021 + 3.7)) - 0.5) * 22.0;
    h += st * (gully(q / 62.0, side) - 0.45) * 26.0;
    if (oct >= 6) h += st * ((gully(q / 25.0 + 7.0, side) - 0.45) * 9.0 + (tn(p * 0.06) - 0.5) * 3.0);
    if (oct >= 7) h += st * (gully(q / 10.5 + 3.0, side) - 0.45) * 2.6;
  }
  // Strata step the walls, not the floors.
  float t = (h + bedWarp(p)) / 11.0;
  h += ((floor(t) + smoothstep(0.2, 0.8, fract(t))) * 11.0 - t * 11.0) * 0.22 * smoothstep(0.12, 0.4, w);
  h += tn(p * 0.004) * 8.0;
  return h;
}
float terrain(vec2 p, int oct) { return terrainS(p, oct, oct >= 5 ? across(p) : vec2(0.0)); }
`

const SKY_GLSL = /* glsl */ `
uniform vec3 uSunW;
vec3 sunCol() { return vec3(1.0, 0.50, 0.26); }
float gMist = 1.0; // how thickly the mist lies here, set by whoever knows the ground
vec3 skyCol(vec3 d) {
  float y = max(d.y, 0.0);
  float mu = max(dot(d, uSunW), 0.0);
  float side = pow(dot(d, uSunW) * 0.5 + 0.5, 2.0);
  // Night still overhead, a band of rose above the earth's own blue shadow
  // away from the sun, gold where it has just come up.
  vec3 c = mix(vec3(0.34, 0.42, 0.72), vec3(0.055, 0.14, 0.42), smoothstep(0.10, 0.85, y));
  c = mix(mix(vec3(0.92, 0.48, 0.44), vec3(1.30, 0.76, 0.38), side), c, smoothstep(0.02, 0.34 + 0.10 * side, y));
  c = mix(mix(vec3(0.56, 0.50, 0.66), vec3(1.45, 0.80, 0.38), side), c, smoothstep(-0.03, 0.10, y));
  c += sunCol() * (pow(mu, 10.0) * 0.8 + pow(mu, 200.0) * 3.0);
  c += vec3(30.0, 22.0, 12.0) * smoothstep(0.9993, 0.9997, mu);
  return c;
}
// Morning haze: denser low down, warm toward the sun.
vec3 hazeCol(vec3 d) {
  float mu = max(dot(normalize(vec3(d.x, 0.02, d.z)), uSunW), 0.0);
  float side = pow(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSunW.x, 0.0, uSunW.z))) * 0.5 + 0.5, 1.5);
  return mix(vec3(0.66, 0.47, 0.58), vec3(1.20, 0.68, 0.42), side) + vec3(0.3, 0.2, 0.1) * pow(mu, 8.0);
}
float hazeAmount(vec3 cam, vec3 w) {
  float dist = length(w - cam);
  float hf = 1.0 / 24.0;
  float y0 = cam.y * hf, y1 = w.y * hf;
  float dy = y1 - y0;
  float od = abs(dy) > 1e-3 ? (exp(-y0) - exp(-y1)) / dy : exp(-y0);
  return clamp(1.0 - exp(-dist * 0.0030 * gMist * od - dist * 0.00013), 0.0, 1.0);
}
vec3 applyHaze(vec3 c, vec3 cam, vec3 w) {
  // Height fog integrated along the ray: mist pools in the valleys.
  vec3 d = w - cam;
  return mix(c, hazeCol(d / max(length(d), 1e-3)), hazeAmount(cam, w));
}
`

const CLOUD_GLSL = /* glsl */ `
float ch(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float cn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(ch(i), ch(i + vec2(1, 0)), f.x), mix(ch(i + vec2(0, 1)), ch(i + vec2(1, 1)), f.x), f.y); }
float cf(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * cn(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + 1.7; a *= 0.5; } return s; }
`

// The sun's shadow map over the near valley: crisp shadows of the walls,
// the chimneys and the trees, softened with a few taps.
const SUNMAP_GLSL = /* glsl */ `
uniform sampler2D tSunDepth;
uniform mat4 uSunMat;
uniform vec2 uSunTexel;
uniform float uSunOn;
float sunMap(vec3 w, vec3 N, out float inside) {
  vec4 c = uSunMat * vec4(w + N * (0.8 + 1.6 * (1.0 - abs(dot(N, uSunW)))) + uSunW * 1.5, 1.0);
  vec3 s = c.xyz * 0.5 + 0.5;
  vec2 e = min(s.xy, 1.0 - s.xy);
  inside = uSunOn * smoothstep(0.0, 0.04, min(e.x, e.y));
  if (inside <= 0.0) return 1.0;
  // 3x3 taps, each filtered between its four texels, so edges are soft, not stepped.
  vec2 tp = s.xy / uSunTexel - 0.5;
  vec2 f = fract(tp);
  vec2 b0 = (floor(tp) + 0.5) * uSunTexel;
  float acc = 0.0;
  for (int i = -1; i <= 2; i++)
    for (int j = -1; j <= 2; j++) {
      float d = step(s.z - 0.0002, texture2D(tSunDepth, b0 + vec2(float(i), float(j)) * uSunTexel).r);
      float wx = i == -1 ? 1.0 - f.x : i == 2 ? f.x : 1.0;
      float wy = j == -1 ? 1.0 - f.y : j == 2 ? f.y : 1.0;
      acc += d * wx * wy;
    }
  return acc / 9.0;
}
`

const TERRAIN_VERT = /* glsl */ `
${TERRAIN_GLSL}
uniform vec2 uOrigin;
uniform vec3 uSunW;
// The fine near patch, and whether this is the coarse far grid, which sinks
// out of sight wherever the near patch covers it.
uniform vec4 uNear;
uniform float uFar;
varying vec3 vW;
varying vec3 vN;
varying float vShadow;
void main() {
  vec2 p = position.xz + uOrigin;
  vec2 side = across(p);
  float h = terrainS(p, 6, side);
  float e = 3.0;
  float hx = terrainS(p + vec2(e, 0.0), 6, side);
  float hz = terrainS(p + vec2(0.0, e), 6, side);
  vN = normalize(vec3(h - hx, e, h - hz));
  vW = vec3(p.x, h, p.y);
  // March toward the low sun along the height function.
  vec2 sd = normalize(uSunW.xz);
  float slope = uSunW.y / length(uSunW.xz);
  float sh = 1.0;
  // Start from the same octaves the march samples, or fine relief shadows itself.
  float h4 = terrain(p, 3) + 2.0;
  for (int i = 1; i <= 14; i++) {
    float d = float(i * i) * 4.5;
    float hh = terrain(p + sd * d, 3);
    sh = min(sh, clamp((h4 + slope * d - hh) / (d * 0.22) + 0.5, 0.0, 1.0));
  }
  vShadow = sh;
  vec3 wp = vW;
  if (uFar > 0.5 && all(greaterThan(p, uNear.xy)) && all(lessThan(p, uNear.zw))) wp.y -= 80.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}
`

const TERRAIN_FRAG = /* glsl */ `
${TERRAIN_GLSL}
${SKY_GLSL}
${SUNMAP_GLSL}
uniform vec3 uCam;
varying vec3 vW;
varying vec3 vN;
varying float vShadow;
void main() {
  float dist = length(vW - uCam);
  // Per-pixel normal from the same height function: crisp ledges, no facets.
  float e = 1.0;
  vec2 side = across(vW.xz);
  // Far off, the grid's own normals carry all that a pixel can show.
  vec3 N = normalize(vN);
  if (dist < 1500.0) {
    int oct = dist < 700.0 ? 7 : 6;
    float h0 = terrainS(vW.xz, oct, side);
    vec3 n1 = normalize(vec3(h0 - terrainS(vW.xz + vec2(e, 0.0), oct, side), e, h0 - terrainS(vW.xz + vec2(0.0, e), oct, side)));
    N = normalize(mix(n1, N, smoothstep(600.0, 1500.0, dist)));
  }
  float steep = smoothstep(0.22, 0.55, 1.0 - N.y);

  // Close up, finer rills run down between the gullies, and the bare rock is
  // rough: lumps, pits and grit. Each fades before it falls under a pixel.
  vec2 wq = vW.xz + (vec2(tn(vW.xz * 0.11), tn(vW.xz * 0.11 + 7.7)) - 0.5) * 5.0;
  float fade1 = 1.0 - smoothstep(0.08, 0.3, fwidth(wq.x * 0.26));
  float fade2 = 1.0 - smoothstep(0.08, 0.3, fwidth(wq.x * 0.6));
  float rl = smoothstep(0.3, 0.8, length(side));
  float ex = 0.25;
  #define RILL(q) (gully((q) / 4.6, side) * fade1 * 0.7 + gully((q) / 2.0 + 5.0, side) * fade2 * 0.2)
  float r0 = RILL(wq);
  N = normalize(N + vec3(r0 - RILL(wq + vec2(ex, 0.0)), 0.0, r0 - RILL(wq + vec2(0.0, ex))) / ex * 0.55 * rl);
  float rill = mix(0.55, r0 / 0.9, rl * max(fade1, 0.2));
  // Rain has fluted the walls: sharp ribs between round channels, three
  // sizes, run down x and z and blended by which way the wall faces. Above
  // them the harder beds stand out as ledges.
  float wx = smoothstep(0.35, 0.65, N.x * N.x / max(N.x * N.x + N.z * N.z, 1e-4));
  float pxm = max(length(fwidth(vW.xz)), 1e-3), pxy = max(fwidth(vW.y), 1e-3);
  vec2 hv = vec2(tn(vW.xz * 0.12), tn(vW.xz * 0.12 + 9.0)) * 1.4;
  float groove = 0.0; vec2 gn = vec2(0.0);
  if (steep > 0.01) for (int k = 0; k < 3; k++) {
    float L = k == 0 ? 11.0 : k == 1 ? 4.6 : 1.9;
    float fd = 1.0 - smoothstep(0.10, 0.34, pxm / L);
    if (fd <= 0.0) continue;
    float yy = vW.y * 0.10 / L + float(k) * 7.0;
    float ax = vW.x / L + hv.x + 0.22 * (tn(vec2(vW.y * 0.35 / L, 4.0)) - 0.5), az = vW.z / L + 31.0 + hv.y + 0.22 * (tn(vec2(vW.y * 0.35 / L, 8.0)) - 0.5), dd = 0.12;
    #define FL(u) (1.0 - pow(abs(2.0 * tn(vec2(u, yy)) - 1.0), 0.7))
    float f0x = FL(ax), f0z = FL(az);
    gn += vec2((FL(ax + dd) - f0x) * (1.0 - wx), (FL(az + dd) - f0z) * wx) / dd * fd * (k == 0 ? 0.20 : k == 1 ? 0.26 : 0.22);
    groove += (mix(f0x, f0z, wx) - 0.5) * fd * (k == 0 ? 0.35 : 0.4);
  }
  N = normalize(N - vec3(gn.x, 0.0, gn.y) * steep);
  groove *= steep;
  float bedY = vW.y + bedWarp(vW.xz);
  float bf = 1.0 - smoothstep(0.25, 0.9, pxy);
  float ledge = tn(vec2(bedY * 0.62 + 0.35, 17.0)) - tn(vec2(bedY * 0.62 - 0.35, 17.0));
  N = normalize(N + vec3(0.0, ledge * 0.7 * bf * steep, 0.0));
  // Dark streaks of varnish washed down the steepest faces.
  float streak = smoothstep(0.55, 0.85, mix(tn(vec2(vW.z * 0.12, vW.y * 0.012)), tn(vec2(vW.x * 0.12, vW.y * 0.012)), wx)) * steep;
  vec2 gp = vW.xz * 0.35;
  float gfade = 1.0 - smoothstep(0.2, 0.6, fwidth(gp.x));
  N = normalize(N + vec3(tn(gp) - tn(gp + vec2(0.3, 0.0)), 0.0, tn(gp) - tn(gp + vec2(0.0, 0.3))) * 0.2 * gfade);
  float grit = (th(floor(vW.xz * 2.0 + vW.y)) - 0.5) * gfade;
  // Rough rock: three sizes of lump, laid on the face the ground turns to us.
  float rough = 0.0; vec2 rgx = vec2(0.0), rgz = vec2(0.0), rgt = vec2(0.0);
  for (int k = 0; k < 3; k++) {
    float fq = k == 0 ? 0.42 : k == 1 ? 1.15 : 3.1;
    float fd = 1.0 - smoothstep(0.22, 0.6, min(pxm, max(pxy, 0.7 * pxm)) * fq);
    if (fd <= 0.0) break;
    vec3 a = tnd(vW.xz * fq + 3.0), b = tnd(vec2(vW.x, vW.y * 1.3) * fq + 17.0), c = tnd(vec2(vW.z, vW.y * 1.3) * fq + 29.0);
    float am = k == 0 ? 0.55 : k == 1 ? 0.6 : 0.5;
    rough += (mix(a.x, mix(b.x, c.x, wx), steep) - 0.5) * am * fd;
    rgt += a.yz * am * fd; rgx += b.yz * am * fd; rgz += c.yz * am * fd;
  }
  // Rubble: stones that have broken off and lie about in drifts, each with its shade.
  vec3 stoneN = vec3(0.0); float stoneK = 0.0, stoneS = 0.0, stoneC = 0.0;
  for (int k = 0; k < 2; k++) {
    float cs = k == 0 ? 3.4 : 1.7;
    float fd = 1.0 - smoothstep(0.10, 0.26, pxm / cs);
    if (fd <= 0.0) break;
    vec2 q = vW.xz / cs + (k == 0 ? vec2(0.0) : vec2(13.7, 5.1)), c = floor(q);
    float drift = smoothstep(0.42, 0.72, tn(vW.xz * 0.045 + float(k) * 9.0));
    for (int j = 0; j < 9; j++) {
      vec2 o = vec2(float(j - (j / 3) * 3) - 1.0, float(j / 3) - 1.0), g = c + o;
      float hs = th(g + 3.1);
      if (hs > 0.06 + 0.6 * drift) continue;
      vec2 ctr = g + 0.2 + 0.6 * vec2(th(g + 11.0), th(g + 23.0));
      float rad = 0.16 + 0.24 * th(g + 37.0) * th(g + 41.0), an = th(g + 53.0) * 3.14;
      vec2 v = q - ctr;
      v = mat2(cos(an), sin(an), -sin(an), cos(an)) * v * vec2(1.0, 1.35);
      float ang = atan(v.y, v.x), rr = rad * (1.0 + 0.16 * sin(ang * 3.0 + hs * 90.0) + 0.09 * sin(ang * 5.0 + hs * 50.0));
      float l = length(v) / rr;
      float in_ = (1.0 - smoothstep(0.9, 1.05, l)) * fd;
      if (in_ > stoneK) { stoneK = in_; vec2 dv = (q - ctr) / rr; stoneN = normalize(vec3(dv.x * 0.9, 0.95, dv.y * 0.9)); stoneC = th(g + 61.0); }
      vec2 sv = q - ctr + normalize(uSunW.xz) * rad * 1.3;
      stoneS = max(stoneS, (1.0 - smoothstep(0.7, 1.5, length(sv) / rad)) * fd);
    }
  }
  stoneS *= 1.0 - stoneK;
  vec3 rn = mix(vec3(rgt.x, 0.0, rgt.y), mix(vec3(rgx, 0.0), vec3(0.0, rgz.y, rgz.x), wx), steep);
  N = normalize(N - rn * 0.48);
  N = normalize(mix(N, stoneN, stoneK * 0.75));

  vec3 tuff = beds(vW, pxy);
  tuff *= 1.0 - 0.50 * groove + 0.16 * (tn(vW.xz * 0.08) - 0.5) + 0.12 * grit + 1.1 * rough;
  // Rills hold shade and a little moisture; ribs between them are paler.
  tuff *= mix(1.0, 0.76 + 0.4 * rill, fade1 * rl);
  tuff = mix(tuff, tuff * vec3(0.55, 0.5, 0.52), streak * 0.6);
  // Darker cap rock where a wall breaks over onto the plateau.
  float cap = smoothstep(0.55, 0.8, 1.0 - N.y) * smoothstep(0.75, 0.95, walls(vW.xz)) * smoothstep(0.5, 0.7, tn(vW.xz * 0.006 + 40.0));
  tuff = mix(tuff, vec3(0.36, 0.31, 0.28), cap * 0.8);

  // Valley floors: fields, vineyards and orchards on a rotated plot grid.
  float floorK = (1.0 - smoothstep(25.0, 60.0, vW.y)) * (1.0 - smoothstep(0.08, 0.25, walls(vW.xz)));
  vec2 q = mat2(0.86, -0.5, 0.5, 0.86) * vW.xz;
  vec2 cs = vec2(46.0, 22.0);
  vec2 qc = q / cs + vec2(tn(q * 0.006), tn(q * 0.006 + 4.0)) * 1.2;
  vec2 cell = floor(qc);
  vec2 cf = fract(qc);
  float plot = th(cell);
  vec3 field = plot < 0.3 ? vec3(0.5, 0.38, 0.27) : plot < 0.55 ? vec3(0.36, 0.42, 0.2) : plot < 0.75 ? vec3(0.62, 0.54, 0.36) : vec3(0.28, 0.33, 0.17);
  // Rows in vineyards and ploughland, faded before they alias.
  float rows = sin(qc.x * 6.2832 * (plot < 0.3 ? 9.0 : 14.0));
  float rfade = 1.0 - smoothstep(0.03, 0.09, fwidth(qc.x));
  field *= 1.0 + rows * 0.12 * rfade * step(plot, 0.55);
  // Dirt tracks and hedges along the plot edges.
  vec2 edge = min(cf, 1.0 - cf) * cs;
  float ew = min(edge.x, edge.y);
  float efade = 1.0 - smoothstep(0.6, 2.0, fwidth(ew));
  field = mix(field, vec3(0.72, 0.62, 0.48), (1.0 - smoothstep(0.6, 1.4, ew)) * 0.7 * efade);
  // Plateau tops: dry steppe grass with scrub.
  vec3 steppe = mix(vec3(0.60, 0.48, 0.36), vec3(0.45, 0.41, 0.29), smoothstep(0.4, 0.75, tn(vW.xz * 0.02)));
  steppe *= 0.85 + 0.3 * tn(vW.xz * 0.15) + 0.12 * grit + 0.9 * rough;
  // Scrub: clumps of low dark bushes over gentle ground, faded with distance.
  float bfade = 1.0 - smoothstep(0.15, 0.5, fwidth(vW.x * 0.45));
  float scrubK = smoothstep(0.62, 0.78, tn(vW.xz * 0.45) * 0.55 + tn(vW.xz * 0.09 + 4.0) * 0.45) * bfade;
  vec3 flat_ = mix(steppe, field, floorK * (1.0 - smoothstep(0.01, 0.04, 1.0 - normalize(vN).y)));
  vec3 alb = mix(flat_, tuff, smoothstep(0.012, 0.055, 1.0 - normalize(vN).y + 0.03 * rough));
  alb = mix(alb, mix(vec3(0.52, 0.37, 0.28), vec3(0.80, 0.68, 0.57), stoneC) * (1.0 + 0.8 * rough), stoneK * 0.85);
  alb = mix(alb, vec3(0.2, 0.2, 0.1), scrubK * (1.0 - smoothstep(0.25, 0.45, 1.0 - N.y)) * 0.6);

  float ndl = clamp((dot(N, uSunW) + 0.08) / 1.08, 0.0, 1.0);
  float inside;
  float sm = sunMap(vW, N, inside);
  vec3 sun = sunCol() * 3.9 * ndl * mix(vShadow, sm, inside) * (1.0 - 0.5 * stoneS);
  // Sky fill from above, dimmer deep in the valleys, plus warm bounce off the lit walls.
  float sky = (0.55 + 0.45 * N.y) * mix(0.6, 1.0, smoothstep(0.0, 160.0, vW.y));
  vec3 amb = vec3(0.21, 0.24, 0.50) * 0.46 * sky + vec3(0.42, 0.20, 0.09) * 0.24 * (1.0 - N.y);
  amb *= 1.0 - 0.45 * clamp(groove, 0.0, 1.0);
  gMist = 0.45 + 2.6 * smoothstep(0.32, 0.72, tn(vW.xz * 0.0032 + 2.0) * 0.7 + tn(vW.xz * 0.011) * 0.3);
  vec3 c = alb * (sun + amb);
  c = applyHaze(c, uCam, vW);
  gl_FragColor = vec4(c, 1.0);
}
`

// ---- Fairy chimneys and trees, placed by the GPU: one texel per ground cell
// holds where the thing stands, how tall it is and whether the sun reaches it.
const PLACE_FRAG = /* glsl */ `
${TERRAIN_GLSL}
uniform vec2 uCell0;
uniform vec2 uSize;
uniform float uCell;
uniform float uKind;
uniform vec3 uSunW;
void main() {
  vec2 ij = floor(gl_FragCoord.xy);
  vec2 cell = uCell0 + ij;
  vec2 p = (cell + 0.15 + 0.7 * vec2(th(cell + 1.3), th(cell + 7.1))) * uCell;
  float h = terrain(p, 6);
  float w = walls(p);
  float e = 4.0;
  float gr = length(vec2(terrain(p + vec2(e, 0.0), 4) - terrain(p - vec2(e, 0.0), 4), terrain(p + vec2(0.0, e), 4) - terrain(p - vec2(0.0, e), 4))) / (2.0 * e);
  float H = 0.0;
  if (uKind < 0.5) {
    // Chimneys stand in clusters on the lower valley sides and the floor beside them.
    float cluster = smoothstep(0.42, 0.7, tn(p * 0.0045 + 11.0));
    if (w > 0.03 && w < 0.6 && gr < 1.1 && th(cell + 2.0) < 0.75 * cluster) H = 8.0 + 22.0 * pow(th(cell + 4.0), 1.4);
  } else if (h < 48.0 && w < 0.12 && gr < 0.35) {
    // Orchards fill some plots, poplars line the plot edges, a few trees stand alone.
    vec2 q = mat2(0.86, -0.5, 0.5, 0.86) * p;
    vec2 cs = vec2(46.0, 22.0);
    vec2 qc = q / cs + vec2(tn(q * 0.006), tn(q * 0.006 + 4.0)) * 1.2;
    float plot = th(floor(qc));
    vec2 cf = fract(qc);
    vec2 ed = min(cf, 1.0 - cf) * cs;
    float r = th(cell + 9.0);
    if (min(ed.x, ed.y) < 4.5 && r < 0.3 && tn(p * 0.01 + 3.0) > 0.5) H = 12.0 + 7.0 * th(cell + 5.0);
    else if (plot > 0.84 && r < 0.6) H = 4.0 + 2.5 * th(cell + 5.0);
    else if (r < 0.025) H = 5.0 + 3.0 * th(cell + 5.0);
  }
  // Fade out toward the edge of the placed area, so nothing pops in.
  float edge = min(min(ij.x, uSize.x - 1.0 - ij.x), min(ij.y, uSize.y - 1.0 - ij.y));
  H *= smoothstep(0.0, 8.0, edge);
  // The low sun's shadow at the foot, marched as for the ground.
  vec2 sd = normalize(uSunW.xz);
  float slope = uSunW.y / length(uSunW.xz);
  float h4 = terrain(p, 3) + 2.0 + H * 0.15;
  float sh = 1.0;
  for (int i = 1; i <= 14; i++) {
    float d = float(i * i) * 4.5;
    sh = min(sh, clamp((h4 + slope * d - terrain(p + sd * d, 3)) / (d * 0.22) + 0.5, 0.0, 1.0));
  }
  gl_FragColor = vec4(p.x, h, p.y, H < 0.5 ? 0.0 : floor(H * 16.0) + min(sh, 0.999));
}
`

const PLACE_READ = /* glsl */ `
uniform sampler2D tPlace;
uniform vec2 uPlaceSize;
attribute float aSlot;
// x, ground y, z, height, the sun at the foot, and a random number.
bool placed(out vec3 base, out float H, out float lit, out float rnd) {
  int id = int(aSlot + 0.5);
  int sx = int(uPlaceSize.x);
  vec4 pl = texelFetch(tPlace, ivec2(id - (id / sx) * sx, id / sx), 0);
  base = pl.xyz;
  H = floor(pl.w) / 16.0;
  lit = fract(pl.w);
  rnd = th(pl.xz * 0.37);
  return pl.w > 0.5;
}
`

const OBJ_VERT = /* glsl */ `
${TERRAIN_GLSL}
${PLACE_READ}
uniform float uKind;
varying vec3 vW;
varying vec3 vNrm;
varying float vLit;
varying float vCap;
varying float vRnd;
varying float vY;
// A fairy chimney's surface at an angle round it and a height up it (0 at
// the ground, 1 at the top): a body of soft tuff tapering to a neck, a cap of
// harder rock on most, a flared foot that grows out of the slope, rain
// grooves down it and the ledges of its ash beds.
float chimneyR(float a, float y, float kind, float rnd, float H, out float cap) {
  cap = 0.0;
  float r;
  if (kind < 0.45) {
    // A cone worn thin under a slab of dark, hard rock that sits a little askew.
    float body = mix(1.0, 0.34, pow(clamp(y / 0.88, 0.0, 1.0), 0.70));
    float s = (y - 0.885) / 0.115;
    float capR = (0.36 + 0.20 * th(vec2(rnd, 4.0))) * smoothstep(-0.02, 0.10, s) * (1.0 - 0.75 * pow(clamp(s, 0.0, 1.0), 1.6)) * (0.84 + 0.30 * tn(vec2(a * 1.1 + rnd * 31.0, 2.0)));
    cap = step(0.88, y);
    r = max(y < 0.89 ? body : 0.0, capR);
    if (y > 0.999) r = 0.02;
  } else if (kind < 0.85) {
    r = pow(max(1.0 - y, 0.0), 0.9) * (1.0 + 0.4 * (1.0 - y) * y);
  } else {
    r = sqrt(max(1.0 - y * y, 0.0)) * 1.15;
  }
  // The foot flares into the ground; below it, a skirt buried in the slope.
  r *= 1.0 + 1.1 * pow(1.0 - smoothstep(0.0, 0.22, y), 2.0);
  if (y < 0.0) r = 2.3;
  if (cap < 0.5) {
    float g = tn(vec2(a * 5.1 + rnd * 50.0, y * H * 0.08));
    float g2 = tn(vec2(a * 13.0 + rnd * 20.0, y * H * 0.2));
    float ledge = smoothstep(0.75, 0.95, fract(y * H / 2.6 + rnd * 4.0));
    r *= 0.9 + 0.13 * g + 0.06 * g2 + 0.04 * ledge + 0.12 * (tn(vec2(a * 1.6 + rnd * 9.0, y * 2.5)) - 0.5);
  } else {
    r *= 0.92 + 0.14 * tn(vec2(a * 3.0 + rnd * 30.0, y * 6.0));
  }
  return r;
}
void main() {
  vec3 base; float H, lit, rnd;
  if (!placed(base, H, lit, rnd)) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec3 wp;
  vec3 n;
  vCap = 0.0;
  if (uKind < 0.5) {
    // The geometry is a unit lathe: angle from x and z, height in y (-0.15 to 1).
    float a = atan(position.z, position.x);
    float y = position.y;
    float kind = th(base.xz + 8.0);
    float R = H * (0.2 + 0.08 * th(base.xz + 3.0)) * (kind > 0.45 ? 1.35 : 1.0);
    vec2 lean = (vec2(th(base.xz + 5.0), th(base.xz + 6.0)) - 0.5) * 0.12;
    float cap;
    float r = chimneyR(a, y, kind, rnd, H, cap);
    vCap = cap;
    wp = vec3(cos(a) * r * R, y * H, sin(a) * r * R);
    wp.xz += lean * max(y, 0.0) * H;
    // Normal from neighbouring points on the same surface.
    float da = 0.05, dy = 0.02;
    float c2;
    float ra = chimneyR(a + da, y, kind, rnd, H, c2);
    float ry = chimneyR(a, y + dy, kind, rnd, H, c2);
    vec3 pa = vec3(cos(a + da) * ra * R, y * H, sin(a + da) * ra * R) + vec3(lean.x, 0.0, lean.y) * max(y, 0.0) * H;
    vec3 py = vec3(cos(a) * ry * R, (y + dy) * H, sin(a) * ry * R) + vec3(lean.x, 0.0, lean.y) * max(y + dy, 0.0) * H;
    n = normalize(cross(py - wp, pa - wp));
    if (dot(n, vec3(cos(a), 0.0, sin(a))) < 0.0 && y < 0.95) n = -n;
    if (y > 0.995) n = vec3(0.0, 1.0, 0.0);
    wp.y -= H * 0.03 + 0.5;
    // The foot follows the ground it stands on, so it grows out of a slope.
    if (y < 0.25) {
      vec2 g = base.xz + wp.xz;
      float gy = terrain(g, 5) - base.y - (y < 0.01 ? 1.5 : 0.2);
      wp.y = mix(gy, wp.y, smoothstep(0.0, 0.25, y));
    }
    vY = y;
  } else {
    // Poplars are tall narrow spires; fruit trees are low round crowns.
    bool poplar = H > 9.0;
    vec3 s = poplar ? vec3(0.17, 0.5, 0.17) * H : vec3(0.46, 0.36, 0.46) * H;
    float lumpy = 1.0 + 0.18 * (th(floor(position.xz * 3.0 + position.y * 5.0) + base.xz) - 0.5);
    wp = position * s * lumpy * vec3(poplar ? 1.0 - 0.34 * position.y : 1.0, 1.0, poplar ? 1.0 - 0.34 * position.y : 1.0) + vec3(0.0, poplar ? H * 0.52 : H * 0.55, 0.0);
    n = normalize(normal / s);
    vY = position.y;
  }
  vRnd = rnd;
  vLit = lit;
  vNrm = n;
  vW = wp + base;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`

const OBJ_FRAG = /* glsl */ `
${TERRAIN_GLSL}
${SKY_GLSL}
${SUNMAP_GLSL}
uniform vec3 uCam;
uniform float uKind;
varying vec3 vW;
varying vec3 vNrm;
varying float vLit;
varying float vCap;
varying float vRnd;
varying float vY;
void main() {
  vec3 N = normalize(vNrm);
  if (!gl_FrontFacing) N = -N;
  vec3 alb;
  float wrap = 0.06;
  float ao = 1.0;
  if (uKind < 0.5) {
    // The same ash beds as the valley walls around it.
    alb = beds(vW, fwidth(vW.y));
    // Dark streaks washed down from the cap, and grit.
    float a = atan(N.z, N.x);
    alb *= 0.82 + 0.3 * tn(vec2(a * 7.0 + vRnd * 30.0, vW.y * 0.04));
    alb *= 0.9 + 0.2 * th(floor(vW.xz * 4.0 + vW.y * 4.0));
    ao = mix(0.55, 1.0, smoothstep(-0.05, 0.25, vY));
    alb = mix(alb, mix(vec3(0.27, 0.23, 0.21), vec3(0.42, 0.38, 0.34), smoothstep(0.6, 0.9, N.y)), vCap);
  } else {
    alb = mix(vec3(0.050, 0.085, 0.030), vec3(0.13, 0.14, 0.045), vRnd);
    alb *= 0.45 + 1.0 * tn(vec2(vW.x * 1.1 + vW.z * 0.9, vW.y * 1.3)) * mix(1.0, tn(vec2(vW.x * 3.1 - vW.z * 2.7, vW.y * 3.3)) * 1.6, 0.5);
    wrap = 0.4;
    ao = mix(0.6, 1.0, smoothstep(-0.8, 0.6, vY));
  }
  float inside;
  float sm = sunMap(vW, N, inside);
  float lit = mix(vLit, sm, inside);
  float ndl = clamp((dot(N, uSunW) + wrap) / (1.0 + wrap), 0.0, 1.0);
  vec3 sun = sunCol() * 3.9 * ndl * lit;
  vec3 amb = (vec3(0.21, 0.24, 0.50) * 0.46 * (0.6 + 0.4 * N.y) + vec3(0.42, 0.20, 0.09) * 0.20 * (1.0 - N.y)) * ao;
  gMist = 0.45 + 2.6 * smoothstep(0.32, 0.72, tn(vW.xz * 0.0032 + 2.0) * 0.7 + tn(vW.xz * 0.011) * 0.3);
  vec3 c = alb * (sun + amb);
  if (uKind > 0.5) c += alb * sunCol() * 1.2 * pow(max(dot(normalize(vW - uCam), uSunW), 0.0), 4.0) * lit;
  c = applyHaze(c, uCam, vW);
  gl_FragColor = vec4(c, 1.0);
}
`

// Depth from the sun, for the shadow map: the terrain on its own grid over
// the placed area, and the same chimneys and trees.
/** Level ground from 0 to `size` both ways. The shaders raise it, so all it carries is where each point stands. */
function groundGrid(size: number, nx: number, nz: number) {
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3)
  const idx = new Uint32Array(nx * nz * 6)
  let n = 0
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++, n += 3) {
      pos[n] = (i / nx) * size
      pos[n + 2] = (j / nz) * size
    }
  n = 0
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i
      const b = a + nx + 1
      idx[n++] = a
      idx[n++] = b
      idx[n++] = a + 1
      idx[n++] = b
      idx[n++] = b + 1
      idx[n++] = a + 1
    }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  return geo
}

const SUN_TERRAIN_VERT = /* glsl */ `
${TERRAIN_GLSL}
uniform vec2 uRectMin;
uniform vec2 uRectSize;
void main() {
  vec2 p = uRectMin + position.xz * uRectSize;
  gl_Position = projectionMatrix * viewMatrix * vec4(p.x, terrain(p, 6), p.y, 1.0);
}
`
const DEPTH_FRAG = /* glsl */ `void main() { gl_FragColor = vec4(1.0); }`

// The burner's flame: a turbulent jet on a camera-facing card, blue at the
// nozzle, a white-yellow core, orange tongues tearing off at the top.
const FLAME_VERT = /* glsl */ `
uniform vec3 uFlamePos;
uniform vec2 uFlameSize;
varying vec2 vUv;
void main() {
  vUv = vec2(position.x, position.y);
  vec3 toCam = cameraPosition - uFlamePos;
  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
  vec3 w = uFlamePos + right * position.x * uFlameSize.x + vec3(0.0, position.y * uFlameSize.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}
`
const FLAME_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBurn;
uniform float uSeed;
varying vec2 vUv;
float fh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float fn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2(1, 0)), f.x), mix(fh(i + vec2(0, 1)), fh(i + vec2(1, 1)), f.x), f.y); }
float ffbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * fn(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
void main() {
  vec2 p = vUv;
  float t = uTime + uSeed;
  // Turbulence carried upward, stronger higher in the jet.
  float n1 = ffbm(vec2(p.x * 2.2, p.y * 2.6 - t * 6.5));
  float n2 = ffbm(vec2(p.x * 5.0 + 3.0, p.y * 5.5 - t * 10.0));
  float x = p.x + ((n1 - 0.5) * 1.1 + (n2 - 0.5) * 0.55) * p.y;
  // Narrow at the nozzle, fullest a third of the way up, breaking into tongues.
  float wdt = 0.12 + 0.62 * pow(p.y, 0.45) * (1.0 - 0.55 * p.y);
  float body = 1.0 - smoothstep(wdt * 0.35, wdt, abs(x));
  float top = 1.0 - smoothstep(0.3, 0.9, p.y + (n2 - 0.45) * 0.9 + (n1 - 0.5) * 0.4);
  // Gaps open in the upper flame where the turbulence tears it.
  top *= smoothstep(0.25, 0.5, n2 + 0.55 - p.y * 0.5);
  float d = body * top;
  float temp = d * (1.35 - p.y * 0.75) * (0.65 + 0.7 * n1);
  vec3 col = mix(vec3(0.85, 0.16, 0.02), vec3(1.0, 0.45, 0.08), smoothstep(0.1, 0.5, temp));
  col = mix(col, vec3(1.0, 0.78, 0.4), smoothstep(0.65, 1.15, temp));
  float I = smoothstep(0.02, 0.35, d) * (0.6 + 0.8 * temp);
  // The blue cone of burning propane at the nozzle.
  float blue = (1.0 - smoothstep(0.0, 0.16, p.y)) * (1.0 - smoothstep(0.0, 0.16 + p.y, abs(p.x)));
  vec3 c = col * I * 3.2 + vec3(0.25, 0.45, 1.6) * blue * 1.8;
  gl_FragColor = vec4(c * uBurn, 1.0);
}
`

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  // A NaN anywhere would smear across the bloom; drop it here.
  if (!(l >= 0.0 && l < 1e4)) { c = vec3(0.0); l = 0.0; }
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(60.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += texture2D(tSrc, vUv + uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv - uDir * 1.3846).rgb * 0.316216;
  c += texture2D(tSrc, vUv + uDir * 3.2308).rgb * 0.070270;
  c += texture2D(tSrc, vUv - uDir * 3.2308).rgb * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  if (!(dot(c, vec3(1.0)) >= 0.0)) c = vec3(0.0);
  c += texture2D(tBloom, vUv).rgb * 0.09;
  c = aces(c * 0.85);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

/** Gore designs, one row each: a strip of 24 gores wrapped round the envelope. */
const DESIGNS: string[][] = [
  ["#d7362b", "#f2b43a", "#d7362b", "#f4ead8"],
  ["#1f4e8c", "#f4ead8", "#e0533a", "#f4ead8"],
  ["#2f7d5b", "#f2c94c", "#2f7d5b", "#e9e2d0"],
  ["#7b2d8e", "#f08a3c", "#f4d35e", "#2c9aa8", "#e94f64", "#f4ead8"],
  ["#f4ead8", "#e94f64", "#f4ead8", "#1b9aaa"],
  ["#f28c28", "#f6d55c", "#ed553b", "#3caea3", "#20639b", "#f6d55c"],
  ["#c0392b", "#c0392b", "#f4ead8", "#2c3e50"],
  ["#e5a823", "#2a6f97", "#e5a823", "#f4ead8"],
]
function envelopeTexture() {
  const c = document.createElement("canvas")
  const W = 2048, ROW = 256
  c.width = W
  c.height = ROW * DESIGNS.length
  const g = pen(c)
  DESIGNS.forEach((cols, d) => {
    const y0 = d * ROW
    const gores = 24
    for (let i = 0; i < gores; i++) {
      g.fillStyle = cols[i % cols.length]
      g.fillRect((i / gores) * W, y0, W / gores + 1, ROW)
    }
    // A crown band and a mouth band on some designs, and seams.
    if (d % 2 === 0) {
      g.fillStyle = cols[1]
      g.fillRect(0, y0 + ROW * 0.08, W, ROW * 0.08)
    }
    for (let i = 0; i < gores; i++) {
      const x = (i / gores) * W
      // The load tape on each seam, and the shade the cloth gathers beside it.
      const sh = g.createLinearGradient(x - 16, 0, x + 16, 0)
      sh.addColorStop(0, "rgba(0,0,0,0)")
      sh.addColorStop(0.5, "rgba(20,8,0,0.30)")
      sh.addColorStop(1, "rgba(0,0,0,0)")
      g.fillStyle = sh
      g.fillRect(x - 16, y0, 32, ROW)
      g.fillStyle = "rgba(30,14,4,0.45)"
      g.fillRect(x - 1.5, y0, 3, ROW)
    }
    for (let k = 1; k < 16; k++) {
      g.fillStyle = "rgba(0,0,0,0.08)"
      g.fillRect(0, y0 + (k / 16) * ROW, W, 1)
    }
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  t.wrapS = THREE.RepeatWrapping
  return t
}

/** A balloon envelope, mouth at y=0, crown at y=1 (unit height), gores scalloped. */
function envelopeGeometry() {
  const prof: [number, number][] = [
    [0.07, 0.0],
    [0.12, 0.08],
    [0.21, 0.2],
    [0.29, 0.34],
    [0.34, 0.48],
    [0.355, 0.6],
    [0.345, 0.7],
    [0.31, 0.8],
    [0.24, 0.9],
    [0.14, 0.97],
    [0.0, 1.0],
  ]
  const curve = new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y)))
  const pts = curve.getPoints(64)
  const SEG = 240
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let j = 0; j < pts.length; j++) {
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * Math.PI * 2
      // Each gore bulges between its load tapes.
      const bulge = 1 + 0.024 * Math.abs(Math.sin(a * 12)) * Math.sin((j / (pts.length - 1)) * Math.PI)
      const r = pts[j].x * bulge
      pos.push(Math.cos(a) * r, pts[j].y, Math.sin(a) * r)
      uv.push(i / SEG, 1 - pts[j].y)
    }
  }
  for (let j = 0; j < pts.length - 1; j++)
    for (let i = 0; i < SEG; i++) {
      const a = j * (SEG + 1) + i
      const b = a + SEG + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  // The crown is one point repeated round a ring of zero-area triangles: its
  // computed normals tilt every which way and one comes out zero, which
  // turned to NaN in the shader and flashed through the bloom. Point it up.
  const n = g.attributes.normal
  for (let i = 0; i <= SEG; i++) n.setXYZ((pts.length - 1) * (SEG + 1) + i, 0, 1, 0)
  return g
}

function wickerTexture() {
  const c = document.createElement("canvas")
  c.width = c.height = 256
  const g = pen(c)
  g.fillStyle = "#2c1a0c"
  g.fillRect(0, 0, 256, 256)
  // Willow, over and under upright stakes, each rod its own colour.
  let s = 5
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let y = 0, row = 0; y < 256; y += 8, row++)
    for (let x = -16; x < 256; x += 32) {
      const k = 0.7 + rnd() * 0.5
      const grd = g.createLinearGradient(0, y, 0, y + 8)
      grd.addColorStop(0, `rgb(${120 * k},${78 * k},${40 * k})`)
      grd.addColorStop(0.4, `rgb(${190 * k},${134 * k},${76 * k})`)
      grd.addColorStop(1, `rgb(${70 * k},${42 * k},${20 * k})`)
      g.fillStyle = grd
      g.beginPath()
      g.ellipse(x + (row % 2) * 16 + 16, y + 4, 15.5, 3.8, 0, 0, 7)
      g.fill()
    }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

/** What the basket carries: a padded leather rim, corner rails, gas, sandbags and three people. */
function crewGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, col: number) => {
    const n = g.index ? g.toNonIndexed() : g
    n.deleteAttribute("uv")
    n.translate(x, y, z)
    const c = new THREE.Color(col)
    const a = new Float32Array(n.attributes.position.count * 3)
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i)
    n.setAttribute("color", new THREE.BufferAttribute(a, 3))
    parts.push(n)
  }
  const B = 0.045, top = -0.105
  for (const k of [-1, 1]) {
    add(new THREE.CapsuleGeometry(0.0042, B * 2, 4, 8).rotateZ(Math.PI / 2), 0, top, k * B, 0x5a2d16)
    add(new THREE.CapsuleGeometry(0.0042, B * 2, 4, 8).rotateX(Math.PI / 2), k * B, top, 0, 0x5a2d16)
    // Straps down the sides and a skirt of hide round the foot.
    add(new THREE.BoxGeometry(0.094, 0.009, 0.0935), 0, -0.153, 0, 0x4a2512)
    for (const j of [-1, 1]) {
      add(new THREE.BoxGeometry(0.005, 0.046, 0.0935), k * 0.026, -0.129, 0, 0x6b3a1c)
      add(new THREE.BoxGeometry(0.0935, 0.046, 0.005), 0, -0.129, k * 0.026 * j, 0x6b3a1c)
    }
    add(new THREE.CapsuleGeometry(0.0062, 0.009, 4, 8), k * 0.012, -0.121, 0.0505, 0xb9a583)
  }
  // Three people from the chest up, elbows on the rim; the pilot reaches for the burner.
  const limb = (a: number[], b: number[], r: number, col: number) => {
    const A = new THREE.Vector3(...(a as [number, number, number])), D = new THREE.Vector3(...(b as [number, number, number])).sub(A)
    const g = new THREE.CapsuleGeometry(r, D.length(), 4, 8).translate(0, D.length() / 2, 0)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), D.normalize()))
    add(g, A.x, A.y, A.z, col)
  }
  for (const [x, z, h, coat, hat, pilot] of [[-0.024, 0.018, -0.003, 0xa33a2c, 0x2b3a55, 0], [0.003, -0.006, 0.002, 0x34506c, 0x3a2c20, 1], [0.027, 0.016, -0.005, 0xcbb891, 0x7c3030, 0]] as const) {
    const y = -0.1 + h
    add(new THREE.CapsuleGeometry(0.0062, 0.016, 5, 12).scale(1.0, 1, 0.72), x, y - 0.006, z, coat)
    add(new THREE.CapsuleGeometry(0.0034, 0.0118, 4, 10).rotateZ(Math.PI / 2), x, y + 0.0048, z, coat)
    add(new THREE.CylinderGeometry(0.0019, 0.0021, 0.005, 8), x, y + 0.0092, z, 0xb97e5c)
    add(new THREE.SphereGeometry(0.0045, 14, 12).scale(0.88, 1.08, 0.95), x, y + 0.0143, z, 0xc98f6b)
    add(new THREE.SphereGeometry(0.0049, 14, 7, 0, 7, 0, 1.45).scale(0.95, 1.05, 1), x, y + 0.0152, z, hat)
    for (const k of [-1, 1]) {
      const sh = [x + k * 0.0078, y + 0.0045, z]
      if (pilot && k > 0) {
        limb(sh, [x + 0.0105, y + 0.012, z + 0.004], 0.0021, coat)
        limb([x + 0.0105, y + 0.012, z + 0.004], [x + 0.004, y + 0.024, z + 0.004], 0.0018, coat)
      } else {
        const el = [x + k * 0.0105, y - 0.004, z + 0.007]
        limb(sh, el, 0.0022, coat)
        limb(el, [x + k * 0.005, y - 0.0015, Math.min(z + 0.022, 0.044)], 0.0018, coat)
      }
    }
  }
  const g = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return g
}

/** Wind at a height above sea level: each layer blows its own way at dawn. */
function windAt(y: number, out: THREE.Vector3) {
  const k1 = THREE.MathUtils.smoothstep(y, 120, 190)
  const k2 = THREE.MathUtils.smoothstep(y, 280, 360)
  out.set(3.2, 0, -1.2)
  out.lerp(new THREE.Vector3(-2.6, 0, -2.4), k1)
  out.lerp(new THREE.Vector3(0.6, 0, -4.2), k2)
  return out
}

/** The same height function on the CPU, for keeping balloons off the ground. */
function hash(x: number, y: number) {
  let p3x = (x * 0.1031) % 1, p3y = (y * 0.1031) % 1, p3z = (x * 0.1031) % 1
  if (p3x < 0) p3x += 1
  if (p3y < 0) p3y += 1
  if (p3z < 0) p3z += 1
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33)
  p3x += d
  p3y += d
  p3z += d
  const r = ((p3x + p3y) * p3z) % 1
  return r < 0 ? r + 1 : r
}
function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
function noiseD(x: number, y: number, out: number[]) {
  const ix = Math.floor(x), iy = Math.floor(y)
  const fx = x - ix, fy = y - iy
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const dx = 6 * fx * (1 - fx), dy = 6 * fy * (1 - fy)
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1)
  const k = a - b - c + d
  out[0] = a + (b - a) * ux + (c - a) * uy + k * ux * uy
  out[1] = dx * (b - a + k * uy)
  out[2] = dy * (c - a + k * ux)
  return out
}
const nd = [0, 0, 0]
function wallsCPU(x: number, y: number) {
  const qx = x + (noise(x * 0.0006, y * 0.0006) - 0.5) * 900
  const qy = y + (noise(x * 0.0006 + 5.2, y * 0.0006 + 5.2) - 0.5) * 900
  const r1 = Math.abs(noise(qx * 0.0009 + 3.1, qy * 0.0009 + 3.1) - 0.5) * 2
  const r2 = Math.abs(noise(qx * 0.0024 + 8.7, qy * 0.0024 + 8.7) - 0.5) * 2
  const ss = THREE.MathUtils.smoothstep
  return ss(r1, 0.05, 0.32) * (0.35 + 0.65 * ss(r2, 0.04, 0.24))
}
function terrainCPU(x: number, y: number) {
  let a = 0.5, s = 0, px = x * 0.0016, py = y * 0.0016, gx = 0, gy = 0
  for (let i = 0; i < 4; i++) {
    noiseD(px, py, nd)
    gx += nd[1]
    gy += nd[2]
    s += (a * nd[0]) / (1 + gx * gx + gy * gy)
    const nx = 0.8 * px + 0.6 * py, ny = -0.6 * px + 0.8 * py
    px = nx * 2.02 + 7.3
    py = ny * 2.02 + 7.3
    a *= 0.5
  }
  const h = (40 + 300 * s) * wallsCPU(x, y)
  return h + noise(x * 0.004, y * 0.004) * 8
}

interface Craft {
  p: THREE.Vector3
  vy: number
  heat: number
  burn: number
  design: number
  scale: number
  target: number
  spin: number
}

export default async function createBalloon(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas, { depth: false, stencil: false, preserveDrawingBuffer: false })
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 4000)
  const sunW = new THREE.Vector3(-0.92, 0.235, 0.12).normalize()
  const shared = {
    uSunW: { value: sunW },
    uCam: { value: new THREE.Vector3() },
    tSunDepth: { value: null as THREE.Texture | null },
    uSunMat: { value: new THREE.Matrix4() },
    uSunTexel: { value: new THREE.Vector2() },
    uSunOn: { value: 0 },
  }

  await breathe()
  // ---- Sky.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: shared,
      vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
      fragmentShader: `${SKY_GLSL}\n${CLOUD_GLSL}\nvarying vec3 vD;\nvoid main() { vec3 d = normalize(vD); vec3 c = skyCol(d);
  // Long thin cloud, combed out by the wind and lit from underneath.
  if (d.y > 0.01) { vec2 q = d.xz / (d.y + 0.10); q = vec2(q.x * 0.86 + q.y * 0.5, q.y * 0.86 - q.x * 0.5);
    float w = cf(q * vec2(0.35, 0.8) + 3.0); float k = cf(q * vec2(0.55, 2.6) + w * 2.2) ; float k2 = cf(q * vec2(1.6, 9.0) + w * 3.0);
    float cl = smoothstep(0.57, 0.86, k * 0.75 + k2 * 0.25 + (w - 0.5) * 0.5) * smoothstep(0.02, 0.14, d.y) * smoothstep(0.75, 0.3, d.y);
    float s = pow(dot(d, uSunW) * 0.5 + 0.5, 2.0);
    c = mix(c, mix(vec3(0.95, 0.55, 0.56), vec3(1.7, 1.0, 0.58), s), cl * 0.62); }
  if (d.y < 0.03) c = mix(hazeCol(d), c, smoothstep(-0.02, 0.03, d.y)); gl_FragColor = vec4(c, 1.0); }`,
    })
  )
  sky.frustumCulled = false
  sky.renderOrder = -1
  await breathe()
  scene.add(sky)

  // ---- Terrain: a coarse far grid and a fine near patch, both following the camera.
  const GRID = 2600
  const GRID_N = 300
  const NEAR = 1100
  const NEAR_N = 280
  const nearBox = new THREE.Vector4()
  const makeTerrain = (size: number, segs: number, far: boolean) => {
    const geo = groundGrid(size, segs, segs)
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uOrigin: { value: new THREE.Vector2() }, uNear: { value: nearBox }, uFar: { value: far ? 1 : 0 } },
      vertexShader: TERRAIN_VERT,
      fragmentShader: TERRAIN_FRAG,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mat
  }
  await breathe()
  const terrainFar = makeTerrain(GRID, GRID_N, true)
  await breathe()
  const terrainNear = makeTerrain(NEAR, NEAR_N, false)

  // ---- Light for the balloons.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.66, 0.38), 4.0)
  sun.position.copy(sunW).multiplyScalar(100)
  scene.add(sun)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.45, 0.50, 0.80), new THREE.Color(0.75, 0.46, 0.32), 0.95))

  // ---- Balloons: one instanced envelope for all, ours at index 0.
  const N = 26
  await breathe()
  const envTex = envelopeTexture()
  await breathe()
  const envMat = new THREE.MeshStandardMaterial({ map: envTex, roughness: 0.75, side: THREE.DoubleSide })
  const sunV = { value: new THREE.Vector3() }
  envMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared, { uSunV: sunV })
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float aDesign;\nattribute float aBurn;\nvarying float vBurn;\nvarying vec3 vEW;\nvarying float vEY;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n  vMapUv = vec2(uv.x * 2.0, (uv.y + aDesign) / 8.0);\n  vBurn = aBurn;\n  vEY = position.y;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vEW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${SKY_GLSL}\nuniform vec3 uCam;\nuniform vec3 uSunV;\nvarying float vBurn;\nvarying vec3 vEW;\nvarying float vEY;`)
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  {
    // Nylon glows with the sun behind it, and from inside when the burner fires.
    vec3 V = normalize(vViewPosition);
    float through = pow(max(dot(-V, uSunV), 0.0), 3.0) * 1.8;
    float back = max(-dot(normal, uSunV), 0.0);
    totalEmissiveRadiance += diffuseColor.rgb * sunCol() * through * (0.3 + back) * 0.9;
    // Strongest round the mouth and fading up the envelope, as the flame lights it from below.
    // Sun through the lit side fills the air inside and comes out faintly on the dark one.
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.60, 0.34) * 0.34 * (0.35 + back);
    float glow = vBurn * (0.12 + 1.5 * pow(1.0 - vEY, 2.5));
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.55, 0.2) * glow * 1.4;
  }`
      )
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, uCam, vEW);")
  }
  await breathe()
  const envGeo = envelopeGeometry()
  const aDesign = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  const aBurn = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  envGeo.setAttribute("aDesign", aDesign)
  envGeo.setAttribute("aBurn", aBurn)
  await breathe()
  const envelopes = new THREE.InstancedMesh(envGeo, envMat, N)
  envelopes.frustumCulled = false
  scene.add(envelopes)

  // Baskets, burners and the load lines, scaled with their envelopes.
  const basketGeo = new THREE.BoxGeometry(0.09, 0.05, 0.09)
  basketGeo.translate(0, -0.13, 0)
  const wicker = wickerTexture()
  const basketMat = new THREE.MeshStandardMaterial({ map: wicker, roughness: 0.9 })
  // Leather, wool and faces, in the same haze as everything else.
  const crewMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
  basketMat.onBeforeCompile = crewMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vBW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${SKY_GLSL}\nuniform vec3 uCam;\nvarying vec3 vBW;`)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\n  gl_FragColor.rgb = applyHaze(gl_FragColor.rgb, uCam, vBW);")
  }
  // The top is open: a dark interior inside a leather rim, not a lid.
  const basketTop = new THREE.MeshStandardMaterial({ color: 0x140c07, roughness: 0.95 })
  const baskets = new THREE.InstancedMesh(basketGeo, [basketMat, basketMat, basketTop, basketMat, basketMat, basketMat], N)
  baskets.frustumCulled = false
  scene.add(baskets)
  await breathe()
  const crew = new THREE.InstancedMesh(crewGeometry(), crewMat, N)
  crew.frustumCulled = false
  await breathe()
  scene.add(crew)
  const cableGeo = new THREE.BufferGeometry()
  const rigR: number[] = []
  {
    // The rig, as on a real balloon: four padded uprights from the basket's
    // corners to the burner frame, and from each frame corner two flying
    // wires up to the load ring round the envelope's mouth.
    const pts: number[] = []
    const B = 0.045, F = 0.022, yB = -0.105, yF = -0.066
    const mouthR = 0.07
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2
      const sx = Math.sign(Math.cos(a)), sz = Math.sign(Math.sin(a))
      pts.push(sx * B, yB, sz * B, sx * F, yF, sz * F)
      rigR.push(0.0028)
      for (const da of [-Math.PI / 8, Math.PI / 8]) {
        pts.push(sx * F, yF, sz * F, Math.cos(a + da) * mouthR, 0.004, Math.sin(a + da) * mouthR)
        rigR.push(0.0019)
      }
    }
    // The burner frame itself, a square of bars.
    for (let k = 0; k < 4; k++) {
      const c = [[-F, -F], [F, -F], [F, F], [-F, F]]
      const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4]
      pts.push(x0, yF, z0, x1, yF, z1)
      rigR.push(0.0022)
    }
    cableGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
  }
  const RIG = rigR.length
  const cables = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x5b4a3c, roughness: 0.7, metalness: 0.2 }),
    N * RIG
  )
  cables.frustumCulled = false
  scene.add(cables)
  const cableSegs: [THREE.Vector3, THREE.Vector3][] = []
  {
    const a = cableGeo.attributes.position
    for (let i = 0; i < a.count; i += 2) cableSegs.push([new THREE.Vector3().fromBufferAttribute(a, i), new THREE.Vector3().fromBufferAttribute(a, i + 1)])
  }
  // The burner: a stainless coil block hung in the frame, one per balloon.
  const burners = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.011, 0.013, 0.012, 16).translate(0, -0.068, 0),
    new THREE.MeshStandardMaterial({ color: 0xb8b4ac, roughness: 0.35, metalness: 0.9 }),
    N
  )
  burners.frustumCulled = false
  scene.add(burners)
  // Our burner's flame, and the light it throws up into the envelope and down onto the rig.
  const flameMat = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    uniforms: { uFlamePos: { value: new THREE.Vector3() }, uFlameSize: { value: new THREE.Vector2() }, uTime: { value: 0 }, uBurn: { value: 0 }, uSeed: { value: 0 } },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  // Twin burners, so two jets that flicker apart.
  const flameMat2 = flameMat.clone()
  flameMat2.uniforms.uSeed.value = 17.3
  await breathe()
  const flameCard = new THREE.PlaneGeometry(2, 1, 1, 1).translate(0, 0.5, 0)
  for (const m of [flameMat, flameMat2]) {
    const f = new THREE.Mesh(flameCard, m)
    f.frustumCulled = false
    f.renderOrder = 2
    scene.add(f)
  }
  const flameLight = new THREE.PointLight(new THREE.Color(1.0, 0.6, 0.25), 0, 0, 2)
  scene.add(flameLight)

  // ---- Fairy chimneys and trees. A placement pass writes one texel per
  // ground cell; each instance reads its own. The sun's shadow map over
  // the same area is redrawn whenever they are re-placed.
  const sunScene = new THREE.Scene()
  const placeFS = new THREE.Scene()
  const placeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  placeQuad.frustumCulled = false
  placeFS.add(placeQuad)
  const placeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const makeKind = (kind: number, cols: number, rows: number, cell: number, body: THREE.BufferGeometry) => {
    // Two, so the next placement can be drawn while this one is still on screen.
    const plates = [0, 1].map(() => new THREE.WebGLRenderTarget(cols, rows, { type: THREE.FloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }))
    const placeMat = new THREE.ShaderMaterial({
      vertexShader: VERT_FS,
      fragmentShader: PLACE_FRAG,
      uniforms: { ...shared, uCell0: { value: new THREE.Vector2() }, uSize: { value: new THREE.Vector2(cols, rows) }, uCell: { value: cell }, uKind: { value: kind } },
      depthTest: false,
      depthWrite: false,
    })
    const read = { tPlace: { value: plates[0].texture }, uPlaceSize: { value: new THREE.Vector2(cols, rows) }, uKind: { value: kind } }
    // Only placed cells are drawn: their texel indices, read back after each placement.
    const slots = new THREE.InstancedBufferAttribute(new Float32Array(cols * rows), 1)
    slots.setUsage(THREE.DynamicDrawUsage)
    const texels = new Float32Array(cols * rows * 4)
    const geo = new THREE.InstancedBufferGeometry().copy(body as THREE.InstancedBufferGeometry)
    geo.setAttribute("aSlot", slots)
    geo.instanceCount = 0
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: OBJ_VERT, fragmentShader: OBJ_FRAG, uniforms: { ...shared, ...read } }))
    mesh.frustumCulled = false
    scene.add(mesh)
    // The same instances again, drawn into the sun's shadow map.
    const depth = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: OBJ_VERT, fragmentShader: DEPTH_FRAG, uniforms: { ...shared, ...read }, side: THREE.DoubleSide }))
    depth.frustumCulled = false
    sunScene.add(depth)
    let last = ""
    let landed = false
    let asked: Promise<void> | null = null
    const land = (key: string) => {
      let n = 0
      for (let i = 0; i < cols * rows; i++) if (texels[i * 4 + 3] > 0.5) slots.array[n++] = i
      slots.needsUpdate = true
      geo.instanceCount = n
      plates.reverse()
      read.tPlace.value = plates[0].texture
      last = key
      landed = true
    }
    return {
      plates,
      placeMat,
      /** The first placement, read back without waiting on the GPU. */
      async settle(cx: number, cz: number) {
        this.update(cx, cz, true)
        if (asked) await meanwhile(asked)
      },
      /**
       * Re-place only when the camera has moved a whole cell. The list comes
       * back from the GPU a few frames later, since waiting for it would drop
       * one, and the old placement stands until then. True once a new one is in.
       */
      update(cx: number, cz: number, patient = last !== "") {
        // In steps of four cells, so this happens every few seconds, not every one.
        const x0 = Math.floor((cx / cell - cols / 2) / 4) * 4
        const z0 = Math.floor((cz / cell - rows + 10) / 4) * 4
        const key = `${x0},${z0}`
        if (key !== last && !asked) {
          placeMat.uniforms.uCell0.value.set(x0, z0)
          placeQuad.material = placeMat
          renderer.setRenderTarget(plates[1])
          renderer.render(placeFS, placeCam)
          if (patient)
            asked = renderer
              .readRenderTargetPixelsAsync(plates[1], 0, 0, cols, rows, texels)
              .then(() => land(key))
              .finally(() => {
                asked = null
              })
          else {
            renderer.readRenderTargetPixels(plates[1], 0, 0, cols, rows, texels)
            land(key)
          }
        }
        const fresh = landed
        landed = false
        return fresh
      },
      rect: () => {
        const [x0, z0] = last.split(",").map(Number)
        return [x0 * cell, z0 * cell, cols * cell, rows * cell]
      },
    }
  }
  await breathe()
  // A unit lathe for the chimneys: rows packed tight at the cap, from a
  // buried skirt at -0.15 to the top at 1. The vertex shader shapes it.
  const chimneyGeo = (() => {
    const ys = [-0.15, -0.05, 0]
    for (let y = 0.03; y < 0.845; y += 0.03) ys.push(y)
    for (let y = 0.85; y <= 1.0001; y += 0.0125) ys.push(Math.min(y, 1))
    return new THREE.LatheGeometry(ys.map((y) => new THREE.Vector2(1, y)), 20)
  })()
  const treeGeo = new THREE.IcosahedronGeometry(1, 1)
  const kinds = [makeKind(0, 128, 84, 14, chimneyGeo), makeKind(1, 176, 144, 8, treeGeo)]
  chimneyGeo.dispose()
  treeGeo.dispose()
  // The sun's depth: ground on its own grid over the chimneys' area, about 3 m a cell.
  const SUN_W = 3072, SUN_H = 1536
  const sunRT = new THREE.WebGLRenderTarget(SUN_W, SUN_H, { depthBuffer: true, depthTexture: new THREE.DepthTexture(SUN_W, SUN_H, THREE.UnsignedIntType) })
  sunRT.depthTexture!.minFilter = sunRT.depthTexture!.magFilter = THREE.NearestFilter
  shared.tSunDepth.value = sunRT.depthTexture!
  shared.uSunTexel.value.set(1 / SUN_W, 1 / SUN_H)
  await breathe()
  const sunGround = new THREE.Mesh(
    groundGrid(1, 600, 400),
    new THREE.ShaderMaterial({ vertexShader: SUN_TERRAIN_VERT, fragmentShader: DEPTH_FRAG, uniforms: { uRectMin: { value: new THREE.Vector2() }, uRectSize: { value: new THREE.Vector2() } }, side: THREE.DoubleSide })
  )
  sunGround.frustumCulled = false
  sunScene.add(sunGround)
  const sunCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10)
  const corner = new THREE.Vector3()
  function drawSun() {
    const [x0, z0, sx, sz] = kinds[0].rect()
    const gm = sunGround.material as THREE.ShaderMaterial
    gm.uniforms.uRectMin.value.set(x0, z0)
    gm.uniforms.uRectSize.value.set(sx, sz)
    const cx = x0 + sx / 2, cz = z0 + sz / 2
    sunCam.position.set(cx, 200, cz).addScaledVector(sunW, 3000)
    sunCam.up.set(0, 1, 0)
    sunCam.lookAt(cx, 200, cz)
    sunCam.updateMatrixWorld()
    // Fit the box of the area, ground to the tallest walls, in the sun's view.
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity, n = Infinity, f = -Infinity
    for (const X of [x0, x0 + sx]) for (const Z of [z0, z0 + sz]) for (const Y of [-20, 460]) {
      corner.set(X, Y, Z).applyMatrix4(sunCam.matrixWorldInverse)
      l = Math.min(l, corner.x); r = Math.max(r, corner.x)
      b = Math.min(b, corner.y); t = Math.max(t, corner.y)
      n = Math.min(n, -corner.z); f = Math.max(f, -corner.z)
    }
    Object.assign(sunCam, { left: l, right: r, bottom: b, top: t, near: n - 10, far: f + 10 })
    sunCam.updateProjectionMatrix()
    shared.uSunMat.value.multiplyMatrices(sunCam.projectionMatrix, sunCam.matrixWorldInverse)
    renderer.setRenderTarget(sunRT)
    renderer.setClearColor(0x000000, 1)
    renderer.clear()
    renderer.render(sunScene, sunCam)
    shared.uSunOn.value = 1
  }

  // ---- The fleet.
  const crafts: Craft[] = []
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const START = new THREE.Vector3(0, 0, 0)
  START.y = terrainCPU(0, 0) + 150
  crafts.push({ p: START.clone(), vy: 0, heat: 0.5, burn: 0, design: 0, scale: 30, target: 150, spin: 0 })
  await breathe()
  for (let i = 1; i < N; i++) {
    // Spread them out so no two envelopes start side by side or stacked in one line of sight.
    const p = new THREE.Vector3()
    let agl = 0
    const seen = (o: THREE.Vector3) => [(o.x + 14) / (78 - o.z), (o.y - START.y) / (78 - o.z)]
    for (let k = 0; k < 80; k++) {
      p.set((rnd() - 0.5) * 1300, 0, -80 - rnd() * 1100)
      agl = 30 + rnd() * 320
      p.y = terrainCPU(p.x, p.z) + agl
      const [ax, ay] = seen(p)
      if (crafts.every((o) => {
        const [bx, by] = seen(o.p)
        return Math.hypot(o.p.x - p.x, o.p.z - p.z) > 90 && Math.hypot(ax - bx, ay - by) > 0.05 + 22 / (78 - p.z) + (o === crafts[0] ? 0 : 22 / (78 - o.p.z))
      })) break
    }
    crafts.push({ p, vy: 0, heat: 0.5, burn: 0, design: 1 + (i % 7), scale: 26 + rnd() * 8, target: agl, spin: rnd() * 6.28 })
  }
  crafts.forEach((c, i) => (aDesign.array[i] = c.design))
  aDesign.needsUpdate = true

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true })
  const bloomA = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const bloomB = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) =>
    new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.0 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.8, 0.62, 0.6) },
  })

  // ---- State.
  let size: [number, number] = [0, 0]
  let shown = 0
  let lastInput = -99
  let wasPressed = false
  let tapBurn = 0
  const wind = new THREE.Vector3()
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s3 = new THREE.Vector3()
  const camPos = new THREE.Vector3()
  const camLook = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)
  let camInit = false

  function stepCraft(c: Craft, dt: number, burnOn: boolean) {
    // Burner heats the air in the envelope; it cools toward the morning air.
    c.burn += ((burnOn ? 1 : 0) - c.burn) * (1 - Math.exp(-dt * (burnOn ? 9 : 5)))
    c.heat += (c.burn * 0.16 - (c.heat - 0.5) * 0.05) * dt
    const lift = (c.heat - 0.5) * 9
    c.vy += (lift - c.vy * 0.35) * dt
    windAt(c.p.y, wind)
    c.p.addScaledVector(wind, dt)
    c.p.y += c.vy * dt
    const ground = terrainCPU(c.p.x, c.p.z) + 18
    if (c.p.y < ground) {
      c.p.y = ground
      c.vy = Math.max(c.vy, 0)
      c.heat = Math.max(c.heat, 0.52)
    }
  }

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(1.75e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    const hfov = THREE.MathUtils.degToRad(64)
    camera.fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / camera.aspect)), 42, 80)
    camera.updateProjectionMatrix()
  }

  await breathe()
  // Let the fleet settle into its drift before the first frame.
  for (let i = 0; i < 120; i++) for (const c of crafts) stepCraft(c, 1 / 20, c.p.y - terrainCPU(c.p.x, c.p.z) < c.target && c.vy < 0.3)

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [
        [scene, camera, hdr],
        [sunScene, sunCam, sunRT],
        ...kinds.map((k): Pass => [k.placeMat, placeCam, k.plates[0]]),
        [brightMat, fsCam, bloomA],
        [blurMat, fsCam, bloomB],
        [finalMat, fsCam, out.target],
        out.pass,
      ])
      // Where the camera will open, so the first frame finds its chimneys placed.
      const tall = 1 - THREE.MathUtils.smoothstep(w / h, 0.6, 1.2)
      for (const k of kinds) await k.settle(crafts[0].p.x - 24 + tall * 24, crafts[0].p.z + 74 + tall * 14)
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pace = inputs.controls.pace ?? 1
      const sdt = dt * pace

      // Hold to burn; a tap is a short blast. Idle, the pilot holds height.
      const pressed = inputs.pressed ?? false
      if (pressed && !wasPressed) tapBurn = 0.6
      wasPressed = pressed
      if (pressed || (inputs.pointer ?? 0) > 0.05) lastInput = t
      tapBurn = Math.max(0, tapBurn - dt)
      const me = crafts[0]
      const agl = me.p.y - terrainCPU(me.p.x, me.p.z)
      let burnOn = pressed || tapBurn > 0
      if (!pressed && t - lastInput > 4) {
        // Autopilot: bursts to hold about 150 m, wandering a little.
        const want = 150 + 70 * Math.sin(t * 0.05)
        burnOn = burnOn || (agl < want && me.vy < 0.6) || (me.burn > 0.5 && me.vy < 1.2 && agl < want + 10)
      }
      stepCraft(me, sdt, burnOn)
      for (let i = 1; i < N; i++) {
        const c = crafts[i]
        const a = c.p.y - terrainCPU(c.p.x, c.p.z)
        const want = c.target + 30 * Math.sin(t * 0.07 + i)
        stepCraft(c, sdt, (a < want && c.vy < 0.4) || (c.burn > 0.5 && c.vy < 1.0 && a < want + 8))
        // Keep the fleet round us: one that falls far behind comes round again ahead.
        const dx = c.p.x - me.p.x, dz = c.p.z - me.p.z
        if (dz > 120 || Math.abs(dx) > 750 || dz < -1300) {
          c.p.x = me.p.x + (rnd() - 0.5) * 1200
          c.p.z = me.p.z - 700 - rnd() * 500
          c.p.y = terrainCPU(c.p.x, c.p.z) + c.target
          c.vy = 0
        }
      }

      // Instances.
      crafts.forEach((c, i) => {
        q.setFromAxisAngle(up, c.spin + t * 0.02 * (i % 2 ? 1 : -1))
        s3.setScalar(c.scale)
        m4.compose(c.p, q, s3)
        envelopes.setMatrixAt(i, m4)
        baskets.setMatrixAt(i, m4)
        crew.setMatrixAt(i, m4)
        // A steady glow with a slow, small waver: a fast pulse here read as flicker.
        aBurn.array[i] = c.burn * (0.95 + 0.05 * noise(t * 2.5, i * 7.1))
        burners.setMatrixAt(i, m4)
        cableSegs.forEach(([a, b], k) => {
          const pa = tmp.copy(a).applyMatrix4(m4)
          const pb = b.clone().applyMatrix4(m4)
          const d = pb.clone().sub(pa)
          const len = d.length()
          const qq = new THREE.Quaternion().setFromUnitVectors(up, d.normalize())
          const r = rigR[k] * c.scale
          cables.setMatrixAt(i * RIG + k, new THREE.Matrix4().compose(pa, qq, new THREE.Vector3(r, len, r)))
        })
      })
      envelopes.instanceMatrix.needsUpdate = true
      baskets.instanceMatrix.needsUpdate = true
      crew.instanceMatrix.needsUpdate = true
      cables.instanceMatrix.needsUpdate = true
      burners.instanceMatrix.needsUpdate = true
      aBurn.needsUpdate = true
      // Full burn is a jet about two metres tall; idle, only the small blue pilot burns.
      const fl = Math.max(me.burn, 0.0)
      ;[flameMat, flameMat2].forEach((m, k) => {
        const off = (k ? 1 : -1) * me.scale * 0.0045
        m.uniforms.uFlamePos.value.set(me.p.x + off, me.p.y - me.scale * 0.062, me.p.z + off * 0.4)
        m.uniforms.uFlameSize.value.set(me.scale * (0.005 + 0.016 * fl), me.scale * (0.012 + 0.068 * fl) * (k ? 0.92 : 1))
        m.uniforms.uBurn.value = 0.3 + 0.7 * fl
        m.uniforms.uTime.value = t
      })
      flameLight.position.set(me.p.x, me.p.y - me.scale * 0.045, me.p.z)
      flameLight.intensity = 70 * fl * (0.93 + 0.07 * noise(t * 7, 5.1))

      // Camera: off our basket's left side, looking across the valley into
      // the sunrise; our balloon fills the right of the frame.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      const mx = (inputs.mouse[0] - 0.5) * 2
      const my = (inputs.mouse[1] - 0.5) * 2
      tmp.set(-24 + tall * 24 + mx * 3, 6 + my * 2, 74 + tall * 14)
      const wantPos = tmp.clone().add(me.p)
      const wantLook = new THREE.Vector3(me.p.x - 24 + tall * 24, me.p.y + 15 + tall * 8, me.p.z - 200)
      if (!camInit) {
        camPos.copy(wantPos)
        camLook.copy(wantLook)
        camInit = true
      }
      camPos.lerp(wantPos, 1 - Math.exp(-dt * 1.5))
      camLook.lerp(wantLook, 1 - Math.exp(-dt * 1.5))
      camera.position.copy(camPos)
      camera.lookAt(camLook)
      camera.updateMatrixWorld()
      shared.uCam.value.copy(camera.position)
      sunV.value.copy(sunW).transformDirection(camera.matrixWorldInverse)
      // Snap to whole grid cells so vertices land on the same ground and the land never swims.
      const cf = GRID / GRID_N
      terrainFar.uniforms.uOrigin.value.set(Math.round((camera.position.x - GRID / 2) / cf) * cf, Math.round((camera.position.z - GRID * 0.88) / cf) * cf)
      const cn = NEAR / NEAR_N
      const nx = Math.round((camera.position.x - NEAR / 2) / cn) * cn
      const nz = Math.round((camera.position.z - NEAR - 60) / cn) * cn
      terrainNear.uniforms.uOrigin.value.set(nx, nz)
      // The far grid sinks a cell inside the near patch's edge, so the seam stays closed.
      nearBox.set(nx + cf * 1.5, nz + cf * 1.5, nx + NEAR - cf * 1.5, nz + NEAR - cf * 1.5)

      const moved = kinds.map((k) => k.update(camera.position.x, camera.position.z))
      if (moved[0] || moved[1]) drawSun()
      renderer.setRenderTarget(hdr)
      renderer.render(scene, camera)
      pass(brightMat, bloomA)
      blurMat.uniforms.tSrc.value = bloomA.texture
      blurMat.uniforms.uDir.value.set(1 / bloomA.width, 0)
      pass(blurMat, bloomB)
      blurMat.uniforms.tSrc.value = bloomB.texture
      blurMat.uniforms.uDir.value.set(0, 1 / bloomA.height)
      pass(blurMat, bloomA)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.7)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        mesh.geometry?.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose())
        else mat?.dispose()
      })
      cableGeo.dispose()
      envTex.dispose()
      wicker.dispose()
      for (const rt of [hdr, bloomA, bloomB]) rt.dispose()
      sunRT.dispose()
      for (const o of [sunGround]) {
        o.geometry.dispose()
        ;(o.material as THREE.Material).dispose()
      }
      for (const k of kinds) {
        for (const rt of k.plates) rt.dispose()
        k.placeMat.dispose()
      }
      placeQuad.geometry.dispose()
      for (const mm of [brightMat, blurMat, finalMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

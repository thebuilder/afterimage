import * as THREE from "three"
import { breathe, meanwhile } from "@/lib/breathe"
import { compileAhead, openRenderer, pen } from "../three/ahead"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { LINE, autopilot, fly, newFlight } from "./flight"

/**
 * Sea Breeze. A stunt kite on a long beach on a bright, windy afternoon: two
 * ribbon tails streaming behind it, the lines bowing back to your hands, the
 * sea glittering under a low sun, cumulus over the horizon and marram grass
 * on the dunes. Left alone, the flyer loops it round a figure of eight.
 * Press to take the lines: drag right or left to pull that line and turn
 * the kite, hold to power it up through the middle of the window, let go and
 * it climbs to the top and hovers.
 *
 * The kite is a point on a sphere round your hands with a heading across it
 * (see flight.ts). Tails are verlet ribbons dragged toward the moving air,
 * so they write the kite's path into the sky.
 */

const SKY_GLSL = /* glsl */ `
uniform vec3 uSunW;
uniform float uTime;
float kh(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float kn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(kh(i), kh(i + vec2(1, 0)), f.x), mix(kh(i + vec2(0, 1)), kh(i + vec2(1, 1)), f.x), f.y); }
float kfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * kn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; } return s; }
vec3 sunCol() { return vec3(1.0, 0.9, 0.74); }
vec3 skyBase(vec3 d) {
  float y = max(d.y, 0.0);
  vec3 zen = vec3(0.028, 0.130, 0.440);
  vec3 hor = vec3(0.50, 0.66, 0.84);
  vec3 c = mix(zen, vec3(0.105, 0.300, 0.680), pow(1.0 - y, 2.2));
  c = mix(c, hor, pow(1.0 - y, 9.0));
  float mu = max(dot(d, uSunW), 0.0);
  c += sunCol() * (pow(mu, 5.0) * 0.05 + pow(mu, 26.0) * 0.18 + pow(mu, 160.0) * 0.55 + pow(mu, 1800.0) * 9.0);
  return c * 1.0;
}
// Looks the ray-marched clouds up in the panorama made when the scene opens.
uniform sampler2D uClouds;
vec4 clouds(vec3 d) {
  if (d.y < 0.0) return vec4(0.0);
  float el = asin(min(d.y, 1.0)) / 1.5708;
  float az = atan(d.x, -d.z) / 3.1415927 + 0.5 + uTime * 0.0006;
  // Taken at the finest level: the seam of the wrap has no derivative.
  return textureLod(uClouds, vec2(az, sqrt(el)), 0.0);
}
vec3 skyCol(vec3 d) {
  vec3 c = skyBase(d);
  vec4 cl = clouds(d);
  c = c * (1.0 - cl.a) + cl.rgb;
  // A low headland far off to the left, blue in the haze.
  float az = atan(d.x, -d.z);
  float land = 0.017 * smoothstep(-1.15, -0.62, az) * (1.0 - smoothstep(-0.30, 0.02, az)) * (0.72 + 0.20 * kfbm(vec2(az * 14.0, 2.0)) + 0.22 * sin(az * 9.0));
  float on = smoothstep(land + 0.0012, land - 0.0012, d.y) * smoothstep(0.0, 0.004, land);
  return mix(c, mix(vec3(0.30, 0.40, 0.55), vec3(0.42, 0.52, 0.66), smoothstep(land, 0.0, d.y)), on * 0.85);
}
`

/**
 * Fair-weather cumulus, marched once into a panorama of the half of the sky
 * over the sea, mirrored behind the viewer (elevation runs with the
 * square of v, so the horizon gets most of the texels). Premultiplied.
 */
const CLOUD_FRAG = /* glsl */ `
uniform vec3 uSunW;
varying vec2 vUv;
float h3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
const float BASE = 0.75;
const float TOP = 3.3;
// Kilometres. Heaps on a flat base, domed above, their skins boiled into knuckles.
float density(vec3 p, int fine) {
  float h = (p.y - BASE) / (TOP - BASE);
  if (h < 0.0 || h > 1.0) return 0.0;
  vec3 q = vec3(p.x, 0.0, p.z);
  float field = n3(q * 0.21 + vec3(4.3, 0.5, 9.1)) * 0.62 + n3(q * 0.55 + vec3(1.7, 3.5, 2.2)) * 0.38;
  float room = field - 0.50;
  if (room < 0.0) return 0.0;
  float tall = clamp(room * 5.0, 0.0, 1.0);
  float d = room * 5.5 - h * mix(5.5, 1.9, tall);
  if (d < -0.97) return 0.0;
  float a = 0.5, s = 0.0;
  if (fine == 0) return max(d + 0.36 * (1.15 + 1.5 * h), 0.0);
  vec3 r = p * 1.55;
  for (int i = 0; i < 5; i++) {
    if (i >= fine) break;
    // Folded noise makes billows, not wisps.
    s += a * abs(n3(r) * 2.0 - 1.0);
    r = r * 2.07 + vec3(3.1, 1.7, 5.3);
    a *= 0.55;
  }
  d += (0.36 - s) * (1.15 + 1.5 * h);
  return clamp(d * 2.6, 0.0, 1.0) * smoothstep(0.0, 0.05, h);
}
void main() {
  float az = (vUv.x - 0.5) * 3.1415927;
  float el = vUv.y * vUv.y * 1.5708;
  vec3 d = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  float dy = max(d.y, 0.012);
  float t0 = BASE / dy, t1 = min(TOP / dy, 62.0);
  vec3 col = vec3(0.0);
  float T = 1.0;
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  if (t0 < t1) {
    float t = t0;
    float ds = 0.0;
    bool in_ = false;
    int idle = 0;
    float mu = dot(d, uSunW);
    float phase = 0.55 + 0.45 * mu * mu + 1.3 * pow(max(mu, 0.0), 10.0);
    // Long strides through clear air, and a step back to take the cloud's skin
    // finely: a coarse step there tears its edge into combs.
    for (int i = 0; i < 560; i++) {
      float fine = 0.022 + t * 0.0045;
      if (!in_) {
        t += fine * 3.5;
        if (t > t1) break;
        if (density(d * t, 0) <= 0.0) continue;
        in_ = true;
        idle = 0;
        t -= fine * 3.5;
        ds = fine * jit;
      }
      t += ds;
      ds = fine;
      if (t > t1) break;
      vec3 p = d * t;
      if (density(p, 0) <= 0.0) { idle++; if (idle > 7) in_ = false; continue; }
      idle = 0;
      float k = density(p, 5);
      if (k > 0.0) {
        float o = 0.0;
        for (int j = 1; j <= 5; j++) { float r = float(j); o += density(p + uSunW * 0.035 * r * r, 3) * 0.07 * r; }
        float h = (p.y - BASE) / (TOP - BASE);
        float sun = exp(-o * 7.0) * 0.80 + exp(-o * 1.2) * 0.20;
        vec3 lit = vec3(1.0, 0.89, 0.74) * 1.42 * sun * phase * (1.0 - 0.55 * exp(-k * 4.0));
        lit += mix(vec3(0.25, 0.31, 0.44), vec3(0.42, 0.52, 0.72), smoothstep(0.0, 0.55, h)) * 0.50;
        // Far ones sink into the haze.
        lit = mix(vec3(0.60, 0.70, 0.83), lit, exp(-t * 0.026));
        float a = 1.0 - exp(-k * fine * 9.0);
        col += T * a * lit;
        T *= 1.0 - a;
        if (T < 0.02) break;
      }
    }
  }
  float a = (1.0 - T) * smoothstep(0.0, 0.022, el);
  gl_FragColor = vec4(col * smoothstep(0.0, 0.022, el), a);
}
`

// The march starts a little off at every texel; this melts what is left of that.
const SOFT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec4 c = vec4(0.0);
  float w = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -3; x <= 3; x++) {
      float k = exp(-float(x * x) * 0.22 - float(y * y) * 0.7);
      c += texture2D(tSrc, vUv + uDir * vec2(float(x), float(y))) * k;
      w += k;
    }
  gl_FragColor = c / w;
}
`

// Beach height: a gentle slope into the sea, low swales, dunes at the sides
// near the viewer.
const SAND_GLSL = /* glsl */ `
float sandH(vec2 p) {
  float h = 0.35 + 0.032 * p.y + 0.05 * sin(p.x * 0.21 + p.y * 0.07) + 0.03 * sin(p.x * 0.5 - p.y * 0.3);
  float side = smoothstep(4.0, 11.0, abs(p.x)) * smoothstep(-16.0, -3.0, p.y);
  h += side * (1.3 + 0.5 * sin(p.x * 0.35 + 1.0) + 0.3 * sin(p.y * 0.4 + p.x * 0.2));
  return h;
}
`
function sandH(x: number, z: number) {
  const ss = (a: number, b: number, t: number) => {
    const k = Math.min(1, Math.max(0, (t - a) / (b - a)))
    return k * k * (3 - 2 * k)
  }
  let h = 0.35 + 0.032 * z + 0.05 * Math.sin(x * 0.21 + z * 0.07) + 0.03 * Math.sin(x * 0.5 - z * 0.3)
  const side = ss(4, 11, Math.abs(x)) * ss(-16, -3, z)
  h += side * (1.3 + 0.5 * Math.sin(x * 0.35 + 1) + 0.3 * Math.sin(z * 0.4 + x * 0.2))
  return h
}

/** How much larger than a pocket stunt kite this one is flown. */
const KITE = 2.2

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
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol; uniform float uExposure;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * 0.06;
  c = aces(c * uExposure);
  vec2 e = vUv * (1.0 - vUv);
  c *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 14.0, 0.0, 1.0), 0.5));
  c = srgb(c);
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  c = mix(uFadeCol, c, uFade);
  gl_FragColor = vec4(c, 1.0);
}
`

const OCEAN_FRAG = /* glsl */ `
${SKY_GLSL}
${SAND_GLSL}
uniform vec3 uCam;
varying vec3 vW;
// The sea's slope: swell rolling in, then ever shorter waves crossing it from
// all round the wind, each noise not a sine so no crest runs on for ever.
vec3 crossed(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  float a = kh(i), b = kh(i + vec2(1, 0)), c = kh(i + vec2(0, 1)), d = kh(i + vec2(1, 1));
  return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
    du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
}
vec4 sea(vec2 p, float t, float dist, float foot) {
  vec2 g = vec2(0.0);
  float lost = 0.0, hh = 0.0;
  float wl = 13.0, st = 0.135;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float ang = (kh(vec2(fi, 8.0)) - 0.5) * (0.35 + 0.17 * fi);
    float ca = cos(ang), sa = sin(ang);
    mat2 m = mat2(ca, sa, -sa, ca);
    vec2 s = vec2(0.34 + 0.05 * fi, 1.0) / wl;
    vec2 q = (m * p) * s + vec2(fi * 17.0, -t * 0.30 / pow(wl, 0.35));
    // What a pixel cannot hold turns into roughness.
    float keep = (1.0 - smoothstep(wl * 9.0, wl * 42.0, dist)) * (1.0 - smoothstep(0.2, 0.6, foot / wl));
    vec3 n = crossed(q);
    g += (n.yz * s * wl * st) * m * keep;
    hh += (n.x - 0.5) * st * keep;
    lost += st * st * (1.0 - keep);
    wl *= 0.58;
    st *= 1.08;
  }
  return vec4(g, lost, hh);
}
// Seen this flat, a pixel holds metres of water. Detail finer than that lands on
// other pixels every frame and flickers, so the foam's patches grow with
// distance: never much under three pixels tall, going over from one size to the next.
float patches(vec2 p, float size) {
  float l = max(log2(size / 0.34), 0.0);
  float k = floor(l);
  vec2 s = vec2(0.92, 0.5);
  float n = kn(p * pow(s, vec2(k)) + k * 7.3);
  if (l > 0.0) n = mix(n, kn(p * pow(s, vec2(k + 1.0)) + (k + 1.0) * 7.3), smoothstep(0.2, 0.8, l - k));
  return n;
}
float held(float size) { return 1.0 - smoothstep(0.22, 0.65, size); }
// Foam at a place in metres: how ragged its edge is, and how closed its skin.
vec2 foamAt(vec2 p, vec2 foot) {
  vec2 lp = p * vec2(1.1, 2.0);
  float lace = 0.62 * patches(lp, foot.y * 2.0) + 0.38 * mix(0.5, kfbm(lp * 2.03 + 9.2), held(foot.y * 4.0));
  vec2 cp = p * vec2(4.6, 4.2) + lace * 2.5 * held(foot.y * 3.0);
  float torn = mix(0.5, patches(cp * vec2(1.9, 1.0) + 31.0, foot.y * 4.2), held(foot.x * 8.7));
  // Slanted a little, and torn along the edges, or the holes show the grid they come from.
  return vec2(lace, abs(0.68 * patches(cp + vec2(torn * 1.6, 0.0), foot.y * 4.2) + 0.32 * torn - 0.5) * 2.3);
}
void main() {
  vec3 V = normalize(uCam - vW);
  float dist = length(uCam - vW);
  vec2 foot = fwidth(vW.xz);
  float depth = -sandH(vW.xz);
  // Metres out from the waterline, and the swash running up and back.
  float sd = depth / 0.032;
  float blur = 0.6 * foot.y;
  float run = 0.9 * sin(uTime * 0.62 + kn(vW.xz * vec2(0.10, 0.02)) * 5.0) + 1.3 * (kn(vec2(vW.x * 0.16, uTime * 0.12)) - 0.5);
  float inn = sd + 1.2 + run;
  if (inn < -0.4) discard;
  vec4 w = sea(vW.xz, uTime, dist, foot.y);
  float calm = smoothstep(-0.5, 5.0, sd);
  vec3 N = normalize(vec3(-w.x * calm, 1.0, -w.y * calm));
  // At a grazing look only the near faces of the waves show.
  N = normalize(N + vec3(V.x, 0.0, V.z) * 0.32 * smoothstep(6.0, 90.0, dist));
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  // Clear over sand, green over the bar, blue beyond it; weed and the shadow
  // of the clouds darken it in broad patches.
  float bar = 0.5 * exp(-pow((sd - 34.0) / 9.0, 2.0));
  float far = smoothstep(1.0, 60.0, sd) * (1.0 - bar);
  vec3 body = mix(vec3(0.20, 0.42, 0.38), vec3(0.030, 0.235, 0.290), smoothstep(0.0, 26.0, sd));
  body = mix(body, vec3(0.010, 0.085, 0.200), far * smoothstep(10.0, 110.0, sd));
  body *= 0.70 + 0.55 * kfbm(vW.xz * vec2(0.012, 0.03) + 3.0) + w.w * 2.6;
  vec3 sky = mix(skyBase(normalize(R + vec3(0.0, 0.12, 0.0))), vec3(0.60, 0.70, 0.82), 0.25) * 0.85;
  vec3 c = mix(body, sky, fres * 0.85);
  // Sun on the water, broken up by every wave there is.
  float sp = 1.0 / (0.004 + w.z * 0.5);
  c += sunCol() * pow(max(dot(R, uSunW), 0.0), min(sp, 900.0)) * min(sp, 900.0) * 0.012;
  // Three breakers coming in: a bright torn crest, white water behind it that
  // thins to lace, green light through the face in front.
  // The foam rides in with its breaker and slips back from the crest slowly. Were
  // it to lie still on the water, the crest would run over a new pattern several
  // times a second and boil like film played too fast.
  vec2 ride = vec2(vW.x, sd + run + uTime * 0.03), skin = foamAt(ride, foot), wash = skin;
  float foam = 0.0, face = 0.0, lip = 0.0;
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float cyc = fract(uTime * 0.030 + fi * 0.25 + 0.1);
    float at = mix(38.0, 0.5, cyc) + (kn(vec2(vW.x * 0.035 + fi * 9.0, uTime * 0.012)) - 0.5) * 13.0 + (kn(vec2(vW.x * 0.4, fi)) - 0.5) * 1.1;
    float o = sd - at;
    float along = smoothstep(0.32, 0.62, kn(vec2(vW.x * 0.05 + fi * 5.0, fi * 3.0 + uTime * 0.03)));
    float live = along * smoothstep(0.0, 0.18, cyc) * smoothstep(1.0, 0.86, cyc);
    // Near the sand it is spent: the holes open until only scraps are left.
    float spent = smoothstep(0.70, 0.98, cyc);
    float len = mix(2.0, 8.0, cyc);
    if (live > 0.0 && o > -0.5 - 2.0 * blur && o < len * 1.8 + 2.0 * blur) {
      vec2 q = vec2(vW.x + fi * 37.0, o - uTime * 0.22);
      vec2 k = foamAt(q, foot);
      float f = smoothstep(-0.35 - blur, 0.1 + blur, o) * smoothstep(len + blur, 0.2 - blur, o + (k.x - 0.5) * len * 1.5) * mix(1.0, smoothstep(0.0, 0.95, k.y + 0.55 * exp(-o * 0.9) - 0.5 * smoothstep(0.8, len * 0.7, o) - 0.55 * spent), max(smoothstep(0.2, 1.6, o), spent));
      // Behind the crest the last scraps thin out instead of drifting as lone dashes.
      f *= smoothstep(0.0, 0.6, f) * live;
      if (f > foam) { foam = f; skin = k; ride = q; }
      lip = max(lip, live * smoothstep(-0.4 - blur, 0.0, o) * smoothstep(0.9 + blur, 0.1, o + (k.y - 0.4) * 0.8));
    }
    face += live * smoothstep(-1.5 - blur, -0.25 + blur, o) * smoothstep(0.05 + blur, -0.15 - blur, o);
  }
  c = mix(c, vec3(0.10, 0.42, 0.40), min(face, 1.0) * 0.55);
  // The thin sheet on the sand ends in a line of froth.
  float froth = smoothstep(0.55 + blur, 0.1 - blur, abs(inn - 0.25) + (wash.x - 0.5) * 0.7);
  froth = max(froth, 0.6 * smoothstep(0.75, 0.15, wash.y + 0.10 * inn) * smoothstep(4.5, 0.5, inn));
  foam = clamp(max(foam, froth * 0.9), 0.0, 1.0);
  // Bubbles have thickness: the sunny side of each heap is bright, thin water
  // between them stays green.
  float heap = kn(ride * vec2(5.0, 9.0)) - kn(ride * vec2(5.0, 9.0) + vec2(0.45, 0.3));
  vec3 foamCol = vec3(0.98, 0.97, 0.95) * (0.66 + 0.30 * skin.x + 0.22 * skin.y + 0.5 * heap * held(foot.y * 9.0));
  // The front of the breaker faces away from the sun.
  foamCol *= 1.0 - vec3(0.36, 0.27, 0.22) * lip;
  foamCol = mix(vec3(0.42, 0.66, 0.66), foamCol, smoothstep(0.15, 0.75, foam));
  c = mix(c, foamCol, foam * 0.92);
  float haze = 1.0 - exp(-dist * 0.0009);
  c = mix(c, skyBase(normalize(vec3(-V.x, 0.015, -V.z))), haze);
  float sheet = smoothstep(-0.1, 0.5 + blur, inn) * mix(0.35, 1.0, smoothstep(-0.5, 7.0, sd));
  gl_FragColor = vec4(c, clamp(max(sheet, foam), 0.0, 1.0));
}
`

function ripstopTexture() {
  const c = document.createElement("canvas")
  c.width = 1024
  c.height = 512
  const g = pen(c)
  const W = 1024, H = 512
  // u runs wingtip to wingtip, v tail (bottom) to nose (top).
  const panel = (pts: [number, number][], col: string) => {
    g.fillStyle = col
    g.beginPath()
    pts.forEach(([x, y], i) => (i ? g.lineTo(x * W, (1 - y) * H) : g.moveTo(x * W, (1 - y) * H)))
    g.closePath()
    g.fill()
  }
  g.fillStyle = "#f4efe6"
  g.fillRect(0, 0, W, H)
  // Chevrons: coral, saffron, white, navy, mirrored about the spine.
  const bands: [number, string][] = [
    [0.0, "#d93420"],
    [0.2, "#ee8a12"],
    [0.36, "#f1ebe0"],
    [0.47, "#17285a"],
    [0.6, "#d93420"],
    [0.84, "#f1ebe0"],
  ]
  for (let i = 0; i < bands.length; i++) {
    const v0 = bands[i][0]
    const v1 = i + 1 < bands.length ? bands[i + 1][0] : 1.2
    for (const s of [-1, 1]) {
      const x0 = 0.5, xe = 0.5 + s * 0.5
      panel(
        [
          [x0, v0 + 0.25],
          [xe, v0 - 0.25],
          [xe, v1 - 0.25],
          [x0, v1 + 0.25],
        ],
        bands[i][1]
      )
    }
  }
  // Ripstop grid.
  g.strokeStyle = "rgba(0,0,0,0.07)"
  g.lineWidth = 1
  for (let x = 0; x < W; x += 6) {
    g.beginPath()
    g.moveTo(x, 0)
    g.lineTo(x, H)
    g.stroke()
  }
  for (let y = 0; y < H; y += 6) {
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(W, y)
    g.stroke()
  }
  // Seams down the chevrons and the spine, and the leading-edge sleeve.
  g.strokeStyle = "rgba(20,10,5,0.35)"
  g.lineWidth = 3
  for (let i = 1; i < bands.length; i++) {
    const v = bands[i][0]
    g.beginPath()
    g.moveTo(0, (1 - (v - 0.25)) * H)
    g.lineTo(W / 2, (1 - (v + 0.25)) * H)
    g.lineTo(W, (1 - (v - 0.25)) * H)
    g.stroke()
  }
  // Doubled cloth lets less light through: the hems along the seams, the
  // sleeve of the leading edge, patches at the nose, the tips and the spreader.
  g.strokeStyle = "rgba(40,22,10,0.16)"
  g.lineWidth = 11
  for (let i = 1; i < bands.length; i++) {
    const v = bands[i][0]
    g.beginPath()
    g.moveTo(0, (1 - (v - 0.25)) * H)
    g.lineTo(W / 2, (1 - (v + 0.25)) * H)
    g.lineTo(W, (1 - (v - 0.25)) * H)
    g.stroke()
  }
  g.strokeStyle = "rgba(18,16,24,0.72)"
  g.lineWidth = 30
  g.beginPath()
  g.moveTo(0, H)
  g.lineTo(W / 2, 0)
  g.lineTo(W, H)
  g.stroke()
  g.fillStyle = "rgba(18,16,24,0.78)"
  for (const [x, y, r] of [
    [0.5, 1, 44],
    [0.03, 0.02, 34],
    [0.97, 0.02, 34],
    [0.229, 0.385, 17],
    [0.771, 0.385, 17],
    [0.5, 0.385, 20],
  ]) {
    g.beginPath()
    g.arc(x * W, (1 - y) * H, r, 0, 7)
    g.fill()
  }
  g.fillStyle = "rgba(15,15,25,0.9)"
  g.fillRect(W / 2 - 4, 0, 8, H)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/** The sail: a swept delta with billow between the spars, nose along +y, front toward +z. */
function sailGeometry() {
  const NU = 28, NV = 12
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  const SPAN = 1.75
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++) {
      const u = (i / NU) * 2 - 1
      const v = j / NV
      const a = Math.abs(u)
      const yLe = 1.0 - 1.3 * a
      const yTe = -0.05 - 0.25 * a * a
      const x = SPAN * u
      const y = yTe + (yLe - yTe) * v
      // Billow between leading edge and trailing edge, and the wings swept
      // back away from the wind.
      const z = -0.12 * Math.sin(Math.PI * v) * (1 - a * a) * (0.6 + 0.4 * Math.abs(Math.sin(a * Math.PI * 2))) - 0.32 * a
      pos.push(x, y, z)
      uv.push((u + 1) / 2, (y + 0.3) / 1.3)
    }
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++) {
      const a = j * (NU + 1) + i
      const b = a + 1
      const c = a + NU + 1
      const d = c + 1
      idx.push(a, b, d, a, d, c)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/** Which way the sun lies from the camera, for cloth that lets it through. */
const sunV: THREE.IUniform<THREE.Vector3> = { value: new THREE.Vector3() }

/** Rows drawn for each length of tail that is simulated, and points across it. */
const FINE = 4
const ACROSS = 5

/** A ribbon tail: verlet nodes, drawn as a strip that flutters as it twists. */
class Tail {
  readonly n: number
  readonly seg: number
  readonly p: Float32Array
  readonly q: Float32Array
  readonly mesh: THREE.Mesh
  private pos: Float32Array
  private nor: Float32Array
  private width: number
  private rows: number

  constructor(n: number, seg: number, width: number, color: THREE.Color, start: THREE.Vector3) {
    this.n = n
    this.seg = seg
    this.width = width
    this.p = new Float32Array(n * 3)
    this.q = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      this.p.set([start.x, start.y - i * seg * 0.3, start.z - i * seg * 0.9], i * 3)
      this.q.set([start.x, start.y - i * seg * 0.3, start.z - i * seg * 0.9], i * 3)
    }
    this.rows = (n - 1) * FINE + 1
    this.pos = new Float32Array(this.rows * ACROSS * 3)
    this.nor = new Float32Array(this.rows * ACROSS * 3)
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute("normal", new THREE.BufferAttribute(this.nor, 3))
    const idx: number[] = []
    for (let i = 0; i < this.rows - 1; i++)
      for (let k = 0; k < ACROSS - 1; k++) {
        const a = i * ACROSS + k
        idx.push(a, a + 1, a + ACROSS, a + 1, a + ACROSS + 1, a + ACROSS)
      }
    g.setIndex(idx)
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.42, side: THREE.DoubleSide })
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSunV = sunV
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSunV;").replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
  // Thin satin: the side in shade is lit through from the sunny one.
  float thru = max(-dot(normal, uSunV), 0.0);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.9, 0.75) * (thru * 0.42 + 0.03);`
      )
    }
    this.mesh = new THREE.Mesh(g, m)
    this.mesh.frustumCulled = false
  }

  step(dt: number, root: THREE.Vector3, air: THREE.Vector3) {
    const { p, q, n, seg } = this
    p[0] = root.x
    p[1] = root.y
    p[2] = root.z
    q[0] = root.x
    q[1] = root.y
    q[2] = root.z
    const kd = 1 - Math.exp(-dt * 2.6)
    for (let i = 1; i < n; i++) {
      const o = i * 3
      for (let a = 0; a < 3; a++) {
        const v = (p[o + a] - q[o + a]) / dt
        const av = a === 0 ? air.x : a === 1 ? air.y : air.z
        const nv = v + (av - v) * kd + (a === 1 ? -1.2 * dt : 0)
        q[o + a] = p[o + a]
        p[o + a] += nv * dt
      }
    }
    for (let it = 0; it < 3; it++)
      for (let i = 1; i < n; i++) {
        const o = i * 3, o0 = o - 3
        const dx = p[o] - p[o0], dy = p[o + 1] - p[o0 + 1], dz = p[o + 2] - p[o0 + 2]
        const l = Math.hypot(dx, dy, dz) || 1e-6
        const k = (l - seg) / l
        // The root is held by the kite; the rest share the correction.
        const w0 = i === 1 ? 0 : 0.5
        const w1 = i === 1 ? 1 : 0.5
        p[o0] += dx * k * w0
        p[o0 + 1] += dy * k * w0
        p[o0 + 2] += dz * k * w0
        p[o] -= dx * k * w1
        p[o + 1] -= dy * k * w1
        p[o + 2] -= dz * k * w1
      }
  }

  draw(t: number, cam: THREE.Vector3) {
    const { p, n, pos, nor, rows } = this
    const at = new THREE.Vector3()
    const d = new THREE.Vector3()
    const toCam = new THREE.Vector3()
    const side = new THREE.Vector3()
    const nn = new THREE.Vector3()
    const v = new THREE.Vector3()
    const tw = new THREE.Quaternion()
    const node = (i: number, a: number) => p[Math.min(n - 1, Math.max(0, i)) * 3 + a]
    for (let r = 0; r < rows; r++) {
      const i = Math.min(n - 2, Math.floor(r / FINE))
      const u = r / FINE - i
      const s = i + u
      // A smooth curve through the simulated points, and its direction.
      for (let a = 0; a < 3; a++) {
        const p0 = node(i - 1, a), p1 = node(i, a), p2 = node(i + 1, a), p3 = node(i + 2, a)
        const c1 = (p2 - p0) / 2, c2 = p0 - 2.5 * p1 + 2 * p2 - p3 / 2, c3 = (p3 - p0) / 2 + 1.5 * (p1 - p2)
        at.setComponent(a, p1 + u * (c1 + u * (c2 + u * c3)))
        d.setComponent(a, c1 + u * (2 * c2 + u * 3 * c3))
      }
      d.normalize()
      toCam.subVectors(cam, at).normalize()
      side.crossVectors(d, toCam).normalize()
      // Flutter: a twist wave running down the ribbon.
      tw.setFromAxisAngle(d, 0.35 + Math.sin(t * 9 - s * 0.42) * (0.25 + 1.1 * (s / n)) + s * 0.05)
      side.applyQuaternion(tw)
      nn.crossVectors(side, d).normalize()
      // Eased in from the knot, cut to a swallow point at the end.
      const root = Math.min(1, s / 6)
      const w = this.width * Math.min(1, (n - 1 - s) / 9 + 0.02) * (0.55 + 0.45 * root * root * (3 - 2 * root)) * 0.5
      // The wind cups it, a little this way and a little that.
      const cup = 0.55 + 0.35 * Math.sin(t * 5 - s * 0.3)
      for (let k = 0; k < ACROSS; k++) {
        const x = 1 - (2 * k) / (ACROSS - 1)
        const o = (r * ACROSS + k) * 3
        v.copy(at).addScaledVector(side, x * w).addScaledVector(nn, -x * x * cup * w * 0.5).toArray(pos, o)
        v.copy(nn).addScaledVector(side, x * cup).normalize().toArray(nor, o)
      }
    }
    const g = this.mesh.geometry
    g.attributes.position.needsUpdate = true
    g.attributes.normal.needsUpdate = true
  }
}

export default async function createKite(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas, { depth: false, stencil: false, preserveDrawingBuffer: false })
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 3000)
  const cloudMap = new THREE.WebGLRenderTarget(3072, 900, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.MirroredRepeatWrapping })
  const sunW = new THREE.Vector3(0.80, 0.47, -0.36).normalize()
  const cloudSoft = cloudMap.clone()
  const shared: Record<string, THREE.IUniform> = { uSunW: { value: sunW }, uTime: { value: 0 }, uClouds: { value: cloudSoft.texture } }

  // ---- Sky dome.
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: shared,
    vertexShader: /* glsl */ `varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${SKY_GLSL}\nvarying vec3 vD;\nvoid main() { vec3 d = normalize(vD); gl_FragColor = vec4(skyCol(d), 1.0); }`,
  })
  await breathe()
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 64, 32), skyMat)
  sky.frustumCulled = false
  sky.renderOrder = -1
  scene.add(sky)

  await breathe()
  // ---- Light.
  const sun = new THREE.DirectionalLight(new THREE.Color(1.0, 0.92, 0.8), 3.0)
  sun.position.copy(sunW).multiplyScalar(60)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const sc = sun.shadow.camera as THREE.OrthographicCamera
  sc.left = -26
  sc.right = 26
  sc.top = 26
  sc.bottom = -26
  sc.near = 1
  sc.far = 160
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.04
  sun.target.position.set(0, 0, -12)
  scene.add(sun, sun.target)
  scene.add(new THREE.HemisphereLight(new THREE.Color(0.55, 0.68, 0.95), new THREE.Color(0.62, 0.52, 0.38), 1.0))

  await breathe()
  // ---- Beach.
  const sandGeo = new THREE.PlaneGeometry(220, 160, 220, 160)
  await breathe()
  sandGeo.rotateX(-Math.PI / 2)
  await breathe()
  {
    const p = sandGeo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i) - 50
      p.setZ(i, z)
      p.setY(i, sandH(x, z))
    }
    sandGeo.computeVertexNormals()
  }
  await breathe()
  const sandMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.8, 0.63, 0.42), roughness: 0.95 })
  sandMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, shared)
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vSW;")
      .replace("#include <project_vertex>", "#include <project_vertex>\n  vSW = (modelMatrix * vec4(transformed, 1.0)).xyz;")
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vSW;\nuniform float uTime;\nfloat sh2(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }\nfloat sn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(sh2(i), sh2(i + vec2(1, 0)), f.x), mix(sh2(i + vec2(0, 1)), sh2(i + vec2(1, 1)), f.x), f.y); }`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
  float wet = 1.0 - smoothstep(0.03, 0.22, vSW.y);
  mat2 rt = mat2(0.8, 0.6, -0.6, 0.8);
  float mott = sn(rt * vSW.xz * 0.7) * 0.5 + sn(vSW.xz * 1.9) * 0.3 + sn(rt * vSW.xz * 6.3) * 0.2;
  diffuseColor.rgb *= mix(0.80, 1.12, mott);
  // Grain in three sizes, each faded before it shimmers.
  float foot = max(length(dFdx(vSW)), length(dFdy(vSW)));
  float grain = 0.0;
  for (int i = 0; i < 3; i++) {
    float f = 60.0 * pow(2.3, float(i));
    grain += (sn(rt * vSW.xz * f + float(i) * 7.0) - 0.5) * (1.0 - smoothstep(0.25, 0.7, foot * f));
  }
  diffuseColor.rgb *= 1.0 + grain * 0.62;
  // Bits of shell.
  vec2 sc = vSW.xz * 9.0;
  float shell = step(0.965, sh2(floor(sc))) * smoothstep(0.20, 0.10, length(fract(sc) - 0.5)) * (1.0 - smoothstep(0.02, 0.05, foot));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.80, 0.72), shell * 0.8);
  // The wrack line: dried seaweed and bits left by the last high tide.
  float wr = smoothstep(0.06, 0.0, abs(vSW.y - 0.36 - 0.05 * sn(vSW.xz * vec2(0.08, 0.5)))) * smoothstep(0.45, 0.75, sn(vSW.xz * vec2(1.2, 4.0)));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.13, 0.08), wr * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.48, 0.46), wet);
`
      )
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>
  {
    // Wind ripples across the dry sand, fading with distance before they alias.
    vec2 q = vSW.xz;
    float ph = q.x * 34.0 + q.y * 9.0 + sn(q * 0.6) * 14.0 + sn(q * 2.3) * 4.0;
    float fw = fwidth(ph);
    float amp = 0.30 * (0.35 + 0.65 * smoothstep(0.25, 0.75, sn(q * 0.35))) * (1.0 - smoothstep(0.5, 1.4, fw)) * (1.0 - wet);
    // Steep lee side, long windward side.
    float sl = cos(ph) + 0.35 * cos(2.0 * ph + 0.6);
    vec3 bump = vec3(sl * 0.97, 0.0, sl * 0.26) * amp;
    // Scuffs and hollows left by feet and wind.
    float e = 0.05;
    float s0 = sn(q * 2.6);
    bump.xz += vec2(sn((q + vec2(e, 0.0)) * 2.6) - s0, sn((q + vec2(0.0, e)) * 2.6) - s0) / e * 0.09 * (1.0 - wet);
    vec3 bv = (viewMatrix * vec4(bump, 0.0)).xyz;
    normal = normalize(normal - bv);
  }`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = mix(roughnessFactor, 0.25, wet * 0.8);")
  }
  const sand = new THREE.Mesh(sandGeo, sandMat)
  sand.receiveShadow = true
  scene.add(sand)

  // ---- Sea.
  const oceanMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...shared, uCam: { value: new THREE.Vector3() } },
    vertexShader: /* glsl */ `varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: OCEAN_FRAG,
  })
  const oceanGeo = new THREE.PlaneGeometry(6000, 3000, 1, 1)
  oceanGeo.rotateX(-Math.PI / 2)
  oceanGeo.translate(0, 0, -1500 - 6)
  const ocean = new THREE.Mesh(oceanGeo, oceanMat)
  ocean.renderOrder = 1
  scene.add(ocean)

  // ---- Groyne: weathered posts and rails running out into the sea.
  {
    const wood = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.30, 0.235, 0.18), roughness: 0.9 })
    wood.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWo;")
        .replace("#include <project_vertex>", "#include <project_vertex>\n  vWo = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;")
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWo;\nfloat wh(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\nfloat wv(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1, 0)), f.x), mix(wh(i + vec2(0, 1)), wh(i + vec2(1, 1)), f.x), f.y); }")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
  // Silvered on top, split along the grain, dark and green with weed below the tide.
  float grain = wv(vec2(dot(vWo.xz, vec2(23.0, 17.0)), vWo.y * 2.2));
  diffuseColor.rgb *= 0.62 + 0.75 * grain;
  float tide = smoothstep(0.62, 0.30, vWo.y + (wv(vWo.xz * 5.0) - 0.5) * 0.25);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.055, 0.075, 0.035) * (0.6 + 0.8 * grain), tide * 0.85);`
        )
    }
    const N = 30
    const x0 = (i: number) => -8.6 - i * 0.03
    const z0 = (i: number) => -4.5 - i * 1.15
    const topAt = (i: number) => 1.12 - i * 0.012 + Math.sin(i * 2.3) * 0.1
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.115, 0.14, 2.6, 12), wood, N)
    const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.2, 1.17), wood, (N - 1) * 3)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const one = new THREE.Vector3(1, 1, 1)
    for (let i = 0; i < N; i++) {
      q.setFromEuler(new THREE.Euler(Math.sin(i * 3.1) * 0.05, i, Math.sin(i * 1.3) * 0.05))
      posts.setMatrixAt(i, m.compose(new THREE.Vector3(x0(i), topAt(i) - 1.3, z0(i)), q, one))
      if (i === N - 1) break
      for (let k = 0; k < 3; k++) {
        q.setFromEuler(new THREE.Euler(Math.sin(i * 5.3 + k * 2.1) * 0.025, 0.026, 0))
        rails.setMatrixAt(i * 3 + k, m.compose(new THREE.Vector3(x0(i + 0.5) + 0.13, 0.72 - k * 0.24 - i * 0.012, z0(i + 0.5)), q, one))
      }
    }
    for (const o of [posts, rails]) {
      o.castShadow = o.receiveShadow = true
      scene.add(o)
    }
  }

  // ---- Marram grass on the dunes.
  const grassUniforms = { uTime: shared.uTime, uGust: { value: 1 } }
  await breathe()
  {
    const blade = new THREE.PlaneGeometry(0.024, 1, 1, 6)
    blade.translate(0, 0.5, 0)
    const p = blade.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      p.setX(i, p.getX(i) * (0.55 + 1.35 * y * (1 - y)))
      p.setZ(i, -0.18 * y * y)
    }
    blade.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide })
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, grassUniforms)
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uGust;\nvarying float vUp;").replace(
        "#include <project_vertex>",
        `vec4 mvPosition = vec4(transformed, 1.0);
  mvPosition = instanceMatrix * mvPosition;
  vec4 wp = modelMatrix * mvPosition;
  vec3 root = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float hh = clamp(transformed.y, 0.0, 1.0);
  vUp = hh;
  float ph = uTime * 2.2 + root.x * 0.6 + root.z * 0.3;
  float sway = (0.35 + 0.25 * sin(ph) + 0.1 * sin(ph * 2.7)) * uGust;
  wp.z -= sway * hh * hh * 0.55 * (wp.y - root.y + 0.2);
  wp.y -= sway * hh * hh * 0.12;
  mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;`
      )
      // Dark where the clump is thick, and the sun coming through the blades above.
      sh.uniforms.uSunV = sunV
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vUp;\nuniform vec3 uSunV;")
        .replace("#include <color_fragment>", "#include <color_fragment>\n  diffuseColor.rgb *= mix(0.42, 1.25, smoothstep(0.0, 0.7, vUp));\n  // Sand has blown up round the foot of every blade.\n  diffuseColor.rgb = mix(vec3(0.40, 0.32, 0.22), diffuseColor.rgb, smoothstep(0.02, 0.16, vUp));\n  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.50, 0.28), 0.55 * smoothstep(0.55, 1.0, vUp));")
        .replace("#include <aomap_fragment>", "#include <aomap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.92, 0.6) * (0.12 + 0.55 * max(-dot(normal, uSunV), 0.0)) * vUp;")
    }
    const N = 9600
    const grass = new THREE.InstancedMesh(blade, mat, N)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const col = new THREE.Color()
    let s = 5
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    let i = 0
    while (i < N) {
      // Clumps on the dunes either side, more on the right.
      const right = rnd() < 0.72
      const cx = (right ? 1 : -1) * (5 + rnd() * 10)
      const cz = -12 + rnd() * 13
      if (sandH(cx, cz) < 0.6) continue
      const k = 14 + Math.floor(rnd() * 30)
      for (let j = 0; j < k && i < N; j++, i++) {
        const r = rnd() * 0.5
        const a = rnd() * 6.28
        const x = cx + Math.cos(a) * r
        const z = cz + Math.sin(a) * r
        q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.5, rnd() * 6.28, (rnd() - 0.5) * 0.5))
        const hgt = (rnd() < 0.35 ? 0.16 + rnd() * 0.22 : 0.5 + rnd() * 0.6) * (1 - r * 0.5)
        m.compose(new THREE.Vector3(x, sandH(x, z) - 0.03, z), q, new THREE.Vector3(1, hgt, 1))
        grass.setMatrixAt(i, m)
        col.setRGB(0.34 + rnd() * 0.18, 0.40 + rnd() * 0.14, 0.17 + rnd() * 0.08)
        if (rnd() < 0.25) col.setRGB(0.72, 0.58, 0.32)
        grass.setColorAt(i, col)
      }
    }
    grass.castShadow = true
    grass.receiveShadow = true
    scene.add(grass)
  }

  await breathe()
  // ---- The kite.
  const ripstop = ripstopTexture()
  const sailMat = new THREE.MeshStandardMaterial({ map: ripstop, roughness: 0.45, side: THREE.DoubleSide })
  sailMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSunV: sunV })
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uSunV;").replace(
      "#include <aomap_fragment>",
      `#include <aomap_fragment>
  {
    // Nylon lets the sun through: the sail glows when it is between you and the sun.
    vec3 V = normalize(vViewPosition);
    float through = pow(max(dot(-V, uSunV), 0.0), 4.0) * 1.6 + 0.85;
    float back = max(-dot(normal, uSunV), 0.0);
    // Wind strains the cloth: creases fan out from the spars, and the
    // trailing edge buzzes.
    vec2 q = vec2(abs(vMapUv.x - 0.5) * 2.0, vMapUv.y);
    float fan = atan(q.y - 1.05, q.x + 0.12);
    float cre = sin(fan * 46.0 + sin(q.x * 9.0) * 1.4) * 0.5 + sin(fan * 97.0 + q.x * 14.0) * 0.25;
    float loose = smoothstep(0.1, 0.55, q.x) * smoothstep(1.0, 0.75, q.x);
    through *= 1.0 + cre * (0.12 + 0.20 * loose);
    // Each panel is cut to belly: it fills with light in its middle and folds dark along the seams.
    through *= 0.80 + 0.36 * smoothstep(0.0, 0.5, q.y - 0.02) * (0.75 + 0.25 * sin(q.x * 7.0 + 1.2));
    through *= 0.82 + 0.30 * smoothstep(0.0, 0.22, q.x) * smoothstep(1.05, 0.6, q.x);
    totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.9, 0.75) * through * (back * 0.95 + 0.10);
  }`
    )
  }
  const kite = new THREE.Group()
  const sail = new THREE.Mesh(sailGeometry(), sailMat)
  kite.add(sail)
  await breathe()
  {
    // Carbon spars and the spreader, standing just in front of the sail.
    const carbon = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.35, metalness: 0.2 })
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = new THREE.Vector3().subVectors(b, a)
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, d.length(), 6), carbon)
      m.position.copy(a).add(b).multiplyScalar(0.5)
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())
      kite.add(m)
    }
    const nose = new THREE.Vector3(0, 1.0, 0.02)
    rod(nose, new THREE.Vector3(-1.75, -0.3, -0.3), 0.016)
    rod(nose, new THREE.Vector3(1.75, -0.3, -0.3), 0.016)
    rod(nose, new THREE.Vector3(0, -0.05, 0.02), 0.014)
    // The spreader is two halves meeting in a fitting on the spine, bowed back with the wings.
    const hub = new THREE.Vector3(0, 0.2, 0.05)
    for (const s of [-1, 1]) rod(hub, new THREE.Vector3(s * 0.95, 0.2, -0.13), 0.012)
    rod(new THREE.Vector3(0, 0.14, 0.045), new THREE.Vector3(0, 0.26, 0.045), 0.028)
  }
  kite.scale.setScalar(KITE)
  scene.add(kite)

  const tails = [
    new Tail(56, 0.2, 0.46, new THREE.Color(0.82, 0.10, 0.045), new THREE.Vector3(0, 10, -18)),
    new Tail(56, 0.2, 0.46, new THREE.Color(0.95, 0.47, 0.03), new THREE.Vector3(0, 10, -18)),
    new Tail(74, 0.2, 0.34, new THREE.Color(0.055, 0.11, 0.34), new THREE.Vector3(0, 10, -18)),
  ]
  for (const t of tails) scene.add(t.mesh)

  // Flying lines.
  const LN = 32
  // Each is a strip a few pixels wide that always faces the camera and fades
  // to its edges, so a line far thinner than a pixel still draws unbroken.
  const linePx = { value: new THREE.Vector2(1, 1) }
  const lineMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { uPx: linePx },
    vertexShader: /* glsl */ `
attribute vec3 aNext; attribute float aSide;
uniform vec2 uPx;
varying float vS; varying float vK;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aNext, 1.0);
  vec2 d = (b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05)) * uPx;
  vec2 n = normalize(vec2(-d.y, d.x) + 1e-6);
  // Two millimetres of line, in pixels.
  float wide = 0.0022 * projectionMatrix[1][1] * uPx.y * 0.5 / max(a.w, 0.05);
  float half_ = max(wide, 0.0) * 0.5 + 1.0;
  vS = aSide * half_;
  vK = wide;
  a.xy += n * aSide * half_ * 2.0 / uPx * a.w;
  gl_Position = a;
}`,
    fragmentShader: /* glsl */ `
varying float vS; varying float vK;
void main() {
  float cov = clamp(max(vK, 0.55) * 0.5 + 0.5 - abs(vS), 0.0, 1.0);
  gl_FragColor = vec4(vec3(0.045, 0.05, 0.065), cov * 0.72);
}`,
  })
  const lines = [0, 1].map(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(LN * 6), 3))
    g.setAttribute("aNext", new THREE.BufferAttribute(new Float32Array(LN * 6), 3))
    g.setAttribute("aSide", new THREE.BufferAttribute(new Float32Array(LN * 2).map((_, i) => (i % 2 ? 1 : -1)), 1))
    const idx: number[] = []
    for (let i = 0; i < LN - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(idx)
    const l = new THREE.Mesh(g, lineMat)
    l.frustumCulled = false
    l.renderOrder = 3
    scene.add(l)
    return l
  })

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
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 2.2 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uExposure: { value: 0.9 },
    uFadeCol: { value: new THREE.Vector3(0.55, 0.68, 0.84) },
  })

  const cloudMat = fsMat(CLOUD_FRAG, { uSunW: shared.uSunW })
  const softMat = fsMat(SOFT_FRAG, { tSrc: { value: cloudMap.texture }, uDir: { value: new THREE.Vector2(1 / cloudMap.width, 1 / cloudMap.height) } })
  let cloudsTo = 0
  const drawClouds = (width: number) => {
    cloudMap.scissorTest = true
    cloudMap.scissor.set(cloudsTo, 0, width, cloudMap.height)
    pass(cloudMat, cloudMap)
    cloudsTo += width
    if (cloudsTo < cloudMap.width) return
    pass(softMat, cloudSoft)
    cloudMap.dispose()
  }

  // ---- State.
  const f = newFlight()
  const HANDS = new THREE.Vector3(0, 1.05, 0)
  const eye = new THREE.Vector3(0.3, 1.62, 0.9)
  const kp = new THREE.Vector3()
  const radial = new THREE.Vector3()
  const ePhi = new THREE.Vector3()
  const eTh = new THREE.Vector3()
  const head = new THREE.Vector3()
  const xAx = new THREE.Vector3()
  const basis = new THREE.Matrix4()
  const air = new THREE.Vector3()
  const tmp = new THREE.Vector3()
  const look = new THREE.Vector3()
  const lookS = new THREE.Vector3(0, 12, -26)
  let size: [number, number] = [0, 0]
  let shown = 0
  let wasPressed = false
  /** Where the hand came down, and the point it steers from. */
  let downX = 0.5
  let pressX = 0.5
  let pressT = 0
  let lastInput = -99
  let tug = 0
  let simT = 0
  let first = true

  function place() {
    const ct = Math.cos(f.theta), st = Math.sin(f.theta), cp = Math.cos(f.phi), sp = Math.sin(f.phi)
    radial.set(ct * sp, st, -ct * cp)
    kp.copy(HANDS).addScaledVector(radial, LINE)
    eTh.set(-st * sp, ct, st * cp) // toward the zenith
    ePhi.set(cp, 0, sp) // to the flyer's right
    head.copy(eTh).multiplyScalar(Math.cos(f.psi)).addScaledVector(ePhi, Math.sin(f.psi))
    // Sail faces the flyer, nose along the heading.
    const zAx = tmp.copy(radial).negate()
    xAx.crossVectors(head, zAx).normalize()
    basis.makeBasis(xAx, head, zAx)
    kite.position.copy(kp)
    kite.quaternion.setFromRotationMatrix(basis)
    kite.updateMatrixWorld()
  }

  function stepWorld(dt: number, t: number, steer: number, pull: number, wind = 1) {
    const gust = 1 + 0.12 * Math.sin(t * 0.7) + 0.07 * Math.sin(t * 1.9 + 1)
    fly(f, dt, steer, pull, gust, wind)
    place()
    // The tails trail from the trailing edge into the moving air.
    air.set(0, 0.4, -7.5 * gust * wind)
    const roots = [new THREE.Vector3(-0.9, -0.105, -0.165), new THREE.Vector3(0.9, -0.105, -0.165), new THREE.Vector3(0, -0.035, 0)]
    tails.forEach((tl, i) => tl.step(dt, roots[i].applyMatrix4(kite.matrixWorld), air))
  }

  function drawLines() {
    const sag = 0.35 + 3.0 / Math.max(4, f.speed)
    lines.forEach((l, k) => {
      const s = k ? 1 : -1
      const hand = tmp.set(HANDS.x + s * 0.22, HANDS.y, HANDS.z)
      const bridle = new THREE.Vector3(s * 0.55, 0.35, 0.3).applyMatrix4(kite.matrixWorld)
      const { position, aNext } = l.geometry.attributes as Record<string, THREE.BufferAttribute>
      const at = (u: number, o: number, to: THREE.BufferAttribute) => {
        const b = 4 * u * (1 - u)
        for (let e = 0; e < 2; e++)
          to.setXYZ(o + e, hand.x + (bridle.x - hand.x) * u, hand.y + (bridle.y - hand.y) * u - sag * b, hand.z + (bridle.z - hand.z) * u - sag * 0.6 * b)
      }
      for (let i = 0; i < LN; i++) {
        at(i / (LN - 1), i * 2, position)
        at((i + 1) / (LN - 1), i * 2, aNext)
      }
      position.needsUpdate = aNext.needsUpdate = true
    })
  }

  /** How far the camera may be behind the kite: free at first, then held short of `room`. */
  function trail(behind: number, room: number) {
    const over = Math.abs(behind) - room * 0.55
    if (over <= 0) return behind
    return Math.sign(behind) * room * (0.55 + 0.45 * Math.tanh(over / (room * 0.45)))
  }

  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    bloomA.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    bloomB.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    linePx.value.set(sw, sh)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    const aspect = w / h
    camera.aspect = aspect
    const hfov = THREE.MathUtils.degToRad(46)
    const vfovFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hfov / 2) / aspect))
    camera.fov = THREE.MathUtils.clamp(vfovFromH, 50, 72)
    camera.updateProjectionMatrix()
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [
        [scene, camera, hdr],
        [cloudMat, fsCam, cloudMap],
        [brightMat, fsCam, bloomA],
        [blurMat, fsCam, bloomB],
        [finalMat, fsCam, out.target],
        out.pass,
      ])
      // The clouds, a strip at a time so nothing else waits long for them.
      while (cloudsTo < cloudMap.width) {
        drawClouds(64)
        await meanwhile(new Promise((r) => setTimeout(r)))
      }
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      if (cloudsTo < cloudMap.width) drawClouds(cloudMap.width - cloudsTo)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const windK = inputs.controls.wind ?? 1
      shared.uTime.value = t
      grassUniforms.uGust.value = windK * (1 + 0.15 * Math.sin(t * 0.7))

      if (first) {
        // Already flying when the page opens: tails streaming, mid-loop.
        first = false
        for (let i = 0; i < 240; i++) {
          simT += 1 / 60
          stepWorld(1 / 60, simT - 4, autopilot(f), 0)
        }
        renderer.shadowMap.needsUpdate = true
      }

      // The lines in your hands: drag sideways to pull one line and turn,
      // hold for power; a quick tap is a tug.
      const pressed = inputs.pressed ?? false
      if (pressed && !wasPressed) {
        pressX = downX = inputs.mouse[0]
        pressT = t
      }
      if (!pressed && wasPressed && t - pressT < 0.25 && Math.abs(inputs.mouse[0] - downX) < 0.02) tug = 1
      wasPressed = pressed
      if (pressed) lastInput = t
      let steer = 0
      let pull = 0
      if (pressed) {
        // Full lock is a thumb's travel. Past that the grip comes along with the
        // hand, so moving back turns the kite back at once.
        const reach = Math.min(0.18, 130 / w)
        pressX = THREE.MathUtils.clamp(pressX, inputs.mouse[0] - reach, inputs.mouse[0] + reach)
        steer = (inputs.mouse[0] - pressX) / reach
        pull = Math.min(1, (t - pressT) / 0.3)
      } else if (t - lastInput > 3.5) steer = autopilot(f)
      tug *= Math.exp(-dt * 3)
      pull = Math.max(pull, tug)

      const sub = 2
      for (let i = 0; i < sub; i++) {
        simT += dt / sub
        stepWorld(dt / sub, simT, steer, pull, windK)
      }
      drawLines()

      // Camera: standing behind the flyer, following the kite a little.
      const aspect = w / h
      const tall = 1 - THREE.MathUtils.smoothstep(aspect, 0.6, 1.2)
      camera.position.copy(eye)
      camera.position.x += (inputs.mouse[0] - 0.5) * 0.25
      tmp.subVectors(kp, camera.position)
      const elev = Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z))
      const az = Math.atan2(tmp.x, -tmp.z)
      const pitch = 0.24 + 0.35 * (elev - 0.4)
      // Keep the kite well inside the frame wherever it flies.
      const vh = THREE.MathUtils.degToRad(camera.fov) / 2
      const hh = Math.atan(Math.tan(vh) * camera.aspect)
      let yaw = az * (0.45 + tall * 0.2) - tall * 0.13
      yaw = THREE.MathUtils.clamp(yaw, az - Math.max(0.02, Math.min(hh * 0.5, hh - 0.2)), az + Math.max(0.02, Math.min(hh * 0.5, hh - 0.2)))
      // The beach never leaves the picture, however high it climbs.
      const pitchK = Math.min(Math.max(pitch, elev - vh * 0.62), vh * (0.70 + 0.1 * tall))
      look.set(Math.sin(yaw) * Math.cos(pitchK), Math.sin(pitchK), -Math.cos(yaw) * Math.cos(pitchK)).multiplyScalar(30).add(camera.position)
      lookS.lerp(look, 1 - Math.exp(-dt * 2.6))
      // The camera trails a fast kite, but never so far that a wing is cut off.
      tmp.subVectors(lookS, camera.position)
      const lookAz = az - trail(az - Math.atan2(tmp.x, -tmp.z), Math.max(0.05, hh - 0.19))
      const lookUp = elev - trail(elev - Math.atan2(tmp.y, Math.hypot(tmp.x, tmp.z)), vh - 0.17)
      tmp.set(Math.sin(lookAz) * Math.cos(lookUp), Math.sin(lookUp), -Math.cos(lookAz) * Math.cos(lookUp))
      camera.lookAt(tmp.add(camera.position))
      camera.updateMatrixWorld()
      for (const tl of tails) tl.draw(t, camera.position)
      ;(oceanMat.uniforms.uCam.value as THREE.Vector3).copy(camera.position)
      sunV.value.copy(sunW).transformDirection(camera.matrixWorldInverse)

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
      ripstop.dispose()
      for (const rt of [hdr, bloomA, bloomB, cloudMap, cloudSoft]) rt.dispose()
      for (const mm of [brightMat, blurMat, finalMat, cloudMat, softMat]) mm.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

/** The light every surface on the moor shares, as GLSL. Units are metres. */

export const NOISE_GLSL = /* glsl */ `
float sh1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float sn(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(sh1(i), sh1(i + vec2(1, 0)), f.x), mix(sh1(i + vec2(0, 1)), sh1(i + vec2(1, 1)), f.x), f.y);
}
float sfbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * sn(p); p = mat2(0.8, -0.6, 0.6, 0.8) * p * 2.03 + 17.1; a *= 0.5; } return s; }
float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float n3(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
`

// The sky, shared by the dome and by the haze on the ground so they meet at the horizon.
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSun; uniform vec3 uSunCol; uniform float uDay; uniform float uTwi; uniform float uNight;
vec3 skyCol(vec3 d) {
  float el = uSun.y;
  float t = max(d.y, 0.0);
  float mu = max(dot(d, uSun), 0.0);
  vec2 dh = normalize(d.xz + 1e-5), sh = normalize(uSun.xz + 1e-5);
  float toward = dot(dh, sh) * 0.5 + 0.5;
  // Day: a pale winter blue, whiter low down.
  vec3 c = mix(vec3(0.42, 0.55, 0.76), vec3(0.030, 0.105, 0.38), pow(t, 0.30));
  // Low sun: a narrow band of gold and orange along the horizon toward it, a
  // breath of rose above that, and the far side of the sky greyed to lilac.
  float low = 1.0 - smoothstep(0.04, 0.27, el);
  float deep = smoothstep(0.10, -0.01, el);
  vec3 gold = mix(vec3(1.15, 0.70, 0.30), vec3(1.25, 0.46, 0.10), deep);
  vec3 rose = mix(vec3(0.80, 0.50, 0.46), vec3(0.80, 0.33, 0.33), deep);
  c = mix(c, rose, low * 0.62 * exp(-pow((t - 0.115) / 0.12, 2.0)) * (0.30 + 0.70 * toward));
  c = mix(c, gold, low * exp(-t * 15.0) * pow(toward, 1.8));
  c = mix(c, vec3(0.44, 0.42, 0.60), low * exp(-t * 7.0) * (1.0 - toward) * 0.55);
  c *= mix(1.0, 0.72, low * smoothstep(0.05, 0.6, t));
  // Light spilling round the sun.
  c += uSunCol * (pow(mu, 5200.0) * 2.6 + pow(mu, 620.0) * 0.85 + pow(mu, 48.0) * (0.10 + 0.40 * low) + pow(mu, 7.0) * 0.11 * low);
  c *= uDay * 0.72;
  // Twilight: earth shadow and the pink belt opposite, a glow left where the sun went.
  vec3 tw = mix(vec3(0.20, 0.23, 0.40), vec3(0.035, 0.065, 0.18), pow(t, 0.5));
  tw += vec3(0.55, 0.30, 0.38) * exp(-pow((t - 0.12) / 0.07, 2.0)) * (1.0 - toward) * 0.5;
  tw += vec3(1.1, 0.44, 0.16) * exp(-t * 10.0) * pow(toward, 4.0) * 1.1;
  c += tw * uTwi;
  c += mix(vec3(0.018, 0.026, 0.05), vec3(0.004, 0.007, 0.018), pow(t, 0.4)) * uNight;
  return c;
}
`

export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uCam;
uniform vec3 uKey;      // toward the sun by day, the moon by night
uniform vec3 uKeyCol;
uniform vec3 uUp;       // light from the sky overhead
uniform vec3 uDown;     // light thrown back up by the snow
uniform vec3 uLow;      // light from the bright horizon under the sun
uniform highp sampler2DShadow tShade; uniform sampler2D tDepth;
uniform mat4 uShade; uniform vec4 uBox;   // width, height and depth of the shadow box, metres
const vec2 VOG[16] = vec2[16](
  vec2(0.177, 0.0), vec2(-0.226, 0.207), vec2(0.034, -0.394), vec2(0.285, 0.371), vec2(-0.522, -0.093), vec2(0.494, -0.313), vec2(-0.166, 0.616), vec2(-0.314, -0.608),
  vec2(0.683, 0.249), vec2(-0.711, 0.293), vec2(0.343, -0.733), vec2(0.253, 0.810), vec2(-0.765, -0.443), vec2(0.897, -0.196), vec2(-0.549, 0.778), vec2(-0.127, -0.976));
/// How much of the sun's disc is seen from p past the stones: the shade is
/// sharp at a stone's foot and softens as it stretches away.
float sunlit(vec3 p, vec3 n) {
  vec3 q = (uShade * vec4(p + n * 0.05, 1.0)).xyz;
  if (min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0) return 1.0;
  q.z = min(q.z, 0.9998);
  vec2 m = 1.0 / uBox.xy;
  float near = 0.0, k = 0.0;
  for (int i = 0; i < 16; i += 2) {
    float z = texture2D(tDepth, q.xy + VOG[i] * m * 0.55).r;
    if (z < q.z - 0.0006) { near += z; k += 1.0; }
  }
  float pen = 0.35;
  if (k > 0.0) pen = clamp((q.z - near / k) * uBox.z * 0.0085, 0.028, 0.5);
  else return 1.0;
  float s = 0.0;
  for (int i = 0; i < 16; i++) s += texture(tShade, vec3(q.xy + VOG[i] * m * pen, q.z - 0.0002));
  return s / 16.0;
}
/// Light from everywhere but the sun itself.
vec3 around(vec3 n) {
  vec3 c = mix(uDown, uUp, smoothstep(-0.8, 0.9, n.y));
  vec2 s = normalize(uSun.xz + 1e-5);
  return c + uLow * pow(max(dot(n.xz, s) * 0.5 + 0.5, 0.0), 2.0) * (1.0 - 0.5 * abs(n.y));
}
/// Frost haze between the eye and p: thin air everywhere, and a shallow layer
/// of ice mist lying on the snow.
vec3 hazed(vec3 c, vec3 p) {
  vec3 v = p - uCam;
  float d = length(v);
  vec3 dir = v / d;
  float a = max(uCam.y - 0.5, 0.0) / 2.6, b = max(p.y - 0.5, 0.0) / 2.6;
  float col = abs(a - b) < 1e-3 ? exp(-a) : (exp(-min(a, b)) - exp(-max(a, b))) / abs(a - b);
  float f = 1.0 - exp(-d * 0.00075 - max(d - 16.0, 0.0) * 0.0022 * col);
  return mix(c, skyCol(normalize(vec3(dir.x, 0.018, dir.z))), f * 0.94);
}
`

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`
export const SKY_FRAG = /* glsl */ `
${SKY_GLSL}
${NOISE_GLSL}
varying vec3 vDir;
uniform float uTime;
uniform vec3 uMoon;
float wisps(vec2 p) {
  // High ice cloud, combed out by the wind.
  vec2 w = vec2(sfbm(p * 0.7), sfbm(p * 0.7 + 9.0)) - 0.5;
  vec2 q = mat2(0.86, -0.5, 0.5, 0.86) * p + w * 1.5;
  float a = sfbm(vec2(q.x * 0.55, q.y * 2.6));
  float b = sfbm(vec2(q.x * 1.9, q.y * 9.0) + 4.0);
  return smoothstep(0.42, 0.86, a + 0.28 * (b - 0.4)) * smoothstep(0.30, 0.62, sfbm(p * 0.33 + 3.0));
}
float flocks(vec2 p) {
  // A lower deck breaking up into small rolls.
  float field = smoothstep(0.42, 0.72, sfbm(p * 0.45 + 20.0));
  float a = sfbm(p * 2.3 + vec2(sfbm(p * 1.1), 0.0) * 1.2);
  return smoothstep(0.40, 0.72, a) * field;
}
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyCol(d);
  float mu = max(dot(d, uSun), 0.0);
  // Clouds, on two flat decks, warm underneath while the sun is low.
  if (d.y > 0.004) {
    float low = 1.0 - smoothstep(0.03, 0.30, uSun.y);
    vec2 pl = d.xz / (d.y + 0.10);
    float thinOut = smoothstep(0.006, 0.09, d.y);
    vec2 drift = vec2(uTime * 0.0035, uTime * 0.0012);
    float w = wisps(pl * 0.62 + drift) * thinOut;
    vec2 pf = pl * 1.05 + drift * 1.8;
    float f = flocks(pf) * thinOut;
    vec2 sd = normalize(uSun.xz) * 0.10;
    float lit = clamp(0.5 + (f - flocks(pf + sd)) * 1.6, 0.0, 1.0);
    vec3 grey = skyCol(normalize(vec3(d.x, 0.35, d.z))) * 0.75 + vec3(0.06, 0.065, 0.10) * uDay;
    vec3 sunny = uSunCol * uDay * (0.36 + 0.9 * pow(mu, 8.0) + 1.5 * pow(mu, 60.0));
    c = mix(c, grey * 0.8 + sunny * mix(0.75, 1.0, low), w * 0.52);
    c = mix(c, grey * mix(0.75, 1.0, lit) + sunny * (0.18 + 0.95 * lit), f * 0.72);
  }
  // The sun's disc, a little larger than life, darker at its rim.
  float r = acos(clamp(dot(d, uSun), -1.0, 1.0)) / radians(0.52);
  float disc = smoothstep(1.10, 0.72, r) * (0.55 + 0.45 * sqrt(max(1.0 - r * r, 0.0)));
  c += uSunCol * disc * 11.0 * smoothstep(-0.01, 0.004, d.y);
  // The moon by night, a pale disc with faint maria and a halo.
  {
    float mm = dot(d, uMoon);
    float rr = acos(clamp(mm, -1.0, 1.0)) / radians(0.6);
    vec3 mt = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
    vec2 mp = vec2(dot(d - uMoon, mt), dot(d - uMoon, cross(mt, uMoon))) / radians(0.6);
    float maria = sn(mp * 2.2 + 3.0) * 0.5 + sn(mp * 5.0) * 0.25;
    c += vec3(0.85, 0.88, 0.95) * smoothstep(1.0, 0.9, rr) * (1.6 - maria * 0.9) * uNight;
    c += vec3(0.3, 0.36, 0.5) * pow(max(mm, 0.0), 2000.0) * 0.06 * uNight;
  }
  // Stars, on a grid over the sphere, twinkling a little, only well above the horizon.
  if (uNight > 0.01) {
    vec2 sp = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 160.0;
    vec2 cell = floor(sp);
    float hs = sh1(cell);
    vec2 o = vec2(sh1(cell + 7.1), sh1(cell + 3.3)) * 0.7 + 0.15;
    float dd = length(fract(sp) - o);
    float star = smoothstep(0.12, 0.0, dd) * step(0.965, hs) * pow((hs - 0.965) / 0.035, 3.0);
    star *= 0.75 + 0.25 * sin(uTime * (2.0 + hs * 5.0) + hs * 40.0);
    c += vec3(0.9, 0.93, 1.0) * star * 3.0 * uNight * smoothstep(0.03, 0.2, d.y);
  }
  gl_FragColor = vec4(c, 1.0);
}
`

/** The snow's own relief: wind ripples, soft drifts, crumbs, and a walker's prints. */
export const SNOW_GLSL = /* glsl */ `
uniform vec4 uPath; // footprints: start xz, step direction xz
float drift(vec2 p) {
  // Sastrugi: long low ridges the wind has cut, steep on one side.
  vec2 q = mat2(0.42, -0.91, 0.91, 0.42) * p;
  float bend = sn(p * 0.23) * 2.6 + sn(p * 0.9 + 5.0) * 0.5;
  float where = smoothstep(0.34, 0.66, sn(p * 0.085 + 2.0));
  float a = sn(vec2(q.x * 0.30, q.y * 1.35 + bend));
  float b = sn(vec2(q.x * 0.9 + 7.0, q.y * 3.6 + bend * 2.0));
  float ridge = (1.0 - abs(2.0 * a - 1.0));
  return (ridge * ridge * 0.050 + b * 0.016) * where + sn(p * 0.22 + 11.0) * 0.16 + sn(p * 0.7) * 0.035;
}
// Each size of grain lies turned from the last, so no weave shows.
float crumbs(vec2 p) {
  vec2 a = mat2(0.83, 0.56, -0.56, 0.83) * p, b = mat2(0.34, -0.94, 0.94, 0.34) * p, c = mat2(-0.61, 0.79, -0.79, -0.61) * p;
  a += 0.10 * vec2(sn(b * 5.0), sn(b * 5.0 + 7.0));
  return (sn(a * 6.5) + sn(b * 8.1 + 3.0)) * 0.0026 + (sn(b * 19.0) + sn(c * 24.0)) * 0.0013 + (sn(c * 53.0) + sn(a * 67.0)) * 0.0006;
}
/// The mark of a boot, sole and heel, with the snow heaved up round it.
vec2 prints(vec2 p) {
  vec2 a = uPath.xy; vec2 dir = normalize(uPath.zw); vec2 nrm = vec2(-dir.y, dir.x);
  float s = dot(p - a, dir) / 0.74;
  float inn = 0.0, rim = 0.0;
  for (int k = -1; k <= 2; k++) {
    float i = floor(s) + float(k);
    if (i < 0.0 || i > 54.0) continue;
    float side = mod(i, 2.0) < 0.5 ? -1.0 : 1.0;
    // The walker wanders a little: a slow sway of the line.
    vec2 c = a + dir * (i * 0.74 + (sh1(vec2(i, 5.0)) - 0.5) * 0.10) + nrm * (side * 0.15 + sin(i * 0.23) * 0.7 + (sh1(vec2(i, 3.0)) - 0.5) * 0.07);
    vec2 d = p - c;
    float turn = side * 0.14 + (sh1(vec2(i, 9.0)) - 0.5) * 0.2;
    d = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * vec2(dot(d, dir), dot(d, nrm));
    float e = min(length((d - vec2(0.065, 0.0)) / vec2(0.135, 0.072)), length((d + vec2(0.115, 0.0)) / vec2(0.080, 0.058)));
    e += (sn(p * 26.0) - 0.5) * 0.30;
    inn = max(inn, 1.0 - smoothstep(0.62, 1.05, e));
    rim = max(rim, exp(-pow((e - 1.35) / 0.30, 2.0)));
  }
  return vec2(inn, rim);
}
float snowH(vec2 p) { vec2 b = prints(p); return drift(p) + crumbs(p) - b.x * 0.115 + b.y * 0.026; }
`

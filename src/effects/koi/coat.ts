import { NOISE } from "../ice/sky"
import { SKIN_END } from "./body"


/**
 * A koi's skin painted once, laid out flat: along the fish, and round it with
 * the back in the middle. Colour is kept as its square root. Alpha is how high
 * the scales stand.
 *
 * `uBlots` are the patches, each a place (along, round), how long and how wide.
 * The first five are red, the rest black (or white, on a showa).
 *
 * `uCoat` goes by what a breeder calls them: 0 kohaku, 1 sanke, 2 showa,
 * 3 yamabuki, 4 platinum, 5 chagoi, 6 tancho, 7 asagi.
 */
export const COAT_FRAG = /* glsl */ `
${NOISE}
uniform int uCoat; uniform float uSeed; uniform vec4 uBlots[10];
varying vec2 vUv;
const vec3 SHIRO = vec3(0.60, 0.52, 0.415);
const vec3 HI = vec3(0.70, 0.058, 0.008);
const vec3 SUMI = vec3(0.010, 0.011, 0.014);

float patches(vec2 q, int from, int to) {
  vec2 w = (nz(vec2(q.x * 1.1, q.y * 0.34) + uSeed).xy - 0.5) * vec2(0.13, 0.42) + (nz(vec2(q.x * 4.0, q.y * 1.3) + uSeed * 1.7).yx - 0.5) * vec2(0.036, 0.13);
  float f = -1.0;
  for (int i = from; i < to; i++) {
    vec4 b = uBlots[i];
    if (b.z <= 0.0) continue;
    vec2 o = (q + w - b.xy) / b.zw;
    f = max(f, 1.0 - length(o));
  }
  return f;
}
/** A patch's edge: soft towards the head, where white scales lie over it, and cut along the scales behind. */
float inked(vec2 q, vec2 cell, int from, int to, float scaled) {
  float a = patches(q, from, to), b = patches(cell, from, to);
  float soft = smoothstep(-0.07, 0.07, a), cut = smoothstep(-0.03, 0.03, mix(a, b, 0.8));
  return mix(soft, cut, scaled * 0.75);
}
void main() {
  float a = vUv.x * ${SKIN_END.toFixed(2)}, t = (vUv.y - 0.5) * 2.0;
  vec2 q = vec2(a, t);
  // Scales: rows that overlap like tiles, the ones nearer the head on top.
  float back = smoothstep(0.62, 0.05, abs(t));
  float brow = 0.178 + 0.02 * back + 0.006 * sin(t * 40.0);
  float scaled = smoothstep(brow, brow + 0.012, a);
  vec2 g = vec2((a - 0.17) / 0.0168, vUv.y * 26.0);
  g += (nz(q * vec2(2.0, 0.6) + uSeed).xy - 0.5) * vec2(0.5, 0.35);
  float base = floor(g.x), rim = 1.0, under = 1.0; vec2 cell = q; float pick = 0.0; bool found = false;
  for (int i = -1; i <= 1; i++) {
    float r = base + float(i), odd = mod(r, 2.0) * 0.5;
    float c = floor(g.y - odd + 0.5) + odd;
    float d = length(vec2((g.x - r) / 1.34, (g.y - c) / 0.64));
    if (d < 1.0 && !found) { found = true; rim = d; cell = vec2(0.17 + (r + 0.4) * 0.0168, c / 26.0 * 2.0 - 1.0); pick = fract(sin(r * 12.99 + c * 78.23 + uSeed) * 43758.5); }
    else if (!found) under = min(under, d - 1.0);
  }
  cell = mix(q, cell, scaled);
  float edge = smoothstep(0.66, 0.90, rim) * (1.0 - smoothstep(0.95, 1.0, rim) * 0.5);
  float gapd = 1.0 - smoothstep(0.0, 0.16, under);
  float mott = nz(q * vec2(3.0, 0.9) + uSeed * 3.1).x - 0.5, grain = nz(q * vec2(9.0, 3.0) + uSeed).w - 0.5;

  vec3 white = SHIRO * (1.0 + 0.10 * mott);
  // Skin over the skull is thinner: a little pink and grey shows through.
  float head = 1.0 - smoothstep(0.10, 0.19, a);
  white = mix(white, vec3(0.80, 0.68, 0.60), head * (0.30 + 0.5 * smoothstep(0.42, 0.62, nz(q * vec2(6.0, 2.0) + uSeed).x)) * 0.55);
  float hi = inked(q, cell, 0, 5, scaled), ink = inked(q, cell, 5, 10, scaled);
  vec3 red = mix(HI, vec3(0.78, 0.115, 0.012), 0.5 + mott * 1.6) * (0.86 + 0.24 * pick);
  red = mix(red, vec3(0.80, 0.20, 0.07), (1.0 - smoothstep(0.0, 0.5, patches(cell, 0, 5))) * 0.35);
  vec3 c = white; float net = 0.0;
  // How dark the root of a scale is against its rim.
  float fuku = 0.16; vec3 deep = vec3(0.60, 0.55, 0.52);
  if (uCoat == 0) { c = mix(white, red, hi); }
  else if (uCoat == 1) { c = mix(white, red, hi); c = mix(c, SUMI, ink); }
  else if (uCoat == 2) {
    float w = smoothstep(-0.05, 0.05, patches(cell, 5, 10));
    c = mix(SUMI * (1.0 + pick), white, w); c = mix(c, red, hi);
    fuku = 0.12;
  }
  else if (uCoat == 3) { c = mix(vec3(0.82, 0.37, 0.045), vec3(0.93, 0.55, 0.13), 0.5 + mott * 2.0 + head * 0.3); fuku = 0.42; deep = vec3(0.60, 0.36, 0.16); }
  else if (uCoat == 4) { c = vec3(0.60, 0.60, 0.555) * (1.0 + mott * 0.2); fuku = 0.30; deep = vec3(0.50, 0.52, 0.56); }
  else if (uCoat == 5) { c = mix(vec3(0.27, 0.145, 0.052), vec3(0.42, 0.25, 0.095), 0.5 + mott * 2.4); fuku = 0.62; deep = vec3(0.34, 0.27, 0.20); }
  else if (uCoat == 6) { c = mix(white, red * 1.02, hi); }
  else {
    // Asagi: a net of pale rims over slate, red along the flank and cheek.
    vec3 slate = mix(vec3(0.085, 0.135, 0.205), vec3(0.17, 0.24, 0.32), pick * 0.5 + 0.25 + mott);
    c = mix(slate, vec3(0.52, 0.60, 0.66), edge * (0.25 + 0.5 * pick) * (0.55 + 0.45 * smoothstep(0.75, 0.3, a)));
    vec3 pale = mix(vec3(0.27, 0.33, 0.38), vec3(0.50, 0.52, 0.50), clamp(0.55 + mott * 3.0 + 1.6 * (0.10 - a) * 3.0, 0.0, 1.0));
    c = mix(pale, c, smoothstep(-0.03, 0.05, a - brow + mott * 0.07)); pale = c;
    c = mix(pale, c, scaled);
    float flank = smoothstep(0.50, 0.62, abs(t) + mott * 0.5 - 0.02) + (1.0 - scaled) * smoothstep(0.36, 0.46, abs(t) + mott * 0.4);
    c = mix(c, vec3(0.62, 0.10, 0.02), clamp(flank, 0.0, 1.0));
    fuku = 0.0;
  }
  float s = scaled * (1.0 - 0.35 * smoothstep(0.5, 0.9, abs(t)));
  c *= mix(vec3(1.0), deep, s * fuku * (1.0 - smoothstep(0.35, 0.95, rim)));
  c *= 1.0 + s * edge * (uCoat == 2 ? 0.5 : 0.10);
  c *= 1.0 - s * gapd * 0.30;
  c *= 1.0 + 0.10 * grain;
  // Belly and throat are paler on every fish.
  c = mix(c, mix(c, SHIRO, 0.6), smoothstep(0.66, 0.9, abs(t)));

  // The head: nostrils, the line of the skull, the edge of the gill cover, the lip.
  float at_ = abs(t);
  float gill = abs(length(vec2((a - 0.092) / 0.092, (at_ - 0.60) / 0.52)) - 1.0);
  float gline = (1.0 - smoothstep(0.0, 0.075, gill)) * smoothstep(0.13, 0.16, a) * smoothstep(0.10, 0.26, at_);
  c *= 1.0 - 0.62 * gline;
  // Behind the cover the skin lies in its shade; the skull before it is smooth and a touch darker down its seams.
  float past = length(vec2((a - 0.092) / 0.092, (at_ - 0.60) / 0.52)) - 1.0;
  c *= 1.0 - 0.30 * smoothstep(0.26, 0.0, past) * step(0.0, past) * smoothstep(0.14, 0.17, a) * smoothstep(0.12, 0.3, at_);
  float seam = abs(at_ - 0.10 - 0.9 * a) * 9.0 + 6.0 * abs(a - 0.13) * step(0.13, a);
  c *= 1.0 - 0.13 * (1.0 - smoothstep(0.0, 0.35, seam)) * head;
  float cheek = smoothstep(0.045, 0.0, abs(length(vec2(a - 0.082, (at_ - 0.36) * 0.16)) - 0.030));
  c *= 1.0 - 0.10 * cheek * head;
  float nos = length(vec2((a - 0.034) / 0.0062, (at_ - 0.235) / 0.050));
  c *= 1.0 - 0.85 * (1.0 - smoothstep(0.5, 1.1, nos));
  float lip = (1.0 - smoothstep(0.0, 0.004, abs(a - 0.0125 - 0.004 * at_))) * smoothstep(0.75, 0.2, at_);
  c *= 1.0 - 0.30 * lip;
  float h = mix(0.5 + 0.12 * (nz(q * vec2(7.0, 2.2)).x - 0.5) - 0.30 * gline - 0.3 * lip - 0.25 * (1.0 - smoothstep(0.4, 1.0, nos)), 0.32 + 0.42 * rim * rim - 0.25 * gapd * (1.0 - edge), scaled);
  gl_FragColor = vec4(sqrt(clamp(c, 0.0, 1.0)), clamp(h, 0.0, 1.0));
}`

type Blot = readonly [number, number, number, number]
const none: Blot = [0, 0, 0, 0]

/** Where each coat's patches lie: red first, then black (white on a showa). */
export const BLOTS: Record<number, readonly [readonly Blot[], readonly Blot[]]> = {
  // Three steps, the first a hood that stops short of the nose.
  0: [[[0.118, 0.02, 0.080, 0.32], [0.335, 0.14, 0.085, 0.36], [0.415, -0.12, 0.075, 0.34], [0.610, 0.08, 0.050, 0.42], [0.665, -0.16, 0.055, 0.40]], []],
  1: [[[0.125, 0.02, 0.078, 0.33], [0.33, -0.10, 0.082, 0.44], [0.53, 0.12, 0.072, 0.46], [0.71, 0.0, 0.04, 0.5]], [[0.235, 0.14, 0.032, 0.13], [0.42, 0.10, 0.045, 0.16], [0.475, -0.22, 0.035, 0.12], [0.63, -0.05, 0.03, 0.17]]],
  2: [[[0.10, 0.10, 0.072, 0.26], [0.29, -0.14, 0.095, 0.32], [0.50, 0.15, 0.09, 0.34], [0.69, -0.05, 0.05, 0.5]], [[0.07, -0.22, 0.05, 0.17], [0.215, 0.20, 0.045, 0.22], [0.40, -0.02, 0.045, 0.22], [0.60, -0.16, 0.045, 0.30], [0.77, 0.1, 0.03, 0.6]]],
  6: [[[0.108, 0.0, 0.056, 0.27]], []],
}
export const blotsOf = (coat: number): Blot[] => {
  const [red, dark] = BLOTS[coat] ?? [[], []]
  return [...Array.from({ length: 5 }, (_, i) => red[i] ?? none), ...Array.from({ length: 5 }, (_, i) => dark[i] ?? none)]
}

/** The colour of the fins where they grow from the body, and at their edge. */
export const FINS: readonly (readonly [readonly [number, number, number], readonly [number, number, number], number])[] = [
  [[0.86, 0.70, 0.60], [0.86, 0.82, 0.76], 0],
  [[0.80, 0.74, 0.68], [0.86, 0.82, 0.76], 0.55],
  [[0.03, 0.03, 0.035], [0.80, 0.76, 0.70], 1],
  [[0.86, 0.54, 0.09], [0.93, 0.76, 0.36], 0],
  [[0.80, 0.80, 0.77], [0.86, 0.87, 0.86], 0],
  [[0.38, 0.21, 0.075], [0.52, 0.34, 0.16], 0],
  [[0.86, 0.78, 0.70], [0.88, 0.85, 0.80], 0],
  [[0.66, 0.13, 0.03], [0.72, 0.62, 0.54], 0],
]

// The evening: a pale winter sky after sunset over a flooded marsh, the flock
// against it and again, broken up, in the water. The falcon is drawn here.
import { dither, hash21 } from "../../shaders/common.wgsl";

struct Present {
  texel: vec2f,
  aspect: f32,
  time: f32,
  /// Falcon in screen half-heights, y up, its heading, and how present it is.
  falcon: vec2f,
  heading: vec2f,
  shown: f32,
  fold: f32,
  _a: f32,
  _b: f32,
}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;

const SHORE = 0.845;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
    u.y,
  );
}
fn fbm(p: vec2f, octaves: i32) -> f32 {
  var q = p;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < octaves; i++) {
    s += a * vnoise(q);
    q = mat2x2f(1.62, 1.18, -1.18, 1.62) * q + 7.1;
    a *= 0.5;
  }
  return s;
}

/// Sky at height h above the shore (0) to the top (1), x in half-heights.
fn sky(x: f32, h: f32) -> vec3f {
  let sun = 0.55 * present.aspect * 0.5;
  let near = exp(-pow((x - sun) * 0.62, 2.0));
  var c = mix(vec3f(0.98, 0.60, 0.36), vec3f(0.93, 0.63, 0.55), smoothstep(0.0, 0.22, h));
  c = mix(c, vec3f(0.70, 0.60, 0.69), smoothstep(0.14, 0.48, h));
  c = mix(c, vec3f(0.36, 0.45, 0.62), smoothstep(0.38, 1.05, h));
  c = mix(c * vec3f(0.86, 0.90, 0.99), c, 0.35 + 0.65 * near);
  c += vec3f(1.0, 0.62, 0.26) * near * exp(-h * 9.0) * 0.55;

  // Cloud laid out flat overhead, so it closes up toward the horizon.
  let q = vec2f(x, 1.0) / (h + 0.16);
  let drift = present.time * 0.006;
  let mass = fbm(q * vec2f(0.42, 0.9) + vec2f(drift, 3.0), 5);
  let wisp = fbm(q * vec2f(0.9, 3.6) + vec2f(drift * 1.7, 9.0), 4);
  let cover = smoothstep(0.44, 0.74, mass * 0.72 + wisp * 0.30) * smoothstep(0.03, 0.16, h);
  // Lit from under the horizon: rose undersides low down, slate up high.
  let under = mix(vec3f(1.05, 0.55, 0.42), vec3f(0.50, 0.47, 0.60), smoothstep(0.08, 0.62, h));
  let thin = smoothstep(0.0, 0.5, cover) * (1.0 - smoothstep(0.5, 1.0, cover));
  c = mix(c, under, cover * 0.62);
  c += vec3f(0.95, 0.52, 0.34) * thin * 0.20 * (1.0 - smoothstep(0.2, 0.9, h)) * (0.4 + 0.8 * near);
  return c;
}

/// A far wood in winter at (x, h): round crowns of different heights and a few
/// tall poplars, thinning to bare twigs at the top, with gaps between copses.
/// Returns how much of the sky it hides.
fn wood(x: f32, h: f32, seed: f32, size: f32, freq: f32, thin: f32) -> f32 {
  if (h > size * 1.35 || size < 0.062) { return 0.0; }
  let lie = vnoise(vec2f(x * 0.55 + seed, seed));
  let copse = smoothstep(0.30, 0.62, vnoise(vec2f(x * 1.3 + seed * 3.0, seed)));
  var top = size * 0.10 * (0.6 + 0.8 * vnoise(vec2f(x * freq * 1.7, seed)));
  for (var k = 0; k < 3; k++) {
    let f = freq * (0.55 + 0.45 * f32(k));
    let u = x * f + f32(k) * 3.3 + seed;
    for (var j = -1; j <= 1; j++) {
      let id = floor(u) + f32(j);
      let r = hash21(vec2f(id, seed + f32(k)));
      let r2 = hash21(vec2f(id, seed + 20.0 + f32(k)));
      let poplar = step(0.90, r2);
      let half = mix(0.42 + 0.48 * r2, 0.17, poplar);
      let d = (u - id - 0.2 - 0.6 * r) / half;
      let tall = mix(0.34 + 0.50 * r * r, 1.15, poplar) * (0.55 + 0.65 * lie);
      top = max(top, size * tall * pow(max(1.0 - d * d, 0.0), mix(0.42, 0.70, poplar)) * copse);
    }
  }
  // Twigs: the edge breaks up before it ends.
  let twig = fbm(vec2f(x * freq * 7.0, h * freq * 9.0) + seed, 4) - 0.47;
  let soft = size * 0.055 + present.texel.y * 0.8;
  return smoothstep(-soft, soft * 1.6, top - h + twig * size * 0.44) * thin * smoothstep(0.04, 0.22, copse);
}

fn land(base: vec3f, x: f32, h: f32) -> vec3f {
  var c = base;
  let sun = 0.55 * present.aspect * 0.5;
  let near = exp(-pow((x - sun) * 0.62, 2.0));
  let mist = mix(vec3f(0.80, 0.56, 0.55), vec3f(1.02, 0.66, 0.44), near);
  c = mix(c, mix(mist, vec3f(0.60, 0.48, 0.56), 0.55), wood(x * 0.9, h - 0.012, 3.0, 0.050, 15.0, 0.62));
  c = mix(c, mist, 0.40 * exp(-abs(h - 0.012) * 55.0));
  c = mix(c, mix(mist, vec3f(0.36, 0.27, 0.34), 0.72), wood(x * 0.75 + 7.0, h - 0.005, 17.0, 0.072, 10.0, 0.85));
  let stand = smoothstep(0.40, 0.66, vnoise(vec2f(x * 0.42 + 2.0, 8.0)) + 0.26 * smoothstep(0.5, 1.3, abs(x)));
  // Ground fog lies in the low places and hides the feet of the trees.
  let bank = 0.45 + 0.85 * vnoise(vec2f(x * 1.1 + present.time * 0.01, 5.0));
  c = mix(c, mist, clamp(0.72 * bank * exp(-max(h, 0.0) * 46.0), 0.0, 0.85));
  c = mix(c, vec3f(0.185, 0.135, 0.175), wood(x * 0.62 + 4.0, h + 0.012, 11.0, 0.115 * stand + 0.004, 6.5, 0.96));
  c = mix(c, mist, clamp(0.50 * bank * exp(-max(h, 0.0) * 95.0), 0.0, 0.7));
  return c;
}

struct Reed { cover: f32, lit: f32 }

/// Reeds in clumps: thin leaning stems, long blades, and feathery plumes that
/// hang to one side. `blur` softens everything, for the ones close to the lens.
fn reeds(p: vec2f, density: f32, tall: f32, seed: f32, thick: f32, blur: f32) -> Reed {
  let cell = floor(p.x * density);
  let px = present.texel.y * 2.0 + blur;
  var hit = 0.0;
  var lit = 0.0;
  for (var k = -4; k <= 4; k++) {
    let id = cell + f32(k);
    let r = hash21(vec2f(id, seed));
    let r2 = hash21(vec2f(id, seed + 3.0));
    let r3 = hash21(vec2f(id, seed + 7.0));
    let clump = smoothstep(0.46, 0.72, vnoise(vec2f(id / density * 2.1, seed)));
    let top = tall * (0.30 + 0.70 * r) * clump;
    if (top < 0.02) { continue; }
    let t = p.y / top;
    if (t > 1.02 || t < 0.0) { continue; }
    let sway = sin(present.time * (0.7 + 0.4 * r3) + id * 0.35) * 0.014;
    let foot = (id + 0.5 + (r2 - 0.5) * 0.9) / density;
    let bow = ((r2 - 0.25) * 0.16 * top + sway) * t * t * t;
    let x = foot + (r3 - 0.42) * 0.16 * top * t + bow;
    let dx = p.x - x;
    let stem = thick * (0.0019 * (1.0 - 0.65 * t));
    var a = smoothstep(px * 0.6, -px * 0.6, abs(dx) - stem) * min(1.0, stem * 2.2 / px + 0.35);
    // Two blades leave each stem and arch away from it.
    for (var b = 0; b < 2; b++) {
      let side = select(-1.0, 1.0, (r > 0.5) == (b == 0));
      let from1 = top * (0.18 + 0.30 * r3 + 0.22 * f32(b));
      let long = top * (0.34 + 0.22 * r2);
      let u = (p.y - from1) / long;
      if (u > 0.0 && u < 1.0) {
        let bx = side * long * (0.10 * u + 0.42 * u * u);
        let w = thick * 0.0036 * (1.0 - u) * smoothstep(0.0, 0.12, u);
        a = max(a, smoothstep(px * 0.6, -px * 0.6, abs(dx - bx + bow) - w) * min(1.0, w * 2.2 / px + 0.25));
      }
    }
    // The plume: soft strands lifting off the stem on the lee side.
    let len = thick * (0.075 + 0.050 * r);
    let up = (p.y - (top - len)) / len;
    if (r2 > 0.30 && up > 0.0 && up < 1.0) {
      let wide = thick * 0.0125 * pow(up, 0.45) * pow(1.0 - up, 0.75) * 1.7;
      let lee = (dx - wide * 0.35) / max(wide, 1e-4);
      let strand = vnoise(vec2f((p.y - abs(dx) * 1.9) * 210.0 / thick, id * 3.7 + select(0.0, 5.0, dx > 0.0)));
      let feather = smoothstep(1.0, 0.25, abs(lee) + (strand - 0.5) * 0.9) * (0.62 + 0.38 * strand);
      a = max(a, feather);
      lit = max(lit, feather * smoothstep(-0.4, 0.9, lee) * (0.45 + 0.55 * strand));
    }
    hit = max(hit, a);
  }
  return Reed(hit, lit);
}

fn cross2(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }

/// Peregrine silhouette, nose along +x: long curved wings with the wrist well
/// forward and fingers at the tip, which sweep back against the body in a stoop.
fn peregrine(q: vec2f, tuck: f32) -> f32 {
  let y = abs(q.y);
  let s = clamp(y / mix(1.20, 0.50, tuck), 0.0, 1.0);
  // Leading edge: out and forward to the wrist, then one long curve back.
  let hand = max(s - 0.36, 0.0) / 0.64;
  let lead = 0.20 + 0.17 * sin(min(s / 0.36, 1.0) * 1.5708) - (0.62 + 0.24 * tuck) * pow(hand, 1.55);
  // Trailing edge: full secondaries, a notch at the wrist, then the hand.
  let chord = mix(0.50, 0.36, smoothstep(0.0, 0.40, s)) * pow(max(1.0 - pow(hand, 2.6), 0.0), 0.75);
  let finger = 0.035 * abs(fract(s * 13.0) - 0.5) * smoothstep(0.55, 0.80, s) + 0.012 * abs(fract(s * 22.0) - 0.5);
  let trail = lead - chord + finger;
  let wing = max(max(q.x - lead, trail - q.x) * 0.80, (s - 0.995) * 1.2);
  // Body: blunt head, deep chest, tapering into the tail.
  let along = (q.x + 0.42) / 0.98;
  let girth = 0.118 * pow(max(sin(clamp(along, 0.0, 1.0) * 3.14159265 * 0.86 + 0.28), 0.0), 0.8);
  let body = max(y - girth, max(q.x - 0.555, -0.45 - q.x));
  // Tail: a half opened fan with a rounded end.
  let back = clamp((-0.22 - q.x) / 0.62, 0.0, 1.0);
  let fan = max(y - mix(0.075, mix(0.165, 0.085, tuck), back), max(q.x + 0.20, length(vec2f(q.x + 0.20, y * 0.75)) - 0.66));
  return min(min(body, fan), wing);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = (uv.x - 0.5) * 2.0 * present.aspect;
  let h = (SHORE - uv.y) / SHORE;
  let wet = h < 0.0;
  let deep = max(-h, 0.0) * SHORE / (1.0 - SHORE);

  // Long low ripples; they stretch the reflection downward as they come near.
  let row = vec2f(x * 3.0 / (0.25 + deep), 9.0 / (0.10 + deep));
  let wave = (vnoise(row * vec2f(1.0, 2.2) + vec2f(present.time * 0.25, -present.time * 0.5)) - 0.5) +
    0.6 * (vnoise(row * vec2f(2.7, 5.0) - vec2f(present.time * 0.4, present.time * 0.8)) - 0.5);
  let mirrored = -h * 1.55 + wave * 0.055 * deep;
  let hh = select(h, max(mirrored, 0.0), wet);
  let xx = select(x, x + wave * 0.018 * deep, wet);

  let above = sky(xx, hh);
  var col = above;
  if (wet) {
    // Every ripple mirrors a slightly different height, so the woods run down
    // into the water as soft streaks.
    col = vec3f(0.0);
    let run = 0.010 + 0.030 * deep;
    let grain = hash21(uv / present.texel);
    for (var i = 0; i < 4; i++) {
      col += land(above, xx, hh + ((f32(i) + grain) / 4.0 - 0.35) * run) * 0.25;
    }
  } else {
    col = land(above, xx, hh);
  }

  // The flock, sharp in the air, smeared a little in the water.
  let at = vec2f((xx / present.aspect) * 0.5 + 0.5, SHORE - hh * SHORE);
  var birds = textureSampleLevel(src, samp, at, 0.0).r;
  if (wet) {
    birds = 0.0;
    let grain = hash21(uv / present.texel + 3.0);
    for (var i = 0; i < 10; i++) {
      let k = f32(i) + grain;
      birds += textureSampleLevel(src, samp, at + vec2f((fract(k * 0.618) - 0.5) * 0.010, (k - 5.0) * 0.0062 * (0.5 + deep)), 0.0).r / 10.0;
    }
    birds *= 0.55;
  }
  let feather = mix(vec3f(0.085, 0.070, 0.095), vec3f(0.20, 0.13, 0.14), smoothstep(0.35, 0.0, hh));
  col = mix(col, feather, clamp(birds, 0.0, 1.0) * 0.92);

  if (!wet && present.shown > 0.01) {
    let rel = vec2f(x, (0.5 - uv.y) * 2.0) - present.falcon;
    let span = 0.078;
    if (dot(rel, rel) < span * span * 2.5) {
      let q = vec2f(dot(rel, present.heading), cross2(present.heading, rel)) / span;
      let px = present.texel.y * 2.0 / span;
      col = mix(col, vec3f(0.055, 0.045, 0.060), smoothstep(px * 0.6, -px * 0.6, peregrine(q, present.fold)) * present.shown);
    }
  }

  if (wet) {
    // Water takes the light down a step, and shines where ripples tip away.
    col *= mix(vec3f(0.86, 0.84, 0.88), vec3f(0.50, 0.50, 0.60), smoothstep(0.0, 1.0, deep));
    col += vec3f(0.95, 0.60, 0.42) * smoothstep(0.28, 0.60, wave) * 0.10 * smoothstep(0.02, 0.3, deep);
  }

  // Reed beds stand in front, in two depths, thickest at the sides.
  let floorY = (1.0 - uv.y) * 2.0;
  let side = smoothstep(0.15, 1.0, abs(x + 0.15) / max(present.aspect, 0.6));
  let ember = vec3f(0.98, 0.58, 0.30);
  let back = reeds(vec2f(x, floorY), 62.0, 0.02 + 0.27 * side, 21.0, 0.62, 0.0);
  col = mix(col, vec3f(0.26, 0.165, 0.165) + ember * back.lit * 0.30, back.cover * 0.86);
  let front = reeds(vec2f(x, floorY), 34.0, 0.03 + 0.47 * side, 4.0, 1.15, 0.0);
  col = mix(col, vec3f(0.070, 0.046, 0.058) + ember * front.lit * 0.24, front.cover * 0.97);
  // A few right in front of the lens, far out of focus.
  let lens = reeds(vec2f(x * 0.92 + 3.0, floorY + 0.10), 7.0, 0.16 + 0.80 * smoothstep(0.45, 1.05, abs(x) / present.aspect), 33.0, 3.6, 0.022);
  col = mix(col, vec3f(0.060, 0.038, 0.050) + ember * lens.lit * 0.10, lens.cover * 0.80 * smoothstep(0.8, 1.3, present.aspect) * smoothstep(0.30, 0.85, abs(x) / present.aspect));

  let r = length((uv - vec2f(0.52, 0.55)) * vec2f(1.0, 0.9));
  col *= 1.0 - 0.24 * smoothstep(0.45, 0.95, r);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
  return vec4f(col + dither(uv, 1.0 / present.texel) * 1.5 + (hash21(uv / present.texel + fract(present.time) * 61.0) - 0.5) * 0.012, 1.0);
}

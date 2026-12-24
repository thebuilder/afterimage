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

/// Height of a far line of trees at x: hedgerow, copses and bare crowns.
fn trees(x: f32, seed: f32, size: f32) -> f32 {
  let copse = smoothstep(0.42, 0.72, vnoise(vec2f(x * 1.1 + seed, seed)));
  // Overlapping round crowns, roughened with twigs.
  var crown = 0.0;
  for (var k = 0; k < 2; k++) {
    let f = select(17.0, 29.0, k == 1);
    let u = x * f + f32(k) * 3.3 + seed;
    for (var j = -1; j <= 1; j++) {
      let id = floor(u) + f32(j);
      let r = hash21(vec2f(id, seed + f32(k)));
      let d = (u - id - 0.2 - 0.6 * r) / (0.55 + 0.5 * r);
      crown = max(crown, (0.45 + 0.55 * r) * sqrt(max(1.0 - d * d, 0.0)));
    }
  }
  crown *= 0.84 + 0.20 * vnoise(vec2f(x * 130.0, seed)) + 0.12 * vnoise(vec2f(x * 420.0, seed));
  return size * (0.08 + 0.92 * copse * crown + 0.05 * vnoise(vec2f(x * 60.0, seed)));
}

fn land(base: vec3f, x: f32, h: f32) -> vec3f {
  var c = base;
  let px = present.texel.y / SHORE;
  let mist = vec3f(0.93, 0.62, 0.50);
  c = mix(c, mix(mist, vec3f(0.50, 0.40, 0.46), 0.45), smoothstep(px, -px, h - trees(x * 0.8, 3.0, 0.040) - 0.012));
  c = mix(c, mist, 0.35 * exp(-abs(h - 0.016) * 110.0));
  c = mix(c, vec3f(0.235, 0.175, 0.215), smoothstep(px, -px, h - trees(x * 0.55 + 4.0, 11.0, 0.075) - 0.004));
  c = mix(c, mist, 0.42 * exp(-max(h, 0.0) * 75.0));
  return c;
}

/// Foreground reeds: hashed columns of leaning stems, some with a plume.
fn reeds(p: vec2f, density: f32, tall: f32, seed: f32) -> f32 {
  let cell = floor(p.x * density);
  let px = present.texel.y * 2.0;
  var hit = 0.0;
  for (var k = -3; k <= 3; k++) {
    let id = cell + f32(k);
    let r = hash21(vec2f(id, seed));
    let r2 = hash21(vec2f(id, seed + 3.0));
    let r3 = hash21(vec2f(id, seed + 7.0));
    let clump = smoothstep(0.25, 0.75, vnoise(vec2f(id / density * 1.3, seed)));
    let top = tall * (0.25 + 0.75 * r) * (0.25 + 0.75 * clump);
    let t = p.y / max(top, 0.001);
    if (t > 1.0 || t < 0.0) { continue; }
    let sway = sin(present.time * (0.7 + 0.4 * r3) + id * 0.35) * 0.012;
    let foot = (id + 0.5 + (r2 - 0.5) * 0.9) / density;
    let x = foot + (r3 - 0.42) * 0.20 * top * t + ((r2 - 0.3) * 0.10 * top + sway) * t * t * t;
    var w = 0.0021 * (1.0 - 0.6 * t);
    // The seed head: a loose feather on the lee side.
    let len = 0.055 / max(top, 0.06);
    let up = clamp((t - 1.0 + len) / len, 0.0, 1.0);
    let head = step(0.42, r2) * smoothstep(0.0, 0.30, up) * smoothstep(1.0, 0.35, up);
    let fray = 0.45 + 0.9 * vnoise(vec2f(p.y * 330.0 + select(0.0, 9.0, p.x > x), id));
    w += head * 0.0068 * fray;
    hit = max(hit, smoothstep(px * 0.6, -px * 0.6, abs(p.x - x - head * 0.003) - w));
  }
  return hit;
}

fn cross2(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }
fn tri(p: vec2f, a: vec2f, b: vec2f, c: vec2f) -> f32 {
  let s = sign(cross2(b - a, c - a));
  let d1 = cross2(normalize(b - a), p - a) * s;
  let d2 = cross2(normalize(c - b), p - b) * s;
  let d3 = cross2(normalize(a - c), p - c) * s;
  return -min(d1, min(d2, d3));
}
/// Peregrine silhouette, nose along +x: anchor wings that fold back in a stoop.
fn peregrine(q: vec2f, fold: f32) -> f32 {
  let p = vec2f(q.x, abs(q.y));
  let body = length(vec2f(p.x * 0.24, p.y)) - 0.105 * smoothstep(-1.0, -0.1, -abs(p.x) * 0.95);
  let wrist = mix(vec2f(0.34, 0.52), vec2f(0.12, 0.30), fold);
  let tip = mix(vec2f(-0.36, 1.18), vec2f(-0.86, 0.34), fold);
  let arm = min(tri(p, vec2f(0.24, 0.0), wrist, vec2f(-0.20, 0.0)), tri(p, wrist, vec2f(-0.20, 0.0), mix(vec2f(-0.10, 0.50), vec2f(-0.35, 0.20), fold)));
  let hand = tri(p, wrist, tip, mix(vec2f(-0.13, 0.46), vec2f(-0.34, 0.18), fold));
  let tail = tri(p, vec2f(-0.25, 0.0), vec2f(-0.82, 0.12), vec2f(-0.82, -0.12));
  return min(min(body, tail), min(arm, hand));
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

  var col = land(sky(xx, hh), xx, hh);

  // The flock, sharp in the air, smeared a little in the water.
  let at = vec2f((xx / present.aspect) * 0.5 + 0.5, SHORE - hh * SHORE);
  var birds = textureSampleLevel(src, samp, at, 0.0).r;
  if (wet) {
    birds = 0.0;
    for (var i = 0; i < 6; i++) {
      birds += textureSampleLevel(src, samp, at + vec2f(0.0, (f32(i) - 2.5) * 0.0035 * (0.4 + deep)), 0.0).r / 6.0;
    }
    birds *= 0.75;
  }
  let feather = mix(vec3f(0.085, 0.070, 0.095), vec3f(0.20, 0.13, 0.14), smoothstep(0.35, 0.0, hh));
  col = mix(col, feather, clamp(birds, 0.0, 1.0) * 0.92);

  if (!wet && present.shown > 0.01) {
    let rel = vec2f(x, (0.5 - uv.y) * 2.0) - present.falcon;
    let span = 0.050;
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
  let back = reeds(vec2f(x, floorY), 42.0, 0.17 + 0.20 * side, 21.0);
  col = mix(col, vec3f(0.20, 0.135, 0.145), back * 0.88);
  let front = reeds(vec2f(x, floorY), 26.0, 0.12 + 0.42 * side, 4.0);
  col = mix(col, vec3f(0.060, 0.042, 0.055), front);

  let r = length((uv - vec2f(0.52, 0.55)) * vec2f(1.0, 0.9));
  col *= 1.0 - 0.24 * smoothstep(0.45, 0.95, r);
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
  return vec4f(col + dither(uv, 1.0 / present.texel) * 1.5 + (hash21(uv / present.texel + fract(present.time) * 61.0) - 0.5) * 0.012, 1.0);
}

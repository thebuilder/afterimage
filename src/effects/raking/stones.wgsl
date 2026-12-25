// The stones of the garden, shared by the pass that rakes the gravel round them
// and the one that draws them. x runs right, z toward you, y up.

fn hash31(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

/// Value noise in space, for weathered faces.
export fn noise3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash31(i), hash31(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(hash31(i + vec3f(0.0, 1.0, 0.0)), hash31(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(hash31(i + vec3f(0.0, 0.0, 1.0)), hash31(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(hash31(i + vec3f(0.0, 1.0, 1.0)), hash31(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}

export struct Stone { at: vec2f, size: vec3f, yaw: f32 }

export const STONES: i32 = 4;

/// Stone i. `wide` is 1 on a landscape screen and 0 on a tall one, which gets a
/// deeper, closer arrangement.
export fn stoneAt(i: i32, wide: f32) -> Stone {
  let w = wide > 0.5;
  if (i == 0) { return Stone(select(vec2f(0.10, -0.42), vec2f(0.40, -0.20), w), vec3f(0.185, 0.225, 0.140) * select(0.86, 1.0, w), 0.45); }
  if (i == 1) { return Stone(select(vec2f(0.30, -0.27), vec2f(0.64, -0.06), w), vec3f(0.115, 0.085, 0.090) * select(0.86, 1.0, w), -0.35); }
  if (i == 2) { return Stone(select(vec2f(-0.27, -0.92), vec2f(1.02, -0.62), w), vec3f(0.150, 0.120, 0.105) * select(0.86, 1.0, w), 1.1); }
  return Stone(select(vec2f(0.24, 0.24), vec2f(0.98, 0.33), w), vec3f(0.105, 0.070, 0.085) * select(0.86, 1.0, w), 2.2);
}

fn turned(p: vec2f, a: f32) -> vec2f { return vec2f(p.x * cos(a) + p.y * sin(a), p.y * cos(a) - p.x * sin(a)); }

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/// How far a point on the ground is from the nearest stone's foot. Neighbours
/// melt together, so the rake goes round them both.
export fn footprint(p: vec2f, wide: f32) -> f32 {
  var d = 1e3;
  for (var i = 0; i < STONES; i++) {
    let s = stoneAt(i, wide);
    let q = turned(p - s.at, s.yaw) / s.size.xz;
    let k = length(q);
    d = smin(d, k * (k - 1.0) / max(length(q / s.size.xz), 1e-3), 0.07);
  }
  return d;
}

/// Distance to the stones: boulders with split faces, sunk in the gravel.
export fn stones(p: vec3f, wide: f32) -> f32 {
  var d = 1e3;
  for (var i = 0; i < STONES; i++) {
    let s = stoneAt(i, wide);
    let c = vec3f(s.at.x, s.size.y * 0.20, s.at.y);
    let away = length(p - c) - max(s.size.x, max(s.size.y, s.size.z)) * 1.06;
    // Far off, a ball round it is all there is to know.
    if (away > 0.05) { d = min(d, away); continue; }
    let g = p - c;
    let h = turned(g.xz, s.yaw);
    let q = vec3f(h.x, g.y, h.y);
    let k = length(q / s.size);
    var e = k * (k - 1.0) / max(length(q / (s.size * s.size)), 1e-3);
    // Faces where it split, each a plane laid across it.
    for (var j = 0; j < 7; j++) {
      let f = vec3f(f32(i) * 7.0, f32(j) * 3.0, 5.0);
      let a = (f32(j) + 0.8 * hash31(f + 1.0)) * 0.8976;
      let up = 0.95 * hash31(f + 2.0) - 0.05;
      let n = normalize(vec3f(cos(a), up, sin(a)));
      let far = length(s.size * n) * (0.70 + 0.18 * hash31(f + 3.0));
      e = -smin(-e, far - dot(q, n), 0.016);
    }
    if (e < 0.03) { e -= (noise3(q * 17.0 + f32(i) * 9.0) - 0.5) * 0.020 + (noise3(q * 45.0) - 0.5) * 0.006; }
    d = min(d, e);
  }
  return d;
}

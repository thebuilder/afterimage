// What the three passes share: where the satellite hangs, how a point on the
// chart lies on the globe, and the pressure over it. Chart units: x runs
// 0..aspect and y runs up; one unit is about the height of the screen.
export const RADIUS = 2.5;
export const EYE = vec3f(0.0, -1.02, 1.02);
export const RIGHT = vec3f(1.0, 0.0, 0.0);
export const UP = vec3f(0.0, 0.7311, 0.6823);
export const FWD = vec3f(0.0, 0.6823, -0.7311);
export const LENS = 0.44;                                  // tan of half the field of view
export const HOME_Y = 0.42;
export const SUN = vec3f(0.7300, 0.3650, 0.5778);

/// The ray through a place on the screen, uv from the top left.
export fn rayAt(uv: vec2f, aspect: f32) -> vec3f {
  let s = vec2f((uv.x * 2.0 - 1.0) * aspect, 1.0 - uv.y * 2.0) * LENS;
  return normalize(FWD + RIGHT * s.x + UP * s.y);
}

/// Where a ray meets the globe: distance, or -1, and how close it passes.
export fn globe(rd: vec3f) -> vec2f {
  let oc = EYE + vec3f(0.0, 0.0, RADIUS);
  let b = dot(oc, rd);
  let near = sqrt(max(dot(oc, oc) - b * b, 0.0));
  let h = RADIUS * RADIUS - near * near;
  if (h < 0.0) { return vec2f(-1.0, near); }
  return vec2f(-b - sqrt(h), near);
}

/// Chart point under a point on the globe, measured from the chart's middle.
export fn toChart(x: vec3f, aspect: f32) -> vec2f {
  let n = (x + vec3f(0.0, 0.0, RADIUS)) / RADIUS;
  let flat2 = length(n.xy);
  let a = atan2(flat2, n.z);
  return vec2f(aspect * 0.5, HOME_Y) + n.xy * select(a / max(flat2, 1e-6), 1.0, flat2 < 1e-5) * RADIUS;
}

/// The other way: a chart point, lifted a little, to a place on the screen.
export fn toScreen(p: vec2f, aspect: f32, lift: f32) -> vec3f {
  let d = (p - vec2f(aspect * 0.5, HOME_Y)) / RADIUS;
  let a = max(length(d), 1e-6);
  let n = vec3f(d / a * sin(a), cos(a));
  let x = n * (RADIUS + lift) - vec3f(0.0, 0.0, RADIUS) - EYE;
  let z = dot(x, FWD);
  let s = vec2f(dot(x, RIGHT) / aspect, dot(x, UP)) / (z * LENS);
  return vec3f(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5, z);
}

/// Pressure (hPa) and its gradient at chart point p.
export fn pressure(p: vec2f, sys: array<vec4f, 6>) -> vec3f {
  var all = sys;
  var P = 1013.0 - 7.0 * (p.y - 0.5);
  var g = vec2f(0.0, -7.0);
  for (var i = 0; i < 6; i++) {
    let s = all[i];
    let d = p - s.xy;
    let e = s.z * exp(-dot(d, d) / (s.w * s.w));
    P += e;
    g += e * (-2.0 / (s.w * s.w)) * d;
  }
  return vec3f(P, g);
}

fn hash(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

export fn noise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2f(1.0, 0.0)), u.x), mix(hash(i + vec2f(0.0, 1.0)), hash(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Octaves of noise, each turned so the grid never shows.
export fn fbm(p: vec2f, octaves: i32) -> f32 {
  var q = p + 19.7;
  var a = 0.5;
  var s = 0.0;
  var w = 0.0;
  for (var i = 0; i < octaves; i++) {
    s += a * noise(q);
    w += a;
    a *= 0.53;
    q = mat2x2f(1.61, 1.21, -1.21, 1.61) * q + 7.3;
  }
  return s / w;
}

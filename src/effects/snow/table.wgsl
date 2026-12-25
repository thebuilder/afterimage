// The garden table under the snow, shared by the passes: noise, the boards
// it is made of, and the snow as it fell. Metres, seen from above: x to the
// right, z toward the viewer.

export fn ghash(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}

export fn gnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = ghash(i);
  let b = ghash(i + vec2f(1.0, 0.0));
  let c = ghash(i + vec2f(0.0, 1.0));
  let d = ghash(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

export fn gfbm(p: vec2f) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < 4; i++) {
    s += a * gnoise(q);
    q = mat2x2f(1.62, 1.22, -1.22, 1.62) * q + vec2f(17.1, 9.3);
    a *= 0.5;
  }
  return s;
}

/// The part of the table the snow is kept for: left, back, width, depth.
export const AREA = vec4f(-1.15, -0.80, 2.30, 1.38);
export const BOARD: f32 = 0.138;
/// How deep the snow lies, metres.
export const DEEP: f32 = 0.036;

export fn toTable(uv: vec2f) -> vec2f { return AREA.xy + uv * AREA.zw; }
export fn toUv(p: vec2f) -> vec2f { return (p - AREA.xy) / AREA.zw; }

/// Across the boards: distance to the nearest joint, and the board's number.
export fn board(p: vec2f) -> vec2f {
  let t = (p.y + 0.03) / BOARD;
  let i = floor(t);
  let f = (t - i) * BOARD;
  return vec2f(min(f, BOARD - f), i);
}

/// Fresh snow as it fell, 1 = DEEP: wind drift, a hint of the joints beneath,
/// and a round shoulder along the table's far edge.
export fn laidSnow(p: vec2f) -> f32 {
  var d = 1.0 + 1.05 * (gfbm(p * vec2f(2.6, 4.6) + 3.0) - 0.47) + 0.20 * (gfbm(p * vec2f(9.0, 21.0) + gnoise(p * 4.0)) - 0.47);
  d -= 0.05 * smoothstep(0.022, 0.0, board(p).x);
  let k = clamp((p.y - AREA.y - 0.004) / 0.062, 0.0, 1.0);
  return d * sqrt(k * (2.0 - k));
}

// The bowl's fractures and its shape, shared by the gold sim and the picture.
// Main breaks are the edges of a warped Voronoi pattern, with some edges left
// whole so the network has dead ends and long runs like a real break.
//
// Everything lives on the bowl's "plan": the glaze peeled off and laid flat, so
// a direction from the middle is a direction round the bowl and the distance is
// measured along the clay. 1 is the rim.

const SCALE: f32 = 3.6;

/// The plan runs a little past the rim, so gold carries on over the lip.
export const EDGE: f32 = 1.16;

/// Plan units to the units the fracture pattern was drawn in.
const PLAN: f32 = 0.60;
const PLACE: vec2f = vec2f(1.05, 0.50);

/// A break: how far to the nearest one, and a pair of numbers that belong to
/// the shard this point lies on.
export struct Break { d: f32, shard: vec2f }

fn h22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}

fn h21(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(41.3, 289.1))) * 43758.5453);
}

fn vn(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2f(1.0, 0.0)), w.x), mix(h21(i + vec2f(0.0, 1.0)), h21(i + vec2f(1.0, 1.0)), w.x), w.y);
}

/// Domain warp, so the breaks wander instead of running ruler-straight.
fn warp(p: vec2f) -> vec2f {
  let a = vn(p * 2.3) * 0.6 + vn(p * 5.1 + 3.7) * 0.3 + vn(p * 11.0 + 9.1) * 0.1;
  let b = vn(p * 2.3 + 17.0) * 0.6 + vn(p * 5.1 + 21.3) * 0.3 + vn(p * 11.0 + 30.2) * 0.1;
  return p * SCALE + (vec2f(a, b) - 0.5) * 1.1;
}

/// Nearest main fracture, in plan units. Where breaks meet the distance is
/// rounded off, so gold pools there the way a liquid does.
export fn fracture(at: vec2f) -> Break {
  let q = warp(at * PLAN + PLACE);
  let n = floor(q);
  let f = fract(q);
  var mg = vec2f(0.0);
  var mr = vec2f(0.0);
  var md = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let r = g + h22(n + g) * 0.85 + 0.075 - f;
      let d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  var ed = 8.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let g = mg + vec2f(f32(i), f32(j));
      let r = g + h22(n + g) * 0.85 + 0.075 - f;
      let dr = r - mr;
      if (dot(dr, dr) > 1e-5) {
        // Some boundaries never broke; skip them.
        let a = n + mg;
        let b = n + g;
        let keep = h21(a + b + 0.37) * 0.5 + h21(abs(a - b) + 1.9) * 0.5;
        // Two shards that all but touch corners always parted, or a seam would
        // stop just short of the next one.
        if (keep > 0.2 || length(dr) > 1.12) {
          let e = dot(0.5 * (mr + r), normalize(dr));
          let k = clamp(0.5 + 0.5 * (ed - e) / 0.030, 0.0, 1.0);
          ed = mix(ed, e, k) - 0.030 * k * (1.0 - k);
        }
      }
    }
  }
  return Break(max(ed, 0.0) / (SCALE * PLAN), h22(n + mg + 90.0) - 0.5);
}

/// Distance to the fine crazing in the glaze (never carries gold).
export fn crazing(p: vec2f) -> f32 {
  let q = p * 24.0 + vec2f(vn(p * 5.0), vn(p * 5.0 + 5.0)) * 0.9;
  let n = floor(q);
  let f = fract(q);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let r = g + h22(n + g + 50.0) - f;
      let d = length(r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return (d2 - d1) * 0.5 / 24.0;
}

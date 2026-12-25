// Lay every thread along the current. A thread starts at its own fixed spot and
// is walked forward through the flow, one invocation each, so when the flow
// bends the whole thread bends with it.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash11 } from "../../shaders/common.wgsl";

const STROKES = 16;

struct Flow {
  aspect: f32,
  time: f32,
  bend: f32,
  count: u32,
  /// Points along one thread, and the distance between two of them.
  points: u32,
  step: f32,
  /// How hard the whirlpool under a held hand turns.
  whirl: f32,
  _pad: f32,
  hand: vec2f,
  _pad2: vec2f,
  /// Where the hand has just combed: place, then direction times strength.
  strokes: array<vec4f, 16>,
}

@group(0) @binding(0) var<storage, read_write> points: array<vec4f>;
@group(0) @binding(1) var<uniform> flow: Flow;

/// The current is the curl of a height, so it turns and folds but never piles
/// threads up in one place.
fn psi(p: vec2f) -> f32 {
  let t = flow.time * 0.045;
  return simplex2d(p * 0.52 + vec2f(t, 3.0 - t * 0.6)) +
    0.30 * flow.bend * simplex2d(p * 1.30 + vec2f(7.0 - t * 1.3, t));
}

fn current(p: vec2f) -> vec2f {
  let e = 0.02;
  let c = psi(p);
  var v = vec2f(psi(p + vec2f(0.0, e)) - c, c - psi(p + vec2f(e, 0.0))) / e;
  // A steady drift from lower left to upper right keeps the whole field reading
  // one way.
  v += vec2f(0.62, 0.30);
  for (var i = 0; i < STROKES; i++) {
    let s = flow.strokes[i];
    let d = p - s.xy;
    v += s.zw * exp(-dot(d, d) * 22.0);
  }
  let h = p - flow.hand;
  let r2 = dot(h, h);
  v += flow.whirl * vec2f(-h.y, h.x) / (sqrt(r2) + 0.05) * exp(-r2 * 7.0) * 5.0;
  return v;
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= flow.count) { return; }
  let fi = f32(i);
  // Evenly scattered by the golden ratio, so no gap opens and no clump forms.
  let u = fract(vec2f(0.5) + fi * vec2f(0.7548776662, 0.5698402910));
  var p = (u * 2.0 - 1.0) * vec2f(flow.aspect + 0.45, 1.45) - vec2f(0.30, 0.15);
  // Each thread breathes along its own length: it is drawn a little further on
  // or back over time, which is what makes the cloth crawl.
  let creep = hash11(fi * 0.071) * 6.2832;
  p += vec2f(0.10, 0.05) * sin(flow.time * 0.21 + creep);

  let base = i * flow.points;
  for (var k = 0u; k < flow.points; k++) {
    // Half a step to feel the bend, then the whole step along it: without that
    // the threads creep outward and every eddy opens into a hole.
    let v = current(p);
    let half = p + v / max(length(v), 1e-4) * flow.step * 0.5;
    let w = current(half);
    let dir = w / max(length(w), 1e-4);
    points[base + k] = vec4f(p, dir);
    p += dir * flow.step;
  }
}

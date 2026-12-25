// The gravel's height, kept from frame to frame. r is the height, g how freshly
// it was turned, b the moss. The garden starts as the gardener left it; your rake
// draws over that, and when you leave, the old lines slowly come back.
import { footprint } from "./stones.wgsl";

struct Bed {
  stroke: vec4f,  // the rake a frame ago and now, on the ground
  way: vec4f,     // its heading then and now
  size: vec2f,    // the patch of ground that is kept
  middle: vec2f,
  pull: f32,      // 1 while the rake is down
  fresh: f32,     // 1 to lay the whole garden anew
  heal: f32,      // how much of the old lines comes back this frame
  dt: f32,
  rake: f32,
  depth: f32,
  wide: f32,
  _pad: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var<uniform> bed: Bed;

fn hash21(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// What one tooth of the rake leaves: a furrow, and a ridge that has slumped to
/// the angle gravel lies at.
fn tine(x: f32) -> f32 {
  let k = abs(fract(x) - 0.5) * 2.0;
  return smoothstep(0.02, 0.62, k) * 0.85 + 0.15 * k;
}

/// The garden as the gardener left it.
fn garden(p: vec2f) -> vec3f {
  let s = 0.034 * bed.rake;
  let amp = 0.0084 * bed.depth;
  let foot = footprint(p, bed.wide);
  let waver = (vnoise(p * 2.2 + 3.0) - 0.5) * 0.030 + (vnoise(p * 6.0) - 0.5) * 0.006;
  let collar = 0.030 + 0.050 * vnoise(p * 7.0 + 11.0);
  let rings = 6.0;
  let zone = 0.045 + rings * s;
  let ring = tine((foot - 0.045) / s) * smoothstep(0.030, 0.050, foot) * smoothstep(zone + 0.10 * s, zone - 0.30 * s, foot);
  // The straight rows lift just before the last ring.
  let rows = tine((p.y + waver) / s + 0.5) * smoothstep(zone + 0.05 * s, zone + 0.9 * s, foot);
  let crumble = 0.80 + 0.34 * vnoise(p * 23.0) + 0.16 * (vnoise(p * 90.0) - 0.5);
  var h = amp * (ring + rows) * crumble;
  // Moss creeps out from the foot of each stone in cushions.
  let moss = smoothstep(0.012, -0.012, foot - collar * 0.72 - 0.012 * (vnoise(p * 34.0) - 0.5));
  h = mix(h, 0.012 + 0.020 * smoothstep(collar, 0.0, foot) + 0.008 * vnoise(p * 42.0), moss);
  return vec3f(h, 0.0, moss);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = vec2i(textureDimensions(state));
  let i = vec2i(floor(uv * vec2f(n)));
  let p = bed.middle + (uv - 0.5) * bed.size;
  let was = textureLoad(state, clamp(i, vec2i(0), n - 1), 0).rgb;
  var now = was;
  if (bed.fresh > 0.5 || bed.heal > 0.0) {
    let first = garden(p);
    now = mix(was, first, select(bed.heal, 1.0, bed.fresh > 0.5));
  }
  now.g *= exp(-bed.dt * 0.10);

  if (bed.pull > 0.5) {
    let a = bed.stroke.xy;
    let b = bed.stroke.zw;
    let s = 0.034 * bed.rake;
    let along = b - a;
    let run = max(length(along), 1e-5);
    let dir = along / run;
    let t = dot(p - a, dir);
    // The head turns between then and now, and the teeth with it.
    let k = clamp(t / run, 0.0, 1.0);
    let head = normalize(mix(bed.way.xy, bed.way.zw, k));
    let off = p - mix(a, b, k);
    let side = head.x * off.y - head.y * off.x;
    // Between the two places nothing is left out; past either end, next to nothing.
    let past = max(-t, t - run);
    let reach = smoothstep(0.012, 0.004, past);
    let half = 3.5 * s;
    let on = smoothstep(half + 0.10 * s, half - 0.10 * s, abs(side)) * reach * (1.0 - now.b) * smoothstep(0.012, 0.022, footprint(p, bed.wide));
    let crumble = 0.80 + 0.34 * vnoise(p * 23.0 + 5.0) + 0.16 * (vnoise(p * 90.0) - 0.5);
    let line = tine(side / s) * 0.0092 * bed.depth * crumble;
    now = mix(now, vec3f(line, 1.0, now.b), on);
    // The outer teeth throw up a low bank.
    let bank = exp(-pow((abs(side) - half - 0.30 * s) / (0.26 * s), 2.0)) * reach * (1.0 - now.b);
    now.r = max(now.r, bank * 0.0088 * bed.depth * crumble);
  }
  return vec4f(now, 1.0);
}

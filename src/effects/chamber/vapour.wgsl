// The vapour in the chamber. Per texel: r = droplets freshly condensed on a
// track, g = the older mist they become.
//
// A charged particle leaves a line of ions; the supersaturated alcohol
// vapour condenses on them within a tenth of a second, so the track appears
// as a string of droplets where the particle went. Seen from above, the
// droplets (r) bend and spread with the slow swirl of the vapour and thin
// into mist (g) as they rain down onto the plate. The texture is the plate
// itself, x across it and y away from you.
import { hash21 } from "../../shaders/common.wgsl";

struct Sim {
  aspect: f32,
  dt: f32,
  init: f32,
  count: f32,     // segments to condense this frame
  time: f32,
  _p0: f32,
  _p1: f32,
  _p2: f32,
  seg: array<vec4f, 128>, // a.xy, b.xy in screen units (x 0..aspect, y 0..1 up)
  prm: array<vec4f, 128>, // half width, ions this frame, seed, how dotted (0..1)
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> sim: Sim;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// A slow swirl: the curl of a drifting noise, so it never piles up.
fn current(p: vec2f, t: f32) -> vec2f {
  let e = 0.02;
  let q = p * 2.2 + vec2f(0.0, t * 0.05);
  let n0 = vnoise(q);
  let nx = vnoise(q + vec2f(e, 0.0));
  let ny = vnoise(q + vec2f(0.0, e));
  return vec2f(ny - n0, -(nx - n0)) / e * 0.007;
}

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-9), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  if (sim.init > 0.5) { return vec4f(0.0); }
  let size = vec2f(textureDimensions(state));
  let ip = vec2i(uv * size);
  let p = vec2f(uv.x * sim.aspect, 1.0 - uv.y);

  // Everything drifts with the vapour: carried back along the current, so
  // tracks bend and spread as they age. Fresh droplets turn to mist.
  let v = current(p, sim.time);
  let back = uv - vec2f(v.x / sim.aspect, -v.y) * sim.dt;
  let was = textureSampleLevel(state, samp, back, 0.0);
  let keep = exp(-sim.dt / 0.8);
  var r = was.r * keep;
  var g = was.g * exp(-sim.dt / 3.0) + was.r * (1.0 - keep) * 0.9;

  // New tracks: ions along each segment, as droplets. A track with few ions
  // per length (a fast muon) condenses as a dotted line, a dense one (an
  // alpha) as a solid rope.
  let texel = 1.0 / size.y;
  let n = i32(sim.count);
  for (var i = 0; i < n; i++) {
    let s = sim.seg[i];
    let m = sim.prm[i];
    let hw = max(m.x, texel * 0.7);
    let d = segDist(p, s.xy, s.zw);
    if (d > hw * 3.0) { continue; }
    let core = exp(-(d * d) / (hw * hw));
    let drop = hash21(vec2f(ip) * 0.731 + m.z);
    let bead = mix(1.0, step(1.0 - 0.6 * (1.0 - m.w * 0.45), drop) * 2.0, m.w);
    r += core * m.y * bead * (0.75 + 0.5 * hash21(vec2f(ip) + m.z * 3.1));
  }
  return vec4f(min(r, 6.0), min(g, 6.0), 0.0, 1.0);
}

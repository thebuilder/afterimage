// One step of the window. r holds how clear the glass is: 0 is fogged, 1 is
// freshly wiped. g holds the water pushed aside or left by drips. The finger
// wipes, drops run down and leave trails, and everything slowly fogs over again.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { dripAt, dripCount } from "./drip.wgsl";

struct Sim {
  texel: vec2f,
  mouse: vec2f,
  prev: vec2f,
  dt: f32,
  time: f32,
  brush: f32,
  refog: f32,
  drips: f32,
  wipe: f32,
  aspect: f32,
  _pad: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> sim: Sim;

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let was = textureSampleLevel(state, samp, uv, 0.0).rg;
  var clear = was.r;
  var water = was.g;
  let asp = vec2f(sim.aspect, 1.0);
  let q = uv * asp;

  // Fog creeps back unevenly, faster in some patches than others, and the
  // water at the edges thins out with it.
  let patchy = 0.55 + 0.9 * (0.5 + 0.5 * simplex2d(q * 3.0 + sim.time * 0.03));
  clear = max(clear - sim.dt * sim.refog * 0.080 * patchy, 0.0);
  water = max(water - sim.dt * sim.refog * 0.075, 0.0);
  let before = clear;

  // The finger: a stroke from the last place to this one. What it clears it
  // pushes to the sides, more of it below than above.
  if (sim.wipe > 0.0) {
    let a = sim.prev * asp;
    let b = sim.mouse * asp;
    let d = segDist(q, a, b);
    let r = 0.036 * sim.brush;
    let rag = r * (1.0 + 0.05 * simplex2d(q * 15.0) + 0.02 * simplex2d(q * 41.0));
    let inside = smoothstep(rag, rag * 0.80, d);
    clear = max(clear, inside * sim.wipe);
    water = mix(water, 0.0, inside * sim.wipe);
    let below = smoothstep(-r, r, q.y - mix(a.y, b.y, 0.5));
    let bank = exp(-pow((d - rag * 1.07) / (0.0034 + 0.0030 * below), 2.0)) * (0.62 + 0.38 * simplex2d(q * 13.0 + 9.0)) * mix(0.40, 1.0, below) *
      (1.0 - smoothstep(0.15, 0.55, before));
    water = max(water, bank * sim.wipe);
  }

  // Runs: each clears the breath under its head and leaves water behind it.
  let n = dripCount(sim.aspect);
  for (var k = -1; k <= 1; k++) {
    let c = floor(uv.x * n) + f32(k);
    let head = dripAt(c, n, sim.time, sim.drips);
    if (head.w <= 0.0) { continue; }
    // From where it was a frame ago, so a quick drop leaves one unbroken trail.
    let from1 = dripAt(c, n, sim.time - sim.dt, sim.drips);
    let same = from1.w > 0.0 && from1.y < head.y + 0.01 && head.y - from1.y < 0.2;
    let d = segDist(q, select(head.xy, from1.xy, same) * asp, head.xy * asp);
    clear = max(clear, 0.92 * smoothstep(head.z * 0.92, head.z * 0.45, d));
    let left = smoothstep(head.z * 0.6, 0.0, d) * smoothstep(0.30, 0.75, simplex2d(vec2f(c * 3.0, uv.y * 31.0)) + 0.4 * simplex2d(vec2f(c * 5.0, uv.y * 83.0)));
    water = max(water * (1.0 - smoothstep(head.z, head.z * 0.6, d) * 0.6), left * 0.34);
  }

  return vec4f(clear, water, 0.0, 1.0);
}

// One step of the ripples on the pool. r holds the water's height now, in
// centimetres, g the height a step ago; the wave equation turns their
// difference into motion. The pool wall reflects, a trailing fingertip, the
// odd drop and the rubber ring disturb it.
struct Sim {
  hand: vec4f,   // fingertip now and a frame ago, on the water, in metres
  drop: vec4f,   // a falling drop: where, radius, strength (0 for none)
  ring: vec4f,   // the rubber ring: where, and how it moves
  field: vec4f,  // middle of the patch of water we keep, and its size
  touch: f32,    // how hard the fingertip pushes this frame
  dunk: f32,     // how hard the ring is pushed under this frame
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> sim: Sim;

fn at(p: vec2i, n: vec2i) -> vec2f {
  return textureLoad(state, clamp(p, vec2i(0), n - 1), 0).rg;
}

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = vec2i(textureDimensions(state));
  let i = vec2i(floor(uv * vec2f(n)));
  let c = at(i, n);
  let n4 = at(i + vec2i(1, 0), n) + at(i - vec2i(1, 0), n) + at(i + vec2i(0, 1), n) + at(i - vec2i(0, 1), n);
  let lap = n4 - 4.0 * c;
  // Viscosity on the surface's velocity calms the grid-scale chatter the plain
  // scheme leaves, without slowing the ripples you can see.
  var h = (2.0 * c.r - c.g + 0.40 * lap.r + 0.05 * (lap.r - lap.g)) * 0.9955;

  let p = sim.field.xy + (uv - 0.5) * sim.field.z;
  // The fingertip presses the surface down along its path this frame.
  let d = segDist(p, sim.hand.zw, sim.hand.xy);
  h -= sim.touch * exp(-d * d / (0.075 * 0.075));
  // A drop lands as a sharp dimple.
  let dd = length(p - sim.drop.xy);
  h -= sim.drop.w * exp(-dd * dd / (sim.drop.z * sim.drop.z));
  // The ring shoves water ahead of it, and sinks a trough when it is dunked.
  let off = p - sim.ring.xy;
  let round = length(off) - 0.42;
  let band = exp(-round * round / (0.09 * 0.09));
  h += band * (dot(normalize(off + 1e-5), sim.ring.zw) * 0.045 - sim.dunk * 0.55);
  // Ripples die against it.
  h *= 1.0 - 0.06 * band;

  // The far edges of the patch swallow what reaches them; the wall reflects.
  let rim = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  h *= mix(0.90, 1.0, smoothstep(0.0, 0.05, rim));
  let wet = select(0.0, 1.0, p.x > 0.0);
  return vec4f(h * wet, c.r * wet, 0.0, 1.0);
}

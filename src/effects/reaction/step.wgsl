// One Gray-Scott step. Red channel is chemical A, green is B.
// A' = A + (Da·∇²A − A·B² + f·(1−A))·dt
// B' = B + (Db·∇²B + A·B² − (f+k)·B)·dt
struct Sim {
  texel: vec2f,
  /// Where the hand was and where it is, so a fast stroke leaves no gaps.
  from0: vec2f,
  to: vec2f,
  feed: f32,
  kill: f32,
  time: f32,
  /// How strongly the hand grazes: it eats chemical B and starves the ground.
  graze: f32,
  aspect: f32,
  reach: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> sim: Sim;

/// Nine-point Laplacian. The diagonal weights matter: a five-point stencil on a
/// square grid makes the patterns grow along the axes and the result looks woven.
fn laplacian(uv: vec2f) -> vec2f {
  let t = sim.texel;
  var sum = vec2f(0.0);
  sum += textureSampleLevel(state, samp, uv + vec2f(-t.x, -t.y), 0.0).rg * 0.05;
  sum += textureSampleLevel(state, samp, uv + vec2f(0.0, -t.y), 0.0).rg * 0.20;
  sum += textureSampleLevel(state, samp, uv + vec2f(t.x, -t.y), 0.0).rg * 0.05;
  sum += textureSampleLevel(state, samp, uv + vec2f(-t.x, 0.0), 0.0).rg * 0.20;
  sum += textureSampleLevel(state, samp, uv, 0.0).rg * -1.00;
  sum += textureSampleLevel(state, samp, uv + vec2f(t.x, 0.0), 0.0).rg * 0.20;
  sum += textureSampleLevel(state, samp, uv + vec2f(-t.x, t.y), 0.0).rg * 0.05;
  sum += textureSampleLevel(state, samp, uv + vec2f(0.0, t.y), 0.0).rg * 0.20;
  sum += textureSampleLevel(state, samp, uv + vec2f(t.x, t.y), 0.0).rg * 0.05;
  return sum;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = textureSampleLevel(state, samp, uv, 0.0).rg;
  let lap = laplacian(uv);

  // Feed and kill drift across the frame and over time, so grooves run long in
  // one place and break into cups in another, and the border keeps moving.
  let g = (uv - 0.5) * vec2f(sim.aspect, 1.0);
  let t = sim.time * 0.05;
  let drift = sin(g.x * 2.6 + t * 1.3) * cos(g.y * 3.1 - t) + 0.5 * sin(g.x * 5.2 - g.y * 3.7 + t * 1.7);

  // The hand, as a stroke from where it was to where it is.
  let asp = vec2f(sim.aspect, 1.0);
  let q = (uv - sim.from0) * asp;
  let along = (sim.to - sim.from0) * asp;
  let k = clamp(dot(q, along) / max(dot(along, along), 1e-9), 0.0, 1.0);
  let d = length(q - along * k);
  let bite = sim.graze * smoothstep(sim.reach, sim.reach * 0.35, d);

  let feed = sim.feed + drift * 0.0032;
  let kill = sim.kill + drift * 0.0008;

  let a = s.r;
  let b = s.g;
  let reaction = a * b * b;

  let na = a + (0.21 * lap.r - reaction + feed * (1.0 - a));
  let nb = b + (0.105 * lap.g + reaction - (feed + kill) * b) - bite * 0.045 * b;

  return vec4f(clamp(na, 0.0, 1.0), clamp(nb, 0.0, 1.0), 0.0, 1.0);
}

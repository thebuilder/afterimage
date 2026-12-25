// Moves the water: carry the velocity along itself, spin the eddies back up,
// let heavy ink pull it down, and push it where the hand or a falling drop is.
struct Drop {
  /// Centre in 0..1, then velocity in frame heights per second.
  at: vec2f,
  vel: vec2f,
  /// Ink it carries, one channel per bottle.
  ink: vec3f,
  /// Radius in frame heights.
  r: f32,
}
struct Flow {
  texel: vec2f,
  aspect: f32,
  dt: f32,
  time: f32,
  swirl: f32,
  _a: f32,
  _b: f32,
  drops: array<Drop, 6>,
}
@group(0) @binding(0) var vel: texture_2d<f32>;
@group(0) @binding(1) var dye: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> flow: Flow;

fn v(uv: vec2f) -> vec2f { return textureSampleLevel(vel, samp, uv, 0.0).xy; }
fn curl(uv: vec2f) -> f32 {
  let t = flow.texel;
  return (v(uv + vec2f(t.x, 0.0)).y - v(uv - vec2f(t.x, 0.0)).y) - (v(uv + vec2f(0.0, t.y)).x - v(uv - vec2f(0.0, t.y)).x);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = flow.texel;
  let k = vec2f(1.0 / flow.aspect, 1.0);
  let here = v(uv);
  // Midpoint trace: one half step to see where the current was heading.
  let mid = v(uv - here * k * flow.dt * 0.5);
  var u = v(uv - mid * k * flow.dt);
  u *= exp(-flow.dt * 0.22);

  // Vorticity confinement, put back where advection smears the eddies away.
  let c = curl(uv);
  let g = vec2f(abs(curl(uv + vec2f(t.x, 0.0))) - abs(curl(uv - vec2f(t.x, 0.0))),
    abs(curl(uv + vec2f(0.0, t.y))) - abs(curl(uv - vec2f(0.0, t.y))));
  let n = g / (length(g) + 1e-4);
  u += vec2f(n.y, -n.x) * c * flow.swirl * 0.11;

  // Ink is heavier than water, so it sinks and mushrooms as it goes.
  let d = textureSampleLevel(dye, samp, uv, 0.0).rgb;
  u.y += min(dot(d, vec3f(1.0)), 2.0) * 0.17 * flow.dt;

  // A slow turn in the whole tank, so still water is never quite still.
  let p = (uv - 0.5) * vec2f(flow.aspect, 1.0);
  u += vec2f(sin(p.y * 5.0 + flow.time * 0.17), sin(p.x * 4.0 - flow.time * 0.13)) * 0.010 * flow.dt;

  for (var i = 0; i < 6; i++) {
    let s = flow.drops[i];
    if (s.r <= 0.0) { continue; }
    let q = (uv - s.at) * vec2f(flow.aspect, 1.0);
    let w = exp(-dot(q, q) / (s.r * s.r * 1.6));
    u = mix(u, s.vel, clamp(w * flow.dt * 22.0, 0.0, 0.9));
  }

  // Glass walls.
  let e = min(min(uv.x, 1.0 - uv.x) * flow.aspect, min(uv.y, 1.0 - uv.y));
  u *= smoothstep(-0.005, 0.03, e);
  return vec4f(clamp(u, vec2f(-3.0), vec2f(3.0)), 0.0, 1.0);
}

// Carries the three inks on a finer grid than the water, so threads stay thin.
struct Drop { at: vec2f, vel: vec2f, ink: vec3f, r: f32 }
struct Carry {
  aspect: f32,
  dt: f32,
  fade: f32,
  time: f32,
  drops: array<Drop, 4>,
}
@group(0) @binding(0) var dye: texture_2d<f32>;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> carry: Carry;

/// Catmull-Rom in five bilinear reads. Plain bilinear blurs a little every
/// frame, and after a second of that ink looks like fog.
fn sharp(uv: vec2f) -> vec3f {
  let size = vec2f(textureDimensions(dye));
  let p = uv * size;
  let c = floor(p - 0.5) + 0.5;
  let f = p - c;
  let w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  let w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  let w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  let w3 = f * f * (-0.5 + 0.5 * f);
  let w12 = w1 + w2;
  let a = (c - 1.0) / size;
  let b = (c + w2 / w12) / size;
  let d = (c + 2.0) / size;
  var s = textureSampleLevel(dye, samp, vec2f(b.x, a.y), 0.0).rgb * w12.x * w0.y;
  s += textureSampleLevel(dye, samp, vec2f(a.x, b.y), 0.0).rgb * w0.x * w12.y;
  s += textureSampleLevel(dye, samp, b, 0.0).rgb * w12.x * w12.y;
  s += textureSampleLevel(dye, samp, vec2f(d.x, b.y), 0.0).rgb * w3.x * w12.y;
  s += textureSampleLevel(dye, samp, vec2f(b.x, d.y), 0.0).rgb * w12.x * w3.y;
  let total = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return max(s / total, vec3f(0.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let k = vec2f(1.0 / carry.aspect, 1.0);
  let v0 = textureSampleLevel(vel, samp, uv, 0.0).xy;
  let v1 = textureSampleLevel(vel, samp, uv - v0 * k * carry.dt * 0.5, 0.0).xy;
  var c = sharp(uv - v1 * k * carry.dt);
  // Thin ink fades sooner than thick, which keeps the clear water clear.
  let sum = dot(c, vec3f(1.0));
  c *= exp(-carry.dt * carry.fade * (0.10 + 0.22 * exp(-sum * 5.0)));
  c = max(c - 0.00012, vec3f(0.0));
  for (var i = 0; i < 4; i++) {
    let s = carry.drops[i];
    if (s.r <= 0.0) { continue; }
    let q = (uv - s.at) * vec2f(carry.aspect, 1.0);
    // A slightly ragged edge is what lets the plume break into fingers.
    let a = atan2(q.y, q.x);
    let r = s.r * (1.0 + 0.16 * sin(a * 5.0 + carry.time * 7.0) + 0.10 * sin(a * 11.0 - carry.time * 5.0));
    c += s.ink * smoothstep(r, r * 0.35, length(q)) * carry.dt;
  }
  // Ink that reaches the bottom of the tank leaves the picture.
  c *= 1.0 - smoothstep(0.985, 1.0, uv.y) * 0.2;
  return vec4f(min(c, vec3f(1.5)), 1.0);
}

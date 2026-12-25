// Carries the three inks on a finer grid than the water, so threads stay thin.
import { hash21 } from "../../shaders/common.wgsl";

struct Drop { at: vec2f, vel: vec2f, ink: vec3f, r: f32 }
struct Carry {
  aspect: f32,
  dt: f32,
  fade: f32,
  time: f32,
  drops: array<Drop, 6>,
}
@group(0) @binding(0) var dye: texture_2d<f32>;
@group(0) @binding(1) var vel: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> carry: Carry;

/// The current, averaged over a cell. Cells that take turns running fast and
/// slow cancel out, or they would cut the edge of the ink into a comb.
fn current(uv: vec2f) -> vec2f {
  let h = 0.5 / vec2f(textureDimensions(vel));
  return 0.25 * (textureSampleLevel(vel, samp, uv + h, 0.0).xy + textureSampleLevel(vel, samp, uv - h, 0.0).xy +
    textureSampleLevel(vel, samp, uv + vec2f(h.x, -h.y), 0.0).xy + textureSampleLevel(vel, samp, uv + vec2f(-h.x, h.y), 0.0).xy);
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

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
  let v0 = current(uv);
  let v1 = current(uv - v0 * k * carry.dt * 0.5);
  var c = sharp(uv - v1 * k * carry.dt);
  // Thin ink fades sooner than thick, which keeps the clear water clear.
  let sum = dot(c, vec3f(1.0));
  c *= exp(-carry.dt * carry.fade * (0.10 + 0.22 * exp(-sum * 5.0)));
  c = max(c - 0.00012, vec3f(0.0));
  for (var i = 0; i < 6; i++) {
    let s = carry.drops[i];
    if (s.r <= 0.0) { continue; }
    let q = (uv - s.at) * vec2f(carry.aspect, 1.0);
    // Ink never goes in as a solid brush mark: it leaves in threads that lie
    // along the way it is moving, and those are what the eddies then pick up.
    let dir = s.vel / max(length(s.vel), 1e-3);
    let across = dot(q, vec2f(-dir.y, dir.x)) / s.r;
    let thread = 0.20 + 1.25 * smoothstep(0.30, 0.80, vnoise(vec2f(across * 4.5 + s.r * 90.0, carry.time * 2.6)));
    let r = s.r * (0.80 + 0.40 * vnoise(vec2f(across * 2.0 + 7.0, carry.time * 3.4)));
    c += s.ink * thread * smoothstep(r, r * 0.20, length(q)) * carry.dt;
  }
  // Ink that reaches a wall of the tank thins away instead of piling up on it.
  let wall = min(min(uv.x, 1.0 - uv.x) * carry.aspect, 1.0 - uv.y);
  c *= 1.0 - smoothstep(0.045, 0.0, wall) * 0.10;
  return vec4f(min(c, vec3f(1.5)), 1.0);
}

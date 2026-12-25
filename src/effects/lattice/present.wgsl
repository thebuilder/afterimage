// Set the ball in its studio: a warm grey plaster sweep behind, its own shadow
// falling away from the window, and the light of the core leaking onto the wall.
import { filmic, dither, hash21 } from "../../shaders/common.wgsl";

struct Present {
  texel: vec2f,
  /// Middle of the ball in uv, y down.
  middle: vec2f,
  aspect: f32,
  size: f32,
}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;
@group(0) @binding(3) var glow: texture_2d<f32>;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
    u.y,
  );
}

fn untone(c: vec3f) -> vec3f { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.02); }
fn at(uv: vec2f) -> vec4f { return textureSampleLevel(src, samp, uv, 0.0); }

/// Light spilled from the fire: a wide disc over the small glow picture.
fn spill(uv: vec2f, r: f32) -> vec3f {
  var acc = vec3f(0.0);
  // Turned a little differently in every pixel, so the taps never show as rings.
  let turn = hash21(uv / present.texel) * 6.2832;
  for (var i = 0; i < 28; i++) {
    let a = f32(i) * 2.39996 + turn;
    acc += textureSampleLevel(glow, samp, uv + vec2f(cos(a) / present.aspect, sin(a)) * r * sqrt((f32(i) + 0.5) / 28.0), 0.0).rgb;
  }
  return acc / 28.0;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let asp = vec2f(present.aspect, 1.0);
  let q = (uv - present.middle) * asp / present.size;

  // Plaster wall in deep slate, lit from the window up on the left.
  let p = uv * asp;
  let trowel = vnoise(p * vec2f(1.7, 2.6) + 4.0) * 0.55 + vnoise(p * vec2f(5.0, 7.0)) * 0.27 + vnoise(p * vec2f(21.0, 26.0)) * 0.12 + vnoise(p * vec2f(190.0, 190.0)) * 0.06;
  let fall = length((uv - vec2f(0.18, 0.02)) * vec2f(present.aspect * 0.62, 0.95));
  var wall = mix(vec3f(0.235, 0.275, 0.285), vec3f(0.036, 0.046, 0.054), smoothstep(0.0, 1.25, fall));
  wall *= 0.80 + 0.40 * trowel;
  // The shadow of the ball: thrown down and right, sharper near where it touches
  // the light's edge and softer the further it falls.
  let s = q - vec2f(0.62, 0.70);
  let along = dot(s, normalize(vec2f(0.66, 0.75)));
  let shade = 1.0 - smoothstep(0.78, 1.24 + 0.30 * max(along, 0.0), length(s));
  wall *= mix(vec3f(1.0), vec3f(0.20, 0.19, 0.22), shade);
  // The core lights the plaster close to the ball.
  let far = max(length(q) - 0.92, 0.0);
  wall += vec3f(0.42, 0.095, 0.016) * exp(-far * 2.6) * (0.55 + 0.35 * trowel);

  let shell = at(uv);
  let root = shell.rgb / max(shell.a, 0.001);
  let ball = untone(root * root);
  let haze = spill(uv, 0.030 * present.size / 0.27) * 0.20 + spill(uv, 0.11 * present.size / 0.27) * 0.26;
  // Each side of the outline is exposed before they are blended: a blend of raw
  // light burns out and leaves the edge in steps.
  let col = mix(filmic((wall + haze) * 1.12), filmic((ball + haze) * 1.12), clamp(shell.a, 0.0, 1.0));
  return vec4f(col + dither(uv, 1.0 / present.texel), 1.0);
}

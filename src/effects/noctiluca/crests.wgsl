// Where each wave's crest crosses every column of the picture, how high it stands
// there and how hard it is breaking. The answer is the same all the way down a
// column, so it is worked out once, in a strip four texels high.
import { hash21 } from "../../shaders/common.wgsl";
import { SHORE, wander, wave } from "./shore.wgsl";

struct Strip { time: f32, surf: f32, aspect: f32 }
@group(0) @binding(0) var<uniform> strip: Strip;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), w.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), w.x), w.y);
}

@fragment fn fs_main(@builtin(position) at: vec4f, @location(0) uv: vec2f) -> @location(0) vec4f {
  let across = (uv.x - 0.5) * strip.aspect;
  let i = i32(at.y);
  let t = strip.time;
  // The guess is put right a few times against the crest itself.
  var u = across * 7.0;
  var f = wave(i, u, t, strip.surf);
  var z = SHORE + f.x - wander(u);
  for (var k = 0; k < 5; k++) {
    u = across * z;
    f = wave(i, u, t, strip.surf);
    z = SHORE + f.x - wander(u);
  }
  // The lip is never quite level, and where it feathers it is torn.
  let ragged = 0.94 + 0.12 * vnoise(vec2f(u * 1.7 + f32(i) * 9.0, t * 0.35)) + 0.08 * (vnoise(vec2f(u * 7.0, t * 1.4)) - 0.5) * f.y;
  // How much light the break throws into the air, evened out along the wave.
  var air = 0.0;
  for (var k = -4; k <= 4; k++) {
    let g = wave(i, u + f32(k) * 0.55, t, strip.surf);
    air += g.y * smoothstep(0.02, 0.25, g.z) * (1.0 - abs(f32(k)) / 5.0);
  }
  return vec4f(z, f.z * ragged, f.y, air / 5.0);
}

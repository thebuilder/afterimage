// Initial chemical state: A saturated everywhere, B scattered in short dashes
// all over, close enough that the maze has closed up within a second.
import { hash21 } from "../../shaders/common.wgsl";
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";

struct Seed {
  res: vec2f,
  time: f32,
  _pad: f32,
}
@group(0) @binding(0) var<uniform> seed: Seed;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = uv * seed.res;
  let n = simplex2d(p / 12.7 + seed.time) + 0.35 * simplex2d(p / 7.1 + 40.0);
  let b = smoothstep(0.05, 0.45, n) * 0.42;
  return vec4f(1.0 - b * 1.2, b + hash21(p) * 0.02, 0.0, 1.0);
}

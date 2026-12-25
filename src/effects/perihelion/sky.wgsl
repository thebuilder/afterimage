// The nebula behind everything. It does not move, so it is painted once per
// window size and only looked up after that.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";

struct Sky {
  sun: vec2f,
  aspect: f32,
  _p: f32,
}
@group(0) @binding(0) var<uniform> sky: Sky;

const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);

fn cloud(p0: vec2f, oct: i32) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < oct; i++) {
    s += a * simplex2d(p);
    p = TURN * p * 2.03 + 11.7;
    a *= 0.52;
  }
  return s;
}

/// Gas and dust: glowing sheets with dark lanes torn through them, most of it
/// gathered about the sun and thinning to plain night away from it.
fn nebula(x: vec2f, sun: vec2f) -> vec3f {
  let p = (x - sun) * 0.95;
  let w = vec2f(cloud(p * 0.8 + 3.1, 4), cloud(p * 0.8 - 7.7, 4));
  let q = p + w * 0.26;
  let gas = cloud(q * 1.05 + vec2f(1.5, 4.0), 5);
  let veil = cloud(q * 2.6 - vec2f(9.0, 2.0), 5);
  let dust = cloud(q * 1.9 + vec2f(20.0, 5.0) + veil * 0.12, 5);
  let near = exp(-dot(p, p) * 1.9);
  let body = smoothstep(-0.25, 0.95, gas + 0.75 * near - 0.18 + 0.22 * veil);
  var c = vec3f(0.0025, 0.0040, 0.0105);
  c += vec3f(0.010, 0.062, 0.088) * body * (0.45 + 0.9 * smoothstep(-0.5, 0.6, veil));
  c += vec3f(0.290, 0.058, 0.022) * pow(body, 2.6) * smoothstep(-0.3, 0.5, w.x + 0.3 * veil + 0.4 * near);
  c += vec3f(0.340, 0.170, 0.060) * pow(body, 4.0) * near;
  c += vec3f(0.060, 0.013, 0.070) * smoothstep(0.0, 0.7, w.y) * body;
  // Dust in front of the glow: only ever darker, frayed at its edges.
  c *= 1.0 - 0.86 * smoothstep(0.02, 0.42, dust + 0.10 * veil) * smoothstep(0.05, 0.6, body);
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  return vec4f(nebula(vec2f(uv.x * sky.aspect, 1.0 - uv.y), sky.sun), 1.0);
}

// Ink in a lit tank: the water glows white, and each ink takes its own colours
// out of that light. Where two overlap they multiply, the way real ink does.
import { hash21 } from "../../shaders/common.wgsl";

struct Present {
  texel: vec2f,
  aspect: f32,
  time: f32,
  depth: f32,
  _pad: f32,
  res: vec2f,
}
@group(0) @binding(0) var dye: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;

fn at(uv: vec2f) -> vec3f { return textureSampleLevel(dye, samp, uv, 0.0).rgb; }
fn mass(uv: vec2f) -> f32 { return dot(at(uv), vec3f(1.0)); }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = present.texel;
  var c = at(uv) * present.depth;
  // Where inks share water the stronger one keeps its colour, or blue over
  // saffron would turn to mud.
  c *= pow(c / max(max(c.x, max(c.y, c.z)), 1e-3), vec3f(1.1));
  let sum = dot(c, vec3f(1.0));

  // The lamp stands behind the tank, high and to the right.
  let p = (uv - vec2f(0.62, 0.30)) * vec2f(present.aspect, 1.0);
  let lamp = exp(-dot(p, p) * 0.85);
  var water = mix(vec3f(0.80, 0.865, 0.915), vec3f(0.985, 0.98, 0.955), lamp);

  // Slope of the ink cloud, at two sizes, gives it a lit side and a dark side.
  let near = vec2f(mass(uv + vec2f(t.x, 0.0)) - mass(uv - vec2f(t.x, 0.0)), mass(uv + vec2f(0.0, t.y)) - mass(uv - vec2f(0.0, t.y)));
  let w = t * 4.0;
  let far = vec2f(mass(uv + vec2f(w.x, 0.0)) - mass(uv - vec2f(w.x, 0.0)), mass(uv + vec2f(0.0, w.y)) - mass(uv - vec2f(0.0, w.y)));
  // Deep inside the ink the slope is only noise, so it fades with thickness.
  let slope = (near * 0.35 + far * 0.50) / (1.0 + sum * 0.55);
  let n = normalize(vec3f(-slope * 1.5, 1.0));
  let key = normalize(vec3f(0.45, -0.70, 0.55));
  let shade = dot(n, key) / key.z;

  // The back of the tank stands well behind the ink. It catches a wide, soft
  // stain of every plume, in the plume's own colour.
  let back = vec2f(-0.030 / present.aspect, 0.046);
  let turn = hash21(uv * present.res) * 6.2832;
  var cloud = vec3f(0.0);
  for (var i = 0; i < 18; i++) {
    let a = f32(i) * 2.399963 + turn;
    cloud += min(at(uv - back + vec2f(cos(a) / present.aspect, sin(a)) * 0.075 * sqrt((f32(i) + 0.5) / 18.0)), vec3f(1.2));
  }
  cloud *= present.depth / 18.0;
  water *= exp(-(vec3f(0.50, 0.40, 0.20) * cloud.x + vec3f(0.10, 0.42, 0.22) * cloud.y + vec3f(0.05, 0.20, 0.46) * cloud.z) * 0.85);

  // Beer's law, one row per bottle: indigo, rose, saffron.
  let take = vec3f(3.1, 2.15, 0.62) * c.x + vec3f(0.12, 2.6, 0.72) * c.y + vec3f(0.04, 0.88, 3.3) * c.z;
  let clear = exp(-take);
  // Dense ink still scatters a little light back, in its own colour.
  let own = (vec3f(0.050, 0.075, 0.36) * c.x + vec3f(0.62, 0.025, 0.33) * c.y + vec3f(1.0, 0.50, 0.05) * c.z) / max(sum, 1e-3);
  let body = 1.0 - exp(-sum * 1.6);
  var col = water * clear + own * body * (0.20 + 0.42 * clamp(shade, 0.0, 1.8)) * (1.0 - 0.55 * dot(clear, vec3f(0.333)));
  col *= mix(1.0, clamp(0.62 + 0.38 * shade, 0.55, 1.22), body * 0.7);
  col *= mix(vec3f(1.0), vec3f(0.86, 0.90, 0.94), smoothstep(0.45, 1.05, length((uv - vec2f(0.56, 0.44)) * vec2f(1.1, 1.0))));
  let noise = (hash21(uv * present.res) - 0.5) / 128.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) + noise, 1.0);
}

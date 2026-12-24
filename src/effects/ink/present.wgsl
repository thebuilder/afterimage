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
  let c = at(uv) * present.depth;
  let sum = dot(c, vec3f(1.0));

  // The lamp stands behind the tank, high and to the right.
  let p = (uv - vec2f(0.62, 0.30)) * vec2f(present.aspect, 1.0);
  let lamp = exp(-dot(p, p) * 0.85);
  var water = mix(vec3f(0.745, 0.80, 0.845), vec3f(0.985, 0.98, 0.955), lamp);

  // Slope of the ink cloud, at two sizes, gives it a lit side and a dark side.
  let near = vec2f(mass(uv + vec2f(t.x, 0.0)) - mass(uv - vec2f(t.x, 0.0)), mass(uv + vec2f(0.0, t.y)) - mass(uv - vec2f(0.0, t.y)));
  let w = t * 4.0;
  let far = vec2f(mass(uv + vec2f(w.x, 0.0)) - mass(uv - vec2f(w.x, 0.0)), mass(uv + vec2f(0.0, w.y)) - mass(uv - vec2f(0.0, w.y)));
  // Deep inside the ink the slope is only noise, so it fades with thickness.
  let slope = (near * 0.35 + far * 0.50) / (1.0 + sum * 0.55);
  let n = normalize(vec3f(-slope * 1.5, 1.0));
  let key = normalize(vec3f(0.45, -0.70, 0.55));
  let shade = dot(n, key) / key.z;

  // The cloud also throws a faint shadow on the back of the tank.
  let back = vec2f(-0.022 / present.aspect, 0.034);
  var cloud = 0.0;
  for (var i = 0; i < 14; i++) {
    let a = f32(i) * 2.399963;
    cloud += min(mass(uv - back + vec2f(cos(a) / present.aspect, sin(a)) * 0.0085 * sqrt(f32(i) + 0.5)), 1.5);
  }
  water *= 1.0 - 0.15 * (1.0 - exp(-cloud / 14.0 * present.depth * 1.6));

  // Beer's law, one row per bottle: indigo, rose, saffron.
  let take = vec3f(3.1, 2.15, 0.62) * c.x + vec3f(0.16, 2.7, 0.95) * c.y + vec3f(0.04, 0.88, 3.3) * c.z;
  let clear = exp(-take);
  // Dense ink still scatters a little light back, in its own colour.
  let own = (vec3f(0.050, 0.075, 0.36) * c.x + vec3f(0.60, 0.040, 0.20) * c.y + vec3f(1.0, 0.50, 0.05) * c.z) / max(sum, 1e-3);
  let body = 1.0 - exp(-sum * 1.6);
  var col = water * clear + own * body * (0.20 + 0.42 * clamp(shade, 0.0, 1.8)) * (1.0 - 0.55 * dot(clear, vec3f(0.333)));
  col *= mix(1.0, clamp(0.62 + 0.38 * shade, 0.55, 1.22), body * 0.7);
  // Rim: light bends round the thin edge of a plume.
  let edge = length(far);
  col += vec3f(1.0, 0.98, 0.95) * smoothstep(0.02, 0.35, edge) * exp(-sum * 2.2) * 0.05;

  col *= 1.0 - 0.20 * smoothstep(0.40, 1.0, length((uv - 0.5) * vec2f(1.1, 1.0)));
  let noise = (hash21(uv * present.res) - 0.5) / 128.0;
  return vec4f(clamp(col, vec3f(0.0), vec3f(1.0)) + noise, 1.0);
}

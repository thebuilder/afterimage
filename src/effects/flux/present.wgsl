// Shadow and finish. The thread buffer keeps each pixel's height in alpha, so a
// thread can darken whatever lies under it, on the side away from the light.
import { filmic, dither } from "../../shaders/common.wgsl";

struct Present {
  texel: vec2f,
  /// One screen half-height in uv, for shadow lengths that hold at any size.
  unit: f32,
  aspect: f32,
}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;

fn at(uv: vec2f) -> vec4f { return textureSampleLevel(src, samp, uv, 0.0); }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let me = at(uv);
  let asp = vec2f(1.0 / present.aspect, 1.0) * 0.5;

  // Toward the light, up and to the left: anything higher there shades us.
  let dir = normalize(vec2f(-0.50, -0.62));
  var shade = 0.0;
  for (var i = 1; i <= 7; i++) {
    let r = f32(i) * 0.0042;
    let over = at(uv + dir * r * asp).a - me.a - f32(i) * 0.012;
    shade = max(shade, smoothstep(0.0, 0.10, over) * (1.0 - f32(i) * 0.085));
  }
  // And a soft general closeness from every side.
  var pit = 0.0;
  for (var i = 0; i < 10; i++) {
    let a = f32(i) * 2.39996;
    let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 10.0) * 0.030;
    pit += clamp((at(uv + o * asp).a - me.a) * 2.2, 0.0, 1.0);
  }
  pit /= 10.0;

  var col = me.rgb * me.rgb;
  col *= mix(vec3f(1.0), vec3f(0.20, 0.17, 0.26), shade * 0.85);
  col *= 1.0 - 0.75 * pit;

  // The brightest sheen spreads a little.
  var halo = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 2.39996;
    let c = at(uv + vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 8.0) * 0.022 * asp).rgb;
    halo += max(c * c - 0.45, vec3f(0.0));
  }
  col += halo / 8.0 * 0.55;

  let q = (uv - vec2f(0.56, 0.44)) * vec2f(min(present.aspect, 1.6) / 1.6, 1.0);
  col *= 1.0 - 0.55 * smoothstep(0.30, 0.95, length(q));
  col = filmic(col * 1.9);
  return vec4f(col + dither(uv, 1.0 / present.texel), 1.0);
}

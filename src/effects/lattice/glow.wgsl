// The fire alone, small and soft, for the light it spills round the shell.
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(src));
  var acc = vec3f(0.0);
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let r = textureSampleLevel(src, samp, uv + vec2f(f32(x), f32(y)) * 2.0 * texel, 0.0).rgb;
      let c = r * r;
      let hot = c / max(1.0 - max(c.r, max(c.g, c.b)), 0.04);
      acc += hot * smoothstep(1.0, 2.6, hot.r) * smoothstep(0.75, 0.30, hot.b / max(hot.r, 0.01));
    }
  }
  return vec4f(min(acc / 25.0, vec3f(6.0)), 1.0);
}

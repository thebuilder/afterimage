// Shows a frame that three.js drew on its own WebGL canvas. The bridge copies
// that canvas into `frameTex` each frame; this pass only puts it on screen.
// The scene already wrote display-ready (tone-mapped, sRGB) values, so nothing
// here changes a colour.
@group(0) @binding(0) var frameTex: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  return vec4f(textureSampleLevel(frameTex, samp, uv, 0.0).rgb, 1.0);
}

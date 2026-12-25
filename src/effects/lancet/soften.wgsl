// One direction of a Gaussian blur.
struct Soft { step: vec2f, sigma: f32 } // one look sideways in uv, width in looks
@group(0) @binding(0) var<uniform> soft: Soft;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var c = vec3f(0.0);
  var sum = 0.0;
  let n = i32(ceil(soft.sigma * 3.0));
  for (var i = -n; i <= n; i++) {
    let x = f32(i) / soft.sigma;
    let k = exp(-0.5 * x * x);
    c += textureSampleLevel(src, samp, uv + soft.step * f32(i), 0.0).rgb * k;
    sum += k;
  }
  return vec4f(c / sum, 1.0);
}

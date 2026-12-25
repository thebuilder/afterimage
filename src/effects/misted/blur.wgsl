// Spread the street's light, once along each axis: what fogged glass does to it.
struct Blur {
  step: vec2f,
}
@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> blur: Blur;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = -8; i <= 8; i++) {
    let w = exp(-f32(i * i) / 26.0);
    // Bright lamps are held back a little, or they burn through the fog as squares.
    let c = min(textureSampleLevel(source, samp, uv + blur.step * f32(i), 0.0).rgb, vec3f(3.0));
    sum += c * w;
    total += w;
  }
  return vec4f(sum / total, 1.0);
}

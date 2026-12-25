// The sun on the pool floor. Every patch of water bends its light a little to
// one side; this gathers, for each patch of floor, all the light from round
// about that lands on it. Where the surface focuses, the threads appear.
struct Light {
  field: vec4f,
  throw1: f32, // how far a slope of one carries the light sideways, in texels
}
@group(0) @binding(0) var slope: texture_2d<f32>;
@group(0) @binding(1) var<uniform> light: Light;

const REACH: i32 = 5;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = vec2i(textureDimensions(slope));
  let i = vec2i(floor(uv * vec2f(n)));
  var sum = 0.0;
  for (var y = -REACH; y <= REACH; y++) {
    for (var x = -REACH; x <= REACH; x++) {
      let o = vec2i(x, y);
      let g = textureLoad(slope, clamp(i + o, vec2i(0), n - 1), 0).rg;
      // A slope steeper than the reach of this loop would throw its light clean
      // out of it and leave a hole, so steep water saturates.
      let d = vec2f(o) + g * light.throw1 / sqrt(1.0 + dot(g, g) * 52.0);
      sum += exp(-dot(d, d) * 1.05);
    }
  }
  // Divided by what a flat pool would give.
  return vec4f(sum * 0.3342, 0.0, 0.0, 1.0);
}

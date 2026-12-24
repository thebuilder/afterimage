// Take the slope of the pressure off the velocity. What is left only swirls.
@group(0) @binding(0) var vel: texture_2d<f32>;
@group(0) @binding(1) var pressure: texture_2d<f32>;
@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  let m = vec2i(textureDimensions(pressure)) - 1;
  let l = textureLoad(pressure, max(p - vec2i(1, 0), vec2i(0)), 0).x;
  let r = textureLoad(pressure, min(p + vec2i(1, 0), m), 0).x;
  let u = textureLoad(pressure, max(p - vec2i(0, 1), vec2i(0)), 0).x;
  let d = textureLoad(pressure, min(p + vec2i(0, 1), m), 0).x;
  return vec4f(textureLoad(vel, p, 0).xy - 0.5 * vec2f(r - l, d - u), 0.0, 1.0);
}

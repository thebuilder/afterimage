// How much water piles up in each cell. Water does not compress, so the
// pressure solve that follows has to take all of this away again.
@group(0) @binding(0) var vel: texture_2d<f32>;
@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let p = vec2i(pos.xy);
  let m = vec2i(textureDimensions(vel)) - 1;
  let l = textureLoad(vel, max(p - vec2i(1, 0), vec2i(0)), 0).x;
  let r = textureLoad(vel, min(p + vec2i(1, 0), m), 0).x;
  let u = textureLoad(vel, max(p - vec2i(0, 1), vec2i(0)), 0).y;
  let d = textureLoad(vel, min(p + vec2i(0, 1), m), 0).y;
  return vec4f(0.5 * (r - l + d - u), 0.0, 0.0, 1.0);
}

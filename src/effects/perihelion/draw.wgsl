// One frame of exposure: the stretch each comet flew since the last frame,
// laid onto the plate as light, and everything already there fading a
// touch, so trails linger for several seconds and slow arcs burn brightest.
struct Draw {
  res: vec2f,      // plate size in pixels
  aspect: f32,
  fade: f32,
  seg: array<vec4f, 16>,  // from xy, to xy, in board units
  col: array<vec4f, 16>,  // light rgb, width in board units (0 = unused)
}
@group(0) @binding(0) var plate: texture_2d<f32>;
@group(0) @binding(1) var<uniform> draw: Draw;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = vec2i(textureDimensions(plate));
  let ic = clamp(vec2i(uv * vec2f(n)), vec2i(0), n - 1);
  var light = textureLoad(plate, ic, 0).rgb * draw.fade;
  let p = vec2f(uv.x * draw.aspect, 1.0 - uv.y);
  let px = 1.0 / draw.res.y;
  for (var i = 0; i < 16; i++) {
    let c = draw.col[i];
    if (c.w <= 0.0) { continue; }
    let a = draw.seg[i].xy;
    let b = draw.seg[i].zw;
    let ba = b - a;
    let l2 = dot(ba, ba);
    let hr = dot(p - a, ba) / max(l2, 1e-12);
    // Both ends are cut flat: the stretches before and after start there, and
    // round ends would light every joint twice and bead the line.
    if (l2 > 1e-10 && (hr > 1.0 || hr < 0.0)) { continue; }
    let h = clamp(hr, 0.0, 1.0);
    let d = length(p - a - ba * h);
    let w = max(c.w, px * 0.8);
    light += c.rgb * (exp(-d * d / (w * w)) + 0.12 * exp(-d * d / (w * w * 16.0)));
  }
  return vec4f(min(light, vec3f(60.0)), 1.0);
}

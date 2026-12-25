// The veil round bright lights: the still street gathered over a wide disc at
// a sixth of its size, keeping only what is brighter than the film can hold.
// Drawn again only when the still is.
struct Params {
  aspect: f32,
  _p0: f32,
  _p1: f32,
  _p2: f32,
}
@group(0) @binding(0) var still: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> params: Params;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  var sum = vec3f(0.0);
  var total = 0.0;
  for (var i = 0; i < 48; i++) {
    let f = (f32(i) + 0.5) / 48.0;
    let ang = f32(i) * 2.39996;
    let r = 0.085 * f;
    let w = exp(-f * 3.2) * f;
    let at = uv + r * vec2f(cos(ang) / params.aspect, sin(ang));
    let c = textureSampleLevel(still, samp, at, 0.0).rgb;
    let peak = max(c.r, max(c.g, c.b));
    sum += w * min(c * smoothstep(0.35, 1.0, peak), vec3f(3.0));
    total += w;
  }
  return vec4f(sum / total * 0.42, 1.0);
}

// The slope of the water over the whole patch: the ripples of the simulation
// on top of the small wind waves that never stop. rg is the slope, b the height
// in metres.
struct Surface {
  field: vec4f,
  time: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var<uniform> surface: Surface;

/// Wind waves: direction in radians, length in metres, height in millimetres.
const WAVES = array<vec3f, 11>(
  vec3f(0.35, 1.31, 7.6), vec3f(1.45, 0.97, 5.0), vec3f(-0.75, 0.83, 4.4), vec3f(2.50, 0.71, 3.3),
  vec3f(0.95, 0.59, 2.9), vec3f(-1.75, 0.53, 2.3), vec3f(3.60, 0.47, 1.9), vec3f(0.05, 0.41, 1.55),
  vec3f(1.95, 0.37, 1.15), vec3f(-1.15, 0.31, 0.80), vec3f(2.95, 0.26, 0.50),
);

fn at(p: vec2i, n: vec2i) -> f32 {
  return textureLoad(state, clamp(p, vec2i(0), n - 1), 0).r * 0.01;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let n = vec2i(textureDimensions(state));
  let i = vec2i(floor(uv * vec2f(n)));
  let p = surface.field.xy + (uv - 0.5) * surface.field.z;
  let e = surface.field.z / f32(n.x);
  var slope = vec2f(at(i + vec2i(1, 0), n) - at(i - vec2i(1, 0), n), at(i + vec2i(0, 1), n) - at(i - vec2i(0, 1), n)) / (2.0 * e);
  slope = clamp(slope, vec2f(-0.30), vec2f(0.30));
  var high = at(i, n);
  // Crests wander, or the pattern on the floor would repeat like wallpaper.
  let q = p + 0.16 * vec2f(sin(p.y * 1.1 + surface.time * 0.21), cos(p.x * 0.9 - surface.time * 0.17));
  for (var k = 0; k < 11; k++) {
    let w = WAVES[k];
    let len = 6.2831853 / w.y;
    let dir = vec2f(cos(w.x), sin(w.x));
    let ph = dot(q, dir) * len - sqrt(9.8 * len) * 0.62 * surface.time + f32(k) * 2.4;
    slope += dir * (len * w.z * 0.001) * cos(ph);
    high += w.z * 0.001 * sin(ph);
  }
  return vec4f(slope, high, 1.0);
}

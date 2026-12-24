// Set the ball in its studio: a warm grey plaster sweep behind, its own shadow
// falling away from the window, and the light of the core leaking onto the wall.
import { filmic, dither, hash21 } from "../../shaders/common.wgsl";

struct Present {
  texel: vec2f,
  /// Middle of the ball in uv, y down.
  middle: vec2f,
  aspect: f32,
  size: f32,
}
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x),
    u.y,
  );
}

fn tone(c: vec3f) -> vec3f { return c / (1.0 + max(c.r, max(c.g, c.b))); }
fn untone(c: vec3f) -> vec3f { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.02); }
fn at(uv: vec2f) -> vec4f { return textureSampleLevel(src, samp, uv, 0.0); }

/// Smooth the stepped edges: find the edge direction from the brightness and
/// coverage around the pixel and blend along it.
fn soft(uv: vec2f) -> vec4f {
  let t = present.texel;
  let w = vec4f(0.30, 0.55, 0.12, 0.9);
  let m = at(uv);
  let nw = dot(vec4f(tone(at(uv + vec2f(-t.x, -t.y)).rgb), at(uv + vec2f(-t.x, -t.y)).a), w);
  let ne = dot(vec4f(tone(at(uv + vec2f(t.x, -t.y)).rgb), at(uv + vec2f(t.x, -t.y)).a), w);
  let sw = dot(vec4f(tone(at(uv + vec2f(-t.x, t.y)).rgb), at(uv + vec2f(-t.x, t.y)).a), w);
  let se = dot(vec4f(tone(at(uv + vec2f(t.x, t.y)).rgb), at(uv + vec2f(t.x, t.y)).a), w);
  let c = dot(vec4f(tone(m.rgb), m.a), w);
  let hi = max(c, max(max(nw, ne), max(sw, se)));
  let lo = min(c, min(min(nw, ne), min(sw, se)));
  if (hi - lo < 0.03) { return m; }
  var d = vec2f((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  d /= max(min(abs(d.x), abs(d.y)), 0.01) ;
  d = clamp(d, vec2f(-5.0), vec2f(5.0)) * t;
  let a = at(uv - d * 0.17);
  let b = at(uv + d * 0.17);
  let e = at(uv - d * 0.5);
  let f = at(uv + d * 0.5);
  let near = vec4f(tone(a.rgb) + tone(b.rgb), a.a + b.a) * 0.5;
  let all = near * 0.5 + vec4f(tone(e.rgb) + tone(f.rgb), e.a + f.a) * 0.25;
  let l = dot(all, w);
  let pick = select(all, near, l < lo || l > hi);
  return vec4f(untone(pick.rgb), pick.a);
}

/// Only the fire is bright enough to bloom.
fn fire(uv: vec2f, r: f32) -> vec3f {
  var acc = vec3f(0.0);
  for (var i = 0; i < 10; i++) {
    let a = f32(i) * 2.39996;
    let c = at(uv + vec2f(cos(a), sin(a)) * present.texel * r * sqrt((f32(i) + 0.5) / 10.0)).rgb;
    acc += c * smoothstep(1.1, 2.6, c.r) * smoothstep(0.75, 0.35, c.b / max(c.r, 0.01));
  }
  return acc / 10.0;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let asp = vec2f(present.aspect, 1.0);
  let q = (uv - present.middle) * asp / present.size;

  // Plaster sweep, lit from the window up on the left.
  let p = uv * asp;
  let trowel = vnoise(p * vec2f(2.2, 3.4) + 4.0) * 0.6 + vnoise(p * vec2f(7.0, 9.0)) * 0.28 + vnoise(p * vec2f(60.0, 60.0)) * 0.12;
  var wall = mix(vec3f(0.50, 0.475, 0.45), vec3f(0.23, 0.215, 0.21), smoothstep(-0.3, 1.45, dot(uv, vec2f(0.55, 0.85))));
  wall *= 0.90 + 0.20 * trowel;
  // Shadow of the ball on the sweep: thrown down and right, softening as it goes.
  let s = q - vec2f(0.55, 0.62);
  let along = dot(s, normalize(vec2f(0.66, 0.75)));
  let shade = 1.0 - smoothstep(0.55 , 1.55 + 0.25 * max(along, 0.0), length(s));
  wall *= mix(vec3f(1.0), vec3f(0.36, 0.33, 0.36), shade);
  // The core lights the plaster close to the ball.
  wall += vec3f(0.30, 0.085, 0.02) * exp(-max(length(q) - 1.0, 0.0) * 2.3) * 0.55;

  let ball = soft(uv);
  var col = wall * (1.0 - clamp(ball.a, 0.0, 1.0)) + ball.rgb;
  let k = present.size / 0.27 / (present.texel.y * 900.0);
  col += fire(uv, 9.0 * k) * 0.16 + fire(uv, 34.0 * k) * 0.24;
  col = filmic(col * 1.08);
  return vec4f(col + dither(uv, 1.0 / present.texel), 1.0);
}

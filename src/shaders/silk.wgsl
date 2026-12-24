// Iridescent Silk: a sheet of shot silk lying in long folds, lit the way satin
// is: bright bands across each fold, colour that turns with the angle.
import { centered, filmic, dither, hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  folds: f32,
  film: f32,
  sheen: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// A fold: a full rounded crest between two sharp valleys, the way cloth
/// stands up when it is pushed together.
fn pleat(x: f32) -> f32 {
  let s = sin(x * 0.5);
  return sqrt(s * s + 0.012);
}

/// Height of the cloth. Long folds all run one way; slow bends lead them
/// astray, so they gather, split and die out like a sheet pulled from a corner.
fn cloth(p0: vec2f, t: f32, hand: vec2f) -> f32 {
  var p = p0;
  // The hand gathers the cloth toward it, and pulls it along as it moves.
  let v = p - hand;
  let near = exp(-dot(v, v) * 0.75) * params.hand.x;
  let drag = vec2f(params.hand.z, -params.hand.w);
  p -= drag * near * 0.16;
  p += v * near * (0.22 + 0.26 * params.hand.y);

  let q = rot2(-0.62) * p;
  let bend = vnoise(q * vec2f(0.50, 0.42) + vec2f(t * 0.045, -t * 0.03)) - 0.5;
  let sway = vnoise(q * vec2f(1.1, 0.65) + vec2f(4.0 - t * 0.06, t * 0.05)) - 0.5;
  let x = q.x + bend * 2.1 + sway * 0.62;
  let calm = vnoise(q * vec2f(0.55, 0.30) + vec2f(9.0, t * 0.03));
  // Broad folds, then narrower ones riding on their shoulders where it gathers.
  var h = pleat(x * 3.4 + t * 0.10) * 0.60;
  h += pleat(x * 6.9 + sway * 6.0 - t * 0.07) * 0.24 * smoothstep(0.20, 0.70, calm);
  h += pleat(x * 15.0 + bend * 14.0 + sway * 9.0) * 0.085 * smoothstep(0.40, 0.80, calm + near * 0.25);
  h += (vnoise(q * vec2f(1.5, 0.5) + 3.0) - 0.5) * 0.35;
  // Fine creases radiate from the grip.
  let a = atan2(v.y, v.x);
  h += near * 0.045 * params.hand.y * sin(a * 7.0 + vnoise(v * 2.0) * 5.0) * smoothstep(0.05, 0.55, length(v));
  return h;
}

/// Thin-film interference. The path difference grows with the thickness and
/// with the slant of the light, and each wavelength peaks at its own multiple.
fn thinFilm(thickness: f32, cosTheta: f32) -> vec3f {
  let inside = sqrt(1.0 - (1.0 - cosTheta * cosTheta) / 1.9);
  let path = thickness * inside;
  return 0.5 - 0.5 * cos(6.2831853 * path * vec3f(1.0, 1.22, 1.48));
}

/// Light off threads that all run one way: a band across the fold instead of a
/// spot, narrow along one axis and wide along the other.
fn satin(n: vec3f, tdir: vec3f, l: vec3f, v: vec3f, tight: f32) -> f32 {
  let h = normalize(l + v);
  let th = dot(tdir, h);
  let nh = max(dot(n, h), 0.0);
  return exp(-th * th * 5.0) * pow(nh, tight) * smoothstep(-0.1, 0.35, dot(n, l));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = centered(uv, params.res);
  let zoom = params.folds / 2.1;
  let p = s * zoom * 2.55;
  let t = params.time;
  let mp = centered(params.mouse, params.res);
  let hand = mp * zoom * 2.55;

  let e = 0.006 * zoom;
  let h = cloth(p, t, hand);
  let hx = cloth(p + vec2f(e, 0.0), t, hand);
  let hy = cloth(p + vec2f(0.0, e), t, hand);
  let g = vec2f(hx - h, hy - h) / e * 0.62;
  var n = normalize(vec3f(-g, 1.0));

  // The key comes low across the folds, so half of each lies in shade.
  let key = normalize(vec3f(-0.62, 0.55, 0.52));
  let rim = normalize(vec3f(0.85, -0.10, 0.36));
  let view = normalize(vec3f((mp - s) * 0.32 * params.hand.x, 1.0));

  // Shade thrown by the next fold toward the light, softer the further it is.
  var sun = 1.0;
  var open = 1.0;
  for (var i = 1; i <= 5; i++) {
    let step = 0.055 * f32(i) * f32(i) * 0.42;
    let up = cloth(p + key.xy / length(key.xy) * step, t, hand);
    sun = min(sun, 1.0 - clamp((up - h - step * 0.80) * 6.5, 0.0, 1.0));
    open -= max(up - h, 0.0) * 0.36 / f32(i);
  }
  open = clamp(open, 0.25, 1.0);

  // The weave: warp and weft a few pixels wide, gone before they can shimmer.
  let q = rot2(-0.62) * p;
  let cycles = 165.0;
  let tooSmall = smoothstep(0.22, 0.42, cycles * zoom * 2.55 / params.res.y);
  let warp = sin(q.x * cycles * 6.2831853) * (1.0 - tooSmall);
  let weft = sin(q.y * cycles * 5.1) * (1.0 - tooSmall);
  let slub = vnoise(q * vec2f(7.0, 190.0)) - 0.5;
  n = normalize(n + vec3f(warp * 0.030, weft * 0.022, 0.0) + vec3f(0.0, slub * 0.010, 0.0));

  // Thread direction follows the sheet over the folds.
  let dir = rot2(0.62) * vec2f(0.0, 1.0);
  let along = normalize(vec3f(dir, dot(g, dir)));

  let cosV = clamp(dot(n, view), 0.0, 1.0);
  let slant = 1.0 - cosV;
  // Shot silk: one dye in the warp, another in the weft, and the angle picks.
  let warpDye = vec3f(0.23, 0.035, 0.30);
  let weftDye = vec3f(0.02, 0.17, 0.33);
  var dye = mix(warpDye, weftDye, smoothstep(-0.45, 0.45, dot(n.xy, vec2f(0.75, -0.66))));
  dye = mix(dye, vec3f(0.42, 0.075, 0.13), smoothstep(0.10, 0.50, slant) * 0.55);

  let film = thinFilm(1.05 * params.film + slant * 1.25 + h * 0.22, cosV);
  let oil = max(mix(vec3f(dot(film, vec3f(0.33))), film, 1.20), vec3f(0.0));

  let kd = max(dot(n, key), 0.0) * sun;
  let rd = max(dot(n, rim), 0.0);
  var col = dye * (0.10 * open + kd * 1.35);
  col += dye.zxy * rd * 0.35 * open;

  let band = satin(n, along, key, view, 48.0) * sun;
  let tight = satin(n, along, key, view, 320.0) * sun;
  let back = satin(n, along, rim, view, 60.0) * open;
  col += mix(vec3f(0.95, 0.72, 0.88), oil * 1.35, 0.72) * band * 0.95;
  col += vec3f(1.0, 0.94, 0.90) * tight * 1.1;
  col += mix(vec3f(0.30, 0.65, 0.95), oil, 0.55) * back * 0.75;
  // Colour gathers where the cloth turns away.
  col += oil * vec3f(0.80, 0.62, 1.15) * pow(slant, 1.5) * 0.45 * open;
  col *= (1.0 + (warp * 0.10 + weft * 0.07 + slub * 0.05)) * params.sheen;

  // Quieter in the corner where the title sits.
  col *= 1.0 - 0.42 * smoothstep(0.95, 0.25, length((uv - vec2f(0.0, 1.0)) / vec2f(0.75, 0.75)));
  col = filmic(col * 1.10);
  col = pow(col, vec3f(1.0 / 1.25));
  col *= 1.0 - 0.38 * smoothstep(0.42, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

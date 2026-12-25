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
  return sqrt(s * s + 0.0035);
}

/// Height of the cloth. Long folds all run one way; slow bends lead them
/// astray, so they gather, split and die out like a sheet pulled from a corner.
fn cloth(p0: vec2f, t: f32, hand: vec2f) -> f32 {
  var p = p0;
  // The hand gathers the cloth toward it, and pulls it along as it moves.
  let v = p - hand;
  let r2 = dot(v, v);
  let near = exp(-r2 * 0.75) * params.hand.x;
  let grip = params.hand.y * params.hand.x;
  let drag = vec2f(params.hand.z, -params.hand.w);
  p -= drag * near * 0.16;
  p += v * near * (0.16 + 0.20 * params.hand.y);

  let q = rot2(-0.62) * p;
  let bend = vnoise(q * vec2f(0.62, 0.36) + vec2f(t * 0.045, -t * 0.03)) - 0.5;
  let sway = vnoise(q * vec2f(1.3, 0.72) + vec2f(4.0 - t * 0.06, t * 0.05)) - 0.5;
  let x = q.x + bend * 1.35 + sway * 0.42;
  let calm = vnoise(q * vec2f(0.55, 0.30) + vec2f(9.0, t * 0.03));
  // Broad folds, then narrower ones riding on their shoulders where it gathers.
  var h = pleat(x * 4.2 + t * 0.10) * 0.50;
  h += pleat(x * 9.0 + sway * 7.0 - t * 0.07) * 0.21 * smoothstep(0.10, 0.65, calm);
  h += pleat(x * 19.0 + bend * 11.0 + sway * 9.0) * 0.070 * smoothstep(0.28, 0.72, 1.0 - calm);
  h += (vnoise(q * vec2f(1.5, 0.5) + 3.0) - 0.5) * 0.30;
  // Held, the sheet draws into creases that all run to the grip, deep beside
  // it and gone an arm's length away, and the old folds flatten under them.
  if (grip > 0.001) {
    let r = sqrt(r2);
    let a = atan2(v.y, v.x);
    // Five or six creases, no two alike: some deep, some that give out halfway.
    let turn = v / max(r, 1e-3);
    let uneven = vnoise(turn * 1.3 + vec2f(3.0, 8.0) + r * 0.5);
    let twist = a + 0.18 * r + 0.55 * uneven;
    let deep = 0.25 + 1.1 * vnoise(turn * 1.7 + vec2f(12.0, 4.0) + r * 0.9);
    let star = (pleat(twist * 5.0 + 1.0) - 0.62) * deep + (pleat(twist * 11.0 + 2.0) - 0.62) * 0.35 * (1.2 - deep);
    let reach = grip * exp(-r2 * 1.1) * smoothstep(0.06, 0.62, r);
    h = mix(h, 0.42, 0.98 * (1.0 - exp(-grip * exp(-r2 * 1.3) * 4.5))) + star * reach * 0.42;
    h += grip * exp(-r2 * 16.0) * 0.22;
  }
  return h;
}

/// Shot silk seen at an angle, 0 square on and 1 edge on: peacock blue, violet,
/// magenta, copper, and gold right where the cloth turns away.
fn shot(k: f32) -> vec3f {
  let x = clamp(k, 0.0, 1.0) * 4.0;
  var c = mix(vec3f(0.010, 0.190, 0.300), vec3f(0.110, 0.060, 0.400), smoothstep(0.0, 1.0, x));
  c = mix(c, vec3f(0.480, 0.030, 0.330), smoothstep(1.0, 2.0, x));
  c = mix(c, vec3f(0.800, 0.130, 0.130), smoothstep(2.0, 3.0, x));
  return mix(c, vec3f(1.000, 0.500, 0.140), smoothstep(3.0, 4.0, x));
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
  let grain = fract(52.9829189 * fract(dot(uv * params.res, vec2f(0.06711056, 0.00583715))));
  for (var i = 1; i <= 11; i++) {
    let far = (f32(i) - 0.35 + 0.7 * (grain - 0.5)) / 11.0;
    let step = 0.60 * far * far + 0.012;
    let up = cloth(p + key.xy / length(key.xy) * step, t, hand);
    sun = min(sun, 1.0 - clamp((up - h - step * 0.80) * mix(9.0, 3.6, far), 0.0, 1.0));
    open -= max(up - h, 0.0) * 0.125 / (0.25 + far);
  }
  open = clamp(open, 0.12, 1.0);

  // The weave: a fine twill that lies in the sheet, so it bunches up where the
  // cloth climbs, and is gone before it can shimmer.
  let q = rot2(-0.62) * p + vec2f(h * 0.95, h * 0.62);
  let cycles = 135.0;
  let steepness = 1.0 + length(g) * 0.55;
  let tooSmall = smoothstep(0.13, 0.30, cycles * steepness * zoom * 2.55 / params.res.y);
  // Four-over-one satin: long floats of weft, each a tiny barrel of light, with
  // the tie-downs stepped along from thread to thread.
  let row = q.y * cycles;
  let col0 = q.x * cycles * 0.34 + floor(row) * 0.4;
  let barrel = sin(fract(row) * 3.14159265);
  let tie = smoothstep(0.0, 0.16, fract(col0)) * smoothstep(1.0, 0.84, fract(col0));
  let own = hash21(vec2f(floor(row), floor(col0))) - 0.5;
  let twill = ((barrel * (0.35 + 0.65 * tie)) * 1.9 - 1.0 + own * 0.9) * (1.0 - tooSmall);
  let slub = (vnoise(q * vec2f(4.0, 210.0)) - 0.5) * (1.0 - 0.6 * tooSmall) + (vnoise(q * vec2f(1.6, 46.0)) - 0.5) * 0.45;
  n = normalize(n + vec3f(0.0, (fract(row) - 0.5) * 0.07 * (1.0 - tooSmall) + slub * 0.030, 0.0));

  // Thread direction follows the sheet over the folds.
  let dir = rot2(0.62) * vec2f(0.0, 1.0);
  let along = normalize(vec3f(dir, dot(g, dir)));

  let cosV = clamp(dot(n, view), 0.0, 1.0);
  // Which dye shows depends on which way the cloth leans, not only how far.
  let lean = dot(n.xy, normalize(vec2f(0.75, -0.66)));
  let turn = 0.27 + 0.66 * lean + (h - 0.45) * 0.30 + (params.film - 1.0) * 0.22;
  let dye = shot(turn);
  let sheenDye = shot(turn + 0.30);

  let kd = max(dot(n, key), 0.0) * sun;
  let rd = max(dot(n, rim), 0.0);
  var col = dye * (0.06 * open + kd * kd * 1.15);
  col += shot(turn - 0.25) * rd * 0.30 * open * open;

  // Satin light: a broad coloured bloom over each crest, a hot line within it.
  let band = satin(n, along, key, view, 26.0) * sun;
  let tight = satin(n, along, key, view, 220.0) * sun;
  let back = satin(n, along, rim, view, 44.0) * open;
  col += (sheenDye * 1.5 + vec3f(0.10, 0.07, 0.11)) * band * 0.85;
  col += mix(sheenDye * 2.0, vec3f(1.0, 0.86, 0.80), 0.45) * tight * 0.80;
  col += (shot(turn - 0.30) * 1.6 + vec3f(0.02, 0.06, 0.09)) * back * 0.75;
  // Light that has come through the cloth fills the valleys with its own colour.
  col += dye * dye * 1.6 * (1.0 - open) * 0.18;
  col += shot(0.85) * pow(1.0 - cosV, 3.0) * 0.30 * open;
  col *= (1.0 + twill * 0.085 + slub * 0.17) * params.sheen;

  // Quieter in the corner where the title sits.
  col *= 1.0 - 0.42 * smoothstep(0.95, 0.25, length((uv - vec2f(0.0, 1.0)) / vec2f(0.75, 0.75)));
  col = filmic(col * 1.45);
  col = pow(col, vec3f(1.0 / 1.25));
  col *= 1.0 - 0.38 * smoothstep(0.42, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

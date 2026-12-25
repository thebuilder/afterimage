// Show the sheet: deep green cotton card, gold ink that stands up from it and
// takes the light, and the machine's brass arms carrying the pen.
import { filmic, hash21 } from "../../shaders/common.wgsl";
import { penAt, Swing } from "./pen.wgsl";

struct View {
  swing: Swing,
  res: vec2f,
  tau: f32,
  lift: f32, // 0 on the paper, 1 lifted clear
  time: f32,
  radius: f32,
}
@group(0) @binding(0) var sheet: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

/// Toward the window, over the sheet's upper left.
const SUN = vec2f(-0.62, 0.78);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
const TURN: mat2x2f = mat2x2f(0.80, 0.60, -0.60, 0.80);

/// Height of the card's own surface: matted fibres over a slow cockle.
fn card(p: vec2f) -> f32 {
  let q = TURN * p;
  let felt = vnoise(q * vec2f(210.0, 260.0)) * 0.45 + vnoise(TURN * q * 430.0) * 0.30;
  let hair = vnoise(vec2f(q.x * 520.0 + vnoise(q * 60.0) * 9.0, q.y * 95.0)) * 0.25 + vnoise(vec2f(q.x * 80.0, q.y * 480.0 + vnoise(q * 45.0 + 7.0) * 9.0)) * 0.25;
  return felt + hair;
}

/// What a metal surface leaning by `g` sees: a tall window to the upper left,
/// a warm lamp to the right, dark room between.
fn room(g: vec2f) -> vec3f {
  let along = dot(g, SUN);
  let side = dot(g, vec2f(SUN.y, -SUN.x));
  var c = vec3f(0.050, 0.045, 0.040) + vec3f(0.30, 0.27, 0.23) * smoothstep(-0.6, 1.1, along);
  c += vec3f(3.0, 2.85, 2.6) * smoothstep(0.16, 0.34, along) * smoothstep(1.45, 0.85, along) * smoothstep(0.75, 0.45, abs(side)) * (1.0 - 0.85 * smoothstep(0.05, 0.02, abs(side - 0.06)));
  c += vec3f(1.5, 0.80, 0.34) * smoothstep(0.35, 0.8, side) * smoothstep(1.5, 1.0, side) * smoothstep(0.7, 0.2, abs(along + 0.25));
  return c;
}

/// Distance from p to segment ab, with how far along it in y and which side in z.
fn bar(p: vec2f, a: vec2f, b: vec2f) -> vec3f {
  let ab = b - a;
  let l = length(ab);
  let u = ab / l;
  let q = p - a;
  let s = dot(q, u);
  let k = q.x * -u.y + q.y * u.x;
  return vec3f(max(abs(k), max(-s, s - l)), s, k);
}

/// A brass tube lying along ab: lit by where its round side faces.
fn tube(under: vec3f, p: vec2f, a: vec2f, b: vec2f, w: f32, px: f32) -> vec3f {
  let d = bar(p, a, b);
  let on = smoothstep(w + px, w - px, d.x);
  if (on <= 0.0) { return under; }
  let u = normalize(b - a);
  let n = vec2f(-u.y, u.x) * (d.z / w);
  let scratch = 0.90 + 0.20 * vnoise(vec2f(d.y * 9.0, d.z * 2600.0)) + 0.10 * (vnoise(vec2f(d.y * 60.0, 2.0)) - 0.5);
  let round = room(n * 1.05);
  let edge = smoothstep(0.80, 1.0, abs(d.z / w));
  return mix(under, vec3f(1.0, 0.72, 0.34) * round * scratch * (1.0 - 0.6 * edge) + vec3f(0.020, 0.012, 0.004), on);
}

/// A turned brass boss: concentric tool marks and a bevel.
fn boss(under: vec3f, q: vec2f, r: f32, px: f32) -> vec3f {
  let d = length(q);
  let on = smoothstep(r + px, r - px, d);
  if (on <= 0.0) { return under; }
  let n = q / max(d, 1e-5);
  let a = atan2(q.y, q.x);
  let bevel = smoothstep(0.72, 0.80, d / r);
  let fan = pow(abs(cos(a - 2.25)), 10.0) * 1.5 + pow(abs(cos(a - 0.6)), 26.0) * 0.7;
  var c = vec3f(1.0, 0.72, 0.34) * mix(vec3f(0.20 + fan) * (0.88 + 0.12 * sin(d / r * 70.0)), room(n * 0.75), bevel);
  c *= 1.0 - 0.55 * exp(-pow((d / r - 0.76) / 0.035, 2.0));
  return mix(under, c, on);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.res.x / max(view.res.y, 1.0);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let px = 1.0 / view.res.y;
  let tx = 1.0 / view.res;
  let c0 = view.swing.centre.xy;

  let pen = penAt(view.swing, view.tau);
  let lift = view.lift;

  // The ink's relief, and the shade its ridges lay beside them.
  let here = textureSampleLevel(sheet, samp, uv, 0.0).rg;
  let e = 1.5;
  let hx = textureSampleLevel(sheet, samp, uv + vec2f(tx.x * e, 0.0), 0.0).r - textureSampleLevel(sheet, samp, uv - vec2f(tx.x * e, 0.0), 0.0).r;
  let hy = textureSampleLevel(sheet, samp, uv - vec2f(0.0, tx.y * e), 0.0).r - textureSampleLevel(sheet, samp, uv + vec2f(0.0, tx.y * e), 0.0).r;
  let toSun = vec2f(SUN.x, -SUN.y) * tx;
  let ahead = textureSampleLevel(sheet, samp, uv + toSun * 2.2, 0.0).r * 0.6 + textureSampleLevel(sheet, samp, uv + toSun * 4.0, 0.0).r * 0.4;

  // The card, raked by the window: fibres, a slow cockle and a plate mark
  // pressed round the figure.
  let ce = 0.0011;
  let f0 = card(p);
  let bump = vec2f(card(p + vec2f(ce, 0.0)) - f0, card(p + vec2f(0.0, ce)) - f0);
  let plate = view.radius * 1.145;
  let pd = length(p - c0) - plate;
  let press = exp(-pow(pd / 0.0024, 2.0)) * dot(normalize(p - c0 + 1e-5), SUN);
  let raked = 1.0 - dot(bump, SUN) * 1.9 - press * 0.85;
  let lampFall = 1.22 - 0.62 * smoothstep(-0.1, 1.3, length((p - vec2f(-0.30, 0.42)) * vec2f(0.72, 1.0)));
  var paper = mix(vec3f(0.0085, 0.060, 0.043), vec3f(0.0150, 0.088, 0.062), vnoise(p * 2.1) * 0.5 + f0 * 0.5);
  paper *= raked * lampFall * (1.0 - 0.07 * smoothstep(0.004, -0.004, pd));
  // Pale flecks in the furnish.
  let fleck = hash21(floor(TURN * p * 170.0));
  paper += vec3f(0.050, 0.060, 0.040) * step(0.9975, fleck) * smoothstep(0.35, 0.1, length(fract(TURN * p * 170.0) - 0.5));
  paper *= 1.0 - 0.55 * clamp(ahead - here.r * 0.8, 0.0, 1.0);
  var col = paper;

  // Gold: flake in varnish, so each speck leans its own way, wetter where the
  // pen has just been.
  let gold = 1.0 - exp(-3.0 * here.r);
  let speck = vec2f(hash21(floor(uv * view.res) + 3.0), hash21(floor(uv * view.res) + 11.0)) - 0.5;
  let slow = vec2f(vnoise(p * 7.0 + 3.0), vnoise(p * 7.0 + 19.0)) - 0.5;
  let sway = 0.10 * vec2f(sin(view.time * 0.31), cos(view.time * 0.23));
  let lean = -vec2f(hx, hy) * 0.95 + speck * mix(0.20, 0.06, here.g) + slow * 0.8 + sway + SUN * 0.17;
  let shine = room(lean);
  let leaf = vec3f(1.0, 0.66, 0.255) * (shine * 1.10 + vec3f(0.11)) * (0.95 + 0.12 * min(here.r, 1.4)) * (1.0 - 0.42 * smoothstep(1.0, 2.0, here.r));
  col = mix(col, leaf * lampFall, gold);
  col += vec3f(1.0, 0.80, 0.46) * here.g * gold * 0.10;

  // The arms: one from each pendulum, meeting at the pen, floating a little
  // above the sheet with their shadows below.
  let far = select(vec2f(0.5 * aspect + 0.10, 0.62), vec2f(0.5 * aspect + 0.12, 0.72), aspect < 0.9);
  let h = 1.0 + 1.7 * lift;
  let tip = pen + vec2f(0.0, 0.0);
  let a1 = far + (pen - c0) * vec2f(0.10, 0.16);
  let a2 = vec2f(0.5 * aspect + 0.20, c0.y - 0.10) + (pen - c0) * vec2f(0.12, 0.10);
  let drop = -SUN * 0.017 * h;
  let dir1 = normalize(a1 - tip);
  let dir2 = normalize(a2 - tip);
  let s1 = bar(p - drop * 1.5, tip, a1);
  let s2 = bar(p - drop, tip, a2);
  let reach1 = 0.5 + 1.6 * clamp(s1.y, 0.0, 0.8);
  let shadow = max(smoothstep(0.0062 + 0.006 * reach1 * h, 0.0045 - 0.003 * reach1, s1.x) * 0.62, smoothstep(0.0055 + 0.008 * h, 0.0025, s2.x) * 0.60);
  let sb = smoothstep(0.018 + 0.008 * h, 0.009, length(p - tip - drop)) * 0.70;
  col *= 1.0 - max(shadow, sb);
  col = tube(col, p, tip, a2, 0.0046, px);
  col = tube(col, p, tip, a1, 0.0056, px);
  // Collars where the rods are clamped, and the pen's own barrel.
  col = tube(col, p, tip + dir1 * 0.030, tip + dir1 * 0.054, 0.0088, px);
  col = tube(col, p, tip + dir2 * 0.030, tip + dir2 * 0.047, 0.0076, px);
  col = boss(col, p - tip, 0.0165, px);
  col = boss(col, p - tip, 0.0082, px);
  col = mix(col, vec3f(0.012, 0.009, 0.006), smoothstep(0.0030 + px, 0.0030 - px, length(p - tip)));

  col *= 1.0 - 0.40 * smoothstep(0.45, 1.1, length((uv - vec2f(0.52, 0.48)) * vec2f(1.1, 1.0)));
  col = pow(filmic(col * 1.35), vec3f(1.0 / 1.45));
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

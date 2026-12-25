// Moire: two discs of tinted acrylic on a light table, each printed with fine
// rings. The lower one is pinned; the upper one follows the hand, and where the
// two sets of rings cross, broad fringes appear that nobody drew.
import { filmic, hash21 } from "../../shaders/common.wgsl";

struct Params {
  res: vec2f,
  // Centre of the lower disc, centre of the upper disc, both in screen units.
  base: vec2f,
  top: vec2f,
  radius: f32,
  time: f32,
  /// Where the finger bends the upper disc, how deep, and seconds since it landed.
  press: vec4f,
  pitch: f32,
  scale: f32,
  spin: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const DUTY = 0.50;
const TAU = 6.283185307;
/// The light falls from the upper left.
const SUN = vec2f(0.72, -0.69);

struct Sheet {
  tint: vec3f,
  ink: vec3f,
  edge: vec3f,
}

/// Integral of a square wave of period 1 that is "on" for DUTY of each cycle.
fn ramp(x: f32) -> f32 {
  return floor(x) * DUTY + max(fract(x) - (1.0 - DUTY), 0.0);
}

/// Box-filtered line coverage at phase x over a footprint w: crisp up close,
/// an even tone once the rings are finer than a pixel, so they never alias.
/// A wider footprint is also exactly what a soft shadow of the rings looks like.
fn lines(x: f32, w: f32) -> f32 {
  let h = max(w, 1e-4) * 0.5;
  return (ramp(x + h) - ramp(x - h)) / (2.0 * h);
}

fn disc(d: f32, r: f32, soft: f32) -> f32 {
  return 1.0 - smoothstep(r - soft, r + soft, d);
}

/// How far the finger pushes the upper disc's rings aside at p.
fn dent(p: vec2f) -> f32 {
  let q = p - params.press.xy;
  let r = length(q);
  let deep = params.press.z * exp(-r * r * 46.0);
  // It springs, and the spring runs outward through the acrylic.
  let age = params.press.w;
  let front = age * 0.62;
  let ring = exp(-age * 2.0) * exp(-pow((r - front) * 11.0, 2.0)) * sin((r - front) * 34.0);
  return deep * 4.4 + ring * 1.3;
}

/// Everything printed on a disc at offset q from its centre, as ink coverage:
/// the rings, a clear hub, and a graduated scale round the margin.
fn printed(q: vec2f, r: f32, pitch: f32, bend: f32, turn: f32, blur: f32, dense: f32) -> f32 {
  let px = 1.0 / max(params.res.y, 1.0);
  let d = length(q);
  let w = max(px * 1.15, blur) / pitch;
  let rings = lines(d / pitch + bend, w) * disc(d, r * 0.905, px + blur) * (1.0 - disc(d, 0.034, px + blur));
  let border = (disc(d, r * 0.930, px + blur) - disc(d, r * 0.924, px + blur)) * 0.9;
  // The scale: a tick every degree, longer at fives and tens.
  let deg = fract(atan2(q.y, q.x) / TAU + turn) * dense;
  let along = d * TAU / dense;
  let k = round(deg);
  let ten = step(abs(k - round(k / 10.0) * 10.0), 0.25);
  let five = step(abs(k - round(k / 5.0) * 5.0), 0.25);
  let long = mix(mix(0.945, 0.953, five), 0.968, ten);
  let tick = disc(abs(deg - k) * along, 0.00075, px * 0.7 + blur) * disc(d, r * long, px + blur) * (1.0 - disc(d, r * 0.930, px + blur));
  return clamp(rings + border + tick * smoothstep(0.010, 0.002, blur), 0.0, 1.0);
}

/// A window's light lying across polished acrylic, bent where the disc is.
fn window(p: vec2f) -> f32 {
  let q = vec2f(p.x * 0.92 + p.y * 0.40, p.y * 0.92 - p.x * 0.40);
  // One broad sweep from the lamp overhead, strongest near the upper edge.
  return smoothstep(0.24, 0.02, abs(q.x + 0.06)) * smoothstep(-0.05, 0.44, q.y);
}

/// Lay one disc over what is behind it.
fn lay(under: vec3f, q: vec2f, r: f32, s: Sheet, cover: f32, wave: vec2f, gloss: f32) -> vec3f {
  let px = 1.0 / max(params.res.y, 1.0);
  let d = length(q);
  let n = q / max(d, 1e-4);
  let inside = disc(d, r, px);
  // The cut edge has depth: the lower rim shows past the upper on the far side.
  let slab = 0.0085 + 0.0035 * dot(n, vec2f(0.55, 0.83));
  let wall = inside * (1.0 - disc(d, r - slab, px));
  var c = under * mix(vec3f(1.0), s.tint, inside);
  c *= mix(vec3f(1.0), s.ink, 0.95 * cover * inside);
  // Fluorescent dye carries light sideways and lets it out at the cut.
  let sunny = 0.5 + 0.5 * dot(n, -SUN);
  let polish = 0.80 + 0.30 * sin(atan2(q.y, q.x) * 3.0 + 1.0) * sin(atan2(q.y, q.x) * 7.0);
  let glowIn = exp(-max(r - d, 0.0) * 26.0) * inside;
  c = mix(c, c * mix(vec3f(1.0), s.edge, 0.55), glowIn * 0.55);
  c = mix(c, s.edge * mix(1.0, 2.0, sunny) * polish, wall * 0.90);
  let lineA = exp(-pow((d - r + 0.9 * px) / (0.9 * px), 2.0));
  let lineB = exp(-pow((d - r + slab) / (1.0 * px), 2.0));
  c += vec3f(1.0, 0.98, 0.95) * (lineA * (0.25 + 0.75 * sunny * sunny) + lineB * (0.18 + 0.55 * (1.0 - sunny))) * 0.75;
  // Polish: the window, and its slide over a dent.
  c = mix(c, vec3f(1.9, 1.95, 2.0), window(q + wave) * inside * (1.0 - wall) * gloss);
  return c;
}

/// A turned brass pin with a slotted head, seen from right above.
fn pin(under: vec3f, q: vec2f, r: f32, turn: f32) -> vec3f {
  let px = 1.0 / max(params.res.y, 1.0);
  let d = length(q);
  var c = under * (1.0 - 0.62 * disc(length(q - SUN * r * 0.55), r * 0.98, r * 0.42));
  let on = disc(d, r, px);
  if (on <= 0.0) { return c; }
  let n = q / max(d, 1e-4);
  let a = atan2(q.y, q.x);
  // Turning marks throw two bright fans; the bevel turns the light round.
  let fan = pow(abs(cos(a - 2.33)), 14.0) + 0.55 * pow(abs(cos(a - 0.9)), 22.0);
  let turned = 0.90 + 0.10 * sin(d / r * 95.0);
  let bevel = smoothstep(0.80, 0.86, d / r);
  let side = dot(n, -SUN);
  var m = vec3f(0.80, 0.55, 0.22) * (0.38 + 1.25 * fan) * turned;
  m = mix(m, vec3f(0.95, 0.68, 0.30) * (0.30 + 1.9 * smoothstep(0.1, 1.0, side)), bevel);
  m *= 1.0 - 0.5 * exp(-pow((d / r - 0.83) / 0.03, 2.0));
  let slotQ = vec2f(q.x * cos(turn) + q.y * sin(turn), q.y * cos(turn) - q.x * sin(turn));
  let slot = disc(abs(slotQ.y), r * 0.11, px) * disc(d, r * 0.74, px);
  m = mix(m, vec3f(0.10, 0.055, 0.02) + vec3f(0.7, 0.5, 0.2) * smoothstep(-0.02, -0.11, slotQ.y / r) * 0.7, slot);
  return mix(c, m, on);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let r = params.radius;
  let rTop = r * 0.93;
  let low = Sheet(vec3f(0.80, 0.955, 1.0), vec3f(0.012, 0.075, 0.62), vec3f(0.06, 0.70, 1.15));
  let top = Sheet(vec3f(1.0, 0.83, 0.60), vec3f(0.90, 0.050, 0.075), vec3f(1.25, 0.34, 0.05));

  let qLow = p - params.base;
  let qTop = p - params.top;
  let pitchTop = params.pitch * params.scale;
  let bend = dent(p);

  // The table: opal glass lit from inside, a little uneven, falling off to the
  // corners.
  let lamp = length((p - params.base * 0.5) * vec2f(0.75, 1.0));
  var col = vec3f(1.62, 1.60, 1.56) * (1.10 - 0.46 * smoothstep(0.10, 1.05, lamp));
  col *= 0.995 + 0.010 * hash21(floor(uv * params.res * 0.5));

  // Shadows on the table: each disc's rings again, moved along the light and
  // blurred by how high the disc floats, in the colour the acrylic lets by.
  let sLow = qLow - SUN * 0.0065;
  let sTop = qTop - SUN * 0.0260;
  let dsl = length(sLow);
  let dst = length(sTop);
  let shadeLow = disc(dsl, r, 0.0035);
  let shadeTop = disc(dst, rTop, 0.0130);
  // Coloured light leaves each edge and lies on the table beside it.
  col += low.edge * 0.20 * exp(-abs(length(qLow) - r - 0.004) * 60.0) + top.edge * 0.26 * exp(-abs(length(qTop) - rTop - 0.010) * 34.0);
  col *= mix(vec3f(1.0), top.tint * 0.86, shadeTop);
  col *= mix(vec3f(1.0), low.tint * 0.90, shadeLow);
  col *= 1.0 - 0.52 * exp(-abs(dsl - r) * 120.0) - 0.26 * exp(-abs(dst - rTop) * 60.0);
  // The pair stands on the glass in a soft pool of its own shade.
  col *= 1.0 - 0.17 * exp(-max(length(qLow - SUN * 0.03) - r, 0.0) * 16.0) * (1.0 - disc(length(qLow), r, 0.001));
  let ghostTop = printed(sTop, rTop, pitchTop, dent(p - SUN * 0.0260), params.spin, 0.0045, 360.0) * shadeTop;
  col *= mix(vec3f(1.0), top.ink, 0.12 * ghostTop);
  let ghostLow = printed(sLow, r, params.pitch, 0.0, 0.0, 0.0016, 360.0) * shadeLow;
  col *= mix(vec3f(1.0), low.ink, 0.22 * ghostLow);

  // The lower disc and its pin, then the upper one's shadow on them, then the
  // upper disc itself, a hair out of step in scale.
  col = lay(col, qLow, r, low, printed(qLow, r, params.pitch, 0.0, 0.0, 0.0, 360.0), vec2f(0.03, -0.02), 0.06);
  col = pin(col, qLow, 0.0145, 0.6);
  let thrown = printed(qTop - SUN * 0.0150, rTop, pitchTop, dent(p - SUN * 0.0150), params.spin, 0.0032, 360.0);
  col *= 1.0 - (0.10 * disc(length(qTop - SUN * 0.0150), rTop, 0.008) + 0.10 * thrown) * disc(length(qLow), r, 0.001) * (1.0 - 0.6 * disc(length(qTop), rTop, 0.001));
  // Bent acrylic gathers the lamp under the finger and thins it round it.
  let q = p - params.press.xy;
  let lens = params.press.z * (exp(-dot(q, q) * 90.0) * 0.16 - exp(-pow((length(q) - 0.17) * 14.0, 2.0)) * 0.10);
  col *= 1.0 + lens * disc(length(qTop), rTop, 0.001);
  col = lay(col, qTop, rTop, top, printed(qTop, rTop, pitchTop, bend, params.spin, 0.0, 360.0), vec2f(-0.05, 0.03) + q * 0.9 * params.press.z * exp(-dot(q, q) * 40.0), 0.15);
  col = pin(col, qTop, 0.0205, params.spin * TAU + 1.9);

  col = pow(filmic(col * 0.92), vec3f(0.92)) * 1.02;
  let g = hash21(floor(uv * params.res) + 0.37);
  col += (g - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

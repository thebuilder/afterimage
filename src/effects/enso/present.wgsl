// The sheet as seen: warm washi with fibres, sumi ink from pale grey wash to
// deep black, wet ink a touch darker and glossier, a vermilion seal, and the
// brush itself: goat hair full of ink under a bamboo handle, standing over
// the point it paints and throwing its shadow on the sheet.
import { fibres, phash, pnoise } from "./paper.wgsl";
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  hint: vec4f,     // brush tip: x, y, height off the paper, visibility
  lean: vec4f,     // where the handle points on screen x, y; half width of the hair; ink left
  seal: vec4f,     // seal centre x, y, half size, visibility
  ink: f32,
  _p0: f32,
  _p1: f32,
  _p2: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

fn stroke(p: vec2f, a: vec2f, b: vec2f, r0: f32, r1: f32) -> f32 {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - a - ba * h) - mix(r0, r1, h);
}

/// The artist's seal, one character cut into soft stone by hand: en, the
/// circle. A worn frame, strokes that swell where the knife turned, and
/// paste that did not take everywhere. q runs -1 to 1; aa is one pixel in it.
fn sealMark(q0: vec2f, aa: f32) -> f32 {
  let wob = vec2f(pnoise(q0 * 3.1 + 4.0), pnoise(q0 * 3.1 + 31.0)) - 0.5;
  let q = q0 + wob * 0.07;
  // The stone: a square with knocked corners and a chipped rim.
  let c = abs(q) - 0.84;
  let stone = length(max(c, vec2f(0.0))) + min(max(c.x, c.y), 0.0) - 0.13 + 0.055 * (pnoise(q0 * 8.0) - 0.4);
  var ink = 1.0 - smoothstep(-aa, aa, stone);
  let frame = abs(max(abs(q.x), abs(q.y)) - 0.80) - 0.028;
  var cut = frame;
  cut = min(cut, stroke(q, vec2f(-0.47, 0.50), vec2f(-0.50, -0.58), 0.060, 0.075));
  cut = min(cut, stroke(q, vec2f(-0.50, 0.50), vec2f(0.49, 0.52), 0.055, 0.075));
  cut = min(cut, stroke(q, vec2f(0.49, 0.52), vec2f(0.50, -0.52), 0.070, 0.060));
  cut = min(cut, stroke(q, vec2f(0.50, -0.52), vec2f(0.33, -0.56), 0.065, 0.030));
  cut = min(cut, stroke(q, vec2f(0.00, 0.50), vec2f(-0.01, -0.04), 0.060, 0.070));
  cut = min(cut, stroke(q, vec2f(-0.47, -0.04), vec2f(0.49, -0.02), 0.055, 0.070));
  ink *= smoothstep(-aa, aa, cut);
  // Worn: paste thins toward one corner and misses the tooth of the paper.
  let thin = pnoise(q0 * 5.0 + 9.0) * 0.5 + pnoise(q0 * 17.0) * 0.3 + pnoise(q0 * 43.0) * 0.2;
  return ink * smoothstep(0.24, 0.36, thin + 0.10 * (q0.x + q0.y + 0.6));
}

const HAIR = 0.150;    // lengths up the brush, in screen heights
const COLLAR = 0.178;
const HANDLE = 0.86;

/// The brush's outline at a place: across it, along it, and its half width.
fn brushAt(p: vec2f, tip: vec2f, dir: vec2f) -> vec3f {
  let o = p - tip;
  let y = dot(o, dir);
  let x = dot(o, vec2f(dir.y, -dir.x));
  var w = 0.0;
  if (y > 0.0 && y < HAIR) {
    // A full belly drawn to a point.
    let k = y / HAIR;
    w = 0.0285 * pow(k, 0.62) * (1.0 - 0.36 * smoothstep(0.52, 1.0, k));
  } else if (y >= HAIR && y < COLLAR) {
    w = 0.0200 + 0.0020 * smoothstep(0.012, 0.0, abs(y - HAIR - 0.006));
  } else if (y >= COLLAR && y < HANDLE) {
    w = 0.0165;
    let n = abs(fract((y - COLLAR) / 0.235 + 0.35) - 0.5) * 0.235;
    w += 0.0022 * smoothstep(0.010, 0.0, n);
  }
  return vec3f(x, y, w);
}

fn brushColour(b: vec3f, ink: f32) -> vec3f {
  let k = clamp(b.x / max(b.z, 1e-4), -1.0, 1.0);
  let nz = sqrt(max(1.0 - k * k, 0.0));
  let lit = clamp(-k * 0.62 + nz * 0.72, 0.0, 1.0);
  let y = b.y;
  if (y < HAIR) {
    // Wet hair: strands gathered to the tip, black where the ink stands,
    // warm grey toward the root.
    let s = pnoise(vec2f(k * 15.0, y * 9.0)) * 0.6 + pnoise(vec2f(k * 42.0, y * 14.0)) * 0.4;
    let soak = smoothstep(0.92, 0.55, y / HAIR + 0.18 * (s - 0.5)) ;
    let dry = vec3f(0.56, 0.49, 0.39) * (0.45 + 0.75 * s) * (0.35 + 0.75 * lit);
    let wet = vec3f(0.022, 0.021, 0.026) * (0.5 + s) + vec3f(0.62, 0.68, 0.78) * (pow(max(1.0 - abs(k + 0.42) * 2.6, 0.0), 3.0) * (0.25 + 0.75 * s) * 0.34);
    return mix(dry, wet, soak * mix(0.75, 1.0, ink));
  }
  if (y < COLLAR) {
    // Water buffalo horn, polished.
    return vec3f(0.050, 0.034, 0.028) * (0.4 + lit) + vec3f(0.75, 0.74, 0.70) * pow(max(1.0 - abs(k + 0.40) * 3.4, 0.0), 2.0) * 0.55;
  }
  // Bamboo: long fibres, darker at the nodes.
  let grain = pnoise(vec2f(k * 17.0, y * 5.0)) * 0.5 + pnoise(vec2f(k * 46.0, y * 9.0)) * 0.5;
  let n = abs(fract((y - COLLAR) / 0.235 + 0.35) - 0.5) * 0.235;
  var c = mix(vec3f(0.60, 0.38, 0.15), vec3f(0.80, 0.58, 0.28), grain);
  c *= 1.0 - 0.45 * smoothstep(0.007, 0.0, abs(n - 0.004));
  c *= 0.86 + 0.20 * pnoise(vec2f(y * 6.0, 3.0));
  return c * (0.24 + 0.88 * lit) + vec3f(1.0, 0.95, 0.84) * pow(max(1.0 - abs(k + 0.45) * 3.8, 0.0), 2.0) * 0.26;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = view.aspect;
  let p = vec2f(uv.x * a, 1.0 - uv.y);
  let s = textureSampleLevel(state, samp, uv, 0.0);

  // Paper: warm, with fibres, a tooth the light rakes across, and a soft
  // fall of light from a window at the upper left.
  let fib = fibres(p);
  let e = 0.0011;
  let bump = pnoise(p * 210.0) * 0.6 + pnoise(p * 74.0) * 0.8 + fib * 0.45;
  let bx = pnoise((p + vec2f(e, -e)) * 210.0) * 0.6 + pnoise((p + vec2f(e, -e)) * 74.0) * 0.8 + fibres(p + vec2f(e, -e)) * 0.45;
  let grain = pnoise(p * 420.0) * 0.6 + pnoise(p * 90.0) * 0.4;
  let cloud = pnoise(p * 2.4) * 0.6 + pnoise(p * 6.1 + 4.0) * 0.4;
  var paper = vec3f(0.955, 0.915, 0.835) * (0.965 + 0.03 * grain + 0.03 * cloud) + vec3f(0.035, 0.03, 0.02) * fib;
  paper *= 1.0 + clamp(bump - bx, -0.5, 0.5) * 0.12;
  // Flecks of bark left in the pulp.
  let fc = floor(p * 26.0);
  let fo = (fract(p * 26.0) - 0.5) - 0.6 * (vec2f(phash(fc + 1.0), phash(fc + 2.0)) - 0.5);
  let fa = 6.28 * phash(fc + 5.0);
  let fq = vec2f(cos(fa) * fo.x + sin(fa) * fo.y, cos(fa) * fo.y - sin(fa) * fo.x) * vec2f(1.0, 5.0);
  paper *= 1.0 - 0.34 * step(0.90, phash(fc + 9.0)) * smoothstep(0.13, 0.05, length(fq) * (0.7 + 0.6 * phash(fc)));
  let away = length((p - vec2f(a * 0.12, 1.1)) * vec2f(0.8, 1.0));
  paper *= mix(vec3f(0.80, 0.80, 0.825), vec3f(1.03, 1.02, 1.0), smoothstep(1.75, 0.15, away));
  // The brush's shadow, sharp at the tip and softer as the handle climbs.
  if (view.hint.w > 0.0) {
    let up = view.hint.z;
    let sd = normalize(vec2f(0.93, 0.12) + view.lean.xy * 0.25);
    let at = view.hint.xy + vec2f(0.075, -0.05) * up;
    let b = brushAt(p, at, sd);
    let soft = 0.003 + 0.030 * up + 0.045 * max(b.y, 0.0);
    let long = smoothstep(-soft, soft, b.y) * smoothstep(HANDLE, HANDLE - 0.3, b.y);
    let sw = select(b.z, 0.020 * smoothstep(-0.05, 0.12, b.y), b.y < HAIR);
    let sh = smoothstep(sw + soft, sw - soft, abs(b.x)) * long * sw / (sw + soft * 0.5);
    paper *= 1.0 - view.hint.w * sh * vec3f(0.56, 0.53, 0.46);
  }

  // Ink: sumi absorbs light the way a stain does, so thin ink is a cool
  // grey wash and only ink laid over itself, or a loaded stroke, reaches
  // black. Pigment collects in the valleys of the grain and along fibres.
  let P = (s.g + s.r * 0.85) * view.ink;
  let tooth = pnoise(p * 380.0) * 0.6 + pnoise(p * 1100.0) * 0.4;
  let thin = 1.0 - smoothstep(0.2, 0.9, P);
  let Pg = P * (1.0 + thin * (0.35 * (0.5 - tooth) + 0.25 * fib));
  let absorb = vec3f(2.65, 2.6, 2.4);
  var col = paper * max(exp(-Pg * absorb), vec3f(0.035, 0.035, 0.042));
  let dark = 1.0 - exp(-P * 2.0);
  // Wet ink: darker, with a faint sheen.
  let wet = smoothstep(0.05, 0.5, s.b);
  col *= 1.0 - 0.06 * wet;
  col += vec3f(0.032, 0.034, 0.038) * wet * dark * smoothstep(0.35, 0.85, pnoise(mat2x2f(0.80, 0.60, -0.60, 0.80) * p * 23.0) * 0.5 + pnoise(mat2x2f(0.31, 0.95, -0.95, 0.31) * p * 51.0) * 0.5);

  // The seal.
  if (view.seal.w > 0.0) {
    let q = (p - view.seal.xy) / view.seal.z;
    if (max(abs(q.x), abs(q.y)) < 1.1) {
      let m = sealMark(q, 0.7 / (view.res.y * view.seal.z)) * view.seal.w;
      let red = vec3f(0.78, 0.16, 0.1) * (0.92 + 0.08 * grain);
      col = mix(col, col * red * 1.15, m * 0.9);
    }
  }

  // The brush, over everything.
  if (view.hint.w > 0.0) {
    let tip = view.hint.xy + vec2f(0.0, 0.060) * view.hint.z;
    let b = brushAt(p, tip, normalize(view.lean.xy));
    let px = 1.0 / view.res.y;
    let cover = clamp((b.z - abs(b.x)) / px + 0.5, 0.0, 1.0) * step(1e-4, b.z) * view.hint.w;
    if (cover > 0.0) { col = mix(col, brushColour(b, view.lean.w), cover); }
  }

  col = pow(col, vec3f(1.04));
  col += (hash21(uv * view.res + fract(view.time) * 17.0) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

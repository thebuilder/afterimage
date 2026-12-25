// Draw the sheet: liquid crystal film over a black backing, laid on a table and
// not quite flat. Cool, it is black gloss; as it warms it runs through the
// spectrum, and where a palm lay hottest it runs through it a second time.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { filmic, hash21 } from "../../shaders/common.wgsl";

struct View {
  texel: vec2f,
  res: vec2f,
  time: f32,
  aspect: f32,
  _p0: f32,
  _p1: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

const TURN: mat2x2f = mat2x2f(0.80, 0.60, -0.60, 0.80);

/// The film's colour at heat t: the play of colour of a real thermochromic sheet.
fn crystal(t: f32) -> vec3f {
  let k = array<vec3f, 13>(
    vec3f(0.004, 0.004, 0.006),
    vec3f(0.20, 0.018, 0.010), // rust
    vec3f(0.85, 0.12, 0.012), // copper
    vec3f(1.05, 0.56, 0.030), // gold
    vec3f(0.30, 0.80, 0.060), // green
    vec3f(0.015, 0.66, 0.38), // jade
    vec3f(0.010, 0.44, 0.86), // sky
    vec3f(0.035, 0.09, 0.90), // blue
    vec3f(0.22, 0.030, 0.62), // violet
    vec3f(0.66, 0.035, 0.42), // magenta, and round again
    vec3f(1.05, 0.18, 0.075), // coral
    vec3f(1.10, 0.70, 0.12), // gold
    vec3f(0.75, 1.0, 0.45), // pale green
  );
  let x = clamp((t - 0.05) / 1.45, 0.0, 0.9999) * 12.0;
  let i = u32(floor(x));
  let f = smoothstep(0.0, 1.0, x - f32(i));
  return mix(k[i], k[i + 1u], f);
}

/// Height of one straight fold: a sharp ridge that settles to flat on each side.
fn crease(p: vec2f, a: f32, at: f32, high: f32) -> f32 {
  let d = p.x * cos(a) + p.y * sin(a) - at + simplex2d(p * 3.1 + at * 40.0) * 0.0035;
  let along = p.y * cos(a) - p.x * sin(a);
  let worn = 0.65 + 0.35 * simplex2d(vec2f(along * 2.7, at * 30.0));
  return high * worn * (exp(-sqrt(d * d + 0.0000035) * 26.0) * 0.75 + exp(-d * d * 60.0) * 0.55);
}

/// Height of the film: it has been folded in quarters and opened again, with
/// one bad crease from a careless hand, and it bellies a little in between.
fn film(p: vec2f) -> f32 {
  let slow = simplex2d(p * 0.62 + 8.0) * 0.013 + simplex2d(TURN * p * 1.5 + 2.0) * 0.0034;
  // Handled often: a web of small sharp crinkles, thick in some places.
  let much = 0.35 + 0.65 * smoothstep(-0.3, 0.6, simplex2d(p * 1.3 + 31.0));
  let q = TURN * p + 0.05 * vec2f(simplex2d(p * 2.7), simplex2d(p * 2.7 + 9.0));
  let crinkle = (abs(simplex2d(q * vec2f(3.1, 2.3) + 4.0)) * 0.0050 + abs(simplex2d(q.yx * vec2f(6.3, 5.1) + 12.0)) * 0.0020) * much;
  return slow + crinkle + crease(p, 0.045, 0.17, 0.0125) + crease(p, 1.60, -0.03, 0.0110) + crease(p, 0.93, 0.47, 0.0070) + crease(p, 2.45, -0.36, -0.0055);
}

/// The room in the gloss: two tall windows and a lamp, over a dark ceiling.
fn room(n: vec2f, p: vec2f) -> vec3f {
  let r = n * 2.6 + vec2f(p.x * 0.55 - 0.25, p.y * 0.70 + 0.05);
  let q = vec2f(r.x * 0.94 + r.y * 0.34, r.y * 0.94 - r.x * 0.34);
  let x = abs(abs(q.x + 0.12) - 0.20);
  let pane = smoothstep(0.200, 0.080, x) * smoothstep(0.66, 0.36, abs(q.y - 0.08)) * mix(0.55, 1.15, smoothstep(-0.5, 0.6, q.y));
  let lamp = exp(-dot((q - vec2f(1.05, -0.35)) * vec2f(1.0, 1.6), (q - vec2f(1.05, -0.35)) * vec2f(1.0, 1.6)) * 9.0);
  return vec3f(0.86, 0.95, 1.10) * pane * 1.5 + vec3f(1.2, 0.72, 0.36) * lamp * 0.8 + vec3f(0.030, 0.034, 0.045) * (1.0 + 0.8 * q.y);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y);
  let e = 0.0035;
  let h = film(p);
  let g = vec2f(film(p + vec2f(e, 0.0)) - h, film(p + vec2f(0.0, e)) - h) / e;

  // Where the film is puckered it lifts off the warmth beneath it, and its
  // answer to heat drifts a little from place to place.
  let raised = smoothstep(0.002, 0.012, h - 0.003 - simplex2d(p * 0.62 + 8.0) * 0.013);
  let drift = simplex2d(p * 5.0);
  var t = textureSampleLevel(state, samp, uv + g * 0.030, 0.0).r;
  // The room is never one temperature: slow warm air crosses the table.
  let air = simplex2d(p * 1.15 + vec2f(view.time * 0.045, -view.time * 0.030)) * 0.6 + simplex2d(p * 2.6 - vec2f(view.time * 0.05, 9.0)) * 0.4;
  let quiet = smoothstep(-0.25, 0.45, p.x / max(view.aspect, 0.8) * 1.6 + p.y * 0.9 + 0.12);
  t += 0.110 * smoothstep(-0.25, 0.85, air) * quiet;
  t *= (1.0 - 0.30 * raised) * (0.985 + 0.045 * drift);

  // Microcapsules: a pressed honeycomb of tiny lenses, each its own shade.
  let count = min(330.0, view.res.y / 4.2);
  let cell = p * count;
  let hexA = vec2f(cell.x, cell.y * 1.1547);
  let row = floor(hexA.y);
  let at = vec2f(fract(hexA.x + 0.5 * (row - 2.0 * floor(row * 0.5))), fract(hexA.y)) - 0.5;
  let id = hash21(vec2f(floor(hexA.x + 0.5 * (row - 2.0 * floor(row * 0.5))), row));
  let fine = 0.75;
  let bead = 1.0 + (0.30 * (0.30 - dot(at, at) * 2.6) + 0.12 * (id - 0.5)) * fine;

  var col = crystal(t + (id - 0.5) * 0.018 * fine) * bead * 0.92;
  // Relief under a raking light, then the gloss over everything.
  let lean = dot(g, vec2f(-0.60, 0.80));
  col *= clamp(1.0 + lean * 2.6, 0.35, 1.9);
  let fres = 0.050 + 0.10 * clamp(length(g) * 1.4, 0.0, 1.0);
  col += room(-g, p) * fres * 1.15;
  col += vec3f(0.9, 0.95, 1.05) * pow(clamp(lean * 2.8, 0.0, 1.0), 2.0) * 0.12;

  col *= 1.0 - 0.45 * smoothstep(0.45, 1.05, length((uv - vec2f(0.55, 0.48)) * vec2f(1.1, 1.0)));
  col = pow(filmic(col * 1.12), vec3f(1.0 / 1.55));
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// A live weather chart. The pressure field is a sum of highs and lows, each
// a Gaussian bump, over a gentle fall toward the north. From it come the
// isobars, contours every 4 hPa, and the wind: geostrophic, so it runs
// along the isobars, anticlockwise round a low, with a little friction that
// turns it in toward the low. The ground is shaded by wind speed, from still
// navy through teal and green to yellow and magenta in a gale, and the wind
// itself is drawn as streaks that drift with it.
//
// The streaks need no particles. Dots sit in a fixed jittered grid and the
// grid is sampled at x - v(x)·φT, so every dot travels along the local wind
// for one cycle of length T and then a new set takes over. Three such layers
// a third of a cycle apart fade in and out, so births and deaths never line
// up, and each dot draws the short tail it left behind it.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  flow: vec4f,              // cycle time T, density, labels 0..1, colour 0..1
  sys: array<vec4f, 6>,     // centre x, y (board units), depth hPa (negative low), radius
}
@group(0) @binding(0) var<uniform> view: View;

const T = 1.6;              // seconds a dot lives
const TAIL = 0.55;          // seconds of tail
const CELL = 0.028;         // dot grid, board units
const WIND = 0.0016;        // board units per second per hPa per board unit
const VMAX = 0.15;          // wind that reads as a gale
const VCAP = 0.17;          // fastest the streaks may run

/// Pressure (hPa) and its gradient at board point p.
fn pressure(p: vec2f) -> vec3f {
  var P = 1013.0 - 7.0 * (p.y - 0.5);
  var g = vec2f(0.0, -7.0);
  for (var i = 0; i < 6; i++) {
    let s = view.sys[i];
    let d = p - s.xy;
    let e = s.z * exp(-dot(d, d) / (s.w * s.w));
    P += e;
    g += e * (-2.0 / (s.w * s.w)) * d;
  }
  return vec3f(P, g);
}

/// Geostrophic wind with a little inflow from surface friction.
fn wind(g: vec2f) -> vec2f {
  var v = WIND * (vec2f(-g.y, g.x) - 0.28 * g);
  let s = length(v);
  // Very steep gradients near a deep low would outrun the dots; ease them.
  return v * (VCAP * tanh(s / VCAP) / max(s, 1e-6));
}

/// Wind-speed palette, s in 0..1+.
fn ramp(s: f32) -> vec3f {
  let a = vec3f(0.035, 0.07, 0.15);
  let b = vec3f(0.07, 0.2, 0.38);
  let c = vec3f(0.06, 0.42, 0.5);
  let d = vec3f(0.36, 0.66, 0.36);
  let e = vec3f(0.93, 0.8, 0.3);
  let f = vec3f(0.92, 0.42, 0.24);
  let h = vec3f(0.78, 0.16, 0.42);
  var col = mix(a, b, smoothstep(0.0, 0.22, s));
  col = mix(col, c, smoothstep(0.18, 0.42, s));
  col = mix(col, d, smoothstep(0.4, 0.6, s));
  col = mix(col, e, smoothstep(0.58, 0.76, s));
  col = mix(col, f, smoothstep(0.74, 0.9, s));
  col = mix(col, h, smoothstep(0.88, 1.1, s));
  return col;
}

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
  return length(p - a - ab * t);
}

/// Seven segment glyphs, as on a weather station: digits 0-9, 10 is H, 11 is
/// L. p is in a 1 x 2 box, origin lower left. Returns distance to the strokes.
fn glyph(p: vec2f, c: i32) -> f32 {
  // Segment masks a..g (top, upper right, lower right, bottom, lower left,
  // upper left, middle).
  var m = array<u32, 12>(0x3Fu, 0x06u, 0x5Bu, 0x4Fu, 0x66u, 0x6Du, 0x7Du, 0x07u, 0x7Fu, 0x6Fu, 0x76u, 0x38u);
  let k = m[c];
  // A slight italic, as on a printed chart.
  let q = vec2f(p.x - 0.12 * p.y, p.y);
  var d = 1e5;
  let x0 = 0.0;
  let x1 = 1.0;
  if ((k & 0x01u) != 0u) { d = min(d, segDist(q, vec2f(x0, 2.0), vec2f(x1, 2.0))); }
  if ((k & 0x02u) != 0u) { d = min(d, segDist(q, vec2f(x1, 2.0), vec2f(x1, 1.0))); }
  if ((k & 0x04u) != 0u) { d = min(d, segDist(q, vec2f(x1, 1.0), vec2f(x1, 0.0))); }
  if ((k & 0x08u) != 0u) { d = min(d, segDist(q, vec2f(x0, 0.0), vec2f(x1, 0.0))); }
  if ((k & 0x10u) != 0u) { d = min(d, segDist(q, vec2f(x0, 1.0), vec2f(x0, 0.0))); }
  if ((k & 0x20u) != 0u) { d = min(d, segDist(q, vec2f(x0, 2.0), vec2f(x0, 1.0))); }
  if ((k & 0x40u) != 0u) { d = min(d, segDist(q, vec2f(x0, 1.0), vec2f(x1, 1.0))); }
  return d;
}

/// The label at one pressure centre: a big H or L and its pressure below.
/// Returns coverage 0..1.
fn label(p: vec2f, s: vec4f, px: f32) -> f32 {
  if (abs(s.z) < 7.0) { return 0.0; }
  // Glyph width in board units, a little smaller on a narrow screen.
  let size = 0.026 * min(1.0, 0.55 + 0.45 * view.aspect);
  let o = (p - s.xy) / size;            // glyph units around the centre
  if (abs(o.x) > 4.0 || o.y > 1.6 || o.y < -3.0) { return 0.0; }
  let stroke = 0.17;
  let aa = px / size;
  var d = glyph(o - vec2f(-0.5, -1.0), select(10, 11, s.z < 0.0)) - stroke;
  // The pressure at the centre, three or four small digits under the letter.
  let P = i32(round(pressure(s.xy).x));
  let n = select(3, 4, P >= 1000);
  let small = 0.45;
  let adv = 1.5;
  let left = -0.5 * (f32(n) * adv - (adv - 1.0));
  let so = (o - vec2f(0.0, -2.45)) / small;
  var v = P;
  for (var i = 0; i < 4; i++) {
    if (i < n) {
      let digit = v % 10;
      v = v / 10;
      // A one sits on the right of its box; centre it like the rest.
      let gp = so - vec2f(left + f32(n - 1 - i) * adv - select(0.0, 0.4, digit == 1), 0.0);
      d = min(d, (glyph(gp, digit) - stroke * 1.1) * small);
    }
  }
  return 1.0 - smoothstep(-aa, aa, d);
}

/// Streaks from one layer of dots.
fn layer(x: vec2f, v: vec2f, off: f32, px: f32) -> f32 {
  let ph = view.time / T + off;
  let phi = fract(ph);
  let k = floor(ph);
  let shift = v * phi * T;
  let y = x - shift;
  let tail = v * min(TAIL, phi * T);
  // Search the cells around where the tail's middle lands.
  let base = floor((y + 0.5 * tail) / CELL);
  var best = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cid = base + vec2f(f32(i), f32(j));
      let h = hash21(cid * 0.61 + vec2f(37.0 + k * 13.17, 11.0 + k * 7.31));
      if (h > view.flow.y) { continue; }
      let jit = vec2f(hash21(cid + vec2f(5.3, 91.0 + k)), hash21(cid + vec2f(71.0 + k, 2.9)));
      let c = (cid + 0.15 + 0.7 * jit) * CELL;
      // In y the head sits at c and the tail runs back to c - tail.
      let ab = -tail;
      let t = clamp(dot(y - c, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
      let dd = length(y - c - ab * t);
      let width = px * mix(0.7, 1.1, h / max(view.flow.y, 1e-3));
      let line = 1.0 - smoothstep(width * 0.5, width * 0.5 + px, dd);
      best = max(best, line * pow(1.0 - t, 1.6) * (0.55 + 0.45 * fract(h * 17.0)));
    }
  }
  return best * sin(3.14159265 * phi);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let pg = pressure(x);
  let P = pg.x;
  let g = pg.yz;
  let v = wind(g);
  let s = length(v) / VMAX;

  // Ground: wind speed, a touch of slow mottling so calm air is not flat.
  var col = ramp(s * mix(0.35, 1.0, view.flow.w));
  col = mix(vec3f(dot(col, vec3f(0.3, 0.55, 0.15))) * vec3f(0.55, 0.7, 0.95), col, view.flow.w);

  // A faint graticule, meridians converging on a pole above the chart.
  let pole = vec2f(0.5 * view.aspect, 2.6);
  let r = length(x - pole);
  let ang = atan2(x.x - pole.x, pole.y - x.y);
  let lat = abs(fract(r / 0.16 + 0.5) - 0.5) * 0.16;
  let lon = abs(fract(ang / 0.07 + 0.5) - 0.5) * 0.07 * r;
  let grid = 1.0 - smoothstep(0.35 * px, 1.35 * px, min(lat, lon));
  col = mix(col, col * 1.25 + 0.02, grid * 0.35);

  // Isobars every 4 hPa, the 20 hPa ones heavier.
  let gl = max(length(g), 1e-4);
  let f = (P - 1000.0) / 4.0;
  let d4 = abs(fract(f + 0.5) - 0.5) * 4.0 / gl;
  let f20 = (P - 1000.0) / 20.0;
  let d20 = abs(fract(f20 + 0.5) - 0.5) * 20.0 / gl;
  let iso = (1.0 - smoothstep(0.45 * px, 1.4 * px, d4)) * 0.42 + (1.0 - smoothstep(0.9 * px, 1.9 * px, d20)) * 0.4;
  col = mix(col, vec3f(0.92, 0.95, 1.0), min(iso, 0.8));

  // The wind, as streaks that drift with it.
  let st = layer(x, v, 0.0, px) + layer(x, v, 1.0 / 3.0, px) + layer(x, v, 2.0 / 3.0, px);
  let streakCol = mix(vec3f(0.75, 0.85, 1.0), vec3f(1.0, 0.98, 0.92), smoothstep(0.3, 0.9, s));
  col = mix(col, streakCol, clamp(st, 0.0, 1.0) * mix(0.35, 0.9, smoothstep(0.03, 0.4, s)));

  // H and L with their pressures.
  var lab = 0.0;
  for (var i = 0; i < 6; i++) {
    // Where two centres crowd together only the deeper one is named.
    let si = view.sys[i];
    var hide = false;
    for (var j = 0; j < 6; j++) {
      let sj = view.sys[j];
      if (j != i && abs(sj.z) > abs(si.z) && length(sj.xy - si.xy) < 0.16) { hide = true; }
    }
    if (!hide) { lab = max(lab, label(x, si, px)); }
  }
  col = mix(col, vec3f(0.98, 0.98, 0.96), lab * view.flow.z);

  // Grain and a soft vignette.
  let e = uv * (1.0 - uv);
  col *= mix(0.78, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.35));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

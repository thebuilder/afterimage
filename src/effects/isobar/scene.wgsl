// Weather seen from orbit, with the forecaster's chart drawn over it. Below
// are real looking clouds, lit by a low sun, throwing shade on each other
// and on the sea. On them, isobars every 4 hPa, the highs and lows with
// their pressures, and the wind: geostrophic, so it runs along the isobars,
// anticlockwise round a low, with a little friction that turns it inward.
//
// The wind streaks need no particles. Dots sit in a fixed jittered grid and
// the grid is sampled at x - v(x)·φT, so every dot travels along the local
// wind for one cycle of length T and then a new set takes over. Three such
// layers a third of a cycle apart fade in and out, so births and deaths
// never line up, and each dot draws the short tail it left behind it.
import { EYE, LENS, RADIUS, SUN, fbm, globe, noise, pressure, rayAt, toChart, toScreen } from "./chart.wgsl";
import { dither, filmic, hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  flow: vec4f,                 // unused, streak density, unused, chart strength
  sys: array<vec4f, 6>,        // centre x, y (chart), depth hPa (negative low), radius
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var ground: texture_2d<f32>;
@group(0) @binding(2) var clouds: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;

const T = 1.6;                 // seconds a dot lives
const TAIL = 0.62;             // seconds of tail
const CELL = 0.032;            // dot grid, chart units
const WIND = 0.0016;           // chart units per second per hPa per chart unit
const VMAX = 0.15;             // wind that reads as a gale
const VCAP = 0.17;             // fastest the streaks may run

/// Geostrophic wind with a little inflow from surface friction.
fn wind(g: vec2f) -> vec2f {
  var v = WIND * (vec2f(-g.y, g.x) - 0.28 * g);
  let s = length(v);
  // Very steep gradients near a deep low would outrun the dots; ease them.
  return v * (VCAP * tanh(s / VCAP) / max(s, 1e-6));
}

/// Wind speed as colour, s in 0..1+: white, aqua, yellow, then hot pink.
fn ramp(s: f32) -> vec3f {
  var col = mix(vec3f(0.72, 0.86, 1.0), vec3f(0.36, 0.92, 0.95), smoothstep(0.12, 0.40, s));
  col = mix(col, vec3f(1.0, 0.86, 0.30), smoothstep(0.42, 0.68, s));
  col = mix(col, vec3f(1.0, 0.42, 0.24), smoothstep(0.68, 0.88, s));
  return mix(col, vec3f(1.0, 0.20, 0.52), smoothstep(0.88, 1.1, s));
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

/// The label at one pressure centre: a big H or L and its pressure below,
/// facing the reader. Coverage in x, a soft dark halo in y.
fn label(at: vec2f, i: i32, px: f32) -> vec2f {
  let s = view.sys[i];
  if (abs(s.z) < 7.0) { return vec2f(0.0); }
  let c = toScreen(s.xy, view.aspect, 0.0);
  let size = 0.0215 * min(1.0, 0.55 + 0.45 * view.aspect);
  let o = (at - vec2f(c.x * view.aspect, 1.0 - c.y)) / size;
  if (abs(o.x) > 5.0 || o.y > 3.0 || o.y < -5.0) { return vec2f(0.0); }
  let stroke = 0.15;
  let aa = px / size;
  var d = glyph(o - vec2f(-0.5, -1.0), select(10, 11, s.z < 0.0)) - stroke;
  // The pressure at the centre, three or four small digits under the letter.
  let P = i32(round(pressure(s.xy, view.sys).x));
  let n = select(3, 4, P >= 1000);
  let small = 0.45;
  let adv = 1.5;
  let left = -0.5 * (f32(n) * adv - (adv - 1.0));
  let so = (o - vec2f(0.0, -2.45)) / small;
  var v = P;
  for (var k = 0; k < 4; k++) {
    if (k < n) {
      let digit = v % 10;
      v = v / 10;
      // A one sits on the right of its box; centre it like the rest.
      let gp = so - vec2f(left + f32(n - 1 - k) * adv - select(0.0, 0.4, digit == 1), 0.0);
      d = min(d, (glyph(gp, digit) - stroke * 1.1) * small);
    }
  }
  return vec2f(1.0 - smoothstep(-aa, aa, d), exp(-max(d, 0.0) * 2.6));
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
      let width = px * mix(0.8, 1.5, h / max(view.flow.y, 1e-3));
      let line = 1.0 - smoothstep(width * 0.5, width * 0.5 + px, dd);
      best = max(best, line * pow(1.0 - t, 1.6) * (0.55 + 0.45 * fract(h * 17.0)));
    }
  }
  return best * sin(3.14159265 * phi);
}

/// The cloud deck at a chart point, from the pass that made it.
fn deck(p: vec2f, lift: f32) -> vec3f {
  let at = toScreen(p, view.aspect, lift);
  return textureSampleLevel(clouds, samp, at.xy, 0.0).xyz;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let rd = rayAt(uv, view.aspect);
  let hit = globe(rd);
  let base = textureSampleLevel(ground, samp, uv, 0.0);
  let sunUp = dot(rd, normalize(SUN - rd * dot(SUN, rd)));
  var col = max(base.rgb, vec3f(0.0));
  let px = 1.0 / view.res.y;
  let at = vec2f(uv.x * view.aspect, 1.0 - uv.y);

  if (hit.x > 0.0) {
    let x = EYE + rd * hit.x;
    let n = (x + vec3f(0.0, 0.0, RADIUS)) / RADIUS;
    let p = toChart(x, view.aspect);
    let face = max(dot(n, -rd), 0.0);
    let mu = dot(n, SUN);
    let day = smoothstep(-0.10, 0.22, mu);
    let warm = mix(vec3f(1.0, 0.42, 0.20), vec3f(1.0, 0.965, 0.91), smoothstep(0.02, 0.36, mu));

    // Toward the sun across the chart; low sun, long shadows.
    let toSun = normalize(SUN.xy - n.xy * mu);
    let long = 0.010 + 0.016 * (1.0 - smoothstep(0.1, 0.8, mu));

    // Shade the clouds lay on the sea and the land.
    let over = deck(p + toSun * long * 1.3, 0.0).x * 0.6 + deck(p + toSun * long * 2.4, 0.0).x * 0.4;
    col *= 1.0 - 0.72 * over * day;

    let c = deck(p, 0.0);
    let fine = fbm(p * 38.0 + 9.0, 4) - 0.5;
    let thick = clamp(c.x + (0.30 * fine) * c.x * (1.0 - c.x) * 4.0, 0.0, 1.0);
    // Tops are as high as the cloud is thick. Light that way, then shade
    // from anything taller standing toward the sun.
    let e = 0.006;
    let gx = deck(p + vec2f(e, 0.0), 0.0).x - deck(p - vec2f(e, 0.0), 0.0).x;
    let gy = deck(p + vec2f(0.0, e), 0.0).x - deck(p - vec2f(0.0, e), 0.0).x;
    let up = normalize(n + vec3f(-gx, -gy, 0.0) / (2.0 * e) * 0.034);
    var block = 0.0;
    for (var k = 1; k <= 4; k++) {
      let d = long * 0.75 * f32(k);
      block = max(block, deck(p + toSun * d, 0.0).x - c.x - 0.07 * f32(k));
    }
    let lit = max(dot(up, SUN) * 0.94 + 0.06, 0.0) * (1.0 - 0.75 * smoothstep(0.0, 0.34, block));
    let white = warm * (lit * 1.18 * day) * (0.72 + 0.36 * thick + 0.42 * fine) + vec3f(0.050, 0.075, 0.125) * (0.25 + 0.75 * day) * 1.1;
    let body = 1.0 - exp(-thick * thick * 4.6);
    col = mix(col, white, body * 0.97);
    // High ice cloud, thin enough to see through.
    col = mix(col, warm * day * (0.75 + 0.35 * max(mu, 0.0)) + vec3f(0.02, 0.03, 0.05), c.y * 0.27);

    // Air: blue that thickens toward the limb, orange along the evening line.
    let thin = pow(1.0 - face, 3.2);
    let dusk = exp(-pow((mu - 0.03) / 0.11, 2.0));
    let air = vec3f(0.10, 0.26, 0.62) * day * (0.10 + 1.30 * thin) + vec3f(0.62, 0.20, 0.06) * dusk * (0.03 + 0.35 * thin);
    col = col * (1.0 - 0.45 * thin) + air;

    // The chart. One pixel in chart units, along the ground.
    let foot = hit.x * 2.0 * LENS * px;
    let pg = pressure(p, view.sys);
    let v = wind(pg.yz);
    let s = length(v) / VMAX;
    let ink = view.flow.w * smoothstep(0.16, 0.42, face);
    let gl = max(length(pg.yz), 1e-4);
    // Lines keep their width on the screen though the ground slants away.
    let slant = foot * mix(1.0, 1.0 / max(face, 0.2), abs(pg.z) / gl);
    let f = (pg.x - 1000.0) / 4.0;
    let d4 = abs(fract(f + 0.5) - 0.5) * 4.0 / gl;
    let f20 = (pg.x - 1000.0) / 20.0;
    let d20 = abs(fract(f20 + 0.5) - 0.5) * 20.0 / gl;
    let thinLine = (1.0 - smoothstep(0.4 * slant, 1.35 * slant, d4)) * 0.50;
    let bold = (1.0 - smoothstep(0.9 * slant, 2.0 * slant, d20)) * 0.42;
    let shade = (1.0 - smoothstep(0.0, 5.0 * slant, d4)) * 0.16;
    col *= 1.0 - shade * ink;
    col = mix(col, vec3f(1.0, 0.99, 0.96), min(thinLine + bold, 0.85) * ink);

    // The wind, as streaks that drift with it, coloured by how hard it blows.
    let st = clamp(layer(p, v, 0.0, foot) + layer(p, v, 1.0 / 3.0, foot) + layer(p, v, 2.0 / 3.0, foot), 0.0, 1.0);
    col = mix(col, ramp(s) * mix(0.8, 1.25, smoothstep(0.3, 1.0, s)), st * mix(0.10, 0.95, smoothstep(0.06, 0.42, s)) * ink);
  } else {
    // The limb: a thin bright shell of air against the dark.
    let h = (hit.y - RADIUS) / RADIUS;
    let near = normalize(EYE + rd * -dot(EYE + vec3f(0.0, 0.0, RADIUS), rd) + vec3f(0.0, 0.0, RADIUS));
    let day = smoothstep(-0.22, 0.45, dot(near, SUN));
    let dusk = exp(-pow((dot(near, SUN) - 0.02) / 0.14, 2.0));
    col += vec3f(0.20, 0.46, 1.0) * day * (1.25 * exp(-h * 230.0) + 0.24 * exp(-h * 60.0));
    col += vec3f(1.0, 0.42, 0.14) * dusk * 0.5 * exp(-h * 150.0);
  }

  // H and L with their pressures, facing the reader.
  var lab = vec2f(0.0);
  for (var i = 0; i < 6; i++) {
    // Where two centres crowd together only the deeper one is named.
    let si = view.sys[i];
    var hide = false;
    for (var j = 0; j < 6; j++) {
      let sj = view.sys[j];
      if (j != i && abs(sj.z) > abs(si.z) && length(sj.xy - si.xy) < 0.22) { hide = true; }
    }
    if (!hide) { lab = max(lab, label(at, i, px)); }
  }
  col *= 1.0 - 0.42 * lab.y * view.flow.w;

  col = pow(filmic(col * 0.92), vec3f(1.0 / 2.2));
  col = mix(col, vec3f(0.99, 0.985, 0.97), lab.x * view.flow.w);
  return vec4f(col + dither(uv, view.res), 1.0);
}

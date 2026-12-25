// Op art on rubber: a chequerboard printed on a glossy stretched skin, with
// round forms pushing up from beneath it. Each one is a lens in the board:
// the squares near its crown grow, those round its foot crowd together, and
// the grid never breaks. As the skin stretches a dot of the opposite colour
// opens in every cell, square at the foot and round at the crown, and black
// and white give way to two inks graded from foot to crown. The skin is a
// height, so it takes real light: a soft box and a window mirrored in the
// gloss, a cool rim, and shadows cast from one swelling over the next.
import { dither, hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  rows: f32,     // squares down the screen
  colour: f32,   // 0 black and white only, 1 full colour inside the swells
  _p0: f32,
  _p1: f32,
  swell: array<vec4f, 5>, // centre x, y, radius, height (0..1)
}
@group(0) @binding(0) var<uniform> view: View;

const PAPER = vec3f(0.86, 0.835, 0.79);
const INK = vec3f(0.016, 0.015, 0.020);
const COUNT = 5;
const KEY = vec3f(-0.50, 0.52, 0.692);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// The shape of one swelling: 1 at the crown, 0 with zero slope at the foot.
fn bump(p: vec2f, s: vec4f) -> f32 {
  let x2 = dot(p - s.xy, p - s.xy) / (s.z * s.z);
  let u = max(1.0 - x2, 0.0);
  return s.w * u * u;
}

/// Pulls the board toward a swelling's crown: near the crown each pixel
/// shows a point close to the centre, so the squares there look magnified,
/// and round the foot they crowd. At most 2.5x, so the board never folds.
fn warp(p: vec2f, s: vec4f) -> vec2f {
  return s.xy + (p - s.xy) * (1.0 - 0.6 * bump(p, s));
}

/// Two inks for each swelling, foot to crown, in linear light.
fn inks(i: i32, t: f32) -> array<vec3f, 2> {
  switch i {
    case 0: { return array<vec3f, 2>(mix(vec3f(0.006, 0.012, 0.16), vec3f(0.01, 0.28, 0.75), t), mix(vec3f(0.75, 0.06, 0.015), vec3f(1.0, 0.62, 0.06), t)); }
    case 1: { return array<vec3f, 2>(mix(vec3f(0.12, 0.002, 0.012), vec3f(0.86, 0.025, 0.06), t), mix(vec3f(0.004, 0.09, 0.06), vec3f(0.12, 0.72, 0.40), t)); }
    case 2: { return array<vec3f, 2>(mix(vec3f(0.035, 0.004, 0.14), vec3f(0.36, 0.06, 0.82), t), mix(vec3f(0.70, 0.26, 0.004), vec3f(1.0, 0.80, 0.14), t)); }
    case 3: { return array<vec3f, 2>(mix(vec3f(0.002, 0.05, 0.075), vec3f(0.004, 0.42, 0.48), t), mix(vec3f(0.60, 0.02, 0.12), vec3f(1.0, 0.36, 0.42), t)); }
    default: { return array<vec3f, 2>(mix(vec3f(0.14, 0.014, 0.002), vec3f(0.95, 0.20, 0.015), t), mix(vec3f(0.01, 0.05, 0.24), vec3f(0.24, 0.56, 0.95), t)); }
  }
}

/// Slow folds that roll through the sheet wherever nothing holds it taut.
fn folds(p: vec2f) -> f32 {
  let t = view.time;
  return 0.042 * sin(p.x * 3.3 + p.y * 2.1 + t * 0.35 + 1.1 * sin(p.y * 1.7 - t * 0.2)) + 0.020 * sin(p.y * 5.6 - p.x * 2.6 - t * 0.27);
}

/// Where on the printed board the point p of the screen lies. The print is
/// carried by the folds: squares widen on the near slopes and narrow on the
/// far ones.
fn board(p: vec2f) -> vec2f {
  let fe = 0.01;
  let ff = folds(p);
  var b = p + vec2f(folds(p + vec2f(fe, 0.0)) - ff, folds(p + vec2f(0.0, fe)) - ff) / fe * 0.24;
  for (var i = 0; i < COUNT; i++) { b = warp(b, view.swell[i]); }
  return b;
}

/// Height of the skin at p, in screen heights, with the slack in it.
fn skin(p: vec2f) -> f32 {
  var h = folds(p);
  for (var i = 0; i < COUNT; i++) {
    let s = view.swell[i];
    h += bump(p, s) * s.z * 0.92;
  }
  return h;
}

/// The studio as the gloss mirrors it: a big soft box above on the left, a
/// tall window beyond it, a cool strip low on the right, dark between.
fn studio(r: vec3f) -> vec3f {
  let q = r.xy / max(r.z + 0.55, 0.05);
  let box = smoothstep(0.30, 0.24, abs(q.x + 0.62)) * smoothstep(0.22, 0.16, abs(q.y - 0.66));
  let bar = smoothstep(0.006, 0.016, abs(q.x + 0.62)) * smoothstep(0.006, 0.016, abs(q.y - 0.66));
  let strip = smoothstep(0.12, 0.05, abs(q.x - 0.98 + 0.25 * q.y)) * smoothstep(0.75, 0.55, abs(q.y + 0.35));
  let veil = exp(-dot(q - vec2f(-0.75, 0.80), q - vec2f(-0.75, 0.80)) * 1.4);
  return vec3f(1.0, 0.97, 0.92) * box * mix(0.55, 1.0, bar) * 5.0 + vec3f(0.45, 0.62, 1.0) * strip * 1.5 + vec3f(1.0, 0.96, 0.90) * veil * 0.50 + 0.03;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f(uv.x * view.aspect, 1.0 - uv.y);

  // A slow current runs through the whole board, so it is never quite still.
  let b = board(p);

  let N = view.rows;
  let g = b * N;
  // Screen-space size of one board unit, for clean edges at any warp.
  let fw = max(0.7 * (fwidth(g.x) + fwidth(g.y)), 1e-4);
  let cell = floor(g);
  let f = fract(g) - 0.5;
  let ground = select(0.0, 1.0, ((i32(cell.x) + i32(cell.y)) & 1) == 1);

  // Every square is one print of one ink, so its colour is chosen at its own
  // middle: walk there from this pixel along the slope of the board.
  let bx = dpdx(b) * view.res.y;
  let by = dpdy(b) * view.res.y;
  let det = bx.x * by.y - bx.y * by.x;
  let mid = (cell + 0.5) / N;
  var pc = p;
  if (abs(det) > 1e-4) {
    var miss = mid - b;
    for (var i = 0; i < 3; i++) {
      pc += vec2f(miss.x * by.y - miss.y * by.x, -(bx.x * miss.y - bx.y * miss.x)) / det;
      miss = mid - board(pc);
    }
  }
  // The swelling that lifts this square most owns it, and the height there.
  var own = 0;
  var top = 0.0;
  var z = 0.0;
  var zp = 0.0;
  for (var i = 0; i < COUNT; i++) {
    let w = bump(pc, view.swell[i]);
    if (w > top) {
      top = w;
      own = i;
    }
    z += w;
    zp += bump(p, view.swell[i]);
  }
  let zs = min(z, 1.0);
  let zc = min(zp, 1.0);

  // The square edges, antialiased against the warped grid.
  let edge = min(0.5 - abs(f.x), 0.5 - abs(f.y)) / fw;
  // In every cell a dot of the other colour opens as the paper swells,
  // square at the foot and round at the crown.
  // It starts big enough to be seen as a square, never as a speck.
  let size = (0.10 + 0.30 * smoothstep(0.10, 0.55, zs)) * smoothstep(0.10, 0.13, zs);
  let e = mix(7.0, 2.0, smoothstep(0.15, 0.85, zs));
  let a = pow(abs(f) / max(size, 1e-3), vec2f(e));
  let shapeD = (pow(a.x + a.y, 1.0 / e) - 1.0) * max(size, 1e-3);
  // Screen-printed ink: an edge that wanders by a fraction of a pixel.
  let rough = vnoise(g * 9.0) - 0.5;
  let spot = smoothstep(fw * 0.7, -fw * 0.7, shapeD + rough * fw * 0.4) * step(0.02, size);
  // Neighbouring squares meet at an edge: blend across it by a pixel.
  let across = clamp(0.5 + 0.5 * edge, 0.0, 1.0);
  let base = mix(0.5, ground, across);
  let tone = mix(base, 1.0 - ground, spot);

  // Colour comes in with the swell, each swelling with its own pair of inks.
  var c0 = INK;
  var c1 = PAPER;
  if (top > 0.001) {
    let pr = inks(own, smoothstep(0.05, 1.0, top / max(view.swell[own].w, 1e-3)));
    let k = smoothstep(0.055, 0.075, zs) * view.colour;
    c0 = mix(INK, pr[0], k);
    c1 = mix(PAPER, pr[1], k);
  }
  var col = mix(c1, c0, tone);

  // The skin as a surface: its normal, and the lamp marched over it so one
  // swelling shades the next.
  let e2 = 0.004;
  let h0 = skin(p);
  let n = normalize(vec3f(
    (skin(p - vec2f(e2, 0.0)) - skin(p + vec2f(e2, 0.0))) / (2.0 * e2),
    (skin(p - vec2f(0.0, e2)) - skin(p + vec2f(0.0, e2))) / (2.0 * e2), 1.0));
  var open = 1.0;
  for (var i = 1; i <= 9; i++) {
    let d = 0.034 * f32(i);
    let over = skin(p + KEY.xy * d) - h0 - KEY.z * d;
    open = min(open, 1.0 - smoothstep(-0.020 - 0.05 * d, 0.012, over));
  }
  // The foot of a swelling sits in its own shade.
  var ring = 0.0;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(select(-1.0, 1.0, (i & 1) == 1), select(-1.0, 1.0, i > 1)) * 0.045;
    ring += skin(p + o) * 0.25;
  }
  let ao = 1.0 - clamp((ring - h0) * 9.0, 0.0, 0.55);
  let dif = max(dot(n, KEY), 0.0);
  // The board falls away from the lamp toward the far corner.
  let away = length(p - vec2f(view.aspect * 0.42, 0.95));
  let fall = 1.0 / (1.0 + 0.95 * away * away);
  // Rubber lets a little light through where it is stretched thin.
  let glowIn = zc * zc * 0.16;
  col *= (vec3f(1.0, 0.965, 0.91) * dif * open * 1.55 + vec3f(0.22, 0.26, 0.34) * ao * (0.6 + 0.4 * n.z) + glowIn) * fall;
  let r = reflect(vec3f(0.0, 0.0, -1.0), n);
  let fres = 0.11 + 0.60 * pow(1.0 - n.z, 4.0);
  // Only the taut skin is polished enough to mirror the lamps; round the
  // foot, where it slackens, the sheen is broad and dull.
  let taut = smoothstep(0.10, 0.42, zc);
  col += mix(vec3f(0.10, 0.10, 0.105) * (0.3 + 0.7 * n.z), studio(r), taut) * fres * (0.45 + 0.55 * open) * mix(0.8, 1.0, ao);
  col *= 0.60;
  // Fine grain in the rubber breaks the gloss up.
  col *= 0.97 + 0.06 * vnoise(p * 520.0);

  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  col = pow(col, vec3f(1.0 / 2.2));
  col += dither(uv, view.res);
  return vec4f(col, 1.0);
}

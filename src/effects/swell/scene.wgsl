// Op art, screen printed: a chequerboard in black ink on off-white paper that
// swells toward you. Each swelling is a lens in the board: the squares near
// its crown grow, those round its foot crowd together, and the grid never
// breaks. As the paper rises a dot of the opposite colour opens in every
// cell, square at the foot and round at the crown, and black and white give
// way to two inks graded from foot to crown, shaded as if lit from the upper
// left. Nothing is modelled in 3D: every pixel just asks which square of the
// flat board it would show if the paper were pushed out toward you there.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  rows: f32,     // squares down the screen
  colour: f32,   // 0 black and white only, 1 full colour inside the swells
  _p0: f32,
  _p1: f32,
  swell: array<vec4f, 3>, // centre x, y, radius, height (0..1)
}
@group(0) @binding(0) var<uniform> view: View;

const PAPER = vec3f(0.93, 0.905, 0.85);
const INK = vec3f(0.055, 0.05, 0.06);
const LIGHT = vec2f(-0.55, 0.62);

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

/// Two inks for each swelling, foot to crown.
fn inks(i: i32, t: f32) -> array<vec3f, 2> {
  if (i == 0) {
    return array<vec3f, 2>(mix(vec3f(0.04, 0.08, 0.36), vec3f(0.08, 0.5, 0.82), t), mix(vec3f(0.86, 0.26, 0.14), vec3f(0.99, 0.8, 0.32), t));
  }
  if (i == 1) {
    return array<vec3f, 2>(mix(vec3f(0.3, 0.03, 0.1), vec3f(0.9, 0.18, 0.3), t), mix(vec3f(0.05, 0.28, 0.22), vec3f(0.46, 0.84, 0.6), t));
  }
  return array<vec3f, 2>(mix(vec3f(0.18, 0.06, 0.34), vec3f(0.6, 0.34, 0.9), t), mix(vec3f(0.8, 0.52, 0.05), vec3f(1.0, 0.9, 0.5), t));
}

/// Total height of the paper at p.
fn field(p: vec2f) -> f32 {
  return bump(p, view.swell[0]) + bump(p, view.swell[1]) + bump(p, view.swell[2]);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f(uv.x * view.aspect, 1.0 - uv.y);

  // A slow current runs through the whole board, so it is never quite still.
  let t = view.time;
  var b = p + vec2f(0.005 * sin(p.y * 6.0 + t * 0.4), 0.005 * sin(p.x * 4.5 - t * 0.33));
  for (var i = 0; i < 3; i++) { b = warp(b, view.swell[i]); }

  let N = view.rows;
  let g = b * N;
  // Screen-space size of one board unit, for clean edges at any warp.
  let fw = max(0.7 * (fwidth(g.x) + fwidth(g.y)), 1e-4);
  let cell = floor(g);
  let f = fract(g) - 0.5;
  let ground = select(0.0, 1.0, ((i32(cell.x) + i32(cell.y)) & 1) == 1);

  // How much each swelling owns this pixel, and the height there.
  var w = array<f32, 3>(0.0, 0.0, 0.0);
  var z = 0.0;
  for (var i = 0; i < 3; i++) {
    w[i] = bump(p, view.swell[i]);
    z += w[i];
  }
  let zc = min(z, 1.0);

  // The square edges, antialiased against the warped grid.
  let edge = min(0.5 - abs(f.x), 0.5 - abs(f.y)) / fw;
  // In every cell a dot of the other colour opens as the paper swells,
  // square at the foot and round at the crown.
  let size = 0.4 * smoothstep(0.03, 0.55, zc);
  let e = mix(7.0, 2.0, smoothstep(0.15, 0.85, zc));
  let a = pow(abs(f) / max(size, 1e-3), vec2f(e));
  let shapeD = (pow(a.x + a.y, 1.0 / e) - 1.0) * max(size, 1e-3);
  // Screen-printed ink: an edge that wanders by a fraction of a pixel.
  let rough = vnoise(g * 9.0) - 0.5;
  let spot = smoothstep(fw * 0.7, -fw * 0.7, shapeD + rough * fw * 0.4) * step(0.001, size);
  // Neighbouring squares meet at an edge: blend across it by a pixel.
  let across = clamp(0.5 + 0.5 * edge, 0.0, 1.0);
  let base = mix(0.5, ground, across);
  let tone = mix(base, 1.0 - ground, spot);

  // Colour comes in with the swell, each swelling with its own pair of inks.
  var c0 = INK;
  var c1 = PAPER;
  if (z > 0.001) {
    var i0 = vec3f(0.0);
    var i1 = vec3f(0.0);
    for (var i = 0; i < 3; i++) {
      let pr = inks(i, smoothstep(0.05, 1.0, w[i] / max(view.swell[i].w, 1e-3)));
      i0 += pr[0] * w[i];
      i1 += pr[1] * w[i];
    }
    let k = smoothstep(0.08, 0.4, zc) * view.colour;
    c0 = mix(INK, i0 / z, k);
    c1 = mix(PAPER, i1 / z, k);
  }
  var col = mix(c1, c0, tone);

  // Shade by the slope of the paper, lit from the upper left, and let the
  // swelling throw a soft shadow down and right onto the board.
  let hstep = 0.004;
  let gx = field(p + vec2f(hstep, 0.0)) - field(p - vec2f(hstep, 0.0));
  let gy = field(p + vec2f(0.0, hstep)) - field(p - vec2f(0.0, hstep));
  let slope = vec2f(gx, gy) / (2.0 * hstep);
  let lit = dot(-slope, normalize(LIGHT)) * 0.06;
  col *= clamp(1.0 + lit, 0.6, 1.15);
  let shadowAt = field(p + normalize(LIGHT) * 0.05);
  col *= 1.0 - 0.3 * clamp(shadowAt - z, 0.0, 1.0);

  // Paper: fibres, and a faint mottle where the ink lies.
  let fib = vnoise(p * vec2f(900.0, 120.0)) * 0.5 + vnoise(p * 300.0) * 0.5;
  col *= 0.965 + 0.045 * fib;
  col = mix(col, col * (0.9 + 0.2 * vnoise(p * 60.0)), tone * 0.25);
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// A printed poster of square tiles, each a simple figure in flat ink:
// quarter circles, half moons, rings, triangles, bars and dots in red, blue,
// yellow and black on cream. At rest the tiles meet edge to edge and their
// arcs run on across the joins. A tile that turns shrinks just enough to
// spin inside its own square, so for a moment the paper underneath shows,
// with the tile's shadow on it, and then it lands a quarter turn on.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  grid: vec4f,                 // cell size, columns, rows, ink texture
  quiet: vec4f,                // quiet corner: x max, y max (board), unused
  turn: array<vec4f, 40>,      // tile angles, four to a vector
}
@group(0) @binding(0) var<uniform> view: View;

const CREAM = vec3f(0.945, 0.91, 0.83);

fn ink(i: i32) -> vec3f {
  var p = array<vec3f, 5>(
    vec3f(0.85, 0.22, 0.14),   // red
    vec3f(0.1, 0.23, 0.58),    // blue
    vec3f(0.96, 0.75, 0.12),   // yellow
    vec3f(0.1, 0.1, 0.1),      // black
    CREAM,
  );
  return p[clamp(i, 0, 4)];
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn angleOf(k: i32) -> f32 {
  let c = clamp(k, 0, 159);
  return view.turn[c / 4][c % 4];
}

/// Signed distance to a tile's figure, q in -0.5..0.5, negative inside.
fn figure(q: vec2f, m: i32) -> f32 {
  switch m {
    case 0: { return length(q - vec2f(-0.5, -0.5)) - 1.0; }                       // quarter disc
    case 1: { return length(q - vec2f(0.0, -0.5)) - 0.5; }                        // half moon
    case 2: { return (q.x + q.y) * 0.7071; }                                      // triangle
    case 3: { return length(q) - 0.36; }                                          // disc
    case 4: { return abs(length(q - vec2f(-0.5, -0.5)) - 0.5) - 0.17; }           // quarter ring
    case 5: { return min(length(q - vec2f(-0.5, -0.5)), length(q - vec2f(0.5, 0.5))) - 0.5; } // two quarters
    case 6: { return abs(fract(q.x * 2.5 + 0.25) - 0.5) / 2.5 - 0.1; }           // bars
    default: { return min(length(q - vec2f(0.0, 0.5)) - 0.5, length(q - vec2f(0.0, -0.28)) - 0.13); } // arch and dot
  }
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let cell = view.grid.x;
  let cols = i32(view.grid.y);
  let tex = view.grid.w;

  // The paper under the tiles, a shade deeper than the cream ink.
  let grain = vnoise(x * vec2f(40.0, 300.0)) * 0.5 + vnoise(x * 180.0) * 0.5;
  var col = vec3f(0.86, 0.82, 0.74) * (1.0 - 0.04 * tex * grain);

  let g = x / cell;
  let c = floor(g);
  let k = i32(c.y) * cols + i32(c.x);
  let local = g - c - 0.5;
  let a = angleOf(k);
  let cs = cos(a);
  let sn = sin(a);
  // Shrink to spin inside the cell, a little more while in motion.
  let off = abs(fract(a / 1.5707963 + 0.5) - 0.5);
  let s = 1.0 / (abs(cs) + abs(sn)) * (1.0 - 0.06 * sin(3.14159 * off * 2.0));
  let lift = off * 2.0;
  let aa = px / (cell * s);

  // The tile's own shadow on the paper, cast down and right.
  let so = local - vec2f(0.03, -0.05) * lift;
  let sq = vec2f(cs * so.x + sn * so.y, -sn * so.x + cs * so.y) / s;
  let sd = max(abs(sq.x), abs(sq.y)) - 0.5;
  col *= 1.0 - 0.35 * lift * (1.0 - smoothstep(-0.04, 0.06, sd));

  let q = vec2f(cs * local.x + sn * local.y, -sn * local.x + cs * local.y) / s;
  // At rest a tile reaches a hair past its square, so no seam shows.
  let edge = max(abs(q.x), abs(q.y)) - 0.5 - 1.5 * aa * (1.0 - min(lift * 8.0, 1.0));
  let tile = 1.0 - smoothstep(-aa, aa, edge);
  if (tile > 0.0) {
    // What this tile is: its figure and two inks, from its place.
    let h = hash21(c * vec2f(1.37, 2.11) + 4.0);
    let h2 = hash21(c * vec2f(3.1, 0.71) + 9.0);
    let h3 = hash21(c * vec2f(0.53, 5.3) + 1.0);
    let m = i32(h * 8.0);
    var base = select(i32(h2 * 4.0), 4, h2 < 0.55);
    var fig = i32(h3 * 4.0);
    if (fig == base) { fig = (fig + 1 + i32(h * 3.0)) % 4; }
    var bc = ink(base);
    var fc = ink(fig);
    // The headline's corner is printed cream on cream.
    let centre = (c + 0.5) * cell;
    if (centre.x < view.quiet.x && centre.y < view.quiet.y) {
      bc = CREAM;
      fc = mix(CREAM, vec3f(0.78, 0.72, 0.62), 0.45);
    }
    // A hand-printed edge, never quite smooth.
    let rough = (vnoise(q * 34.0 + c * 7.0) - 0.5) * 0.008 + (vnoise(q * 110.0 + c) - 0.5) * 0.003;
    let d = figure(q, m) + rough;
    var t = mix(bc, fc, 1.0 - smoothstep(-aa, aa, d));
    // Flat ink lies a little unevenly, and the paper shows through it.
    let mottle = vnoise(q * 9.0 + c * 3.7) * 0.6 + vnoise(x * 420.0) * 0.4;
    t = mix(t, t * 0.9 + 0.08, tex * 0.35 * mottle);
    t *= 1.0 - 0.05 * tex * grain;
    // A lifted tile catches the light.
    t *= 1.0 + 0.06 * lift;
    col = mix(col, t, tile);
  }

  let e = uv * (1.0 - uv);
  col *= mix(0.88, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 2.3) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

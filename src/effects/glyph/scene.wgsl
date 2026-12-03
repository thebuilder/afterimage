// A tide of type. The screen is a grid of 5 x 7 dot matrix characters, and a
// slow, warped field of noise flows through it; each cell shows the
// character whose ink matches the field there, from a bare dot through
// : - = + * # % to a dense @, so the flow reads as moving shades of type.
// Waves run out from the hand: where one passes, cells scramble through
// letters and digits for a moment in a warm signal colour, then settle back
// into the tide. Every dot is drawn round, and the dots that are off still
// show faintly, as on a display.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cfg: vec4f,               // rows on screen, colour 0..1, _, _
  ptr: vec4f,               // pointer x, y (board units), presence 0..1, press 0..1
  rings: array<vec4f, 8>,   // wave origin x, y, start time, strength
}
@group(0) @binding(0) var<uniform> view: View;

const FONT = array<vec2u, 46>(
  vec2u(0u, 0u), vec2u(134217728u, 0u), vec2u(134221824u, 0u), vec2u(491520u, 0u),
  vec2u(32537600u, 0u), vec2u(139432064u, 0u), vec2u(720353952u, 0u), vec2u(2515893578u, 2u),
  vec2u(841097827u, 6u), vec2u(2212165166u, 7u), vec2u(1663026734u, 4u), vec2u(3809986095u, 3u),
  vec2u(2718991918u, 3u), vec2u(3810051631u, 3u), vec2u(3256321087u, 7u), vec2u(1108837439u, 0u),
  vec2u(2736686638u, 7u), vec2u(1663026737u, 4u), vec2u(2286030990u, 3u), vec2u(2458132764u, 1u),
  vec2u(1381078321u, 4u), vec2u(3255862305u, 7u), vec2u(1662703473u, 4u), vec2u(1671089713u, 4u),
  vec2u(2736309806u, 3u), vec2u(1108854319u, 0u), vec2u(2472068654u, 5u), vec2u(1381484079u, 4u),
  vec2u(3775333438u, 3u), vec2u(138547359u, 1u), vec2u(2736309809u, 3u), vec2u(353945137u, 1u),
  vec2u(2874852913u, 2u), vec2u(1654794801u, 4u), vec2u(138553905u, 1u), vec2u(3257016863u, 7u),
  vec2u(2738546222u, 3u), vec2u(2286031044u, 3u), vec2u(3292807726u, 7u), vec2u(2734952735u, 3u),
  vec2u(301246856u, 2u), vec2u(2735225919u, 3u), vec2u(2736227404u, 3u), vec2u(2216829471u, 0u),
  vec2u(2736211502u, 3u), vec2u(2433697326u, 1u),
);

const BG = vec3f(0.043, 0.04, 0.036);
const INK = vec3f(0.91, 0.87, 0.78);
const DIM = vec3f(0.46, 0.44, 0.41);
const HOT = vec3f(1.0, 0.38, 0.2);
const SIGNAL = vec3f(1.0, 0.72, 0.36);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let o = vec2f(17.0, 41.0);
  return mix(mix(hash21(i + o), hash21(i + o + vec2f(1.0, 0.0)), u.x), mix(hash21(i + o + vec2f(0.0, 1.0)), hash21(i + o + vec2f(1.0, 1.0)), u.x), u.y);
}

fn fbm(p: vec2f) -> f32 {
  var a = 0.5;
  var q = p;
  var s = 0.0;
  for (var i = 0; i < 4; i++) {
    s += a * vnoise(q);
    q = mat2x2f(1.6, 1.2, -1.2, 1.6) * q + vec2f(3.1, 1.7);
    a *= 0.5;
  }
  return s;
}

/// Whether dot (c, r) of glyph g is lit.
fn lit(g: i32, c: i32, r: i32) -> bool {
  let b = u32(r * 5 + c);
  let w = FONT[g];
  if (b < 32u) { return ((w.x >> b) & 1u) == 1u; }
  return ((w.y >> (b - 32u)) & 1u) == 1u;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = view.time;
  let rows = view.cfg.x;
  // Cells are 6 dots wide and 9 tall: the 5 x 7 glyph and its spacing.
  let cellH = 1.0 / rows;
  let cellW = cellH * 6.0 / 9.0;
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let cell = vec2f(floor(x.x / cellW), floor((1.0 - x.y) / cellH));
  let c = vec2f((cell.x + 0.5) * cellW, 1.0 - (cell.y + 0.5) * cellH);
  let h = hash21(cell * 0.73 + vec2f(9.0, 23.0));

  // The tide: warped noise drifting slowly up and to the left.
  let q = c * vec2f(2.0, 2.4);
  let warp = vec2f(fbm(q * 0.7 + vec2f(t * 0.035, -t * 0.02)), fbm(q * 0.7 + vec2f(5.2, 1.3) - vec2f(t * 0.02, t * 0.03)));
  var dens = fbm(q + 2.2 * warp + vec2f(-t * 0.05, t * 0.03));
  dens = smoothstep(0.22, 0.78, dens);

  // A calm field lower left for the headline: on a wide screen a soft
  // corner, on a tall one the bottom of the screen.
  let wide = smoothstep(0.9, 1.4, view.aspect);
  let corner = vec2f(0.0, 0.0);
  let dq = (c - corner) / vec2f(mix(1.6, view.aspect * 0.5, wide), mix(0.4, 0.5, wide));
  dens *= mix(0.15, 1.0, smoothstep(0.6, 1.05, length(dq)));

  // The hand lifts the ink beneath it.
  let dp = c - view.ptr.xy;
  dens = clamp(dens + 0.45 * view.ptr.z * exp(-dot(dp, dp) / 0.012), 0.0, 1.0);

  // Waves: a ring that grows and fades from each origin.
  var wave = 0.0;
  for (var i = 0; i < 8; i++) {
    let w = view.rings[i];
    let age = t - w.z;
    if (age < 0.0 || age > 3.5 || w.w <= 0.0) { continue; }
    let r = age * 0.42;
    let d = length(c - w.xy) - r;
    let band = exp(-d * d / (0.0025 + 0.004 * age));
    wave += band * w.w * exp(-age * 0.8);
  }

  // Which character: the tide's shade, dithered by cell so the steps do not
  // band; where a wave passes, a letter or digit that changes fast.
  var g = i32(clamp(floor(dens * 9.6 + (h - 0.5) * 0.9), 0.0, 9.0));
  var ink = mix(DIM, INK, smoothstep(0.1, 0.75, dens));
  ink = mix(ink, HOT, smoothstep(0.72, 0.97, dens) * view.cfg.y);
  let scramble = wave > 0.1 + 0.35 * h;
  if (scramble) {
    let tick = floor(t * (14.0 + 10.0 * h) + h * 7.0);
    g = 10 + i32(floor(hash21(cell * 1.37 + vec2f(tick * 0.123, 61.0 + tick * 0.071)) * 35.99));
    ink = mix(INK * 1.05, SIGNAL, view.cfg.y * smoothstep(0.2, 0.7, wave));
  }

  // The dot this pixel is in: glyph dots are columns 0..4 starting half a
  // dot in, rows 0..6 starting one dot down.
  let local = vec2f((x.x / cellW - cell.x) * 6.0, ((1.0 - x.y) / cellH - cell.y) * 9.0);
  let dc = floor(local - vec2f(0.5, 1.0));
  let inGlyph = dc.x >= 0.0 && dc.x < 5.0 && dc.y >= 0.0 && dc.y < 7.0;
  let f = local - vec2f(0.5, 1.0) - dc - 0.5;
  let dotPx = cellH / 9.0 * view.res.y;
  let rad = 0.36;
  let cover = 1.0 - smoothstep(rad - 0.7 / dotPx, rad + 0.7 / dotPx, length(f));

  var col = BG;
  if (inGlyph) {
    let on = lit(g, i32(dc.x), i32(dc.y));
    // Unlit dots show faintly, like a display at rest.
    col = mix(col, vec3f(0.1, 0.095, 0.088), cover);
    if (on) {
      let bright = select(mix(0.7, 1.05, dens), 1.1, scramble);
      col = mix(col, ink * bright, cover);
    }
  }
  // A soft glow round busy cells and waves.
  col += ink * (0.035 * dens + 0.06 * min(wave, 1.0));

  let e = uv * (1.0 - uv);
  col *= mix(0.72, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

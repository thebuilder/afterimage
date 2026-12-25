// The state of a flip dot board: one texel per disc. For every disc this
// decides whether its coloured face should show and turns it that way. A slow
// tide of warped noise flows over the board as a halftone, sparse ivory at
// its edge and solid coral at its heart. Behind a wave the discs clear and
// spell out a line of words for a moment, then the tide takes them back.
import { hash21 } from "../../shaders/common.wgsl";

struct Sim {
  size: vec2f,
  time: f32,
  dt: f32,
  calm: vec4f,              // centre x, y and radii of the quiet field
  heart: vec4f,             // where the tide always gathers x, y, reach, _
  ptr: vec4f,               // hand on the board x, y, presence, colour
  rings: array<vec4f, 8>,   // wave origin x, y, start time, strength
}
@group(0) @binding(0) var<uniform> sim: Sim;
@group(0) @binding(1) var prev: texture_2d<f32>;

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

/// The words the waves leave, as glyph numbers.
const WORDS = array<u32, 56>(
  14u, 31u, 14u, 27u, 34u, 0u, 32u, 10u, 31u, 14u, 0u, 21u, 14u, 10u, 31u, 14u, 28u, 0u, 10u, 0u, 32u, 24u, 27u, 13u, 0u, 10u, 23u, 13u, 0u, 29u, 17u, 14u, 0u, 23u, 14u, 33u, 29u, 0u, 24u, 23u, 14u, 0u, 29u, 10u, 20u, 14u, 28u, 0u, 18u, 29u, 0u, 11u, 10u, 12u, 20u, 0u,
);
const SPEED = 24.0;   // dots a second a wave travels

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

/// An ordered 8 x 8 threshold, 0..1.
fn bayer(p: vec2u) -> f32 {
  var v = 0u;
  var x = p.x ^ p.y;
  var y = p.y;
  for (var i = 0u; i < 3u; i++) {
    v = (v << 2u) | ((x & 1u) << 1u) | (y & 1u);
    x = x >> 1u;
    y = y >> 1u;
  }
  return (f32(v) + 0.5) / 64.0;
}

/// Whether dot (c, r) of glyph g is lit.
fn lit(g: u32, c: u32, r: u32) -> bool {
  let b = r * 5u + c;
  let w = FONT[g];
  if (b < 32u) { return ((w.x >> b) & 1u) == 1u; }
  return ((w.y >> (b - 32u)) & 1u) == 1u;
}

@fragment fn fs_main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
  let at = vec2i(pos.xy);
  let was = textureLoad(prev, at, 0);
  // Texel rows run up the board; characters read down it.
  let dot2 = vec2f(f32(at.x), sim.size.y - 1.0 - f32(at.y));
  let cell = floor(dot2 / vec2f(6.0, 9.0));
  let d = dot2 - cell * vec2f(6.0, 9.0);
  let c = vec2f((cell.x + 0.5) * 6.0, sim.size.y - (cell.y + 0.5) * 9.0);
  let h = hash21(cell * 0.73 + vec2f(9.0, 23.0));
  // The board is driven column by column, so a character turns over from
  // left to right.
  let t = sim.time - d.x * 0.028 - d.y * 0.006;

  // The tide: warped noise drifting slowly up and to the left. Each disc
  // looks at it about three times a second, in its own moment.
  let own = hash21(dot2 * 0.37 + vec2f(3.0, 71.0));
  let tq = (floor(sim.time * 3.0 + own) - own) / 3.0;
  let q = vec2f(dot2.x, sim.size.y - dot2.y) * 0.029;
  let warp = vec2f(fbm(q * 0.7 + vec2f(tq * 0.05, -tq * 0.03)), fbm(q * 0.7 + vec2f(5.2, 1.3) - vec2f(tq * 0.03, tq * 0.045)));
  var dens = smoothstep(0.33, 0.60, fbm(q + 2.2 * warp + vec2f(-tq * 0.09, tq * 0.05)));
  // It always gathers somewhere near the middle of the view.
  let hd = (vec2f(dot2.x, sim.size.y - dot2.y) - sim.heart.xy) / sim.heart.z;
  dens = max(dens, smoothstep(0.30, 0.52, fbm(q + 2.2 * warp + vec2f(-tq * 0.09, tq * 0.05)) + 0.17 * exp(-dot(hd, hd)) - 0.06));
  // A calm field where the headline sits.
  dens *= smoothstep(0.55, 1.15, length((vec2f(dot2.x, sim.size.y - dot2.y) - sim.calm.xy) / sim.calm.zw));

  // The hand turns the discs beneath it at once.
  let dp = dot2 + 0.5 - vec2f(sim.ptr.x, sim.size.y - sim.ptr.y);
  let hand = sim.ptr.z * exp(-dot(dp, dp) / 34.0);

  // Waves: a front that runs out from each origin and what it leaves behind.
  var wave = 0.0;
  var fresh = 99.0;
  for (var i = 0; i < 8; i++) {
    let w = sim.rings[i];
    let age = t - w.z;
    if (age < 0.0 || age > 5.0 || w.w <= 0.0) { continue; }
    let since = age - length(c - w.xy) / SPEED;
    if (since < 0.0) { continue; }
    let force = w.w * exp(-since * 0.75) * exp(-(age - since) * 0.55);
    // Only the first wave to arrive shuffles; the words then stand still.
    if (force > 0.26) { fresh = select(99.0, since, fresh > 98.0 && wave <= 0.26); }
    wave = max(wave, force);
  }

  // The halftone of the tide, through an ordered 8 x 8 screen.
  let screen = bayer(vec2u(dot2));
  var on = dens > 0.06 + 0.9 * screen;
  var hue = select(0.0, 1.0, dens > 0.56 + 0.3 * fract(screen * 7.3)) * sim.ptr.w;
  // Behind a wave, one quick shuffle and then a letter of the words.
  if (wave > 0.26 + 0.12 * h) {
    let n = i32(cell.x) + i32(cell.y) * 23;
    var g = WORDS[u32(((n % 56) + 56) % 56)];
    if (fresh < 0.40) { g = 10u + u32(hash21(cell * 1.37 + floor(t * 5.0) * 0.123) * 25.99); }
    hue = 2.0 * sim.ptr.w;
    on = d.x < 5.0 && d.y >= 1.0 && d.y < 8.0 && lit(g, min(u32(d.x), 4u), u32(clamp(d.y - 1.0, 0.0, 6.0)));
  }
  if (hand > 0.35 + 0.3 * hash21(dot2 * 1.31)) { on = true; hue = 2.0 * sim.ptr.w; }

  // A disc has one colour at a time: to change to or from the colour of the
  // words it turns away first.
  if (on && was.x > 0.35 && (was.y > 1.5) != (hue > 1.5)) { on = false; }

  // Each magnet has its own strength, so no two discs turn quite together.
  let rate = sim.dt * (4.6 + 3.0 * hash21(dot2 + 7.7));
  let turn = clamp(was.x + select(-rate, rate, on), 0.0, 1.0);
  // Colour changes only while the coloured face is turned away.
  let tint = select(was.y, hue, on && was.x < 0.35);
  return vec4f(turn, tint, 0.0, 1.0);
}

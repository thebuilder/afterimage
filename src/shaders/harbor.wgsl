// Lowlight Harbor: a pixel-art harbour at dusk. A town climbs the hill behind
// the quay, the lighthouse turns on its rock, the water mirrors all of it, and
// every pixel is dithered onto a sixteen-colour palette that can be swapped by
// index.
import { hash11 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  palette: f32,
  rows: f32,
  beam: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

// Slot order is shared across palettes: 0-10 a dark-to-light ramp, 11-14 water, 15 lamp.
const DUSK = array<vec3f, 16>(
  vec3f(0.051, 0.043, 0.118),
  vec3f(0.106, 0.086, 0.212),
  vec3f(0.173, 0.129, 0.322),
  vec3f(0.267, 0.188, 0.431),
  vec3f(0.404, 0.251, 0.498),
  vec3f(0.573, 0.302, 0.525),
  vec3f(0.761, 0.357, 0.490),
  vec3f(0.910, 0.463, 0.435),
  vec3f(1.000, 0.627, 0.443),
  vec3f(1.000, 0.788, 0.541),
  vec3f(1.000, 0.945, 0.788),
  vec3f(0.094, 0.165, 0.290),
  vec3f(0.141, 0.275, 0.420),
  vec3f(0.239, 0.435, 0.561),
  vec3f(0.561, 0.714, 0.769),
  vec3f(1.000, 0.875, 0.478),
);
const FROST = array<vec3f, 16>(
  vec3f(0.027, 0.051, 0.078),
  vec3f(0.059, 0.114, 0.169),
  vec3f(0.090, 0.188, 0.290),
  vec3f(0.122, 0.290, 0.400),
  vec3f(0.184, 0.416, 0.502),
  vec3f(0.290, 0.549, 0.588),
  vec3f(0.435, 0.690, 0.659),
  vec3f(0.624, 0.816, 0.706),
  vec3f(0.788, 0.902, 0.753),
  vec3f(0.910, 0.957, 0.847),
  vec3f(1.000, 1.000, 1.000),
  vec3f(0.047, 0.102, 0.180),
  vec3f(0.075, 0.204, 0.329),
  vec3f(0.114, 0.353, 0.478),
  vec3f(0.561, 0.827, 0.878),
  vec3f(0.961, 0.969, 0.659),
);
const EMBER = array<vec3f, 16>(
  vec3f(0.071, 0.031, 0.024),
  vec3f(0.149, 0.063, 0.031),
  vec3f(0.239, 0.090, 0.043),
  vec3f(0.345, 0.125, 0.055),
  vec3f(0.478, 0.173, 0.063),
  vec3f(0.627, 0.227, 0.071),
  vec3f(0.776, 0.306, 0.078),
  vec3f(0.894, 0.416, 0.110),
  vec3f(0.973, 0.565, 0.173),
  vec3f(1.000, 0.753, 0.290),
  vec3f(1.000, 0.941, 0.690),
  vec3f(0.102, 0.055, 0.078),
  vec3f(0.180, 0.086, 0.125),
  vec3f(0.290, 0.141, 0.188),
  vec3f(0.722, 0.541, 0.439),
  vec3f(1.000, 0.949, 0.478),
);

const H: f32 = 0.34;

var<private> A: f32;
var<private> PU: f32;
var<private> LX: f32;
var<private> Y0: f32;
var<private> Y1: f32;
var<private> MOON: vec2f;
var<private> LAMP: vec2f;
var<private> ROT: f32;
var<private> T: f32;
var<private> PAR: f32;

fn h2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }

fn n1(x: f32) -> f32 {
  let i = floor(x);
  var f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), f);
}

fn fbm(x0: f32) -> f32 {
  var v = 0.0;
  var a = 0.5;
  var x = x0;
  for (var i = 0; i < 5; i++) {
    v += a * n1(x);
    x = x * 2.03 + 11.7;
    a *= 0.5;
  }
  return v;
}

fn layerH(i: i32, x: f32) -> f32 {
  if (i == 0) { return H + 0.05 + 0.34 * pow(fbm(x * 1.7 + 3.0), 1.5); }
  if (i == 1) { return H + 0.02 + 0.19 * fbm(x * 3.0 + 19.0); }
  return H - 0.002 + 0.09 * fbm(x * 6.5 + 41.0);
}

/// The rock the lighthouse stands on: ledges, not a cone.
fn rockH(x: f32) -> f32 {
  let u = (x - LX) / 0.135;
  let m = max(0.0, 1.0 - abs(u));
  let step1 = floor(m * 5.0 + 0.9 * n1(x * 46.0)) / 5.0;
  return H - 0.012 + 0.072 * smoothstep(0.0, 0.62, m) * mix(1.0, clamp(step1, 0.0, 1.0), 0.45) + 0.014 * n1(x * 95.0) * smoothstep(0.0, 0.2, m);
}

/// Height of the hill the town is built on.
fn hillH(x: f32) -> f32 {
  let u = (x - A * 0.80) / 0.42;
  return H + 0.030 + 0.150 * exp(-u * u * 2.0) + 0.006 * n1(x * 40.0);
}

/// One row of houses standing on `foot`. Returns the colour and whether it is
/// there. `dim` pushes the row back into the evening.
fn houses(q: vec2f, foot: f32, w: f32, tall: f32, seed: f32, dim: i32) -> vec4f {
  let k = floor(q.x / w);
  let h = hash11(k * 3.7 + seed);
  let h2 = hash11(k * 7.9 + seed + 5.0);
  // Some plots are left empty, for trees and stairs.
  if (h2 < 0.10) { return vec4f(0.0); }
  let u = (fract(q.x / w) - 0.5) * w;
  let half = w * (0.36 + 0.13 * h2);
  let y = q.y - foot;
  let wall = tall * (0.55 + 0.65 * h);
  let roof = half * (0.75 + 0.6 * h2);
  // Gable to the water, or eaves to it.
  let gable = h2 > 0.45;
  let top = wall + select(roof * 0.62 * step(abs(u), half * 1.05), roof * clamp(1.0 - abs(u) / half, 0.0, 1.0), gable);
  // A chimney.
  let cu = abs(u - half * (0.45 - 0.9 * fract(h * 9.0)));
  if (y >= top && y < wall + roof * 0.85 && cu < PU * 1.6 && y > 0.0) { return vec4f(DUSK[1 + dim], 1.0); }
  if (y < -0.04 || y >= top || abs(u) > half * select(1.05, 1.0, y < wall)) { return vec4f(0.0); }
  if (y > wall) {
    // The roof: two slopes, the one toward the moon a step lighter, tiled.
    let lit = select(0, 1, u * sign(MOON.x - q.x) > 0.0 || !gable);
    let tile = select(0, 1, (floor(y / PU) % 3.0) < 1.0);
    return vec4f(DUSK[1 + dim + lit * (1 - tile * lit)], 1.0);
  }
  var c = mix(DUSK[3 + dim], DUSK[4 + dim], step(0.55, h));
  if (h > 0.80) { c = DUSK[5]; }
  // The side away from the moon, and the shade under the eaves.
  if (u * sign(MOON.x - q.x) < -half * 0.45) { c = mix(c, DUSK[2], 0.6); }
  if (wall - y < PU * 1.5) { c = DUSK[2]; }
  // Windows, two or three to a floor, most of them lit.
  let cols = floor(half * 2.0 / (PU * 6.0));
  let gx = (u + half) / (half * 2.0) * max(cols, 2.0);
  let gy = y / (PU * 9.0);
  let fx = abs(fract(gx) - 0.5) * half * 2.0 / max(cols, 2.0);
  let fy = abs(fract(gy) - 0.5) * PU * 9.0;
  if (fx < PU * 1.3 && fy < PU * 2.1 && gy > 0.15 && gy < floor(wall / (PU * 9.0))) {
    let room1 = hash11(k * 31.0 + floor(gx) * 7.0 + floor(gy) * 13.0 + seed);
    // Now and then somebody turns a light on or off.
    let day = step(0.30, fract(room1 * 17.0 + floor(T * 0.05 + room1 * 9.0) * 0.37));
    c = mix(DUSK[1], select(DUSK[9], DUSK[15], room1 > 0.5), day);
    if (fx > PU * 0.4 && day < 0.5) { c = DUSK[2]; }
  }
  return vec4f(c, 1.0);
}

/// How far behind the lamp the church stands.
const CHURCH: f32 = 0.20;

/// The light of the two opposed beams at a point, seen side on. They turn on
/// the lamp's vertical axis: each one's screen length is the sine of its
/// heading, so it shrinks to a flare as it swings toward the viewer and back
/// out the other side. `far` is how far behind the lamp the thing standing at
/// this pixel is; a beam deeper than that is hidden by it.
fn beams(q: vec2f, far: f32) -> f32 {
  let v = q - LAMP;
  var light = 0.0;
  for (var k = 0; k < 2; k++) {
    let th = ROT + f32(k) * 3.14159265;
    let sx = sin(th);
    let facing = cos(th);
    let reach = abs(sx);
    let bd = normalize(vec2f(sign(sx + 1e-4), 0.045));
    let along = dot(v, bd);
    if (along < 0.0) { continue; }
    let perp = abs(v.x * bd.y - v.y * bd.x);
    let cone = along * (0.13 + 0.18 * (1.0 - reach)) + 0.007;
    let fwd = smoothstep(0.08 + 1.5 * reach, 0.02 + 0.6 * reach, along);
    // The beam on the far side of the tower is dimmer than the one swinging toward us.
    let gain = (0.70 + 0.40 * facing) * params.beam;
    let deep = -facing / max(reach, 0.02) * along;
    let seen = smoothstep(far + 0.03, far - 0.03, deep);
    let beam = smoothstep(cone, cone * 0.45, perp) * fwd * exp(-along * 0.85) * gain * seen;
    let core = smoothstep(cone * 0.3, 0.0, perp) * fwd * exp(-along * 1.6) * gain * seen;
    light += beam * 0.42 + core * 0.45 + step(0.990, h2(floor((q + vec2f(T * 0.01, T * 0.004)) / PU))) * beam * 0.6;
  }
  return clamp(light, 0.0, 1.0);
}

/// How squarely a beam strikes something at `x`, `far` behind the lamp.
fn beamHits(x: f32, far: f32) -> f32 {
  let d = vec2f(x - LX, -far);
  let miss = abs(d.x * cos(ROT) - d.y * sin(ROT)) / length(d);
  return smoothstep(0.45, 0.05, miss) * params.beam;
}

/// Everything above the waterline. The water calls this again at a mirrored point.
fn above(q: vec2f) -> vec3f {
  let t = clamp((q.y - H) / (1.0 - H), 0.0, 1.0);
  var col = mix(DUSK[8], DUSK[6], smoothstep(0.0, 0.18, t));
  col = mix(col, DUSK[4], smoothstep(0.12, 0.42, t));
  col = mix(col, DUSK[2], smoothstep(0.38, 0.75, t));
  col = mix(col, DUSK[1], smoothstep(0.7, 1.0, t));

  // Stars: one hash per art pixel, each on its own twinkle clock.
  let s = h2(floor(q / PU));
  if (s > 0.9945) {
    let tw = 0.5 + 0.5 * sin(T * (1.5 + fract(s * 91.0) * 5.0) + s * 300.0);
    col = mix(col, DUSK[10], tw * smoothstep(H + 0.16, H + 0.5, q.y));
  }

  // Moon, with its seas drawn as a few coarse pixels.
  let md = length(q - MOON);
  col += DUSK[9] * exp(-md * 7.0) * 0.22 + DUSK[10] * exp(-md * 22.0) * 0.25;
  if (md < 0.062) {
    var mc = DUSK[10];
    let mq = (q - MOON) / 0.062;
    let sea = min(min(length(mq - vec2f(-0.30, 0.22)) - 0.30, length(mq - vec2f(0.12, 0.42)) - 0.20), min(length(mq - vec2f(0.28, -0.10)) - 0.24, length(mq - vec2f(-0.12, -0.42)) - 0.17));
    if (sea < 0.0) { mc = DUSK[9]; }
    if (dot(q - MOON, normalize(vec2f(-1.0, -0.6))) > 0.044) { mc = mix(DUSK[9], DUSK[8], 0.5); }
    col = mc;
  }

  // Long clouds, lit from below by what is left of the day and above by the moon.
  let cx = q.x + T * 0.004;
  for (var k = 0; k < 3; k++) {
    let fk = f32(k);
    let mid = H + 0.235 + 0.085 * fk + 0.02 * n1(cx * 1.1 + fk * 9.0);
    let thick = 0.062 * smoothstep(0.50, 0.76, fbm(cx * (1.3 + 0.4 * fk) + fk * 17.0 + 3.0)) * (0.7 + 0.6 * n1(cx * 13.0 + fk));
    let d = q.y - mid;
    if (thick > PU * 2.0 && d > -thick * 0.30 && d < thick) {
      let v = d / max(thick, 1e-4);
      col = mix(mix(DUSK[7], DUSK[8], 0.35 - 0.2 * fk), mix(DUSK[4], DUSK[5], 0.6 - 0.25 * fk), smoothstep(-0.40, 0.35, v));
      if (v > 0.72 && md < 0.45) { col = mix(col, DUSK[8], 0.5); }
    }
  }

  // A shooting star every nine seconds, from a hashed start and heading, and
  // one from wherever you touch the sky.
  for (var k = 0; k < 2; k++) {
    let cyc = floor(T / 9.0);
    var age = T - cyc * 9.0;
    var st = vec2f(A * (0.3 + 0.6 * hash11(cyc * 3.1)), 0.8 + 0.15 * hash11(cyc * 5.7));
    var seed = cyc;
    if (k == 1) {
      age = params.tap.z;
      st = vec2f(params.tap.x * A, 1.0 - params.tap.y);
      seed = params.tap.w + 40.0;
      if (st.y < H + 0.12) { continue; }
    }
    if (age > 1.4) { continue; }
    let ang = select(-0.45 - 0.3 * hash11(seed), 3.14159 + 0.45 + 0.3 * hash11(seed), hash11(seed * 9.3) < 0.5);
    let d = vec2f(cos(ang), sin(ang));
    let head = st + d * age * 0.75;
    let tail = head - d * min(age, 0.35) * 0.75;
    let pa = q - tail;
    let ba = head - tail;
    let hh = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    if (length(pa - ba * hh) < PU * 0.95) {
      col = mix(col, DUSK[10], clamp(hh * (1.0 - age / 1.4) * 1.6, 0.0, 1.0));
    }
  }

  // Three ridgelines, far to near. Their flanks are cut by gullies that run
  // down from the crest, so one side of each catches the moon.
  for (var i = 0; i < 3; i++) {
    let fi = f32(i);
    let x = q.x + PAR * (0.015 + 0.035 * fi);
    let hy = layerH(i, x);
    if (q.y < hy) {
      let down = hy - q.y;
      let run = 1.0 - 0.45 * n1(x * 9.0 + fi * 5.0);
      let a = layerH(i, x + down * run);
      let b = layerH(i, x - down * run);
      let face = (a - b) / max(down, PU * 2.0) * sign(MOON.x - q.x) * -1.0;
      var dark = DUSK[2];
      var light = DUSK[3];
      var fogA = 0.20;
      if (i == 0) { dark = DUSK[4]; light = mix(DUSK[5], DUSK[6], 0.35); fogA = 0.60; }
      if (i == 1) { dark = DUSK[3]; light = DUSK[4]; fogA = 0.38; }
      var lc = mix(dark, light, smoothstep(-0.25, 0.55, face + 0.5 * (n1(x * 60.0 + down * 30.0) - 0.5)));
      // The last of the snow on the far tops.
      if (i == 0) { lc = mix(lc, DUSK[8], 0.75 * smoothstep(0.17, 0.27, q.y - H + 0.05 * (n1(x * 38.0) - 0.5)) * smoothstep(-0.1, 0.35, face)); }
      let fog = (1.0 - smoothstep(H, H + 0.10 + 0.05 * (2.0 - fi), q.y)) * fogA;
      col = mix(lc, DUSK[7], fog);
    }
  }

  // How far behind the lighthouse the thing at this pixel stands, so the beam
  // knows whether it passes in front.
  var far = 1e3;

  // The town: a wooded hill, two rows of houses up it, a church, and the quay.
  let tx = q.x + PAR * 0.10;
  let tq = vec2f(tx, q.y);
  let hill = hillH(tx);
  if (tx > A * 0.80 - 0.62) {
    if (q.y < hill + 0.010 * n1(tx * 60.0)) {
      col = mix(DUSK[1], DUSK[2], step(0.62, n1(tx * 70.0 + q.y * 190.0)) * step(0.0, hill - q.y));
      far = CHURCH + 0.04;
    }
    // The church: a square tower with a clock, and a spire.
    let ch = (tx - (A * 0.80 - 0.155)) / 1.45;
    let cb = hillH(A * 0.80 - 0.155) - 0.01;
    let cyy = (q.y - cb) / 1.35;
    let onSpire = cyy >= 0.088 && abs(ch) < 0.0145 * (1.0 - (cyy - 0.088) / 0.085);
    let onVane = cyy >= 0.165 && cyy < 0.186 && abs(ch) < PU * 0.5;
    let onTower = abs(ch) < 0.0125 && cyy > 0.0 && cyy < 0.088;
    if (onTower) {
      col = select(DUSK[4], DUSK[5], ch * sign(MOON.x - q.x) > 0.0);
      if (length(vec2f(ch, cyy - 0.070)) < 0.0062) { col = DUSK[9]; }
      if (abs(ch) < PU * 0.9 && cyy > 0.030 && cyy < 0.045) { col = DUSK[15]; }
      if (cyy > 0.084) { col = DUSK[2]; }
    }
    if (onSpire) { col = select(DUSK[1], DUSK[3], ch * sign(MOON.x - q.x) > 0.0); }
    if (onVane) { col = DUSK[9]; }
    if (onTower || onSpire || onVane) {
      far = CHURCH;
      // The beam strikes the church as it swings past, its near side most.
      let near = (tx - (A * 0.80 - 0.155)) * sign(LX - tx) > PU * 0.4;
      let clock = length(vec2f(ch, cyy - 0.070)) < 0.0062;
      // It comes up through the dither, never through the colour of the sky.
      let hit = beamHits(tx, CHURCH) * smoothstep(0.17, 0.05, abs(q.y - LAMP.y));
      if (near && !clock && !onVane && hit > bayer4(floor(q / PU)) * 0.85 + 0.08) { col = DUSK[select(7, 9, onTower)]; }
    }
    let span = smoothstep(0.40, 0.36, abs(tx - A * 0.80));
    if (span > 0.5) {
      let up1 = houses(tq + vec2f(0.013, 0.0), H + 0.082 + 0.052 * exp(-pow((tx - A * 0.80) / 0.20, 2.0)), 0.064, 0.050, 3.0, 1);
      if (up1.a > 0.5 && q.y > H + 0.03) { col = mix(up1.rgb, DUSK[5], 0.10); far = 0.16; }
    }
    if (abs(tx - A * 0.80) < 0.50) {
      let down1 = houses(tq, H + 0.016, 0.082, 0.078, 11.0, 0);
      if (down1.a > 0.5) { col = down1.rgb; far = 0.12; }
    }
    // The quay wall, its lamps, and what is moored there.
    if (q.y < H + 0.017 && abs(tx - A * 0.80) < 0.56) {
      col = mix(DUSK[2], DUSK[1], step(0.5, fract(q.y / PU * 0.25 + floor(tx / (PU * 7.0)) * 0.5)));
      if (q.y > H + 0.0135) { col = DUSK[4]; }
    }
    let lk = round(tx / 0.115);
    let lx = tx - lk * 0.115;
    if (abs(lk * 0.115 - A * 0.80) < 0.56) {
      if (abs(lx) < PU * 0.55 && q.y > H + 0.017 && q.y < H + 0.050) { col = DUSK[0]; }
      let bulb = length(vec2f(lx, q.y - H - 0.053));
      if (bulb < PU * 1.6) { col = DUSK[10]; }
      col += DUSK[15] * exp(-bulb * 85.0) * 0.32;
    }
    // Fishing boats: hull, wheelhouse, mast and stays, riding the swell.
    let bk = round((tx - 0.03) / 0.150);
    let bh = hash11(bk * 5.3 + 2.0);
    let bxx = tx - 0.03 - bk * 0.150 - (bh - 0.5) * 0.05;
    let sway = floor(sin(T * 1.1 + bk * 2.0) * 1.2) * PU;
    let by2 = q.y - H - sway;
    if (abs(bk * 0.150 + 0.03 - A * 0.80) < 0.47) {
      if (by2 < 0.017 && by2 > -0.01 && abs(bxx) < 0.031 + by2 * 0.6) {
        col = select(DUSK[0], select(DUSK[6], DUSK[13], bh > 0.5), by2 > 0.006);
        if (by2 > 0.0135) { col = DUSK[9]; }
      }
      if (by2 >= 0.017 && by2 < 0.033 && abs(bxx + 0.012) < 0.0085) {
        col = DUSK[8];
        if (by2 > 0.022 && by2 < 0.028) { col = DUSK[1]; }
        if (by2 > 0.030) { col = DUSK[5]; }
      }
      let mast = 0.075 + 0.03 * bh;
      if (by2 >= 0.017 && by2 < mast && abs(bxx - 0.006) < PU * 0.55) { col = DUSK[0]; }
      let stay = abs(abs(bxx - 0.006) - (mast - by2) * 0.40);
      if (by2 >= 0.017 && by2 < mast && stay < PU * 0.45 && abs(bxx) < 0.031) { col = mix(col, DUSK[1], 0.55); }
    }
  }

  // The lamp stands nearer than the town, so its beam lies over roofs and
  // spire, and only slips behind them while it points out the back.
  // A dark wall drowns only in the bright of it; through the haze round it, and
  // through a beam that is fading, it keeps its shape.
  let lit = beams(q, far);
  col = mix(col, DUSK[15], select(lit, lit * mix(0.35, 1.15, smoothstep(0.14, 0.45, lit)), far < 100.0));

  // The rock, in ledges, lit along each edge that faces the moon.
  let rock = rockH(q.x);
  if (q.y < rock && abs(q.x - LX) < 0.135) {
    let grain = n1(q.x * 62.0 + floor(q.y / (PU * 3.0)) * 3.1);
    var ic = select(DUSK[0], DUSK[1], grain > 0.42);
    if (grain > 0.74 && q.x > LX - 0.02) { ic = DUSK[2]; }
    let edge = rockH(q.x + PU * 1.5);
    if (rock - q.y < PU * 1.6 && edge < rock + PU) { ic = select(DUSK[3], DUSK[5], q.x > LX); }
    // Weed, and white water where the swell breaks on it.
    let wash = H + 0.002 + 0.0035 * sin(T * 1.2 + q.x * 60.0) + 0.005 * n1(q.x * 90.0 + T * 0.7);
    if (q.y < wash) { ic = select(DUSK[14], DUSK[9], n1(q.x * 70.0 + T) > 0.62); }
    col = ic;
  }

  // The keeper's cottage beside the tower.
  let side = sign(MOON.x - LX);
  let hq = vec2f(q.x - LX - 0.046, q.y - Y0 + 0.012);
  if (hq.y > -0.02 && hq.y < 0.020 && abs(hq.x) < 0.021) {
    col = select(DUSK[5], DUSK[7], hq.x * side > -0.008);
    if (abs(hq.x + 0.009) < PU * 1.4 && abs(hq.y - 0.009) < PU * 1.6) { col = DUSK[15]; }
    if (abs(hq.x - 0.007) < PU * 1.5 && hq.y < 0.013) { col = DUSK[1]; }
  }
  if (hq.y >= 0.020 && hq.y < 0.035 && abs(hq.x) < 0.024 - (hq.y - 0.020) * 0.75) { col = select(DUSK[1], DUSK[3], hq.x * side > 0.0 || (floor(hq.y / PU) % 2.0) < 1.0); }
  if (abs(hq.x - 0.012) < PU * 1.4 && hq.y >= 0.026 && hq.y < 0.043) { col = DUSK[2]; }

  // The lighthouse: a tapering tower in bands, rounded by four tones, with its
  // gallery, lantern room and dome.
  let ax = q.x - LX;
  if (q.y > Y0 - 0.02 && q.y < Y1) {
    let f = (q.y - Y0) / (Y1 - Y0);
    // It flares toward its foot, like the trunk of a tree.
    let hw = mix(0.0165, 0.0115, smoothstep(0.0, 0.8, f)) + 0.0085 * exp(-max(f, 0.0) * 7.0);
    if (abs(ax) < hw) {
      let red = (floor((q.y - Y0 + 0.02) / 0.042) % 2.0) < 1.0;
      let turn = ax * side / hw + (bayer4(floor(q / PU)) - 0.5) * 0.35;
      var ramp4 = array<vec3f, 4>(DUSK[5], DUSK[8], DUSK[9], DUSK[10]);
      if (red) { ramp4 = array<vec3f, 4>(DUSK[3], DUSK[5], DUSK[6], DUSK[7]); }
      let step2 = i32(clamp((turn + 1.0) * 2.0 - 0.25 - 0.9 * smoothstep(0.75, 1.0, turn), 0.0, 3.0));
      var tc = ramp4[step2];
      if (abs(ax + 0.002) < PU * 1.2 && (abs(f - 0.30) < 0.020 || abs(f - 0.56) < 0.018 || abs(f - 0.82) < 0.016)) { tc = DUSK[15]; }
      if (abs(ax) < PU * 2.1 && f > -0.05 && f < 0.085) { tc = DUSK[1]; }
      // The gallery's shade.
      if (Y1 - q.y < PU * 2.5) { tc = DUSK[2]; }
      col = tc;
    }
  }
  if (q.y >= Y1 - PU && q.y < Y1 + 0.006 && abs(ax) < 0.0205) { col = select(DUSK[1], DUSK[4], q.y > Y1 + 0.006 - PU * 1.1); }
  if (q.y >= Y1 + 0.006 && q.y < Y1 + 0.019 && abs(ax) < 0.0205) {
    let post = abs(fract(ax / (PU * 4.0) + 0.5) - 0.5) * 4.0;
    if (post < 0.5 || q.y > Y1 + 0.019 - PU * 1.05) { col = DUSK[1]; }
  }
  if (q.y >= Y1 + 0.006 && q.y < Y1 + 0.038 && abs(ax) < 0.0118) {
    let fl = 0.85 + 0.15 * sin(T * 9.0) * sin(T * 3.7);
    col = mix(DUSK[9], DUSK[15], fl);
    if (length(vec2f(ax, q.y - LAMP.y)) < 0.0062) { col = DUSK[10]; }
    let bar = abs(fract(ax / 0.0079 + 0.5) - 0.5) * 0.0079;
    if (bar < PU * 0.45 && abs(ax) > PU) { col = DUSK[2]; }
  }
  let ry = q.y - (Y1 + 0.038);
  if (ry >= 0.0 && ry < 0.019 && abs(ax) < 0.0148 * sqrt(max(1.0 - ry * ry / (0.019 * 0.019), 0.0)) + PU * 0.3) {
    col = select(DUSK[3], DUSK[5], ax * side > 0.003);
    if (ax * side < -0.005) { col = DUSK[1]; }
  }
  if (ry >= 0.018 && ry < 0.032 && abs(ax) < PU * 0.55) { col = DUSK[1]; }

  // The lamp's glare lies over tower and dome when a beam points at you.
  let flash = pow(max(cos(ROT), cos(ROT + 3.14159265)), 24.0) * params.beam;
  col += DUSK[15] * exp(-length(q - LAMP) * mix(40.0, 17.0, flash)) * (0.62 + 0.6 * flash);
  return col;
}

fn ring(q: vec2f, c: vec2f, age: f32, strength: f32) -> f32 {
  // Squashed vertically: rings on water seen at a low angle.
  let r = length(vec2f(q.x - c.x, (q.y - c.y) * 3.2));
  let r0 = age * 0.15 * strength;
  let w = exp(-pow((r - r0) / 0.0075, 2.0)) + 0.6 * exp(-pow((r - r0 * 0.6) / 0.006, 2.0));
  return w * exp(-age * 0.75) * strength;
}

fn bayer2(a0: vec2f) -> f32 {
  let a = floor(a0);
  return fract(dot(a, vec2f(0.5, a.y * 0.75)));
}
fn bayer4(a: vec2f) -> f32 { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  // One art pixel is `ps` screen pixels; every coordinate below is in art pixels.
  let ps = max(1.0, params.res.y / params.rows);
  let fragPx = vec2f(uv.x, 1.0 - uv.y) * params.res;
  let cell = floor(fragPx / ps);
  let R = floor(params.res / ps);
  A = R.x / R.y;
  PU = 1.0 / R.y;
  T = params.time;
  let q = (cell + 0.5) / R.y;

  LX = select(A * 0.36, A * 0.25, A < 1.0);
  Y0 = H + 0.062;
  Y1 = Y0 + 0.215;
  LAMP = vec2f(LX, Y1 + 0.021);

  let m = vec2f(params.mouse.x * A, 1.0 - params.mouse.y);
  PAR = params.mouse.x - 0.5;
  MOON = vec2f(A * select(0.77, 0.66, A < 1.0) + sin(T * 0.04) * 0.015 - PAR * 0.008, select(0.76, 0.815, A < 1.0));
  // One full turn of the lamp every twelve seconds.
  ROT = T * 0.5236;

  var col: vec3f;
  if (q.y >= H) {
    col = above(q);
  } else {
    let d = H - q.y;
    let pr = d / H;
    let row = floor(q.y / PU);
    var off = (n1(row * 0.37 + T * 1.4) - 0.5) * 0.022 * (0.25 + pr * 1.6);
    var rb = 0.0;

    // Ambient rings where fish break the surface, four overlapping clocks.
    for (var i = 0; i < 4; i++) {
      let fi = f32(i);
      let period = 3.6 + fi * 0.7;
      let k = floor((T + fi * 1.3) / period);
      let age = T + fi * 1.3 - k * period;
      let c = vec2f(hash11(k * 7.1 + fi) * A, H * (0.15 + 0.7 * hash11(k * 3.3 + fi * 5.0)));
      let w = ring(q, c, age, 0.5);
      off += w * 0.012;
      rb += w;
    }
    // The hand stirs the water it hovers over, and a tap drops a stone in it.
    if (m.y < H && params.hand.x > 0.01) {
      for (var j = 0; j < 2; j++) {
        let age = fract(T * 0.8 + f32(j) * 0.5) * 2.5;
        let w = ring(q, m, age, 0.8) * params.hand.x;
        off += w * 0.012;
        rb += w;
      }
    }
    let stone = vec2f(params.tap.x * A, 1.0 - params.tap.y);
    if (stone.y < H && params.tap.z < 5.0) {
      for (var j = 0; j < 3; j++) {
        let w = ring(q, stone, max(params.tap.z - f32(j) * 0.28, 0.0), 1.5) * step(f32(j) * 0.28, params.tap.z);
        off += w * 0.016;
        rb += w;
      }
    }

    let rq = vec2f(q.x + off, H + d * 1.12 + PU * 0.5);
    col = above(rq) * vec3f(0.74, 0.62, 0.86);
    col = mix(col, DUSK[11], smoothstep(0.0, 1.0, pr) * 0.6);
    // Swell: short dashes, longer and further apart toward you, light on the
    // side that leans to the sky and dark behind.
    let lineN = n1(q.x / PU * mix(0.16, 0.045, pr) + row * 5.7 + T * (0.35 + 0.3 * hash11(row)));
    let thisRow = hash11(row * 1.7 + 3.0);
    if (thisRow > 0.45) {
      col = mix(col, mix(DUSK[5], DUSK[12], smoothstep(0.1, 0.8, pr)), 0.55 * smoothstep(0.66, 0.78, lineN));
      col = mix(col, DUSK[1], 0.45 * smoothstep(0.30, 0.20, lineN));
    }
    if (d < PU * 1.2) { col = mix(col, DUSK[8], 0.45); }

    // Moon glitter: a column of sparks that breaks up with distance.
    let gx = abs(q.x + off * 2.0 - MOON.x);
    let gw = 0.016 + pr * 0.06;
    let g = step(0.66, n1(q.x / PU * 0.9 + row * 7.3 + T * 3.5)) * smoothstep(gw, gw * 0.25, gx);
    if (g > 0.45) { col = select(DUSK[9], DUSK[10], h2(vec2f(row, floor(q.x / PU))) > 0.55); }
    col = mix(col, DUSK[8], clamp(rb * 0.55, 0.0, 0.75));

    // A boat crossing on the swell, lantern lit.
    let bx = (T * 0.014) % (A + 0.3) - 0.15 + PAR * 0.06;
    let by = H - 0.085 + floor(sin(T * 1.3) * 1.5) * PU;
    let yy = q.y - by;
    if (yy > 0.0 && yy < 0.011 && abs(q.x - bx) < 0.021 + yy * 1.3) { col = DUSK[0]; }
    if (yy > -PU * 1.5 && yy <= 0.0 && abs(q.x - bx) < 0.026) { col = mix(col, DUSK[0], 0.5); }
    if (abs(q.x - (bx - 0.003)) < PU * 0.6 && yy > 0.011 && yy < 0.06) { col = DUSK[0]; }
    let sy = (yy - 0.016) / 0.04;
    if (sy > 0.0 && sy < 1.0 && q.x > bx - 0.002 && q.x < bx - 0.002 + 0.028 * (1.0 - sy)) { col = DUSK[9] * 0.85; }
    col += DUSK[15] * exp(-length(q - vec2f(bx + 0.019, by + 0.016)) * 90.0) * 1.2;
  }

  col *= 1.0 - 0.35 * dot(uv - 0.5, uv - 0.5);

  // Ordered dither, then snap to the nearest Dusk slot and paint that slot from
  // the chosen palette. Swapping palettes recolours by index, like a sprite.
  let c = col + (bayer4(cell) - 0.5) * 0.07;
  var bdist = 1e9;
  var idx = 0;
  for (var i = 0; i < 16; i++) {
    let e = (c - DUSK[i]) * vec3f(0.9, 1.2, 0.7);
    let dd = dot(e, e);
    if (dd < bdist) { bdist = dd; idx = i; }
  }
  var dusk = DUSK;
  var frost = FROST;
  var ember = EMBER;
  let p = clamp(params.palette, 0.0, 2.0);
  var outc = mix(dusk[idx], frost[idx], clamp(p, 0.0, 1.0));
  outc = mix(outc, ember[idx], clamp(p - 1.0, 0.0, 1.0));
  return vec4f(outc, 1.0);
}

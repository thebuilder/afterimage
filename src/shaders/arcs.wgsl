// Tesla Arc: a coil in a dark hall. The bolts are lines on the plane of the
// coil, and everything else in the room is lit by where they are.
import { centered, filmic, dither, hash11, hash21 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  energy: f32,
  chaos: f32,
  beat: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const ARCS: i32 = 6;
const TAU: f32 = 6.283185307;
/// The toroid: height of its middle, ring radius, tube radius.
const TOP: f32 = 1.78;
const RING: f32 = 0.40;
const TUBE: f32 = 0.155;

struct Bolt {
  a: vec2f,
  b: vec2f,
  power: f32,
  seed: f32,
}
var<private> bolts: array<Bolt, 6>;
/// Light of all the bolts together, and of the ones the hand has called.
var<private> total: f32;

/// 1D noise with straight runs between corners. Lightning has kinks, not
/// curves, so the interpolation stays linear.
fn zig(x: f32) -> f32 {
  let i = floor(x);
  return mix(hash11(i), hash11(i + 1.0), x - i) * 2.0 - 1.0;
}

fn wander(u: f32, seed: f32, t: f32) -> f32 {
  let s = seed * 57.0;
  return zig(u * 4.0 + s - t * 0.9) * 0.50 + zig(u * 10.0 + s * 1.7 + t * 1.7) * 0.27 +
    zig(u * 25.0 + s * 2.3 - t * 3.1) * 0.13 + zig(u * 61.0 + s) * 0.055;
}

/// Light from one channel at a point on the plane: a white-hot thread in a
/// tight blue sheath. `soft` widens it, for the reflection in the wet floor.
fn channel(p: vec2f, a: vec2f, b: vec2f, seed: f32, t: f32, wide: f32, soft: f32) -> vec3f {
  let ab = b - a;
  let len = max(length(ab), 1e-3);
  let dir = ab / len;
  let q = p - a;
  let u = dot(q, dir) / len;
  let v = clamp(u, 0.0, 1.0);
  let side = dot(q, vec2f(-dir.y, dir.x));
  let env = pow(max(sin(v * 3.14159265), 0.0), 0.6);
  let off = wander(v * max(len, 0.6), seed, t) * env * 0.36 * params.chaos * min(len, 1.6);
  let over = max(abs(u - v) * len, 0.0);
  let d = length(vec2f(side - off, over));
  let taper = mix(1.0, wide, v);
  let core = 0.0036 * taper + soft;
  let hot = pow(core / (d + core), 2.6);
  let sheath = exp(-d * (17.0 / (1.0 + soft * 40.0)) / taper);
  return (vec3f(0.92, 0.95, 1.0) * hot * 7.0 / (1.0 + soft * 60.0) + vec3f(0.27, 0.24, 1.0) * sheath * 0.42) * taper;
}

fn lightning(p: vec2f, t: f32, soft: f32, last: i32) -> vec3f {
  var c = vec3f(0.0);
  for (var i = 0; i < last; i++) {
    let k = bolts[i];
    if (k.power < 0.004) { continue; }
    var l = channel(p, k.a, k.b, k.seed, t, 0.7 + max(k.power - 1.0, 0.0) * 0.9, soft);
    // A strike that reaches nothing thins out and dies in the air.
    let full = k.b - k.a;
    if (k.b.y > 0.05 && k.power < 1.05 * params.energy) { l *= mix(0.04, 1.0, smoothstep(1.04, 0.62, dot(p - k.a, full) / max(dot(full, full), 1e-3))); }
    // Two forks leave the main channel and die in the air.
    let dir = k.b - k.a;
    let nrm = vec2f(-dir.y, dir.x) / max(length(dir), 1e-3);
    for (var j = 0; j < 2; j++) {
      let h = hash11(k.seed * 91.0 + f32(j) * 7.7);
      let u = 0.24 + 0.24 * f32(j) + 0.14 * h;
      let env = pow(sin(u * 3.14159265), 0.6);
      let at = k.a + dir * u +
        nrm * wander(u * max(length(dir), 0.6), k.seed, t) * env * 0.36 * params.chaos * min(length(dir), 1.6);
      let s = select(-1.0, 1.0, h > 0.5);
      let end = at + dir * (0.18 + 0.20 * h) + nrm * s * (0.18 + 0.30 * h) * min(length(dir), 1.4);
      l += channel(p, at, end, h * 3.1 + 0.2, t, 0.12, soft) * 0.42;
    }
    c += l * k.power;
  }
  return c;
}

/// Light arriving at a point in the room from every bolt, as three lamps each.
fn lit(pos: vec3f, n: vec3f, r: vec3f, gloss: f32) -> vec3f {
  var d = 0.0;
  var s = 0.0;
  for (var i = 0; i < ARCS; i++) {
    let k = bolts[i];
    for (var j = 0; j < 3; j++) {
      let c = mix(k.a, k.b, 0.12 + 0.38 * f32(j));
      let v = vec3f(c, 0.0) - pos;
      let l2 = dot(v, v) + 0.03;
      let dir = v / sqrt(l2);
      d += k.power * max(dot(n, dir), 0.0) / l2;
      s += k.power * pow(max(dot(r, dir), 0.0), gloss);
    }
  }
  return vec3f(0.30, 0.38, 1.0) * d * 0.16 + vec3f(0.75, 0.82, 1.0) * s;
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  return vnoise(p) * 0.5 + vnoise(p * 2.1 + 7.3) * 0.27 + vnoise(p * 4.3 + 1.9) * 0.15 + vnoise(p * 9.1) * 0.08;
}

fn sdCyl(p: vec3f, r: f32, h: f32, round: f32) -> f32 {
  let q = vec2f(length(p.xz) - r, abs(p.y) - h) + round;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - round;
}

/// Nearest part of the coil and which one: 1 toroid, 2 winding, 3 plinth, 4 primary.
fn coil(p: vec3f) -> vec2f {
  var d = vec2f(length(vec2f(length(p.xz) - RING, p.y - TOP)) - TUBE, 1.0);
  let cap = sdCyl(p - vec3f(0.0, TOP, 0.0), RING, 0.035, 0.02);
  if (cap < d.x) { d = vec2f(cap, 1.0); }
  let w = sdCyl(p - vec3f(0.0, 1.02, 0.0), 0.165, 0.62, 0.004);
  if (w < d.x) { d = vec2f(w, 2.0); }
  let base = sdCyl(p - vec3f(0.0, 0.16, 0.0), 0.66, 0.16, 0.02);
  if (base < d.x) { d = vec2f(base, 3.0); }
  // Primary: a few turns of fat copper pipe sitting on the plinth.
  let rr = length(p.xz);
  let turn = clamp(round((rr - 0.33) / 0.085), 0.0, 3.0);
  let pipe = length(vec2f(rr - 0.33 - turn * 0.085, p.y - 0.355)) - 0.026;
  if (pipe < d.x) { d = vec2f(pipe, 4.0); }
  return d;
}

/// The colour of a spark once it has gone some way through the air.
const LAMP: vec3f = vec3f(0.66, 0.60, 1.0);
/// Half width, depth and height of the hall behind the coil.
const HALL: vec3f = vec3f(5.4, 5.0, 4.9);

/// Light the bolts throw on a surface far away, one lamp to a bolt.
fn wash(pos: vec3f, n: vec3f) -> f32 {
  var d = 0.0;
  for (var i = 0; i < ARCS; i++) {
    let v = vec3f(mix(bolts[i].a, bolts[i].b, 0.5), 0.0) - pos;
    let l2 = dot(v, v) + 0.1;
    d += bolts[i].power * max(dot(v, n), 0.0) / (l2 * sqrt(l2)) * 2.4;
  }
  return d;
}

/// One bay of brick wall: `u` runs along it, `v` up. A tall arched window with
/// iron bars sits between two piers.
/// `slope` is how far the view slides along and up for each step into the wall.
fn brick(u: f32, v: f32, pos: vec3f, n: vec3f, along: vec3f, slope: vec2f, px: f32) -> vec3f {
  let bay = 2.7;
  let x = (fract(u / bay + 0.5) - 0.5) * bay;
  let ax = abs(x);
  // Distance to the window's outline: straight sides, a round head.
  let head = 2.75;
  let half = 0.62;
  let win = select(max(ax - half, 1.05 - v), length(vec2f(ax, v - head)) - half, v > head);
  // Piers stand proud of the wall and catch the light on their edges.
  let pier = 1.0 - smoothstep(0.0, 0.012 + px, abs(ax - 1.13));
  let onPier = step(1.13, ax);

  let course = v / 0.085;
  let row = floor(course);
  let b = vec2f(u / 0.26 + 0.5 * fract(row * 0.5) * 2.0, course);
  let cell = floor(b);
  let f = abs(fract(b) - 0.5);
  let keep = 1.0 - smoothstep(0.012, 0.045, px);
  let joint = smoothstep(0.42 , 0.47, max(f.x * 1.0 + 0.0, f.y * 0.93)) * keep;
  let tone = 0.62 + 0.55 * mix(0.5, hash21(cell), keep) + 0.30 * (fbm(vec2f(u, v) * 1.1) - 0.5);
  var skin = vec3f(0.46, 0.20, 0.13) * tone;
  skin = mix(skin, vec3f(0.17, 0.16, 0.16), joint * 0.8);
  // Damp climbs from the floor, soot hangs under the roof.
  skin *= mix(0.55, 1.0, smoothstep(0.0, 1.0, v + 0.5 * fbm(vec2f(u * 0.9, 3.0)))) * (1.0 - 0.35 * smoothstep(3.2, 4.8, v));
  skin *= 1.0 + 0.25 * onPier;

  // Every brick has worn, rounded edges and a face of its own that is not
  // quite flat, so a strike rakes across the wall and picks them out.
  let c0 = fract(b) - 0.5;
  let lip = vec2f(sign(c0.x) * smoothstep(0.34, 0.47, f.x), sign(c0.y) * smoothstep(0.26, 0.46, f.y)) * 0.75;
  let sit = vec2f(hash21(cell + 3.7), hash21(cell + 8.1)) - 0.5;
  let pit = vec2f(vnoise(vec2f(u, v) * 42.0) - vnoise(vec2f(u + 0.012, v) * 42.0), vnoise(vec2f(u, v) * 42.0) - vnoise(vec2f(u, v + 0.012) * 42.0));
  let relief = (lip + sit * 0.34 + pit * 0.9) * keep;
  let nb = normalize(n + along * relief.x + vec3f(0.0, relief.y, 0.0));
  skin *= 0.80 + 0.40 * mix(0.5, vnoise(vec2f(u, v) * 30.0), keep);
  let light = wash(pos, nb) * 2.5;
  let rake = wash(pos, normalize(n * 0.4 + along * select(-1.0, 1.0, x > 0.0) * -1.0));
  var col = skin * (LAMP * light + vec3f(0.034, 0.042, 0.066));
  col += skin * LAMP * pier * rake * 0.12;
  // Each pier casts a soft edge of shade onto the wall beside it.
  col *= 1.0 - 0.45 * smoothstep(0.16, 0.0, 1.13 - ax) * (1.0 - onPier);

  if (win < 0.16) {
    // Reveal, sill and arch of dressed stone, then the panes: night outside.
    let stone = smoothstep(0.16, 0.16 - px - 0.004, win);
    col = mix(col, vec3f(0.42, 0.40, 0.40) * (0.75 + 0.4 * fbm(vec2f(u, v) * 5.0)) * (LAMP * light + vec3f(0.022, 0.028, 0.048)), stone);
    let deep = smoothstep(px + 0.004, 0.0, win);
    // The panes sit a brick and a half back, so the reveal shows on one side.
    let gx = x + slope.x * 0.26;
    let gv = v + slope.y * 0.26;
    let gax = abs(gx);
    let glass = select(max(gax - half + 0.03, 1.05 - gv), length(vec2f(gax, gv - head)) - half + 0.03, gv > head);
    let inward = normalize(vec3f(0.0, 0.25, 0.0) - along * sign(gx) * step(1.05, gv) + vec3f(0.0, 1.0, 0.0) * step(gv, 1.05));
    let reveal = skin * 0.4 + vec3f(0.20, 0.19, 0.19);
    col = mix(col, reveal * (LAMP * wash(pos, inward) * 1.6 + vec3f(0.050, 0.070, 0.110) * max(dot(inward, vec3f(0.6, 0.5, 0.0)), 0.2)) * (0.7 + 0.5 * fbm(vec2f(u, v) * 7.0)), deep);
    let open = smoothstep(px + 0.004, -px, glass) * deep;
    let bars = min(abs(fract(gx / 0.31) - 0.5) * 0.31, abs(fract(gv / 0.42) - 0.5) * 0.42);
    let iron = smoothstep(0.013 + px, 0.013 - px * 0.5, bars);
    let pane = floor(vec2f(gx / 0.31 + 0.5, gv / 0.42 + 0.5));
    // Old rolled glass, no two panes alike and grimy at the edges, with a moon
    // somewhere behind the mist outside.
    let old = hash21(pane + floor(u / bay) * 7.0);
    let bow = vnoise(vec2f(gx, gv) * vec2f(5.0, 3.0) + old * 9.0);
    let moonAt = length(vec2f(u + slope.x * 6.0 + 2.2, (v + slope.y * 6.0 - 3.3) * 1.1));
    let mist = fbm(vec2f(u + slope.x * 3.0, v + slope.y * 3.0) * 0.9 + 9.0 + bow * 0.35);
    let grime = smoothstep(0.0, 0.07, bars) * (0.65 + 0.35 * fbm(vec2f(gx, gv) * 9.0 + old * 5.0));
    let sky = (mix(vec3f(0.040, 0.090, 0.125), vec3f(0.012, 0.030, 0.062), smoothstep(1.0, 3.4, v)) * (0.5 + 0.9 * mist) + vec3f(0.20, 0.27, 0.36) * exp(-moonAt * 1.1) * (0.5 + mist)) * (0.72 + 0.42 * old) * (0.80 + 0.4 * bow) * grime;
    let flash = vec3f(0.45, 0.45, 1.0) * total * 0.022 * (0.5 + hash21(pane + 3.0));
    let lead = vec3f(0.05) * (LAMP * light * 0.6 + vec3f(0.05, 0.06, 0.09)) * (0.4 + 1.2 * smoothstep(0.0, 0.012, bars));
    col = mix(col, mix(sky + flash, lead, iron), open);
    // The frame's shade on the glass, and the reveal's on the frame.
    col *= 1.0 - 0.55 * smoothstep(0.07, 0.0, -glass) * open;
  }
  // An iron crane rail runs round the hall above the windows.
  let rail = abs(v - 3.92);
  if (rail < 0.16) {
    let edge = smoothstep(0.13 + px, 0.13 - px, rail);
    let web = 0.35 + 0.65 * smoothstep(0.085, 0.10, rail);
    let rivet = smoothstep(0.020 + px, 0.012, length(vec2f((fract(u / 0.22) - 0.5) * 0.22, rail - 0.112)));
    col = mix(col, vec3f(0.10, 0.10, 0.12) * web * (vec3f(0.5, 0.5, 1.0) * light * 1.5 + vec3f(0.02, 0.025, 0.04)) * (1.0 + 1.2 * rivet), edge);
  }
  return col;
}

/// The hall as seen along any ray from inside it, without the floor's wet.
fn hall(ro: vec3f, rd: vec3f, sharp: f32) -> vec3f {
  let back = (HALL.y - ro.z) / max(rd.z, 1e-4);
  let hand = select(-1.0, 1.0, rd.x >= 0.0);
  let side = (HALL.x * hand - ro.x) / (hand * max(abs(rd.x), 1e-4));
  let roof = (HALL.z - ro.y) / max(rd.y, 1e-4);
  let tb = select(1e5, back, rd.z > 1e-4);
  let tr = select(1e5, roof, rd.y > 1e-4);
  let d = min(tb, min(side, tr));
  let pos = ro + rd * d;
  let px = d * sharp / (1.42 * params.res.y);
  var col: vec3f;
  if (d == tr) {
    // Roof: steel trusses under black boards.
    let beam = abs(fract(pos.z / 1.6) - 0.5) * 1.6;
    let purlin = abs(fract(pos.x / 0.8) - 0.5) * 0.8;
    let steel = max(smoothstep(0.10 + px, 0.10 - px, beam), 0.6 * smoothstep(0.035 + px, 0.035 - px, purlin));
    col = mix(vec3f(0.035), vec3f(0.16, 0.16, 0.18), steel) * (LAMP * wash(pos, vec3f(0.0, -1.0, 0.0)) + vec3f(0.01, 0.012, 0.022));
  } else if (d == tb) {
    col = brick(pos.x - 1.35, pos.y, pos, vec3f(0.0, 0.0, -1.0), vec3f(1.0, 0.0, 0.0), rd.xy / max(rd.z, 0.1), px);
  } else {
    col = brick(pos.z - 3.65, pos.y, pos, vec3f(-hand, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), rd.zy / max(abs(rd.x), 0.1), px / max(abs(rd.x), 0.2));
  }
  // The air holds some of the light: distance goes blue and soft.
  let haze = 1.0 - exp(-d * 0.050);
  return mix(col, vec3f(0.018, 0.022, 0.050) * (0.30 + 0.36 * min(total, 4.0)), haze);
}

struct Hit { dist: f32, part: f32 }

fn seek(ro: vec3f, rd: vec3f, near: f32, far: f32, steps: i32) -> Hit {
  var d = near;
  for (var i = 0; i < steps; i++) {
    let h = coil(ro + rd * d);
    if (h.x < 0.0015) { return Hit(d, h.y); }
    d += h.x;
    if (d > far) { break; }
  }
  return Hit(1e5, 0.0);
}

/// The coil's own surfaces. `fine` is 0 in reflections, which skip the detail.
fn shade(pos: vec3f, rd: vec3f, part: f32, px: f32, fine: f32) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0012;
  var n = normalize(e.xyy * coil(pos + e.xyy).x + e.yyx * coil(pos + e.yyx).x +
    e.yxy * coil(pos + e.yxy).x + e.xxx * coil(pos + e.xxx).x);
  let sky = vec3f(0.030, 0.040, 0.070) * (0.45 + 0.55 * n.y);
  // Moonlight from the windows on the left, enough to find an edge by.
  let moon = vec3f(0.060, 0.080, 0.130) * max(dot(n, normalize(vec3f(-0.75, 0.45, -0.50))), 0.0);
  // The primary glows a little warm onto what stands over it.
  if (part < 1.5) {
    // Corrugated aluminium duct bent into a ring: ribs run round the tube.
    let ang = atan2(pos.z, pos.x);
    let onTube = smoothstep(RING - 0.06, RING + 0.02, length(pos.xz));
    let round3 = vec3f(-sin(ang), 0.0, cos(ang));
    let pitch = px / (length(pos.xz) * TAU / 110.0) / max(abs(dot(n, rd)), 0.15);
    let rib = (1.0 - smoothstep(0.18, 0.50, pitch)) * onTube;
    let wave = ang * 110.0;
    n = normalize(n + round3 * cos(wave) * 0.42 * rib);
    let r = reflect(rd, n);
    let groove = mix(1.0, 0.62 + 0.38 * sin(wave), rib);
    var env = vec3f(0.0);
    if (r.y < 0.0) {
      // It looks down on the wet floor and the copper.
      let at = pos + r * (pos.y / max(-r.y, 0.05));
      env = vec3f(0.42, 0.44, 1.0) * wash(at, vec3f(0.0, 1.0, 0.0)) * 0.20 + vec3f(0.012, 0.015, 0.028);
      env += vec3f(0.62, 0.24, 0.09) * exp(-dot(at.xz, at.xz) * 1.6) * (0.10 + 0.22 * total) * 0.55;
    } else {
      env = hall(pos, normalize(r + vec3f(0.0, 0.0, 0.0)), 14.0) * 1.3;
    }
    let brushed = 0.92 + 0.16 * (vnoise(vec2f(ang * 40.0, pos.y * 260.0)) - 0.5) * fine;
    var c = (env * 0.80 + lit(pos, n, r, 26.0) * 0.55 + lit(pos, n, r, 160.0) * 0.85) * brushed;
    c += vec3f(0.62, 0.64, 0.68) * (sky + moon * 1.5 + vec3f(0.30, 0.32, 0.9) * wash(pos, n) * 0.10);
    c *= groove;
    // The tube shades its own underside, and the disc in the middle.
    c *= mix(0.45, 1.0, smoothstep(-0.9, 0.2, n.y));
    return c;
  }
  let r = reflect(rd, n);
  let fres = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
  // Everything below the toroid stands in its shade.
  let roof = 0.45 + 0.55 * smoothstep(0.0, 0.9, TOP - TUBE - pos.y);
  if (part < 2.5) {
    // Copper wire, turn on turn, faded out where they pass under a pixel.
    let y = pos.y * 62.0;
    let wire = mix(0.5 + 0.5 * cos(y * TAU), 0.5, smoothstep(0.25, 0.7, px * 62.0));
    var c = vec3f(0.95, 0.36, 0.13) * (lit(pos, n, r, 14.0) * vec3f(1.6, 1.3, 1.0) + sky + moon * 2.6 + vec3f(0.05, 0.03, 0.02) * total) * (0.18 + 1.02 * wire) * roof;
    c += vec3f(0.9, 0.45, 0.25) * fres * 0.10 * fine;
    // Two bands of black tape hold the ends of the winding.
    let tape = smoothstep(0.022 + px, 0.022 - px, min(abs(pos.y - 0.47), abs(pos.y - 1.57)));
    return mix(c, vec3f(0.02) * (lit(pos, n, r, 30.0) + sky * 6.0), tape);
  }
  if (part < 3.5) {
    // The plinth: black enamel over cast iron, a brass plate and a ring of bolts.
    let ang = atan2(pos.z, pos.x);
    // The drum squeezes the whole hall into a hand's width, far too fine to
    // draw: it shows as broad soft panes of light, scuffed by years of boots.
    let scuff = 0.70 + 0.60 * fbm(vec2f(ang * 7.0, pos.y * 9.0 + pos.x * n.y * 6.0));
    let enamel = hall(pos, vec3f(r.x, abs(r.y) + 0.02, r.z), 90.0) * (0.26 + 0.74 * fres) * scuff + lit(pos, n, r, 60.0) * 0.55 + lit(pos, n, r, 9.0) * 0.05;
    var c = vec3f(0.050, 0.052, 0.062) * (lit(pos, n, r, 6.0) * 2.0 + (sky + moon) * 5.0) + enamel;
    c *= 1.0 - 0.7 * (1.0 - smoothstep(0.004, 0.010 + px, abs(pos.y - 0.255)));
    c *= 1.0 - 0.7 * (1.0 - smoothstep(0.004, 0.010 + px, abs(pos.y - 0.055)));
    // The coils shade the top they stand on.
    if (n.y > 0.5) { c *= mix(0.16, 1.0, smoothstep(0.52, 0.66, length(pos.xz))); }
    if (n.y < 0.5) {
      let around = (fract(ang / TAU * 18.0) - 0.5) * TAU / 18.0 * 0.66;
      let stud = length(vec2f(around, pos.y - 0.155));
      let head = smoothstep(0.024 + px, 0.024 - px, stud);
      let side = vec3f(-sin(ang), 0.0, cos(ang));
      let bn = normalize(n * 0.55 + (vec3f(0.0, 1.0, 0.0) * (pos.y - 0.155) - side * around) / 0.026);
      c = mix(c, vec3f(0.60, 0.40, 0.16) * (lit(pos, bn, reflect(rd, bn), 12.0) * 0.9 + (0.5 + 0.8 * bn.y) * vec3f(0.10, 0.12, 0.18)), head);
      c *= 1.0 - 0.6 * smoothstep(0.012, 0.0, abs(stud - 0.031));
    }
    return c;
  }
  // Drawn copper pipe: a mirror of the hall tinted red, dull where hands have been.
  let worn = 0.55 + 0.9 * fbm(vec2f(atan2(pos.z, pos.x) * 9.0, length(pos.xz) * 24.0));
  let seen = hall(pos, vec3f(r.x, abs(r.y), r.z), 10.0) * 1.6 + lit(pos, n, r, 40.0) * 1.1;
  return vec3f(0.95, 0.42, 0.17) * (seen + (lit(pos, n, r, 5.0) * 0.30 + (sky + moon) * 1.2 + vec3f(0.03, 0.02, 0.015) * total) * worn) * smoothstep(-0.9, 0.1, n.y);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let aspect = params.res.x / params.res.y;
  let t = params.time;
  let wide = smoothstep(0.6, 1.5, aspect);

  // The coil stands right of centre on a wide screen, and in the middle of a tall one.
  let shift = vec2f(0.36 * wide, 0.02);
  let ro = vec3f(0.0, 1.22, mix(-6.6, -4.85, wide));
  let focal = 1.42;
  let rd = normalize(vec3f(p - shift, focal));
  let toPlane = -ro.z / focal;
  let here = ro.xy + (p - shift) * toPlane;

  // Aim the bolts. Each lives for a beat, then strikes again somewhere else.
  let hand = ro.xy + (centered(params.mouse, params.res) - shift) * toPlane;
  let grip = params.hand.x;
  let hold = params.hand.y * grip;
  // A held bolt burns unevenly, as a real one hunts for its path.
  let roar = 0.82 + 0.18 * zig(t * 17.0);
  total = 0.0;
  for (var i = 0; i < ARCS; i++) {
    let f = f32(i);
    let clock = t * params.beat * (0.42 + 0.05 * f) + f * 0.37;
    let n = floor(clock);
    let life = clock - n;
    let h = hash11(n * 7.3 + f * 3.1);
    let h2 = hash11(n * 3.7 + f * 9.4);
    // Free strikes: out into the air, some down to the floor.
    let ang = mix(-0.45, 3.59, fract(h + f * 0.17));
    let reach = 0.85 + 0.95 * h2;
    var b = vec2f(cos(ang) * 1.25, TOP + sin(ang) * 0.82) + vec2f(cos(ang), sin(ang)) * reach * 0.55;
    if (h2 > 0.62) { b = vec2f((h - 0.5) * 4.2 + sign(h - 0.5) * 0.9, 0.0); }
    var power = smoothstep(0.0, 0.05, life) * (1.0 - smoothstep(0.55, 1.0, life)) * (0.55 + 0.45 * h);
    // The hand is the easiest way to ground: one bolt finds it, a press calls three.
    var pull = 0.0;
    if (i == 0) { pull = grip; }
    if (i == 1 || i == 2) { pull = hold; }
    // Held right up against the terminal there would be no gap to jump, so the
    // strike always runs at least an arm's length.
    let from2 = hand - vec2f(0.0, TOP);
    let gapLen = length(from2);
    let far = from2 / max(gapLen, 0.02) * max(gapLen, 1.15) + vec2f(0.0, TOP);
    let near = far + vec2f(h - 0.5, h2 - 0.5) * (0.05 + 0.10 * f * hold);
    b = mix(b, vec2f(near.x, max(near.y, 0.0)), smoothstep(0.25, 0.6, pull));
    let called = select(0.55, 2.6, i == 0) * hold * roar;
    power = mix(power, 1.10 + called, smoothstep(0.25, 0.6, pull));
    // Leave the toroid on the side facing the target.
    let away = b - vec2f(0.0, TOP);
    let e = normalize(away + vec2f(1e-3, 0.0));
    let root = vec2f(e.x * (RING + TUBE * 0.8), TOP + e.y * TUBE * 0.95);
    bolts[i] = Bolt(root, b, power * params.energy, h * 0.9 + f * 0.31 + 0.05);
    total += power * params.energy;
  }

  var col = vec3f(0.0);
  // The coil, inside a box so the empty room costs nothing.
  var hit = Hit(1e5, 0.0);
  if (abs(here.x) < 0.95 && here.y < TOP + 0.4) { hit = seek(ro, rd, -ro.z - 1.0, -ro.z + 1.4, 60); }
  let part = hit.part;
  let dist = hit.dist;
  let floorAt = select(1e5, -ro.y / rd.y, rd.y < -1e-4);
  let back = min((HALL.y - ro.z) / rd.z, HALL.x / max(abs(rd.x), 1e-4));

  if (part > 0.0) {
    col = shade(ro + rd * dist, rd, part, dist / (focal * params.res.y), 1.0);
  } else if (floorAt < back) {
    // Old screed, worn and wet: matt where dry, a mirror in the puddles.
    let pos = ro + rd * floorAt;
    let px = floorAt / (focal * params.res.y) / max(-rd.y, 0.06);
    // The damp follows no grid: turned and bent, or its edges run straight
    // across the picture.
    let turned = mat2x2f(0.79, 0.61, -0.61, 0.79) * pos.xz;
    let bent = turned + (vec2f(vnoise(turned * 1.7 + 3.0), vnoise(turned * 1.7 + 23.0)) - 0.5) * 1.1;
    let g = fbm(bent * vec2f(0.80, 0.95) + 4.0);
    let fine = fbm(pos.xz * 7.0);
    let wet = smoothstep(0.32, 0.60, g + 0.10 * (fine - 0.5));
    let slab = min(abs(fract(pos.x / 2.4 + 0.21) - 0.5), abs(fract(pos.z / 2.4 + 0.3) - 0.5)) * 2.4;
    let joint = 1.0 - 0.6 * (1.0 - smoothstep(0.008, 0.014 + px * 0.5, slab));
    let crack = smoothstep(0.016 + px * 0.05, 0.0, abs(vnoise(pos.xz * 1.9 + 11.0) - 0.5)) * smoothstep(0.5, 0.7, vnoise(pos.xz * 0.7)) * 0.5;
    // The coil's own shadow is a dark pool under the plinth.
    let foot = smoothstep(0.60, 1.20, length(pos.xz));
    let light = wash(pos, vec3f(0.0, 1.0, 0.0));
    let albedo = mix(0.10 + 0.22 * fine, 0.07 + 0.06 * fine, wet) * joint * (1.0 - crack);
    col = (vec3f(0.40, 0.42, 1.0) * light * 1.15 + vec3f(0.040, 0.052, 0.084)) * albedo * (0.30 + 0.70 * foot);

    // The mirror: the coil itself, the bolts, and the hall behind them.
    let ripple = (vec2f(vnoise(pos.xz * 9.0), vnoise(pos.xz * 9.0 + 31.0)) - 0.5) * mix(0.075, 0.006, wet) +
      (vec2f(vnoise(pos.xz * 46.0), vnoise(pos.xz * 46.0 + 9.0)) - 0.5) * mix(0.060, 0.0, wet) * smoothstep(0.55, 0.25, -rd.y);
    let mr = normalize(vec3f(rd.x + ripple.x, -rd.y + abs(ripple.y), rd.z));
    let fres = 0.06 + 0.94 * pow(1.0 - max(-rd.y, 0.0), 4.0);
    var seen = hall(pos, mr, mix(8.0, 1.5, wet));
    var clear = 1.0;
    if (pos.z < 0.7) {
      let q = pos.xy + mr.xy * (max(-pos.z, 0.0) / mr.z);
      if (abs(q.x) < 0.9) {
        let m = seek(pos, mr, max(-pos.z - 0.9, 0.02), -pos.z + 1.2, 44);
        if (m.part > 0.0) {
          seen = shade(pos + mr * m.dist, mr, m.part, (floorAt + m.dist) / (focal * params.res.y), 0.0);
          // Grazing glints would come out as scribbles in the ripples.
          seen = min(seen, vec3f(0.42));
          clear = select(0.0, 1.0, m.part < 1.5 && pos.z < -0.6) * 0.0;
        }
      }
      if (pos.z < 0.0) { seen += lightning(q, t, mix(0.034, 0.0085, wet), ARCS) * clear * 0.8; }
    }
    col = mix(col, seen, fres * mix(0.30, 0.95, wet) * joint);
    // Rubber cables run from the plinth out of the picture.
    for (var i = 0; i < 2; i++) {
      let f = f32(i);
      // Both come out from under the plinth and wander off toward the lens.
      let lay = 0.16 + 0.42 * f;
      let bend = pos.x + 0.40 + 0.12 * f - lay * (pos.z + 0.40) + 0.09 * sin((pos.z + 0.40) * 2.6 + f) - 0.09 * sin(f);
      let off = abs(bend) / sqrt(1.0 + lay * lay);
      let w = 0.036;
      if (pos.z < -0.20 && off < w * 3.0) {
        let body = smoothstep(w + px * 0.6, w - px * 0.6, off);
        let top = sqrt(max(1.0 - off * off / (w * w), 0.0));
        let cn = normalize(vec3f(bend / w, top + 0.05, 0.0));
        let rub = vec3f(0.022) * (vec3f(0.5, 0.5, 1.0) * wash(pos, cn) * 3.0 + vec3f(0.05, 0.06, 0.1)) + lit(pos, cn, reflect(rd, cn), 24.0) * 0.12;
        col *= 1.0 - 0.6 * smoothstep(w * 2.6, w, off);
        col = mix(col, rub, body);
      }
    }
    // Where a bolt grounds it leaves the wet boiling with light.
    for (var i = 0; i < ARCS; i++) {
      if (bolts[i].b.y < 0.04) {
        let v = pos - vec3f(bolts[i].b.x, 0.0, 0.0);
        col += vec3f(0.55, 0.58, 1.0) * bolts[i].power * 0.010 / (dot(v, v) + 0.006);
      }
    }
    let haze = 1.0 - exp(-floorAt * 0.030);
    col = mix(col, vec3f(0.018, 0.022, 0.050) * (0.30 + 0.36 * min(total, 4.0)), haze * 0.6);
  } else {
    col = hall(ro, rd, 1.0);
    // The coil throws its own soft shadow behind it.
    let pos = ro + rd * back;
    col *= 1.0 - 0.35 * exp(-pow(pos.x / 0.9, 2.0)) * smoothstep(3.0, 1.0, pos.y);
  }

  // The air on the plane of the bolts, unless something stands in front of it.
  // The bolt the hand has called comes round the front of the terminal.
  if (dist > -ro.z / rd.z - 0.45 && floorAt > -ro.z / rd.z) {
    col += lightning(here, t, 0.0, ARCS);
  } else if (grip > 0.3 && floorAt > -ro.z / rd.z - 0.2) {
    col += lightning(here, t, 0.0, 1);
  }
  // Light hanging in the damp air round every channel.
  var air = 0.0;
  for (var i = 0; i < ARCS; i++) {
    let ab = bolts[i].b - bolts[i].a;
    let u = clamp(dot(here - bolts[i].a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
    let v = here - bolts[i].a - ab * u;
    air += bolts[i].power / (dot(v, v) * 7.0 + 0.45);
  }
  col += vec3f(0.16, 0.13, 0.62) * air * 0.030;
  // Corona: the violet breath round the toroid, and a spark at the fingertip.
  let ring = length(vec2f(max(abs(here.x) - RING, 0.0), here.y - TOP));
  let open = select(1.0, 0.0, part > 0.0);
  col += vec3f(0.34, 0.20, 0.95) * open * exp(-max(ring - TUBE, 0.0) * 7.0) * 0.16 * params.energy * (0.7 + 0.2 * total);
  let tip = length(here - bolts[0].b);
  col += vec3f(0.60, 0.66, 1.0) * (0.0026 / (tip * tip + 0.0016)) * smoothstep(0.3, 0.8, grip) * params.energy * (0.6 + 1.6 * hold);

  col = filmic(col * 1.15);
  col = pow(col, vec3f(1.0 / 1.25));
  col *= 1.0 - 0.45 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.15, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

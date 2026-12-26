// Prism: thick shards of dichroic glass standing on a white table, each cut at
// its own angle, throwing its colours across the ground.
import { centered, dither, hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  tapBefore: vec4f,
  shards: f32,
  refraction: f32,
  chroma: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

fn hash22(p: vec2f) -> vec2f {
  return vec2f(hash21(p), hash21(p + 17.17));
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

struct Shard {
  id: vec2f,
  /// Distance to the shard's own edge, and the direction that edge faces.
  edge: f32,
  out: vec2f,
  /// From the shard's middle to the point.
  arm: vec2f,
  /// How much of it is there, 0 to 1.
  there: f32,
}

/// The hand and the last two presses in shard units, so the pieces can be
/// shoved. A new press takes over from the one before it, which eases
/// out as the new one eases in.
struct Shove { hand: vec2f, near: f32, tap: vec2f, age: f32, tap0: vec2f, age0: f32 }
var<private> shove: Shove;

/// A press at `b` away: a ring running out and the dent it leaves. Both start
/// from nothing, or every piece would jump on the frame of the press.
fn ring(b: vec2f, age: f32) -> vec2f {
  if (age > 9.0) { return vec2f(0.0); }
  let rb = length(b);
  let front = (rb - age * 3.0) * 0.9;
  let wave = exp(-front * front) * exp(-age * 0.9) + 0.75 * exp(-rb * rb * 0.5) * exp(-age * 0.55) * smoothstep(9.0, 6.0, age);
  return b / (rb + 0.25) * wave * 0.50 * (1.0 - (1.0 + age * 26.0) * exp(-age * 26.0));
}

/// How hard a piece at `c` is being pushed, and which way.
fn push(c: vec2f) -> vec2f {
  let a = c - shove.hand;
  return a * exp(-dot(a, a) * 0.55) * shove.near * 0.30 + ring(c - shove.tap, shove.age)
    + ring(c - shove.tap0, shove.age0) * (1.0 - smoothstep(0.0, 0.2, shove.age));
}

/// Where a piece stands when nobody touches it.
fn rest(cell: vec2f, t: f32) -> vec2f {
  let h = hash22(cell);
  return cell + 0.5 + 0.33 * sin(t * (0.10 + 0.08 * h.yx) + 6.2831853 * h);
}

fn seat(cell: vec2f, t: f32) -> vec2f {
  let c = rest(cell, t);
  return c + push(c);
}

/// How the table lies on the screen: the drift of the layout, its scale and
/// the shape of the window.
struct Lay { drift: vec2f, scale: f32, aspect: f32 }
var<private> lay: Lay;

/// Where the pieces thin out, so the title has bare table to sit on. The whole
/// layout drifts through that place, so a piece on its edge is not there or
/// gone: it is cut smaller, down to nothing, over some seconds. Only the drift
/// counts here, a piece swaying in its place keeps its size.
fn kept(id: vec2f) -> f32 {
  let at = rot2(-0.22) * (id + 0.5 - lay.drift) / lay.scale;
  let wide = smoothstep(0.7, 1.4, lay.aspect);
  let c = mix(vec2f(-0.16, -0.40), vec2f(-0.80, -0.50), wide);
  let quiet = smoothstep(0.95, 0.55, length((at - c) / mix(vec2f(0.46, 0.28), vec2f(1.10, 0.66), wide)));
  let bar = mix(-0.34, 1.02, quiet);
  // Slow to start and quick to end, so no crumbs are left lying about.
  let left = 1.0 - clamp((hash21(id + 41.0) - bar) / 0.34, 0.0, 1.0);
  return 1.0 - left * left;
}

/// Where the pieces round the last one found stand, for `build`.
var<private> around: array<vec2f, 25>;

/// Which shard a point is in and how far it is from the true border, which is
/// the bisector between two middles and not just the difference of distances.
/// A piece that is only partly there is its whole self at a smaller size.
fn shard(p: vec2f, t: f32) -> Shard {
  // Shoved pieces have left their own square, so look where they came from.
  let base = floor(p - push(p));
  var best = 1e9;
  var near = vec2f(0.0);
  var mid = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = base + vec2f(f32(i), f32(j));
      let s = seat(c, t);
      let d = dot(s - p, s - p);
      if (d < best) { best = d; near = c; mid = s; }
    }
  }
  var edge = 1e9;
  var out = vec2f(1.0, 0.0);
  let there = kept(near);
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let c = near + vec2f(f32(i), f32(j));
      if ((i == 0 && j == 0) || abs(i * j) == 4) { continue; }
      let s = seat(c, t);
      around[(j + 2) * 5 + i + 2] = s;
      let dir = normalize(s - mid);
      let d = dot(0.5 * there * (s - mid) + mid - p, dir);
      if (d < edge) { edge = d; out = dir; }
    }
  }
  return Shard(near, edge, out, p - mid, there);
}

/// A narrow slice of the spectrum. Six of them add up to white.
fn slice(k: f32) -> vec3f {
  let x = vec3f(k) - vec3f(0.16, 0.50, 0.84);
  return exp(-x * x * 15.0) * vec3f(0.52, 0.50, 0.54);
}

/// Colour a dichroic film lets through at a given angle. The rest it reflects.
fn dichroic(k: f32) -> vec3f {
  let x = fract(k) * 4.0;
  let violet = vec3f(0.42, 0.22, 0.95);
  let cyan = vec3f(0.06, 0.70, 0.93);
  let amber = vec3f(1.00, 0.58, 0.12);
  let rose = vec3f(0.97, 0.20, 0.46);
  var c = mix(violet, cyan, smoothstep(0.15, 0.85, x));
  c = mix(c, amber, smoothstep(1.35, 1.85, x));
  c = mix(c, rose, smoothstep(2.15, 2.85, x));
  c = mix(c, violet, smoothstep(3.15, 3.85, x));
  return c;
}

/// What the glass looks at: a bright table with soft window bars across it and
/// two sheets of coloured gel, so there is something for the edges to split.
fn ground(p: vec2f, t: f32) -> vec3f {
  var c = mix(vec3f(0.93, 0.935, 0.96), vec3f(0.80, 0.825, 0.90), smoothstep(-0.9, 1.0, p.x * 0.5 - p.y * 0.8));
  let q = rot2(0.50) * p;
  // Light through a tall window lying on the table.
  let span = smoothstep(0.98, 0.90, abs(q.x - 0.30));
  let bars = smoothstep(0.018, 0.040, abs(fract(q.x * 2.1 + 0.2) - 0.5) / 2.1) * smoothstep(0.018, 0.040, abs(fract(q.y * 1.15 + 0.32) - 0.5) / 1.15);
  c += vec3f(0.30, 0.27, 0.20) * span * bars;
  let d1 = length(p - vec2f(0.55 + 0.05 * sin(t * 0.11), 0.10));
  let d2 = length(p - vec2f(-0.20, 0.42 + 0.05 * cos(t * 0.09)));
  c *= mix(vec3f(1.0), vec3f(1.0, 0.44, 0.40), 0.80 * smoothstep(0.46, 0.12, d1));
  c *= mix(vec3f(1.0), vec3f(0.36, 0.56, 1.0), 0.72 * smoothstep(0.52, 0.12, d2));
  return c;
}

const SLOTS: i32 = 20;
/// The piece being looked at, as a set of planes round its own middle: walls
/// (direction, distance), one bevel above each wall, and three top facets.
var<private> walls: array<vec3f, 20>;
var<private> count: i32;
var<private> crown: array<vec3f, 3>;
/// The underside: four shallow facets that throw light back up.
var<private> keel: array<vec3f, 4>;
var<private> tall: f32;
var<private> wallTop: f32;
var<private> steep: f32;

/// The piece at `mid`, from the neighbours `shard` just found.
/// Far ones have next to no wall. Theirs is eased outward until it is dropped,
/// so that none is seen to come or go.
fn build(mid: vec2f, gap: f32, there: f32) {
  count = 0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      if ((i == 0 && j == 0) || abs(i * j) == 4) { continue; }
      let a = around[(j + 2) * 5 + i + 2] - mid;
      let l = length(a);
      let wall = vec3f(a / l, 0.5 * l * there - gap + 5.0 * max(l - 1.85, 0.0) * max(l - 1.85, 0.0));
      if (l > 2.15 || count >= SLOTS) { continue; }
      walls[count] = wall;
      count += 1;
    }
  }
}

struct Top { z: f32, n: vec3f }

/// Height and facing of the glass above a point of the table.
fn top(x: vec2f) -> Top {
  var z = 1e9;
  var n = vec3f(0.0, 0.0, 1.0);
  for (var k = 0; k < 3; k++) {
    let h = tall - dot(crown[k].xy, x) + crown[k].z;
    if (h < z) { z = h; n = vec3f(crown[k].xy, 1.0); }
  }
  for (var i = 0; i < count; i++) {
    let h = wallTop + (walls[i].z - dot(walls[i].xy, x)) * steep;
    if (h < z) { z = h; n = vec3f(walls[i].xy * steep, 1.0); }
  }
  return Top(z, normalize(n));
}

/// One long lamp and a tall window with its bars, seen in a polished face.
fn studio(r: vec3f, soft: f32) -> f32 {
  let lamp = smoothstep(0.03 + soft, -soft, abs(r.x * 0.80 + r.y * 0.60 - 0.46) - 0.075);
  let pane = smoothstep(0.02 + soft, -soft, abs(r.x + 0.50) - 0.19) * smoothstep(0.02 + soft, -soft, abs(r.y - 0.34) - 0.30);
  let bars = smoothstep(0.010, 0.034, abs(r.x + 0.50)) * smoothstep(0.010, 0.034, abs(r.y - 0.30));
  return lamp * 0.9 + pane * bars;
}

/// The room as light leaving the glass upward finds it: a soft ceiling, dark
/// corners, and the lamp and the window much brighter than both.
fn above(d: vec3f) -> vec3f {
  let wall = mix(vec3f(0.12, 0.14, 0.20), vec3f(0.78, 0.82, 0.90), smoothstep(-0.55, 0.65, dot(d.xy, vec2f(-0.60, 0.80)) + 0.35 * d.z));
  return wall + vec3f(1.0, 0.96, 0.88) * studio(d, 0.05) * 1.5;
}

struct Exit { col: vec3f, path: f32, hops: f32 }

/// Follow one colour through the piece until it leaves, off as many inside
/// faces as it takes, and return the light it finds out there. `home` puts a
/// point of the piece back on the table.
fn follow(start: vec3f, dir: vec3f, ior: f32, home: vec2f, scale: f32, t: f32) -> Exit {
  var o = start;
  var d = dir;
  var path = 0.0;
  var hops = 0.0;
  for (var b = 0; b < 5; b++) {
    var best = 1e9;
    var n = vec3f(0.0, 0.0, -1.0);
    for (var k = 0; k < 4; k++) {
      let c = vec3f(keel[k].xy, -1.0);
      let dc = dot(d, c);
      if (dc > 1e-4) {
        let h = (keel[k].z - dot(o, c)) / dc;
        if (h > 1e-4 && h < best) { best = h; n = c; }
      }
    }
    // A wall and the bevel over it share a direction, so one look serves both.
    for (var i = 0; i < count; i++) {
      let dw = dot(d.xy, walls[i].xy);
      let room = walls[i].z - dot(o.xy, walls[i].xy);
      let up = dw * steep + d.z;
      let hw = room / dw;
      let hb = (wallTop - o.z + room * steep) / up;
      if (dw > 1e-4 && hw > 1e-4 && hw < best) { best = hw; n = vec3f(walls[i].xy, 0.0); }
      if (up > 1e-4 && hb > 1e-4 && hb < best) { best = hb; n = vec3f(walls[i].xy * steep, 1.0); }
    }
    for (var k = 0; k < 3; k++) {
      let c = vec3f(crown[k].xy, 1.0);
      let dc = dot(d, c);
      if (dc > 1e-4) {
        let h = (tall + crown[k].z - dot(o, c)) / dc;
        if (h > 1e-4 && h < best) { best = h; n = c; }
      }
    }
    if (best > 1e8) { break; }
    n = normalize(n);
    o += d * best;
    path += best;
    let out = refract(d, -n, ior);
    if (dot(out, out) > 0.5) {
      let q = vec2f(rot2(-0.22) * out.xy);
      if (out.z > -0.03) { return Exit(above(vec3f(q, out.z)), path, hops); }
      let land = o.xy + out.xy * min((o.z + 0.02) / max(-out.z, 0.12), 1.6);
      // Table seen from under a piece, dimmer where the neighbours stand.
      return Exit(ground(rot2(-0.22) * (home + land) / scale, t) * mix(0.52, 0.94, smoothstep(0.55, 0.05, length(land - start.xy))), path, hops);
    }
    d = reflect(d, n);
    hops += 1.0;
  }
  return Exit(above(vec3f(rot2(-0.22) * d.xy, abs(d.z))) * 0.6, path, hops);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let aspect = params.res.x / params.res.y;
  let scale = params.shards * 0.50 * mix(1.62, 1.0, smoothstep(0.5, 1.4, aspect));
  let turn = 0.22;
  let drift = vec2f(t * 0.022, t * 0.014);
  let q = rot2(turn) * p * scale + drift;
  let px = scale / params.res.y;
  let mp = centered(params.mouse, params.res);
  let tapAt = centered(params.tap.xy, params.res);
  shove = Shove(rot2(turn) * mp * scale + drift, params.hand.x,
    rot2(turn) * tapAt * scale + drift, params.tap.z,
    rot2(turn) * centered(params.tapBefore.xy, params.res) * scale + drift, params.tapBefore.z);

  lay = Lay(drift, scale, aspect);
  let s = shard(q, t);
  let h = hash22(s.id + 3.3);
  let h2 = hash22(s.id + 41.0);
  let h3 = hash22(s.id + 77.0);

  // The hand lifts and tips the pieces round it; a press rocks them all.
  let to = shove.hand - (q - s.arm);
  let near = params.hand.x * exp(-dot(to, to) * 0.55);
  let kick = push(q - s.arm);
  let gap = 0.026 + 0.05 * length(kick);
  let e = s.edge - gap;
  // Before the second search, which finds other neighbours.
  if (e > -px) { build(q - s.arm, gap, s.there); }

  // The table, its light, and what the glass throws on it: a coloured shade
  // that softens with distance from the piece, and the light the bevels gather
  // into a bright line inside it.
  let grain = (vnoise(p * 340.0) - 0.5) * 0.014 + (vnoise(rot2(0.4) * p * vec2f(30.0, 210.0)) - 0.5) * 0.012;
  var col = ground(p, t) + grain;
  let sun = vec2f(0.075, -0.095) * (1.0 + 0.7 * near);
  let sq = q - rot2(turn) * sun * 0.62 * scale;
  let sh = shard(sq, t);
  let shHash = hash22(sh.id + 3.3);
  let shClear = smoothstep(0.42, 0.50, hash22(sh.id + 77.0).x);
  let thrown = mix(vec3f(0.80, 0.86, 0.90), dichroic(shHash.x * 0.9 + 0.1 + shHash.y * 0.3), shClear);
  let shade = smoothstep(-0.02, 0.22 * mix(0.3, 1.0, sh.there), sh.edge) * smoothstep(0.1, 0.5, sh.there);
  col *= mix(vec3f(1.0), thrown * 0.84 + 0.02, shade * 0.80);
  let focus = exp(-pow((sh.edge - 0.13) * 16.0, 2.0)) * smoothstep(0.1, 0.8, sh.there);
  col += mix(vec3f(1.0), thrown, 0.70) * focus * (0.05 + 0.25 * shClear) * (0.4 + 1.1 * vnoise(sq * 3.7));
  // Contact: the table darkens right beside each piece.
  col *= 1.0 - 0.30 * exp(-max(-e, 0.0) * 26.0) * smoothstep(0.08, 0.3, s.there);

  let inside = smoothstep(-px * 0.75, px * 0.75, e);
  if (inside > 0.0) {
    let rock = sin(t * (0.30 + 0.30 * h.x) + h.y * 6.28);
    let tip = to * near * 0.55 + kick * 0.9 + 0.035 * rock * vec2f(h.y - 0.5, h.x - 0.5);
    let spin = h2.x * 6.2831853;
    let grown = mix(0.2, 1.0, s.there);
    tall = (0.70 + 0.20 * h3.y + 0.10 * near) * grown;
    wallTop = (0.40 + 0.12 * h2.y) * grown;
    steep = 0.85 + 1.1 * h2.y;
    // Three polished facets meet somewhere off the middle, like a cut stone.
    let peak = 0.20 * vec2f(cos(spin * 1.7), sin(spin * 1.7));
    for (var k = 0; k < 3; k++) {
      let a = spin + f32(k) * 2.0944 + (h3.x - 0.5) * 1.1;
      let f = vec2f(cos(a), sin(a)) * (0.13 + 0.24 * fract(h.y * 7.0 + f32(k) * 0.37)) - tip;
      crown[k] = vec3f(f, dot(f, peak));
    }

    let low = 0.16 * vec2f(cos(spin * 2.3 + 1.0), sin(spin * 2.3 + 1.0));
    for (var k = 0; k < 4; k++) {
      let a = spin * 1.3 + f32(k) * 1.5708 + (h3.y - 0.5) * 0.9;
      let f = vec2f(cos(a), sin(a)) * (0.34 + 0.42 * fract(h.x * 5.0 + f32(k) * 0.41));
      keel[k] = vec3f(f, dot(f, low));
    }

    let x = s.arm;
    let face = top(x);
    let n = face.n;
    let view = normalize(vec3f(rot2(turn) * p * 0.22, -1.0));
    let start = vec3f(x, face.z);

    // Clear pieces for the most part of the light, films on the rest.
    let film = smoothstep(0.42, 0.50, h3.x);
    let hue = h.x * 0.9 + 0.1 + h.y * 0.3 + (1.0 - n.z) * 1.1 + near * 0.22;
    let tint = mix(mix(vec3f(0.80, 0.95, 0.97), vec3f(0.97, 0.88, 0.93), smoothstep(0.3, 0.7, h.x)), dichroic(hue), film);
    // Five colours, each with its own glass.
    let grainAt = fract(52.9829189 * fract(dot(uv * params.res, vec2f(0.06711056, 0.00583715))));
    var seen = vec3f(0.0);
    var path = 0.0;
    var turns = 0.0;
    for (var i = 0; i < 6; i++) {
      let k = (f32(i) + 0.5 + (grainAt - 0.5) * 0.22) / 6.0;
      let ior = 1.0 + params.refraction * 1.35 * (1.0 + (k - 0.5) * 0.36 * params.chroma);
      let hit = follow(start, refract(view, n, 1.0 / ior), ior, q - s.arm - drift, scale, t);
      seen += hit.col * slice(k);
      path += hit.path / 6.0;
      turns += hit.hops / 6.0;
    }
    // Colour deepens with the length of glass the light has crossed.
    let body = pow(tint, vec3f(0.30 + 0.75 * path));
    var glass = seen * body * 1.04;
    // The table under the piece lies in its own shade.
    glass *= mix(1.0, 0.92, min(turns, 1.0));
    glass *= mix(vec3f(0.88, 0.955, 0.95), vec3f(1.0), exp(-path * 0.35));

    // Reflections off the top. A film sends back what it does not let through.
    let r = reflect(view, n);
    let facing = clamp(dot(-view, n), 0.0, 1.0);
    let fres = 0.045 + 0.955 * pow(1.0 - facing, 5.0);
    // Polishing leaves each facet very slightly domed, so the lamp and the
    // window lie in it as shapes and do not flood it.
    let light = studio(vec3f(rot2(-turn) * (r.xy + x * 0.62), r.z), px * 2.0);
    glass = glass * (1.0 - fres) + vec3f(0.86, 0.91, 1.0) * fres * 0.8;
    glass += light * (vec3f(0.42 + fres) + (1.0 - tint) * 0.50 * film);
    glass += (1.0 - tint) * film * 0.07;

    // Where two polished faces meet there is a hair of light, finer than the
    // bevel itself and brightest toward the window.
    let step2 = px * 1.4;
    let na = top(x + vec2f(step2, step2)).n;
    let nb = top(x + vec2f(-step2, step2)).n;
    let nc = top(x + vec2f(step2, -step2)).n;
    let nd = top(x - vec2f(step2, step2)).n;
    let bend = length(na - nd) + length(nb - nc);
    let lean = 0.35 + 0.65 * smoothstep(-0.2, 0.6, dot(normalize(na + nb + nc + nd).xy, rot2(turn) * normalize(vec2f(-0.62, 0.78))));
    glass += vec3f(1.0, 0.985, 0.95) * min(bend * 0.55, 0.42) * lean * lean * (0.35 + 1.0 * vnoise(x * 7.0 + h * 40.0));
    // The wall's foot, a soft line of its own colour and no black outline.
    glass = mix(glass, glass * mix(vec3f(0.72), tint, 0.5), smoothstep(px * 3.0, 0.0, e) * 0.5);
    col = mix(col, glass, inside);
  }

  // A shoulder at the top only: white stays white, highlights do not clip.
  col = col * 0.93;
  col = select(col, 1.0 - 0.24 * exp(-(col - 0.76) / 0.24), col > vec3f(0.76));
  col *= 1.0 - 0.16 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

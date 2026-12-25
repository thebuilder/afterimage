// A Penrose tiling, found per pixel from de Bruijn's pentagrid. Five families
// of parallel lines, at 72° to each other and shifted by five offsets γ,
// cover the plane; every crossing of two lines becomes one rhomb of the
// tiling, thick where the two families meet at 72°, thin at 144°, and the
// rhombs fit edge to edge with no gaps, never repeating.
//
// Moving the offsets along the "phason" direction (a shift that keeps their
// sum fixed) leaves the tiling Penrose but flips small groups of tiles: three
// rhombs filling a hexagon turn over to fill it the other way. Here the
// shift is a field over the plane, not one number, so flips happen only
// where the field changes: in a lens under the hand and along rings that a
// press sends out. Each tile reads the field at its pentagrid crossing.
// The three tiles of a hexagon about to flip have crossings that meet at
// the moment of the flip, so they always agree and the hexagon turns over
// whole. A tile that changed in the last moment is caught mid turn, coming
// down off its long diagonal over the one it replaces.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21, rot2 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  frame: vec4f,  // origin x, origin y (screen units), tiles per screen height, rotation
  base: vec4f,   // phason shift of the whole floor (xy), lens radius, ring speed
  lens: array<vec4f, 2>,  // now and a moment ago: hand xy (tiles), direction, strength
  rip: array<vec4f, 4>,   // ring origin xy (tiles), age now (s, negative when unused), sheen
  ripD: array<vec4f, 4>,  // the shift each ring leaves behind it
  glow: vec4f,   // flip glow strength, colour 0..1, lag seconds, ring front half width
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;
const JOINT = 0.030;     // half the width of a joint, in tile edges

fn dirE(j: i32) -> vec2f {
  let a = f32(j) * TAU / 5.0;
  return vec2f(cos(a), sin(a));
}

/// The five offsets for a phason shift f. They always sum to 1, which keeps
/// the tiling a true Penrose tiling.
fn gammas(f: vec2f) -> array<f32, 5> {
  var g: array<f32, 5>;
  for (var j = 0; j < 5; j++) {
    let a = f32(j) * 2.0 * TAU / 5.0;
    g[j] = 0.2 + 0.0013 * f32(j) - 0.0026 + dot(f, vec2f(cos(a), sin(a)));
  }
  return g;
}

struct Tile {
  found: bool,
  r: i32,
  s: i32,
  k: vec2f,     // the two line indices
  ab: vec2f,    // position inside the rhomb along e_r and e_s, 0..1
  base: vec2f,  // the rhomb's corner in tiling space
  x: vec2f,     // the crossing in pentagrid space
}

/// Which rhomb holds tiling point p, for offsets g: for each pair of line
/// families, try the crossings nearest a guess from the 5/2 stretch.
fn locate(p: vec2f, g: array<f32, 5>) -> Tile {
  var sumG = vec2f(0.0);
  for (var j = 0; j < 5; j++) { sumG += g[j] * dirE(j); }
  // The tiling is the pentagrid stretched by 5/2.
  let x0 = (p - sumG) / 2.5;
  var t: Tile;
  t.found = false;
  for (var r = 0; r < 4; r++) {
    for (var s = r + 1; s < 5; s++) {
      let er = dirE(r);
      let es = dirE(s);
      let det = er.x * es.y - er.y * es.x;
      let cr = floor(dot(x0, er) + g[r]);
      let cs = floor(dot(x0, es) + g[s]);
      // The crossing that holds p is always one of the four nearest the
      // guess (checked against a brute-force search).
      for (var c = 0; c < 4; c++) {
        let kr = cr + f32(c & 1);
        let ks = cs + f32(c >> 1);
        // Where line kr of family r crosses line ks of family s.
        let ur = kr - g[r];
        let us = ks - g[s];
        let xs = vec2f(ur * es.y - us * er.y, us * er.x - ur * es.x) / det;
        var base = kr * er + ks * es;
        for (var j = 0; j < 5; j++) {
          if (j != r && j != s) { base += ceil(dot(xs, dirE(j)) + g[j]) * dirE(j); }
        }
        let d = p - base;
        let ab = vec2f(d.x * es.y - d.y * es.x, er.x * d.y - er.y * d.x) / det;
        if (all(ab >= vec2f(0.0)) && all(ab <= vec2f(1.0))) {
          t.found = true;
          t.r = r;
          t.s = s;
          t.k = vec2f(kr, ks);
          t.ab = ab;
          t.base = base;
          t.x = xs;
          return t;
        }
      }
    }
  }
  return t;
}

/// The phason shift at tiling point x, k of the way back through the last
/// moment, 0..1. The floor's base, plus the lens under the hand, plus every
/// ring that has passed x.
fn field(x: vec2f, k: f32) -> vec2f {
  var f = view.base.xy;
  let L = mix(view.lens[0], view.lens[1], k);
  let R = view.base.z;
  let w = 1.0 - smoothstep(0.35 * R, R, length(x - L.xy));
  f += L.w * w * vec2f(cos(L.z), sin(L.z));
  let back = k * view.glow.z;
  for (var i = 0; i < 4; i++) {
    let r = view.rip[i];
    let age = r.z - back;
    if (age > 0.0) {
      let front = age * view.base.w;
      f += view.ripD[i].xy * smoothstep(front + view.glow.w, front - view.glow.w, length(x - r.xy));
    }
  }
  return f;
}

/// Whether the field changes anywhere near x, so a tile there has to read
/// it at its own crossing rather than at the pixel.
fn busy(x: vec2f, k: f32) -> bool {
  let L = mix(view.lens[0], view.lens[1], k);
  if (L.w > 0.002 && length(x - L.xy) < view.base.z + 2.0) { return true; }
  let back = k * view.glow.z;
  for (var i = 0; i < 4; i++) {
    let r = view.rip[i];
    let age = r.z - back;
    if (age > 0.0 && abs(length(x - r.xy) - age * view.base.w) < view.glow.w + 2.0) { return true; }
  }
  return false;
}

/// The tile at p, k of the way back. Where the field varies, start from the tile
/// of the floor's base shift, which is one clean tiling, read the field at
/// that tile's crossing and solve again, until the tile agrees with itself.
/// Starting from a tile rather than the pixel keeps every pixel of a tile
/// on the same answer, and the crossings of a hexagon's three tiles close
/// in on one point as it nears its flip, so the hexagon turns over whole.
fn solve(p: vec2f, k: f32) -> Tile {
  if (!busy(p, k)) { return locate(p, gammas(field(p, k))); }
  var g = gammas(view.base.xy);
  var t = locate(p, g);
  if (!t.found) { return t; }
  for (var i = 0; i < 3; i++) {
    var sumG = vec2f(0.0);
    for (var j = 0; j < 5; j++) { sumG += g[j] * dirE(j); }
    g = gammas(field(2.5 * t.x + sumG, k));
    let t2 = locate(p, g);
    if (!t2.found) { break; }
    let same = all(tileId(t2) == tileId(t));
    t = t2;
    if (same) { break; }
  }
  return t;
}

/// A tile's identity, to tell whether it changed.
fn tileId(t: Tile) -> vec4f {
  return vec4f(f32(t.r * 5 + t.s), t.k, t.base.x + t.base.y * 0.37);
}

/// Whether this very tile already lay here k of the way back. Asked of the
/// tile and not of the pixel, so all of it gives one answer.
fn there(t: Tile, k: f32) -> bool {
  let er = dirE(t.r);
  let es = dirE(t.s);
  let det = er.x * es.y - er.y * es.x;
  var at = t.base + 0.5 * (er + es);
  var base = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let g = gammas(field(at, k));
    var sumG = vec2f(0.0);
    for (var j = 0; j < 5; j++) { sumG += g[j] * dirE(j); }
    let ur = t.k.x - g[t.r];
    let us = t.k.y - g[t.s];
    let x = vec2f(ur * es.y - us * er.y, us * er.x - ur * es.x) / det;
    base = t.k.x * er + t.k.y * es;
    for (var j = 0; j < 5; j++) {
      if (j != t.r && j != t.s) { base += ceil(dot(x, dirE(j)) + g[j]) * dirE(j); }
    }
    at = 2.5 * x + sumG;
  }
  return length(base - t.base) < 0.1;
}

/// How long ago a tile came to lie where it is, 0..1 of the last moment.
fn arrived(t: Tile) -> f32 {
  var lo = 0.0;
  var hi = 1.0;
  var moved = false;
  for (var i = 1; i <= 6; i++) {
    let m = f32(i) / 6.0;
    if (there(t, m)) { lo = m; } else { hi = m; moved = true; break; }
  }
  if (!moved) { return 1.0; }
  for (var i = 0; i < 4; i++) {
    let m = 0.5 * (lo + hi);
    if (there(t, m)) { lo = m; } else { hi = m; }
  }
  return 0.5 * (lo + hi);
}

/// A tile's own height and slope at p: a pillow with rolled edges, never set
/// quite level, under a glaze that ran a little before it froze. Also the
/// distance to its nearest edge and the way out over that edge.
struct Face { edge: f32, out: vec2f, n: vec3f }

fn face(t: Tile, ab: vec2f, p: vec2f, h: f32, px: f32) -> Face {
  let er = dirE(t.r);
  let es = dirE(t.s);
  let det = er.x * es.y - er.y * es.x;
  let sinA = abs(det);
  // The outward normals of the two pairs of sides.
  let na = vec2f(es.y, -es.x) * sign(det);
  let nb = vec2f(-er.y, er.x) * sign(det);
  let c = ab - 0.5;
  let da = (0.5 - abs(c.x)) * sinA;
  let db = (0.5 - abs(c.y)) * sinA;
  let oa = na * sign(c.x);
  let ob = nb * sign(c.y);
  var f: Face;
  f.edge = min(da, db);
  f.out = select(ob, oa, da < db);
  // Rolled edges: steep at the very rim, easing into a slight crown.
  let ra = 0.75 * exp(-max(da - JOINT, 0.0) / 0.035) + 0.05 * smoothstep(0.32, 0.0, da);
  let rb = 0.75 * exp(-max(db - JOINT, 0.0) / 0.035) + 0.05 * smoothstep(0.32, 0.0, db);
  let e = 0.02;
  let q = p * 3.1 + h * 40.0;
  let run = vec2f(simplex2d(q + vec2f(e, 0.0)) - simplex2d(q - vec2f(e, 0.0)), simplex2d(q + vec2f(0.0, e)) - simplex2d(q - vec2f(0.0, e))) / (2.0 * e);
  let level = (vec2f(h, fract(h * 57.3)) - 0.5) * 0.075;
  f.n = normalize(vec3f(oa * ra + ob * rb + level - run * 0.0020, 1.0));
  return f;
}

/// The room over the floor: a tall window of eight panes, a lamp-lit wall
/// across from it, and a ceiling that is never quite dark.
/// `soft` blurs its edges, for a curve too tight to carry them.
fn room(r: vec3f, soft: f32) -> vec3f {
  let q = r.xy / max(r.z, 0.15);
  let w = (rot2(0.35) * (q - vec2f(-0.34, 0.42))) / vec2f(0.30, 0.46);
  let inside = smoothstep(1.0 + soft, 0.93 - soft * 0.8, abs(w.x)) * smoothstep(1.0 + soft, 0.95 - soft * 0.8, abs(w.y));
  let panes = smoothstep(0.03, 0.07, abs(w.x)) * smoothstep(0.03, 0.06, abs(abs(w.y) - 0.5)) * smoothstep(0.03, 0.06, abs(w.y));
  let bars = mix(panes, 0.85, min(soft * 2.0, 1.0));
  var c = vec3f(0.17, 0.17, 0.18) + vec3f(0.10, 0.08, 0.05) * q.x;
  c += vec3f(4.2, 4.5, 4.9) * inside * bars * (0.65 + 0.35 * w.y);
  c += vec3f(1.6, 1.0, 0.5) * smoothstep(0.55, 0.0, length((q - vec2f(0.75, -0.35)) * vec2f(1.0, 1.6)));
  return max(c, vec3f(0.0));
}

/// One tile, lit. `turn` is how far it has rolled about its long diagonal,
/// 0 flat to 1 on edge, `gilt` how much of its gold underside still shows.
/// w is 0 where the tile leaves the bed uncovered.
fn shade(t: Tile, p: vec2f, view_: vec2f, px: f32, hand: f32, turn: f32, gilt: f32) -> vec4f {
  let thick = abs(t.s - t.r) == 1 || abs(t.s - t.r) == 4;
  let er = dirE(t.r);
  let es = dirE(t.s);
  let id = tileId(t);
  let h = hash21(id.yz * 0.173 + id.x);
  let centre = t.base + 0.5 * (er + es);

  // Rolled about the long diagonal, a tile looks narrower and leans.
  let long1 = er + es;
  let long2 = er - es;
  let axis = normalize(select(long2, long1, dot(long1, long1) > dot(long2, long2)));
  let across = vec2f(-axis.y, axis.x);
  let ct = max(cos(turn * 1.5708), 0.03);
  let d = p - centre;
  let q = axis * dot(d, axis) + across * dot(d, across) / ct + 0.5 * (er + es);
  let det = er.x * es.y - er.y * es.x;
  let ab = vec2f(q.x * es.y - q.y * es.x, er.x * q.y - er.y * q.x) / det;
  let f = face(t, ab, p, h, px);
  let cover = smoothstep(JOINT - px * 0.8, JOINT + px * 0.8, f.edge * mix(1.0, ct, abs(dot(f.out, across))));

  // Colours: thick rhombs in deep glazes graded by their orientation, thin
  // ones in warm ones, no two tiles of one batch quite alike.
  let orient = f32(t.r + t.s) / 7.0;
  let R = view.base.z;
  let near = smoothstep(R * 1.35, R * 0.45, length(centre - view.lens[0].xy) + (h - 0.5) * 0.8);
  // Colour radiates from the star at the centre of symmetry; further out
  // the tiles are porcelain, which leaves a calm field for the headline.
  let rim = length(centre) + (h - 0.5) * 2.6;
  let bloom = max(smoothstep(8.6, 5.2, rim), near * hand) * view.glow.y;
  let deep = mix(vec3f(0.010, 0.040, 0.165), vec3f(0.006, 0.150, 0.170), orient) * (0.65 + 0.8 * h);
  let warm = mix(vec3f(0.72, 0.30, 0.035), vec3f(0.60, 0.075, 0.035), orient) * (0.75 + 0.5 * h);
  let white = mix(vec3f(0.62, 0.585, 0.52), vec3f(0.74, 0.71, 0.65), h) * select(1.0, 0.93, thick);
  var col = mix(white, select(warm, deep, thick), bloom);
  // The glaze pools darker in the middle, breaks thin and pale over the rim.
  let thin = exp(-max(f.edge - JOINT, 0.0) / 0.028);
  col = mix(col * mix(1.0, 0.86, smoothstep(0.05, 0.30, f.edge)), mix(vec3f(0.70, 0.60, 0.47), vec3f(0.62, 0.40, 0.24), bloom), thin * 0.42);
  let mottle = simplex2d(p * 4.3 + h * 19.0) * 0.6 + simplex2d(p * 13.0 - h * 7.0) * 0.4 * smoothstep(0.05, 0.012, px);
  col *= 1.0 + mottle * mix(0.045, 0.16, bloom);
  // Iron specks in the porcelain.
  let sp = hash21(floor(p * 26.0) + 5.0);
  let spot = length(fract(p * 26.0) - 0.5);
  col *= 1.0 - 0.45 * step(0.985, sp) * smoothstep(0.32, 0.12, spot) * smoothstep(0.03, 0.012, px);

  // Lean the normal with the roll, then light it: one low lamp from the upper
  // left, the ceiling, and the window mirrored in the glaze.
  var n = f.n;
  let sa = sin(turn * 1.5708);
  n = normalize(vec3f(n.xy + across * sa * 1.4, n.z * mix(1.0, 0.45, turn)));
  let gold = vec3f(1.0, 0.68, 0.24);
  let L = normalize(vec3f(-0.62, 0.70, 0.62));
  let V = normalize(vec3f(-view_, 1.7));
  let dif = max(dot(n, L), 0.0);
  let fres = 0.045 + 0.955 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  let mirror = room(reflect(-V, n), 0.9 * exp(-max(f.edge - JOINT, 0.0) / 0.030));
  var lit = col * (dif * vec3f(1.42, 1.33, 1.18) + vec3f(0.30, 0.33, 0.38)) + mirror * fres;
  // The gilded underside is beaten sheet: bowed along its length, so the
  // window slides over it from bright to nearly black, with a lit raw edge.
  let bow = normalize(vec3f(n.xy + axis * dot(d, axis) * 1.5 + across * dot(d, across) / ct * 1.1 + 0.025 * vec2f(mottle, -mottle), n.z));
  let shine = room(reflect(-V, bow), 0.45);
  let rimLit = smoothstep(JOINT + 0.055, JOINT + 0.012, f.edge) * (0.35 + 0.9 * max(dot(f.out, L.xy), 0.0));
  let leaf = gold * (shine * 0.95 + pow(max(dot(bow, normalize(L + V)), 0.0), 40.0) * 2.2 + max(dot(bow, L), 0.0) * 0.18 + rimLit) + vec3f(0.02, 0.008, 0.0);
  lit = mix(lit, leaf, gilt);
  return vec4f(lit, cover);
}

/// The bed under the tiles: sandy grout, raked low, each joint half in the
/// shade of the tile on its lamp side.
fn bed(t: Tile, p: vec2f, px: f32, open: f32) -> vec3f {
  let f = face(t, t.ab, p, 0.5, px);
  let grit = 0.86 + 0.28 * hash21(floor(p * 90.0)) * smoothstep(0.03, 0.01, px) + 0.10 * simplex2d(p * 7.0);
  let shadow = mix(0.30, 1.0, smoothstep(-0.35, 0.55, dot(f.out, normalize(vec2f(-0.62, 0.70)))));
  let c = vec3f(0.33, 0.29, 0.235) * grit;
  return c * mix(shadow, 0.34, open);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let scr = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y);
  let c = cos(view.frame.w);
  let sn = sin(view.frame.w);
  let q = scr - view.frame.xy;
  let p = vec2f(c * q.x - sn * q.y, sn * q.x + c * q.y) * view.frame.z;
  // One pixel in tiling units, for edges that stay one pixel soft.
  let px = view.frame.z / view.res.y;

  // The tile here now, and how long ago it came to lie here. A new one comes
  // down off its long diagonal, gold underside first, over the old one, which
  // sinks into the shade of the bed.
  let now = solve(p, 0.0);
  if (!now.found) { return vec4f(0.8, 0.77, 0.7, 1.0); }
  let hand = clamp(view.lens[0].w / 0.26, 0.0, 1.0) * 0.85;
  let eye = scr - vec2f(0.1, 0.0);
  var since = 1.0;
  if (busy(p, 0.0) || busy(p, 1.0)) { since = arrived(now); }
  let settle = since * since * (3.0 - 2.0 * since);
  let turn = (1.0 - settle) * 0.92;
  let gilt = view.glow.x * smoothstep(0.0, 0.45, turn);
  var ground = bed(now, p, px, step(0.001, turn));
  if (since < 0.999) {
    let old = solve(p, min(since + 0.08, 1.0));
    if (old.found) {
      let under = shade(old, p, eye, px, hand, 0.0, 0.0);
      ground = mix(mix(ground, under.rgb, under.w), ground * 0.8, smoothstep(0.0, 0.7, since));
    }
  }
  let top = shade(now, p, eye, px, hand, turn, gilt);
  // A tile in the air throws its shade on what it is coming down over.
  if (turn > 0.01) {
    let cast_ = shade(now, p + vec2f(-0.62, 0.70) * 0.16 * turn, eye, px * 6.0, hand, turn, 0.0).w;
    ground *= 1.0 - 0.62 * cast_;
  }
  var col = mix(ground, top.rgb, top.w);

  // A faint warm sheen rides each ring front, so a wave reads even where
  // few tiles turn.
  var sheen = 0.0;
  for (var i = 0; i < 4; i++) {
    let r = view.rip[i];
    if (r.z > 0.0) {
      let d = (length(p - r.xy) - r.z * view.base.w) / (view.glow.w * 1.6);
      sheen += r.w * exp(-d * d) * exp(-r.z * 0.35);
    }
  }
  col *= 1.0 + vec3f(0.34, 0.24, 0.10) * min(sheen, 1.2);

  // The lamp falls away toward the far corner.
  let e = uv * (1.0 - uv);
  col *= mix(0.62, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3)) * mix(1.06, 0.80, smoothstep(-0.2, 1.4, uv.x * 0.6 + uv.y));
  col = col * 1.04;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  col = pow(col, vec3f(1.0 / 2.2));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

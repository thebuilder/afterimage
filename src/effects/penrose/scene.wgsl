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
// whole. Tiles that flipped in the last moment dissolve from the old shape
// to the new and glow as they settle.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  frame: vec4f,  // origin x, origin y (screen units), tiles per screen height, rotation
  base: vec4f,   // phason shift of the whole floor (xy), lens radius, ring speed
  lens: array<vec4f, 3>,  // now, halfway, a moment ago: hand xy (tiles), direction, strength
  rip: array<vec4f, 4>,   // ring origin xy (tiles), age now (s, negative when unused), sheen
  ripD: array<vec4f, 4>,  // the shift each ring leaves behind it
  glow: vec4f,   // flip glow strength, colour 0..1, lag seconds, ring front half width
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;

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

/// The phason shift at tiling point x, for state k: 0 now, 1 halfway, 2 a
/// moment ago. The floor's base, plus the lens under the hand, plus every
/// ring that has passed x.
fn field(x: vec2f, k: i32) -> vec2f {
  var f = view.base.xy;
  let L = view.lens[k];
  let R = view.base.z;
  let w = 1.0 - smoothstep(0.35 * R, R, length(x - L.xy));
  f += L.w * w * vec2f(cos(L.z), sin(L.z));
  let back = f32(k) * 0.5 * view.glow.z;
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
fn busy(x: vec2f, k: i32) -> bool {
  let L = view.lens[k];
  if (L.w > 0.002 && length(x - L.xy) < view.base.z + 2.0) { return true; }
  let back = f32(k) * 0.5 * view.glow.z;
  for (var i = 0; i < 4; i++) {
    let r = view.rip[i];
    let age = r.z - back;
    if (age > 0.0 && abs(length(x - r.xy) - age * view.base.w) < view.glow.w + 2.0) { return true; }
  }
  return false;
}

/// The tile at p for state k. Where the field varies, start from the tile
/// of the floor's base shift, which is one clean tiling, read the field at
/// that tile's crossing and solve again, until the tile agrees with itself.
/// Starting from a tile rather than the pixel keeps every pixel of a tile
/// on the same answer, and the crossings of a hexagon's three tiles close
/// in on one point as it nears its flip, so the hexagon turns over whole.
fn solve(p: vec2f, k: i32) -> Tile {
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

/// A tile's glaze, bevel, inset line and joint; w is the joint's share.
fn shade(t: Tile, p: vec2f, px: f32, hand: f32) -> vec4f {
  let thick = abs(t.s - t.r) == 1 || abs(t.s - t.r) == 4;
  let er = dirE(t.r);
  let es = dirE(t.s);
  let sinA = abs(er.x * es.y - er.y * es.x);
  // Distance to the nearest edge, in tiling units.
  let ab = t.ab;
  let edge = min(min(ab.x, 1.0 - ab.x), min(ab.y, 1.0 - ab.y)) * sinA;

  // Colours: thick rhombs in deep inks graded by their orientation, thin
  // ones in warm ones, each tile a touch different as if hand glazed.
  let orient = f32(t.r + t.s) / 7.0;
  let id = tileId(t);
  let h = hash21(id.yz * 0.173 + id.x);
  var thickCol = mix(vec3f(0.07, 0.14, 0.32), vec3f(0.05, 0.36, 0.42), orient);
  var thinCol = mix(vec3f(0.93, 0.62, 0.2), vec3f(0.86, 0.3, 0.22), orient);
  // Colour radiates from the star at the centre of symmetry; further out
  // the tiles turn tone on tone, cream relief on cream, which leaves a calm
  // field for the headline.
  // The hand wakes the glaze too, tile by tile, so you can see where it is.
  let centre = t.base + 0.5 * (er + es);
  let R = view.base.z;
  let near = smoothstep(R * 1.35, R * 0.45, length(centre - view.lens[0].xy) + (h - 0.5) * 0.8);
  let bloom = max(smoothstep(9.5, 3.0, length(p)), near * hand) * view.glow.y;
  thickCol = mix(vec3f(0.86, 0.83, 0.76), thickCol, bloom);
  thinCol = mix(vec3f(0.93, 0.9, 0.84), thinCol, bloom);
  var col = select(thinCol, thickCol, thick) * (1.0 + (0.2 * h - 0.1) * (0.3 + 0.7 * bloom));

  // A soft rise toward the middle of each tile, lit from the upper left.
  let mid = vec2f(0.5) - ab;
  let tilt = (mid.x * er + mid.y * es);
  col *= 1.0 + 0.12 * dot(normalize(tilt + 1e-5), normalize(vec2f(-0.6, 0.8))) * smoothstep(0.0, 0.12, edge) * (1.0 - smoothstep(0.12, 0.3, edge));

  // An inset line, then the cream joint between tiles.
  let inset = abs(edge - 0.09);
  col = mix(col, col * 1.35 + 0.04, (1.0 - smoothstep(0.004, 0.004 + px * 1.5, inset)) * mix(0.25, 0.55, bloom));
  let joint = 1.0 - smoothstep(0.022, 0.022 + px * 1.5, edge);
  col = mix(col, mix(vec3f(0.76, 0.73, 0.66), vec3f(0.95, 0.92, 0.84), bloom), joint);
  return vec4f(col, joint);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let scr = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y);
  let c = cos(view.frame.w);
  let sn = sin(view.frame.w);
  let q = scr - view.frame.xy;
  let p = vec2f(c * q.x - sn * q.y, sn * q.x + c * q.y) * view.frame.z;
  // One pixel in tiling units, for edges that stay one pixel soft.
  let px = view.frame.z / view.res.y;

  // The tile now, a moment ago, and halfway between. A tile that differs
  // between them flipped in that moment: it crossfades from the old tile to
  // the new one, a quarter of the way if it flipped just now and three
  // quarters if it flipped in the earlier half, so a flip dissolves instead
  // of popping.
  let now = solve(p, 0);
  if (!now.found) {
    return vec4f(0.93, 0.9, 0.82, 1.0);
  }
  let hand = clamp(view.lens[0].w / 0.26, 0.0, 1.0) * 0.85;
  var col = shade(now, p, px, hand);
  let was = solve(p, 2);
  let changed = was.found && any(tileId(was) != tileId(now));
  if (changed) {
    let half = solve(p, 1);
    let recent = !half.found || any(tileId(half) != tileId(now));
    let fresh = select(0.25, 0.75, !recent);
    let old = shade(was, p, px, hand);
    col = mix(old, col, fresh);
    // and a warm glow that settles as the tile does.
    let g = view.glow.x * (1.0 - fresh * 0.6);
    let gold = vec3f(0.98, 0.8, 0.42);
    // The body warms a little and the joints round it run gold.
    col = vec4f(mix(col.rgb, gold, g * mix(0.2, 0.85, col.w)), col.w);
  }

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
  col = vec4f(col.rgb + vec3f(0.1, 0.07, 0.02) * min(sheen, 1.2) * (1.0 - 0.6 * col.w), col.w);

  // Paper-like grain and a soft vignette.
  var rgb = col.rgb * (0.97 + 0.03 * hash21(floor(uv * view.res)));
  let e = uv * (1.0 - uv);
  rgb *= mix(0.82, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  rgb += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(rgb, 1.0);
}

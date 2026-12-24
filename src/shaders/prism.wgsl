// Prism: thick shards of dichroic glass standing on a white table, each cut at
// its own angle, throwing its colours across the ground.
import { centered, dither, hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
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
}

fn seat(cell: vec2f, t: f32) -> vec2f {
  let h = hash22(cell);
  return cell + 0.5 + 0.36 * sin(t * (0.10 + 0.08 * h.yx) + 6.2831853 * h);
}

/// Which shard a point is in and how far it is from the true border, which is
/// the bisector between two middles and not just the difference of distances.
fn shard(p: vec2f, t: f32) -> Shard {
  let base = floor(p);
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
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let c = near + vec2f(f32(i), f32(j));
      if (i == 0 && j == 0) { continue; }
      let s = seat(c, t);
      let dir = normalize(s - mid);
      let d = dot(0.5 * (mid + s) - p, dir);
      if (d < edge) { edge = d; out = dir; }
    }
  }
  return Shard(near, edge, out, p - mid);
}

/// A narrow slice of the spectrum. Six of them add up to white.
fn slice(k: f32) -> vec3f {
  let x = vec3f(k) - vec3f(0.16, 0.50, 0.84);
  return exp(-x * x * 15.0) * vec3f(0.52, 0.50, 0.54);
}

/// Colour a dichroic film lets through at a given angle. The rest it reflects.
fn dichroic(k: f32) -> vec3f {
  let c = 0.5 + 0.5 * cos(6.2831853 * (vec3f(k) + vec3f(0.02, 0.36, 0.68)));
  return mix(vec3f(1.0), c, 0.80);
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

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let mp = centered(params.mouse, params.res);
  let scale = params.shards * 0.50 * mix(1.45, 1.0, smoothstep(0.5, 1.4, params.res.x / params.res.y));
  let turn = 0.22;
  let q = rot2(turn) * p * scale + vec2f(t * 0.022, t * 0.014);
  let s = shard(q, t);
  let px = scale / params.res.y;

  let h = hash22(s.id + 3.3);
  let h2 = hash22(s.id + 41.0);
  let mid = rot2(-turn) * (q - s.arm - vec2f(t * 0.022, t * 0.014)) / scale;
  let out = rot2(-turn) * s.out;
  let arm = rot2(-turn) * s.arm;

  // Fewer pieces lie in the lower left, where the title sits.
  let quiet = smoothstep(0.92, 0.50, length((mid - vec2f(-0.80, -0.50)) / vec2f(1.15, 0.72)));
  let there = step(0.05 + 0.95 * quiet, h2.x + 0.06);

  // The hand tilts every shard toward it, near ones most, and a press rocks
  // them outward in a ring.
  let to = mp - mid;
  let near = params.hand.x * exp(-dot(to, to) * 3.4);
  let tapAt = centered(params.tap.xy, params.res);
  let td = length(mid - tapAt);
  let ring = exp(-pow((td - params.tap.z * 0.95) * 5.0, 2.0)) * exp(-params.tap.z * 1.1);
  let rock = sin(t * (0.30 + 0.30 * h.x) + h.y * 6.28);
  var tilt = (rot2(h.x * 6.2831853) * vec2f(1.0, 0.0)) * (0.16 + 0.22 * h.y + 0.05 * rock);
  tilt += to * near * 1.15 + normalize(mid - tapAt + 1e-4) * ring * 0.75;

  // Gap between shards, then a polished bevel round the top face.
  let gap = 0.028;
  let bevel = 0.085 + 0.045 * h2.y;
  let e = s.edge - gap;
  let inside = smoothstep(-px * 0.75, px * 0.75, e) * there;
  let onBevel = 1.0 - smoothstep(bevel - px * 0.8, bevel + px * 0.8, e);
  // A shard is a wedge: some have a second cut running across them.
  let cut = dot(arm, rot2(h2.x * 6.28) * vec2f(1.0, 0.0)) - 0.10;
  let hasCut = step(0.45, h.y);
  let crease = hasCut * smoothstep(-px, px, cut);
  let face = tilt + (rot2(h2.x * 6.28) * vec2f(0.34, 0.0)) * (crease - 0.5) * hasCut;
  let slope = mix(face, out * 0.95 + tilt * 0.4, onBevel);
  let n = normalize(vec3f(slope, 1.0));
  let thick = 0.50 + 0.65 * h.x;

  // The table: its own light, the shadows, and the colours the glass throws.
  let grain = (vnoise(p * 340.0) - 0.5) * 0.012;
  var col = ground(p, t) + grain;
  let sun = vec2f(0.075, -0.095);
  let sh = shard(rot2(turn) * (p - sun * 0.55) * scale + vec2f(t * 0.022, t * 0.014), t);
  let shMid = rot2(-turn) * (rot2(turn) * (p - sun * 0.55) * scale - sh.arm) / scale;
  let shQuiet = smoothstep(0.92, 0.50, length((shMid - vec2f(-0.80, -0.50)) / vec2f(1.15, 0.72)));
  let shThere = step(0.05 + 0.95 * shQuiet, hash22(sh.id + 41.0).x + 0.06);
  let shade = smoothstep(gap - 0.05, gap + 0.16, sh.edge) * shThere;
  // Glass shadows are coloured: what the film passes lands on the table, and
  // the light the bevels bend away gathers in a bright rim.
  let shHash = hash22(sh.id + 3.3);
  let thrown = dichroic(shHash.x * 0.9 + 0.1 + shHash.y * 0.3);
  col *= mix(vec3f(1.0), thrown * 0.80 + 0.06, shade * 0.72);
  let focus = smoothstep(gap + 0.09, gap + 0.03, sh.edge) * smoothstep(gap - 0.09, gap - 0.01, sh.edge) * shThere;
  col += mix(vec3f(1.0), thrown, 0.55) * focus * 0.34;

  if (inside > 0.0) {
    // Split the light into six slices and bend each by its own amount.
    let bend = -n.xy / max(n.z, 0.25) * thick * params.refraction * 0.62;
    var seen = vec3f(0.0);
    let spread = params.chroma * (0.10 + 0.34 * onBevel);
    for (var i = 0; i < 6; i++) {
      let k = (f32(i) + 0.5) / 6.0;
      seen += ground(p + bend * (1.0 + (k - 0.5) * spread), t) * slice(k);
    }
    seen *= 1.02;
    // Film: the colour slides as the shard leans.
    let cosA = n.z;
    let tint = dichroic(h.x * 0.9 + 0.1 + h.y * 0.3 + (1.0 - cosA) * 1.5 + dot(arm, tilt) * 0.35 + near * 0.25);
    var glass = seen * mix(tint, vec3f(1.0), 0.10 + 0.25 * onBevel);
    // Looking down into it: the bottom edge of the shard, and the walls of its
    // neighbours, show through the top face bent out of place.
    let deep = shard(rot2(turn) * (p + bend * 0.75 - tilt * 0.05) * scale + vec2f(t * 0.022, t * 0.014), t);
    let deepTint = dichroic(hash22(deep.id + 3.3).x * 0.9 + 0.25);
    let lip = smoothstep(px * 3.0, 0.0, abs(deep.edge - gap - 0.02));
    let wall = smoothstep(bevel * 1.7, gap, deep.edge);
    let lean = 0.5 + 0.5 * dot(rot2(-turn) * deep.out, normalize(vec2f(-0.62, 0.78)));
    glass *= mix(vec3f(1.0), mix(vec3f(0.62), vec3f(1.12), lean) * mix(vec3f(1.0), deepTint, 0.45), wall * (1.0 - 0.6 * onBevel));
    glass += vec3f(1.0) * lip * 0.26 * lean * (1.0 - onBevel);
    // Depth: thick glass goes a little green and dark toward its walls.
    glass *= mix(vec3f(0.86, 0.93, 0.92), vec3f(1.0), smoothstep(0.0, 0.28, e));

    // Reflections of the room: one long lamp and the window.
    let r = reflect(vec3f(0.0, 0.0, -1.0), n);
    let lamp = smoothstep(0.030, 0.0, abs(r.x * 0.80 + r.y * 0.60 - 0.42) - 0.075);
    let pane = smoothstep(0.02, 0.0, abs(r.x + 0.52) - 0.17) * smoothstep(0.02, 0.0, abs(r.y - 0.30) - 0.26) *
      smoothstep(0.012, 0.030, abs(r.x + 0.52)) * smoothstep(0.012, 0.030, abs(r.y - 0.30));
    let fres = 0.05 + 0.95 * pow(1.0 - n.z, 4.0);
    // The film sends back what it does not let through.
    glass += (1.0 - tint) * (0.10 + 0.55 * lamp + 0.65 * pane);
    glass += vec3f(1.0) * (lamp + pane) * (0.10 + fres * 0.8);
    glass += vec3f(0.90, 0.95, 1.0) * fres * 0.25;

    // Edges: a hard glint where two polished faces meet.
    let arris = smoothstep(px * 1.6, px * 0.2, abs(e - bevel));
    let lit = 0.25 + 0.75 * smoothstep(-0.3, 0.9, dot(out, normalize(vec2f(-0.62, 0.78))));
    glass += vec3f(1.0, 0.98, 0.95) * arris * lit * 0.55;
    glass += vec3f(1.0) * smoothstep(px * 1.6, px * 0.3, abs(cut)) * hasCut * (1.0 - onBevel) * 0.30;
    glass *= 1.0 - 0.55 * smoothstep(px * 2.2, 0.0, e);
    glass += vec3f(1.0) * onBevel * smoothstep(0.55, 1.0, dot(out, normalize(vec2f(-0.62, 0.78)))) * 0.26;
    col = mix(col, glass, inside);
  }

  // A shoulder at the top only: white stays white, highlights do not clip.
  col = col * 0.93;
  col = select(col, 1.0 - 0.24 * exp(-(col - 0.76) / 0.24), col > vec3f(0.76));
  col *= 1.0 - 0.16 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

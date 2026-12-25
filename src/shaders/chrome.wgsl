// Liquid Chrome: droplets that rise out of a pool of liquid metal and fall back
// in, under studio softboxes that really hang in the room.
import { centered, filmic, dither, smin } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  exposure: f32,
  melt: f32,
  spin: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const DROPS: i32 = 7;
const FAR: f32 = 26.0;

struct Scene {
  drops: array<vec4f, 7>,
  /// Where the hand meets the pool, and how hard it pulls.
  pull: vec3f,
  tap: vec3f,
  melt: f32,
}
var<private> s: Scene;

/// Height of the pool: long swells, the rings every droplet sends out, and the
/// ring from the last press.
fn pool(p: vec2f, t: f32) -> f32 {
  var h = 0.030 * sin(p.x * 1.3 + t * 0.7) + 0.026 * sin(p.y * 1.7 - t * 0.55 + p.x * 0.6);
  h += 0.012 * sin(p.x * 3.1 - p.y * 2.3 + t * 1.1);
  for (var i = 0; i < 4; i++) {
    let d = s.drops[i];
    let r = length(p - d.xz);
    let near = exp(-abs(d.y) * 1.6);
    h += 0.040 * near * sin(r * 5.6 - t * 3.4) * exp(-r * 0.70);
  }
  let r = length(p - s.tap.xy);
  let front = s.tap.z * 2.6;
  h += 0.16 * exp(-s.tap.z * 1.1) * sin((r - front) * 6.0) * exp(-pow((r - front) * 1.5, 2.0));
  return h;
}

fn map(p: vec3f, t: f32) -> f32 {
  var d = p.y - pool(p.xz, t);
  // The hand draws a peak out of the surface, the way a magnet would.
  let q = p.xz - s.pull.xy;
  d -= s.pull.z * exp(-dot(q, q) * 2.6);
  let k = 0.14 + s.melt * 0.62;
  for (var i = 0; i < DROPS; i++) {
    let c = s.drops[i];
    d = smin(d, length(p - c.xyz) - c.w, k);
  }
  return d;
}

fn normalAt(p: vec3f, t: f32, w: f32) -> vec3f {
  let e = vec2f(1.0, -1.0) * w;
  return normalize(
    e.xyy * map(p + e.xyy, t) + e.yyx * map(p + e.yyx, t) +
    e.yxy * map(p + e.yxy, t) + e.xxx * map(p + e.xxx, t)
  );
}

/// One rectangular softbox hanging flat at height `y`, as a mirror sees it from
/// `ro`: a bright middle that falls off toward a crisp frame.
fn softbox(ro: vec3f, rd: vec3f, y: f32, c: vec2f, half: vec2f, soft: f32) -> f32 {
  if (rd.y < 0.02) { return 0.0; }
  let hit = ro + rd * ((y - ro.y) / rd.y);
  let q = abs(hit.xz - c) - half;
  let edge = 0.13 + 0.03 / rd.y + soft;
  let inside = (1.0 - smoothstep(-edge, edge, q.x)) * (1.0 - smoothstep(-edge, edge, q.y));
  // Light spills past the frame a little, as it does through any real lens.
  let out = max(q, vec2f(0.0));
  let spill = 0.045 * exp(-length(out) * 1.6);
  // The baffle: thin black ribs across the diffuser.
  let rib = smoothstep(0.02, 0.05, abs(fract((hit.x - c.x) / half.x * 1.5) - 0.5) + soft);
  let mid = (hit.xz - c) / half;
  return inside * (0.78 + 0.22 * rib) * (0.16 + 1.10 * exp(-dot(mid, mid) * 1.25)) + spill;
}

/// The studio: a deep blue room with a warm wall of light on one side.
fn room(ro: vec3f, rd: vec3f, boxes: f32, soft: f32) -> vec3f {
  let el = rd.y;
  var c = mix(vec3f(0.018, 0.022, 0.050), vec3f(0.050, 0.065, 0.130), smoothstep(-0.1, 0.9, el));
  // Horizon glow on the cyclorama, warm on the right and magenta to the left.
  let side = rd.x / max(length(rd.xz), 1e-3);
  let warm = mix(vec3f(0.42, 0.09, 0.34), vec3f(1.55, 0.46, 0.10), smoothstep(-0.75, 0.55, side));
  c += warm * exp(-abs(el - 0.02) * 6.0) * (0.35 + 0.65 * smoothstep(-0.9, 0.7, side)) * smoothstep(-0.75, 0.25, rd.z);
  if (boxes < 0.01) { return c; }
  // Overhead boxes, a long one in the middle and two narrow ones beside it.
  c += boxes * vec3f(5.2, 5.1, 5.0) * softbox(ro, rd, 4.6, vec2f(1.0, 0.2), vec2f(1.3, 1.9), soft);
  c += boxes * vec3f(1.5, 2.3, 4.2) * softbox(ro, rd, 4.2, vec2f(-3.6, -4.6), vec2f(0.6, 3.0), soft);
  c += boxes * vec3f(5.0, 2.2, 0.8) * softbox(ro, rd, 4.4, vec2f(4.2, -4.4), vec2f(0.5, 2.8), soft);
  // A cold strip behind the camera, which draws the thin line down each drop.
  let back = smoothstep(0.88, 0.95, dot(normalize(rd.xz + 1e-4), normalize(vec2f(-0.45, -1.0))));
  c += vec3f(0.9, 1.4, 2.4) * back * smoothstep(0.02, 0.12, el) * (1.0 - smoothstep(0.50, 0.66, el));
  return c;
}

fn march(ro: vec3f, rd: vec3f, t: f32, near: f32, steps: i32) -> f32 {
  var d = near;
  var h = 1.0;
  for (var i = 0; i < steps; i++) {
    let p = ro + rd * d;
    h = map(p, t);
    // A pixel's own width counts as a hit, or the rims come out ragged.
    if (h < 0.0004 + 0.0008 * d) { return d + h; }
    d += h * 0.80;
    if (d > FAR || (p.y > 4.0 && rd.y > 0.0)) { break; }
  }
  // Out of steps right beside a surface is a touch, or silhouettes speckle.
  if (near > 1.0 && h < 0.006 * d && d < FAR) { return d; }
  // Skimming rays run out of steps before they reach the far pool.
  let flat = -ro.y / min(rd.y, -1e-4);
  if (rd.y < -0.002 && flat > 5.0 && near > 1.0) { return min(flat, FAR); }
  // Out of steps while brushing along a surface counts as touching it, or
  // reflections end in a torn edge.
  if (near < 1.0 && h < 0.03 + 0.03 * d && d < 6.0 && ro.y + rd.y * d > 0.40) { return d; }
  return -1.0;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let aspect = params.res.x / params.res.y;
  let m = (params.mouse - 0.5) * vec2f(1.0, -1.0);

  // Portrait frames stand further back so the group still fits.
  let away = mix(1.68, 1.0, smoothstep(0.5, 1.4, aspect));
  let narrow = 1.0 - smoothstep(0.5, 1.2, aspect);
  let ro = vec3f(m.x * 0.5, 1.75 + m.y * 0.35, -5.6 * away);
  let ta = vec3f(-0.62 * smoothstep(0.7, 1.5, aspect), 0.80, 0.0);
  let fwd = normalize(ta - ro);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd));
  let up = cross(fwd, right);
  let ray = mat3x3f(right, up, fwd);
  let rd = normalize(ray * vec3f(p.x, p.y, 1.28));

  // Droplets: each rises out of the pool, hangs, and drops back on its own
  // clock, drifting round the middle as it goes.
  for (var i = 0; i < DROPS; i++) {
    let f = f32(i);
    let a = f * 2.399 + t * 0.12 * params.spin * (1.0 + 0.13 * f);
    let rad = 0.35 + 0.30 * f * (0.62 + 0.10 * sin(t * 0.21 + f));
    let lift = sin(t * (0.30 + 0.035 * f) + f * 1.93);
    let size = 0.50 - 0.045 * f + 0.05 * sin(t * 0.6 + f * 2.0);
    if (i < 3) {
      // Three of them never let go of each other: one slow, heavy, climbing form.
      let b = t * 0.21 * params.spin + f * 2.1;
      s.drops[i] = vec4f(cos(b) * (0.16 + 0.20 * f), 0.42 + 0.60 * f + 0.20 * sin(t * 0.37 + f * 1.7), sin(b) * (0.16 + 0.16 * f), 0.60 - 0.09 * f + 0.04 * sin(t * 0.6 + f * 2.0));
      continue;
    }
    s.drops[i] = vec4f(cos(a) * rad * (1.0 - 0.30 * narrow), 0.72 + (1.02 + 0.35 * narrow) * lift + 0.25 * narrow, sin(a) * rad * 0.8, size);
  }
  s.melt = params.melt;

  // The pointer's ray meets the pool here.
  let mp = centered(params.mouse, params.res);
  let mr = normalize(ray * vec3f(mp.x, min(mp.y, 0.02), 1.28));
  let hitM = ro + mr * min(ro.y / max(-mr.y, 0.05), 9.0);
  s.pull = vec3f(hitM.xz, params.hand.x * (0.42 + 0.85 * params.hand.y));
  let tp = centered(params.tap.xy, params.res);
  let tr = normalize(ray * vec3f(tp.x, min(tp.y, 0.02), 1.28));
  s.tap = vec3f((ro + tr * min(ro.y / max(-tr.y, 0.05), 9.0)).xz, params.tap.z);

  var col = room(ro, rd, 0.0, 0.0) * 0.55;
  let d = march(ro, rd, t, 1.2, 92);
  if (d > 0.0) {
    let pos = ro + rd * d;
    let n = normalAt(pos, t, 0.0015 + 0.0011 * d);
    let r = reflect(rd, n);
    let f = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    let tint = mix(vec3f(0.80, 0.84, 0.90), vec3f(1.0), f);

    // One bounce into the scene itself: drops mirror the pool, the pool mirrors
    // the drops. Where the ray escapes it sees the room.
    // Open water: its reflections follow a calmer surface than its light does,
    // so a drop's image hangs below it in one piece, soft and drawn out.
    let water = smoothstep(0.90, 0.985, n.y) * smoothstep(0.36, 0.12, pos.y);
    let mirror = normalize(mix(n, vec3f(0.0, 1.0, 0.0), 0.72 * water));
    let rs = reflect(rd, mirror);
    let start = pos + n * 0.02;
    let d2 = march(start, rs, t, 0.03, 44);
    // Only the open pool shows the room this wide, so its overhead light fades
    // toward the lens instead of being cut off by the edge of the frame.
    let open = 1.0 - smoothstep(0.90, 0.99, n.y) * smoothstep(-1.6 * away, -3.0 * away, pos.z);
    var seen = room(pos, vec3f(r.x, abs(r.y), r.z), open, 0.0);
    if (d2 > 0.0) {
      let p2 = start + r * d2;
      let n2 = normalAt(p2, t, 0.004);
      let r2 = reflect(rs, n2);
      // A third look would find the pool again, which only shows the room upside
      // down, so a downward ray is folded back up and dimmed.
      let twice = room(p2, vec3f(r2.x, abs(r2.y), r2.z), 1.0, 0.5 * water) * mix(0.55, 0.82, smoothstep(-0.2, 0.1, r2.y));
      // A skimming ray that lands right beside where it left has not really
      // seen anything else, so it eases over from the open room.
      // The pool seen in the pool is only hinted at, or every ripple wears a
      // broken black line.
      let still = smoothstep(0.75, 0.15, p2.y) * smoothstep(0.80, 0.25, pos.y);
      // In the water the image melts at its rim and fades the higher up it is.
      let rim = mix(1.0, smoothstep(0.02, 0.55, dot(-rs, n2)) * exp(-0.42 * d2), water);
      seen = mix(seen, twice, smoothstep(0.06, 0.45, d2) * (1.0 - 0.9 * still) * rim);
    }
    col = seen * tint;
    // The far pool dissolves into the glow on the wall.
    let haze = max(1.0 - exp(-max(d - 6.4 * away, 0.0) * 0.16), smoothstep(-0.11, -0.004, rd.y) * step(7.0 * away, d));
    col = mix(col, room(ro, rd, 0.0, 0.0) * 0.55, haze);
  }

  col *= 0.55 + 0.45 * params.exposure;
  col *= 1.0 - 0.45 * smoothstep(0.35, 1.15, length((uv - vec2f(0.56, 0.46)) * vec2f(1.25, 1.1)));
  col = pow(filmic(col), vec3f(1.0 / 1.35));
  return vec4f(col + dither(uv, params.res), 1.0);
}

// A floor of square wooden blocks, laid tight and lit by a low window. Each
// block is maple, inlaid with one simple figure: a quarter disc, a half moon,
// a ring, bars, a dot. Some are painted red, blue, yellow or black, others
// are left bare. A block that turns first rises clear of its neighbours, so
// its sides show and its shadow falls across them, then it spins a quarter
// and drops back into its place.
import { dither, filmic, hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,                  // camera, tan of half the field of view
  right: vec4f,
  up: vec4f,
  fwd: vec4f,
  quiet: vec4f,                // bare corner on screen: x max, y max, soft edge, grain
  tile: array<vec4f, 154>,     // two blocks each: turn, height
}
@group(0) @binding(0) var<uniform> view: View;

const COLS = 22;
const ROWS = 14;
const DEEP = 0.42;             // thickness of a block
const HALF = 0.496;
const SUN = vec3f(-0.6155, 0.4327, 0.6587);

const MAPLE = vec3f(0.74, 0.545, 0.335);

fn ink(i: i32) -> vec3f {
  var p = array<vec3f, 5>(
    vec3f(0.62, 0.052, 0.026),
    vec3f(0.018, 0.085, 0.33),
    vec3f(0.86, 0.47, 0.03),
    vec3f(0.022, 0.021, 0.022),
    MAPLE,
  );
  return p[clamp(i, 0, 4)];
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Turn and height of the block in cell c.
fn blockOf(c: vec2f) -> vec2f {
  let i = ((i32(c.x) + 11) % COLS + COLS) % COLS;
  let j = ((i32(c.y) + 7) % ROWS + ROWS) % ROWS;
  let k = j * COLS + i;
  let v = view.tile[k / 2];
  return select(v.xy, v.zw, k % 2 == 1);
}

fn turned(d: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c * d.x + s * d.y, -s * d.x + c * d.y);
}

/// Signed distance to a block's figure, q in -0.5..0.5, negative inside.
fn figure(q: vec2f, m: i32) -> f32 {
  switch m {
    case 0: { return length(q + 0.5) - 1.0; }                                     // quarter disc
    case 1: { return length(q - vec2f(0.0, -0.5)) - 0.5; }                        // half moon
    case 2: { return (q.x + q.y) * 0.7071; }                                      // triangle
    case 3: { return length(q) - 0.34; }                                          // disc
    case 4: { return abs(length(q + 0.5) - 0.5) - 0.17; }                         // quarter ring
    case 5: { return min(length(q + 0.5), length(q - 0.5)) - 0.5; }               // two quarters
    case 6: { return abs(fract(q.x * 2.5 + 0.25) - 0.5) / 2.5 - 0.1; }            // bars
    default: { return min(length(q - vec2f(0.0, 0.5)) - 0.5, length(q - vec2f(0.0, -0.28)) - 0.13); } // arch and dot
  }
}

struct Hit {
  t: f32,
  n: vec3f,                    // in the block's own turn
  cell: vec2f,
  found: bool,
}

/// The nearest block along the ray. Raised blocks can only cover the cells
/// next to the one behind them, so nine tests are enough.
fn trace(ro: vec3f, rd: vec3f) -> Hit {
  let high = ro.xy + rd.xy * ((0.75 - ro.z) / rd.z);
  let low = ro.xy + rd.xy * (-ro.z / rd.z);
  let mid = floor((high + low) * 0.5);
  var hit = Hit(1e5, vec3f(0.0, 0.0, 1.0), mid, false);
  for (var k = 0; k < 9; k++) {
    let c = mid + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
    let b = blockOf(c);
    let oc = ro - vec3f(c + 0.5, b.y - DEEP * 0.5);
    let o = vec3f(turned(oc.xy, b.x), oc.z);
    let d = vec3f(turned(rd.xy, b.x), rd.z);
    let inv = 1.0 / (d + vec3f(1e-6, 1e-6, 0.0));
    let ext = abs(inv) * vec3f(HALF, HALF, DEEP * 0.5);
    let t1 = -inv * o - ext;
    let t2 = -inv * o + ext;
    let tn = max(max(t1.x, t1.y), t1.z);
    let tf = min(min(t2.x, t2.y), t2.z);
    if (tn < tf && tn > 0.0 && tn < hit.t) {
      var n = vec3f(0.0, 0.0, 1.0);
      if (tn == t1.x) { n = vec3f(-sign(d.x), 0.0, 0.0); } else if (tn == t1.y) { n = vec3f(0.0, -sign(d.y), 0.0); }
      hit = Hit(tn, n, c, true);
    }
  }
  return hit;
}

/// How much of the sun reaches p past the blocks standing round it. Each
/// raised block is read at three heights, softer the further it stands off.
fn shade(p: vec3f, own: vec2f, selfToo: bool) -> f32 {
  let slope = SUN.xy / SUN.z;
  let mid = floor(p.xy + slope * 0.35);
  var lit = 1.0;
  for (var k = 0; k < 9; k++) {
    let c = mid + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
    if (!selfToo && all(c == own)) { continue; }
    let b = blockOf(c);
    if (b.y < p.z + 0.004) { continue; }
    var dark = 0.0;
    for (var s = 0; s < 3; s++) {
      let h = b.y - DEEP * 0.5 * f32(s) - p.z;
      if (h < 0.0) { continue; }
      let q = abs(turned(p.xy + slope * h - c - 0.5, b.x)) - HALF;
      let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
      let blur = 0.012 + 0.11 * h;
      dark = max(dark, 1.0 - smoothstep(-blur, blur, sd));
    }
    lit *= 1.0 - dark;
  }
  return lit;
}

/// Contact shade from the sky being shut out by raised blocks close by.
fn shut(p: vec3f, own: vec2f) -> f32 {
  let mid = floor(p.xy);
  var open = 1.0;
  for (var k = 0; k < 9; k++) {
    let c = mid + vec2f(f32(k % 3 - 1), f32(k / 3 - 1));
    if (all(c == own)) { continue; }
    let b = blockOf(c);
    let up = b.y - p.z;
    if (up < 0.01) { continue; }
    let q = abs(turned(p.xy - c - 0.5, b.x)) - HALF;
    let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
    open *= 1.0 - 0.5 * min(up * 3.0, 1.0) * exp(-max(sd, 0.0) * 5.0);
  }
  return open;
}

/// Late sun through a tall window: panes crossed by slim bars, laid across
/// the floor, with leaves moving somewhere outside.
fn panes(p: vec3f) -> f32 {
  let g = p.xy - SUN.xy / SUN.z * p.z;
  let q = vec2f(dot(g, vec2f(0.86, 0.51)), dot(g, vec2f(-0.51, 0.86)));
  let w = vec2f(3.7, 3.0);
  let e = abs(fract(q / w + vec2f(0.33, 0.52)) - 0.5) * w;
  let bar = smoothstep(0.08, 0.26, w.x * 0.5 - e.x) * smoothstep(0.08, 0.26, w.y * 0.5 - e.y);
  let sway = vec2f(0.10 * sin(view.time * 0.6), 0.07 * cos(view.time * 0.47));
  let leaf = smoothstep(0.40, 0.66, vnoise(g * 0.62 + sway + 3.0) * 0.65 + vnoise(g * 1.7 - sway * 2.0) * 0.35);
  return bar * mix(0.42, 1.0, leaf);
}

/// Long grain of a plank, with darker late wood.
fn grainOf(q: vec2f, seed: f32) -> f32 {
  let bend = vnoise(vec2f(q.x * 1.3, q.y * 2.0) + seed * 17.0) * 0.30;
  let rings = vnoise(vec2f(q.x * 0.9, (q.y + bend) * 15.0) + seed * 41.0);
  let fine = vnoise(vec2f(q.x * 5.0, q.y * 130.0) + seed * 9.0);
  return rings * 0.65 + fine * 0.35;
}

/// The room as the lacquer sees it: a bright window up and left, dim walls.
fn room(r: vec3f) -> vec3f {
  let w = vec2f(dot(r, normalize(vec3f(0.62, 0.78, 0.0))), r.z);
  let ahead = dot(r, normalize(vec3f(-0.30, 0.86, 0.42)));
  let pane = smoothstep(0.52, 0.46, abs(w.x - 0.42)) * smoothstep(0.30, 0.36, w.y) * smoothstep(0.80, 0.72, w.y);
  let bars = smoothstep(0.012, 0.03, abs(w.x - 0.42)) * smoothstep(0.012, 0.03, abs(w.y - 0.56));
  return vec3f(0.16, 0.15, 0.15) * (0.6 + 0.6 * r.z) + vec3f(1.25, 1.12, 0.95) * pane * bars * smoothstep(0.1, 0.5, ahead);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = (vec2f(uv.x, 1.0 - uv.y) * 2.0 - 1.0) * vec2f(view.aspect, 1.0) * view.eye.w;
  let rd = normalize(view.fwd.xyz + view.right.xyz * s.x + view.up.xyz * s.y);
  let ro = view.eye.xyz;
  let hit = trace(ro, rd);
  var col = vec3f(0.0);
  let grit = view.quiet.w;

  if (!hit.found) {
    // The bed under a raised block: dark boards, dust, hardly any light.
    let t = (-DEEP - ro.z) / rd.z;
    let p = ro + rd * t;
    let g = grainOf(p.xy * 0.7, 0.3);
    let wood = vec3f(0.17, 0.095, 0.05) * (0.6 + 0.7 * g);
    let sun = shade(p + vec3f(0.0, 0.0, 0.001), vec2f(99.0), true) * panes(p);
    col = wood * (vec3f(3.4, 2.75, 1.95) * SUN.z * sun + vec3f(0.18, 0.2, 0.25) * 0.6);
  } else {
    let p = ro + rd * hit.t;
    let c = hit.cell;
    let b = blockOf(c);
    let q = turned(p.xy - c - 0.5, b.x);
    let px = 2.0 * view.eye.w / view.res.y * hit.t;
    let seed = hash21(c * vec2f(0.77, 1.91) + 2.0);

    // What this block is, from its place on the floor.
    let h = hash21(c * vec2f(1.37, 2.11) + 40.0);
    let h2 = hash21(c * vec2f(3.1, 0.71) + 90.0);
    let h3 = hash21(c * vec2f(0.53, 5.3) + 10.0);
    let m = i32(h * 8.0);
    var base = select(i32(h2 * 4.0), 4, h2 < 0.42);
    var fig = i32(h3 * 5.0);
    if (fig == base) { fig = (fig + 1 + i32(h * 3.0)) % 5; }

    // Blocks whose place is under the headline are left bare.
    let home = vec3f(c + 0.5, 0.0) - ro;
    let dz = dot(home, view.fwd.xyz);
    let at = vec2f(dot(home, view.right.xyz) / view.aspect, dot(home, view.up.xyz)) / (dz * view.eye.w) * 0.5 + 0.5;
    let bare = at.x < view.quiet.x && at.y < view.quiet.y;

    let g = grainOf(q, seed);
    let maple = MAPLE * mix(vec3f(0.70, 0.62, 0.50), vec3f(1.12, 1.10, 1.06), g) * (0.88 + 0.24 * hash21(c + 7.0));
    var n = hit.n;
    var alb = maple;
    var gloss = 0.35;
    var groove = 1.0;

    if (hit.n.z > 0.5) {
      let d = figure(q, m);
      let e = 0.006;
      let gd = vec2f(figure(q + vec2f(e, 0.0), m) - d, figure(q + vec2f(0.0, e), m) - d) / e;
      let aa = max(px * 0.8, 0.002);
      var bc = ink(base);
      var fc = ink(fig);
      var bw = select(0.0, 1.0, base == 4);
      var fw = select(0.0, 1.0, fig == 4);
      if (bare) { bw = 1.0; fw = 1.0; }
      let inside = 1.0 - smoothstep(-aa, aa, d);
      // Paint rubbed into the wood: the grain still reads through it.
      let thin = 0.80 + 0.34 * g;
      let walnut = MAPLE * vec3f(0.74, 0.66, 0.56) * (0.7 + 0.5 * g);
      let thinB = select(thin, 0.90 + 0.17 * g, base == 3);
      let thinF = select(thin, 0.90 + 0.17 * g, fig == 3);
      bc = mix(bc * thinB, maple, bw);
      fc = mix(fc * thinF, select(maple * vec3f(0.93, 0.88, 0.8), walnut, bare), fw);
      alb = mix(bc, fc, inside);
      gloss = mix(mix(0.9, 0.35, bw), mix(0.9, 0.35, fw), inside);

      // The figure is a separate piece let into the block: a fine joint
      // round it, one lip in the light and the other in shade.
      let wj = max(0.010, px);
      let joint = exp(-pow(d / wj, 2.0)) * min(1.0, 0.012 / px);
      n = normalize(n - vec3f(gd * clamp(d / wj, -1.0, 1.0) * joint * 0.9, 0.0));
      groove *= 1.0 - 0.55 * joint;

      // Eased edges, worn back to the wood where hands and neighbours rub.
      let rim = 0.5 - max(abs(q.x), abs(q.y));
      let side = select(vec2f(0.0, sign(q.y)), vec2f(sign(q.x), 0.0), abs(q.x) > abs(q.y));
      let wide = max(0.030, px);
      let ease = 1.0 - smoothstep(0.0, wide, rim);
      n = normalize(n + vec3f(side * ease * 0.95 * min(1.0, 0.03 / px), 0.0));
      // Corners take the knocks; along an edge there is only a chip now and then.
      let corner = 1.0 - smoothstep(0.02, 0.20, 0.5 - min(abs(q.x), abs(q.y)));
      let rub = smoothstep(0.70 - 0.24 * corner, 0.80 - 0.12 * corner, vnoise(q * 7.0 + c * 5.3) * 0.65 + vnoise(q * 31.0 + c * 3.1) * 0.35);
      alb = mix(alb, maple * 1.05, smoothstep(0.1, 0.5, ease + 0.35 * corner * rub) * rub * 0.8 * step(rim, 0.045));
      let slit = 1.0 - smoothstep(0.004, 0.010 + px, rim);
      groove *= 1.0 - 0.72 * slit * (1.0 - min(b.y * 6.0, 1.0)) * min(1.0, 0.016 / px);
      // The tooth of the grain, faded before it goes below a pixel.
      let tooth = vnoise(vec2f(q.x * 6.0, q.y * 95.0) + seed * 30.0) - 0.5;
      n = normalize(n + vec3f(0.0, tooth * 0.12 * grit * clamp(1.4 - px * 90.0, 0.0, 1.0), 0.0));
    } else {
      // Sides: bare wood, end grain on two of them.
      let u = select(q.x, q.y, abs(hit.n.x) > 0.5);
      let z = p.z - b.y;
      let end = vnoise(vec2f(u * 40.0, z * 60.0) + seed * 9.0) * 0.5 + vnoise(vec2f(u * 9.0 + z * 7.0, z * 22.0) + seed) * 0.5;
      let long = grainOf(vec2f(u, z * 1.3), seed + 0.5);
      alb = MAPLE * mix(0.62, 1.0, select(long, end, abs(hit.n.x) > 0.5));
    }

    // Back from the block's own turn to the room.
    let cs = cos(b.x);
    let sn = sin(b.x);
    let nw = normalize(vec3f(cs * n.x - sn * n.y, sn * n.x + cs * n.y, n.z));
    let sun = shade(p + vec3f(0.0, 0.0, 0.002), c, false) * panes(p);
    let ao = shut(p, c) * mix(0.45, 1.0, smoothstep(-DEEP, 0.12, p.z));
    let key = vec3f(3.5, 2.78, 1.92);
    let ndl = max(dot(nw, SUN), 0.0);
    let sky = mix(vec3f(0.30, 0.25, 0.21), vec3f(0.42, 0.48, 0.60), clamp(0.5 + 0.5 * nw.z + 0.25 * nw.y, 0.0, 1.0));
    col = alb * (key * ndl * sun + sky * ao) * groove;

    // Satin lacquer: a broad sheen of the sun and the window in the room.
    let hv = normalize(SUN - rd);
    let ndh = max(dot(nw, hv), 0.0);
    let fres = 0.04 + 0.5 * pow(1.0 - max(dot(nw, -rd), 0.0), 5.0);
    col += key * sun * gloss * (0.10 * pow(ndh, 42.0) + 0.55 * pow(ndh, 420.0)) * ndl;
    let bump = (vnoise(q * vec2f(5.0, 26.0) + c * 3.0) - 0.5) * 0.05;
    col += room(reflect(rd, normalize(nw + vec3f(bump, bump, 0.0)))) * fres * gloss * ao * groove * 1.3;
  }

  // Light falls off into the room.
  let v = uv - vec2f(0.42, 0.42);
  col *= 1.06 - 0.62 * dot(v, v);
  col = pow(filmic(col * 0.62), vec3f(1.0 / 2.2));
  return vec4f(col + dither(uv, view.res), 1.0);
}

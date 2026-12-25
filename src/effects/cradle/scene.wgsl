// A Newton's cradle on a desk by a window, ray traced. Five polished steel
// balls hang from a chrome frame on fine nylon lines, two to a ball in a V so
// they swing in one plane. The frame stands in a lacquered walnut base on a
// pale stone desk, in front of a deep green wall. Late sun comes in through a
// paned window behind the viewer and lays its bright panes, and the sharp
// shadow of the cradle, over desk and wall; a soft sky light falls from above.
//
// Every ball is a mirror, so each ray bounces up to four times: a ball shows
// the window, the walls, the walnut base, the desk and its neighbours, and
// the neighbours inside them. The walnut is lacquered, so it mirrors the balls
// faintly at a glancing angle.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,             // camera position, focal length
  look: vec4f,            // camera target, unused
  shift: vec4f,           // lens shift x, y, key light level, unused
  ball: array<vec4f, 5>,  // centre xyz, swing angle
}
@group(0) @binding(0) var<uniform> view: View;

const RB = 0.1;          // ball radius
const LEN = 0.72;        // rail to ball centre
const TOP = 1.0;         // rail height
const ZR = 0.26;         // rails sit either side, at z = +-ZR
const XP = 0.62;         // posts at x = +-XP
const RF = 0.0125;       // frame rod radius
const RE = 0.016;        // eyelet radius
const RS = 0.0011;       // line radius
const BX = vec3f(0.8, 0.045, 0.4); // base half size
const BY = -0.045;       // base centre height
const DESK = -0.09;

// The key softbox: centre, half size in x and z, facing down.
const KEY_C = vec3f(0.25, 2.5, 0.45);
const KEY_H = vec2f(1.1, 0.8);
const KEY_COL = vec3f(1.0, 0.96, 0.9);

// The sun, and the window it comes through: panes across and up.
const SUN = vec3f(-0.545, 0.470, 0.694);
const SUN_R = vec3f(0.7865, 0.0, 0.6176);
const SUN_U = vec3f(-0.2903, -0.8826, 0.3697) * -1.0;
const SUN_COL = vec3f(1.0, 0.80, 0.55) * 4.6;
const WALL = -1.55;      // the wall behind the desk
const WALL_COL = vec3f(0.050, 0.150, 0.125);

const MISS = 0u;
const M_BALL = 1u;
const M_FRAME = 2u;
const M_WOOD = 3u;
const M_DESK = 4u;

struct Hit {
  t: f32,
  n: vec3f,
  m: u32,
}

fn sq(x: f32) -> f32 { return x * x; }

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn iSphere(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> f32 {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - r * r);
  if (h < 0.0) { return -1.0; }
  return -b - sqrt(h);
}

// iq's capsule intersection.
fn iCapsule(ro: vec3f, rd: vec3f, pa: vec3f, pb: vec3f, r: f32) -> f32 {
  let ba = pb - pa;
  let oa = ro - pa;
  let baba = dot(ba, ba);
  let bard = dot(ba, rd);
  let baoa = dot(ba, oa);
  let rdoa = dot(rd, oa);
  let oaoa = dot(oa, oa);
  let a = baba - bard * bard;
  let b = baba * rdoa - baoa * bard;
  let c = baba * oaoa - baoa * baoa - r * r * baba;
  let h = b * b - a * c;
  if (h >= 0.0) {
    let t = (-b - sqrt(h)) / a;
    let y = baoa + t * bard;
    if (y > 0.0 && y < baba) { return t; }
    let oc = select(ro - pb, oa, y <= 0.0);
    let b2 = dot(rd, oc);
    let c2 = dot(oc, oc) - r * r;
    let h2 = b2 * b2 - c2;
    if (h2 > 0.0) { return -b2 - sqrt(h2); }
  }
  return -1.0;
}

fn capNormal(p: vec3f, a: vec3f, b: vec3f) -> vec3f {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  return normalize(p - (a + ba * h));
}

// iq's box intersection, returning t and the face normal.
fn iBox(ro: vec3f, rd: vec3f, c: vec3f, h: vec3f) -> vec4f {
  let m = 1.0 / rd;
  let n = m * (ro - c);
  let k = abs(m) * h;
  let t1 = -n - k;
  let t2 = -n + k;
  let tN = max(max(t1.x, t1.y), t1.z);
  let tF = min(min(t2.x, t2.y), t2.z);
  if (tN > tF || tF < 0.0) { return vec4f(-1.0); }
  let nor = -sign(rd) * step(t1.yzx, t1.xyz) * step(t1.zxy, t1.xyz);
  return vec4f(tN, nor);
}

fn framePart(i: i32) -> array<vec3f, 2> {
  // Four posts, then the two rails. The rods meet in rounded corners.
  let sx = select(-XP, XP, (i & 1) == 1);
  let sz = select(-ZR, ZR, (i & 2) == 2);
  if (i < 4) { return array<vec3f, 2>(vec3f(sx, 0.0, sz), vec3f(sx, TOP, sz)); }
  let z = select(-ZR, ZR, i == 5);
  return array<vec3f, 2>(vec3f(-XP, TOP, z), vec3f(XP, TOP, z));
}

fn eyelet(i: i32) -> vec3f {
  let b = view.ball[i];
  let up = vec3f(-sin(b.w), cos(b.w), 0.0);
  return b.xyz + up * (RB + RE * 0.35);
}

/// With `rod` at 0 the frame is left out; see `rods`.
fn trace(ro: vec3f, rd: vec3f, tmax: f32, rod: f32) -> Hit {
  var h = Hit(tmax, vec3f(0.0), MISS);
  for (var i = 0; i < 5; i++) {
    let c = view.ball[i].xyz;
    let t = iSphere(ro, rd, c, RB);
    if (t > 0.0 && t < h.t) { h = Hit(t, normalize(ro + rd * t - c), M_BALL); }
    let e = eyelet(i);
    let te = iSphere(ro, rd, e, RE);
    if (te > 0.0 && te < h.t) { h = Hit(te, normalize(ro + rd * te - e), M_BALL); }
  }
  for (var i = 0; i < select(6, 0, rod <= 0.0); i++) {
    let s = framePart(i);
    let t = iCapsule(ro, rd, s[0], s[1], rod);
    if (t > 1e-3 && t < h.t) { h = Hit(t, capNormal(ro + rd * t, s[0], s[1]), M_FRAME); }
  }
  let bx = iBox(ro, rd, vec3f(0.0, BY, 0.0), BX);
  if (bx.x > 0.0 && bx.x < h.t) { h = Hit(bx.x, bx.yzw, M_WOOD); }
  if (rd.y < 0.0) {
    let t = (DESK - ro.y) / rd.y;
    if (t > 0.0 && t < h.t) { h = Hit(t, vec3f(0.0, 1.0, 0.0), M_DESK); }
  }
  return h;
}

// The softbox is big, so shadows are soft: from a point, the light is a disc
// LR radians across, and an occluder a radians across, off its centre by o,
// covers part of it. For a rod the overlap is a strip; for a ball a disc.
const SKY_R = 0.34;
/// The sun through old window glass, a good deal smaller.
const SUN_W = 0.016;

fn cover(o: f32, a: f32, LR: f32) -> f32 {
  return clamp((min(o + a, LR) - max(o - a, -LR)) / (2.0 * LR), 0.0, 1.0);
}

fn sphShadow(p: vec3f, l: vec3f, c: vec3f, r: f32, LR: f32) -> f32 {
  let t = dot(c - p, l);
  if (t <= r * 0.5) { return 1.0; }
  let a = r / t;
  let o = length(c - p - l * t) / t;
  return 1.0 - cover(o, a, LR) * min(1.0, a / LR);
}

fn rodShadow(p: vec3f, l: vec3f, a: vec3f, b: vec3f, r: f32, LR: f32) -> f32 {
  let ba = b - a;
  let pa = p - a;
  let bb = dot(ba, ba);
  let lb = dot(l, ba);
  let den = bb - lb * lb;
  let s = clamp((dot(pa, ba) * 1.0 - lb * dot(l, pa)) / max(den, 1e-6), 0.0, 1.0);
  let q = a + ba * s;
  let t = dot(q - p, l);
  if (t <= r) { return 1.0; }
  let o = length(q - p - l * t) / t;
  return 1.0 - cover(o, r / t, LR);
}

fn shadow(p: vec3f, l: vec3f, LR: f32) -> f32 {
  var s = 1.0;
  for (var i = 0; i < 5; i++) {
    s *= sphShadow(p, l, view.ball[i].xyz, RB, LR);
  }
  for (var i = 0; i < 6; i++) {
    let f = framePart(i);
    s *= rodShadow(p, l, f[0], f[1], RF, LR);
  }
  return s;
}

// How much of the sky a sphere blocks from a point, after iq.
fn sphOcclusion(p: vec3f, n: vec3f, c: vec3f, r: f32) -> f32 {
  let d = c - p;
  let l = length(d);
  let nl = dot(n, d / l);
  let h = l / r;
  return max(0.0, nl) / (h * h);
}

fn ambientOcclusion(p: vec3f, n: vec3f) -> f32 {
  var o = 0.0;
  for (var i = 0; i < 5; i++) { o += sphOcclusion(p, n, view.ball[i].xyz, RB); }
  // The posts stand in the base: a little darker round each foot.
  for (var i = 0; i < 4; i++) {
    let f = framePart(i);
    let d = length(p.xz - f[0].xz);
    o += 0.6 * exp(-max(d - RF, 0.0) * 40.0) * smoothstep(0.08, 0.0, p.y);
  }
  return clamp(1.0 - o, 0.0, 1.0);
}

fn rect(p: vec2f, h: vec2f, soft: f32) -> f32 {
  let q = abs(p) - h;
  return smoothstep(soft, -soft, max(q.x, q.y));
}

/// The bright panes the window lets through, seen square on to the sun.
fn panes(q: vec2f, soft: f32) -> f32 {
  let h = vec2f(1.02, 0.86);
  let bars = abs(fract((q + h) / vec2f(0.68, 0.573) + 0.5) - 0.5) * vec2f(0.68, 0.573);
  let open = smoothstep(0.026 - soft, 0.026 + soft, min(bars.x, bars.y));
  return rect(q, h, soft) * open;
}

/// Sun reaching a point: through the panes and past the cradle.
fn sunLight(p: vec3f, n: vec3f) -> vec3f {
  let c = dot(n, SUN);
  if (c <= 0.0) { return vec3f(0.0); }
  let q = vec2f(dot(p, SUN_R), dot(p, SUN_U)) - vec2f(-0.16, 0.10);
  let through = panes(q, 0.016);
  if (through <= 0.0) { return vec3f(0.0); }
  // The hazy shade of leaves outside, moving a little.
  let leaf = vnoise(q * 3.1 + vec2f(view.time * 0.05, 0.03 * sin(view.time * 0.6))) * 0.6 + vnoise(q * 7.3 - vec2f(0.0, view.time * 0.06)) * 0.4;
  let dapple = mix(0.42, 1.0, smoothstep(0.34, 0.58, leaf));
  return SUN_COL * c * through * dapple * shadow(p + n * 1e-3, SUN, SUN_W) * view.shift.z;
}

/// The painted wall behind the desk.
fn wallAt(p: vec3f) -> vec3f {
  let n = vec3f(0.0, 0.0, 1.0);
  let brush = vnoise(p.xy * vec2f(5.0, 9.0)) * 0.6 + vnoise(p.xy * vec2f(70.0, 44.0)) * 0.4;
  let alb = WALL_COL * (0.90 + 0.20 * brush);
  let d = KEY_C - p;
  let sky = max(dot(n, normalize(d)), 0.0) / (1.0 + 0.32 * dot(d, d)) * 2.1;
  let corner = 1.0 - 0.5 * exp(-(p.y - DESK) * 5.0);
  return alb * (KEY_COL * (sky + 0.16) * corner * view.shift.z + sunLight(p, n) * 1.15);
}

/// What lies past everything solid, seen from ro along rd.
fn backdrop(ro: vec3f, rd: vec3f) -> vec3f {
  if (rd.z < -1e-3) {
    let p = ro + rd * ((WALL - ro.z) / rd.z);
    if (abs(p.x) < 7.0 && p.y < 5.0) { return wallAt(p); }
  }
  // The rest of the room: pale ceiling, green walls in shade.
  return mix(vec3f(0.045, 0.075, 0.066), vec3f(0.34, 0.34, 0.31), smoothstep(0.15, 0.75, rd.y));
}

fn env(ro: vec3f, rd: vec3f, soft: f32) -> vec3f {
  var c = backdrop(ro, rd);
  // A soft sky light overhead, brighter at its middle.
  if (rd.y > 0.0) {
    let t = (KEY_C.y - ro.y) / rd.y;
    let q = (ro + rd * t).xz - KEY_C.xz;
    let inside = rect(q, KEY_H, 0.08);
    c = mix(c, KEY_COL * 4.2 * (1.0 - 0.35 * length(q / KEY_H)), inside);
  }
  // The window itself, tall and paned, with the evening garden low in it.
  let w = dot(rd, SUN);
  if (w > 0.2) {
    let q = vec2f(dot(rd, SUN_R), dot(rd, SUN_U)) / w;
    let k = panes(q / vec2f(0.46, 0.50) * vec2f(1.02, 0.86), max(0.012, soft));
    let garden = mix(vec3f(1.1, 1.0, 0.42), vec3f(4.6, 4.5, 4.2), smoothstep(-0.32, -0.02, q.y + 0.1 * vnoise(q * 9.0)));
    c = mix(c, garden, k);
    c += vec3f(16.0, 12.0, 7.5) * exp(-dot(q, q) * 300.0) * k;
  }
  return c;
}

// Light from the key softbox on a diffuse point, treated as a small area light.
fn keyLight(p: vec3f, n: vec3f) -> vec3f {
  let d = KEY_C - p;
  let dist2 = dot(d, d);
  let l = d / sqrt(dist2);
  let area = 4.0 * KEY_H.x * KEY_H.y;
  let e = max(dot(n, l), 0.0) * l.y * area / (3.14159 * dist2 + area);
  if (e <= 0.0) { return vec3f(0.0); }
  return KEY_COL * e * 3.4 * shadow(p + n * 1e-3, l, SKY_R) * view.shift.z;
}

fn walnut(p: vec3f, n: vec3f) -> vec3f {
  // The grain runs along the base; on its ends you see across it.
  var u = p.z * 34.0;
  var v = p.x * 1.6;
  if (abs(n.z) > 0.5) { u = p.y * 26.0 + p.x * 0.3; }
  if (abs(n.x) > 0.5) { u = length(vec2f(p.z, p.y + 0.6)) * 60.0; v = p.z * 4.0; }
  let warp = vnoise(vec2f(v, u * 0.12)) * 5.0 + vnoise(vec2f(v * 4.0, u * 0.4)) * 1.5 + vnoise(vec2f(v * 0.5, u * 0.03)) * 6.0;
  let ring = fract(u + warp);
  let fig = smoothstep(0.0, 0.25, ring) * smoothstep(1.0, 0.55, ring);
  let pore = vnoise(vec2f(p.x * 90.0, u * 7.0));
  let dark = vec3f(0.062, 0.034, 0.020);
  let light = vec3f(0.158, 0.090, 0.052);
  // Broad bands of heartwood first, the year rings only drawn faintly in them,
  // each with its own strength.
  let band = vnoise(vec2f(v * 0.7, u * 0.09 + warp * 0.22));
  let each = 0.12 + 0.34 * hash21(vec2f(floor(u + warp), 3.0));
  let hair = vnoise(vec2f(p.x * 14.0, (u + warp) * 9.0));
  var c = mix(dark, light, clamp(0.12 + band * 0.72 + (fig - 0.6) * each + (hair - 0.5) * 0.22, 0.0, 1.0));
  c *= 0.82 + 0.18 * smoothstep(0.25, 0.75, pore);
  return c;
}

/// Honed limestone: fine grain, soft clouds, a few small fossils.
fn limestone(p: vec3f) -> vec3f {
  let cloud = vnoise(p.xz * 3.1) * 0.6 + vnoise(p.xz * 8.7 + 3.0) * 0.4;
  let grain = vnoise(p.xz * 260.0) * 0.5 + vnoise(p.xz * 97.0) * 0.5;
  let shell = smoothstep(0.80, 0.86, vnoise(p.xz * vec2f(74.0, 51.0) + 11.0));
  return vec3f(0.47, 0.42, 0.345) * (0.84 + 0.22 * cloud) * (0.90 + 0.20 * grain) * (1.0 - 0.06 * shell);
}

/// Tilts a box normal toward the edge it is near, a small bevel that catches
/// the light along the corners of the base.
fn bevel(p: vec3f, n: vec3f) -> vec3f {
  let q = p - vec3f(0.0, BY, 0.0);
  let e = BX - abs(q);
  let b = 0.007;
  var m = n;
  let s = sign(q);
  if (abs(n.y) > 0.5) {
    m += vec3f(s.x * smoothstep(b, 0.0, e.x), 0.0, s.z * smoothstep(b, 0.0, e.z));
  } else if (abs(n.z) > 0.5) {
    m += vec3f(s.x * smoothstep(b, 0.0, e.x), s.y * smoothstep(b, 0.0, e.y), 0.0);
  } else {
    m += vec3f(0.0, s.y * smoothstep(b, 0.0, e.y), s.z * smoothstep(b, 0.0, e.z));
  }
  return normalize(m);
}

fn fresnel(f0: vec3f, c: f32) -> vec3f {
  let k = pow(1.0 - clamp(c, 0.0, 1.0), 5.0);
  return f0 + (1.0 - f0) * k;
}

// The nylon lines, drawn over the first hit as hairlines: each one is two,
// from the ball's eyelet up to the rail either side.
fn lines(ro: vec3f, rd: vec3f, tmax: f32, col: vec3f, pxa: f32) -> vec3f {
  var c = col;
  for (var i = 0; i < 5; i++) {
    let e = eyelet(i) + vec3f(0.0, RE * 0.6, 0.0);
    let top = vec3f(view.ball[i].x - sin(view.ball[i].w) * LEN, TOP - RF * 0.6, 0.0);
    for (var j = 0; j < 2; j++) {
      let a = e;
      let b = vec3f(top.x, top.y, select(-ZR, ZR, j == 1));
      let ba = b - a;
      let oa = ro - a;
      let bb = dot(ba, ba);
      let rb = dot(rd, ba);
      let den = bb - rb * rb;
      let s = clamp((dot(oa, ba) - rb * dot(rd, oa)) / max(den, 1e-7), 0.0, 1.0);
      let q = a + ba * s;
      let t = dot(q - ro, rd);
      if (t <= 0.0 || t > tmax) { continue; }
      let d = length(ro + rd * t - q);
      let w = t * pxa;
      let cover = clamp(2.0 * RS / w, 0.0, 1.0) * clamp(1.0 - (d - RS) / w, 0.0, 1.0);
      if (cover <= 0.0) { continue; }
      // Clear nylon: it glows where the softbox lights it from behind and
      // along its length, otherwise it is nearly invisible.
      let dir = normalize(ba);
      let l = normalize(KEY_C - q);
      let glint = pow(1.0 - abs(dot(dir, normalize(l - rd))), 6.0);
      let lc = vec3f(0.20, 0.22, 0.21) + KEY_COL * (0.12 + 1.2 * glint) * view.shift.z;
      c = mix(c, lc, cover * 0.7);
    }
  }
  return c;
}

/// A chrome rod. It is so thin that the whole room is squeezed into a few
/// pixels across it, which no ray can sample cleanly, so it gets the room in
/// broad strokes: desk below, green wall and dim room round about, the window
/// and the sky light as long clean streaks.
fn chrome(p: vec3f, r: vec3f, n: vec3f, c: f32) -> vec3f {
  let below = vec3f(0.44, 0.38, 0.29) * (0.55 + 0.45 * smoothstep(0.9, -0.4, r.x));
  let round = mix(vec3f(0.095, 0.115, 0.105), vec3f(0.030, 0.085, 0.070), smoothstep(0.2, -0.3, r.z));
  var e = mix(below, round, smoothstep(-0.30, 0.02, r.y));
  e = mix(e, vec3f(0.30, 0.31, 0.29), smoothstep(0.25, 0.8, r.y));
  let q = normalize(r.xz + 1e-5);
  let w = dot(q, normalize(SUN.xz));
  e += vec3f(4.2, 3.9, 3.3) * smoothstep(0.90, 0.955, w) * smoothstep(0.75, 0.45, abs(r.y - 0.25));
  e += vec3f(0.55, 0.60, 0.58) * smoothstep(0.80, 0.90, dot(q, vec2f(0.96, -0.28)));
  e += KEY_COL * 3.0 * smoothstep(0.62, 0.86, r.y);
  let foot = mix(0.35, 1.0, smoothstep(0.0, 0.06, p.y));
  return e * foot * (0.72 + 0.28 * pow(1.0 - c, 3.0)) * view.shift.z;
}

/// The frame as a ball mirrors it: thinner than a pixel, so no ray can be sure
/// of meeting it. Each rod is laid over what the ray found by how much of the
/// pixel it covers, `spread` being how fast the pixel widens off the ball.
fn rods(ro: vec3f, rd: vec3f, tmax: f32, col: vec3f, spread: f32) -> vec3f {
  var c = col;
  for (var i = 0; i < 6; i++) {
    let s = framePart(i);
    let ba = s[1] - s[0];
    let oa = ro - s[0];
    let rb = dot(rd, ba);
    let k = clamp((dot(oa, ba) - rb * dot(rd, oa)) / max(dot(ba, ba) - rb * rb, 1e-6), 0.0, 1.0);
    let q = s[0] + ba * k;
    let t = dot(q - ro, rd);
    if (t <= 0.02 || t > tmax) { continue; }
    let w = max(t * spread, 1e-4);
    let d = length(ro + rd * t - q);
    let part = clamp(2.0 * RF / w, 0.0, 1.0) * smoothstep(RF + w, max(RF - w, 0.0), d);
    let up = clamp((ro + rd * t - q).y / RF, -1.0, 1.0);
    c = mix(c, vec3f(0.30, 0.32, 0.30) + KEY_COL * 0.7 * smoothstep(0.0, 0.8, up) * view.shift.z, part * 0.85);
  }
  return c;
}

fn radiance(ro0: vec3f, rd0: vec3f, pxa: f32) -> vec3f {
  var ro = ro0;
  var rd = rd0;
  var thr = vec3f(1.0);
  var col = vec3f(0.0);
  var spread = 0.0;       // how fast the pixel widens, once a ball has bent it
  for (var b = 0; b < 5; b++) {
    let h = trace(ro, rd, 40.0, select(RF, 0.0, spread > 0.0));
    if (spread > 0.0) {
      // Work out how much the rods hide, and what they show instead.
      let over = rods(ro, rd, h.t, vec3f(0.0), spread);
      let kept = rods(ro, rd, h.t, vec3f(1.0), spread) - over;
      col += thr * over;
      thr *= kept;
    }
    if (h.m == MISS || (h.m == M_DESK && ro.z + rd.z * h.t < WALL)) {
      // The lights only show in the steel, never straight on.
      col += thr * select(backdrop(ro, rd), env(ro, rd, spread * 1.4), b > 0);
      break;
    }
    let p = ro + rd * h.t;
    var n = h.n;
    if (h.m == M_FRAME) {
      col += thr * chrome(p, reflect(rd, n), n, max(-dot(rd, n), 0.0));
      break;
    }
    if (h.m == M_BALL) {
      // Polished steel and chrome: almost all mirror, a trace of diffuse.
      let f0 = vec3f(0.80, 0.79, 0.77);
      let c = -dot(rd, n);
      let f = fresnel(f0, c);
      col += thr * vec3f(0.006) * (1.0 - f);
      thr *= f;
      ro = p + n * 3e-3;
      rd = reflect(rd, n);
      spread = (spread + 2.0 * pxa * h.t / (RB * max(c, 0.15))) * (1.0 + 2.0 * h.t * select(0.0, 1.0, b > 0));
      continue;
    }
    if (h.m == M_WOOD) {
      n = bevel(p, n);
      let alb = walnut(p, h.n);
      let ao = ambientOcclusion(p, n);
      // The bevel may lean away from the eye; it must not turn into a mirror.
      let c = max(max(-dot(rd, n), -dot(rd, h.n)), select(0.16, 0.42, abs(h.n.x) > 0.5));
      let f = fresnel(vec3f(0.04), c);
      let lit = keyLight(p, n) + sunLight(p, n) + vec3f(0.17, 0.18, 0.165) * (0.4 + 0.6 * max(n.y, 0.0)) * ao;
      col += thr * alb * lit * (1.0 - f);
      // Lacquer: a clear coat that mirrors at a glancing angle, the grain
      // just breaking it up a little.
      if (b >= 3) { break; }
      thr *= f * 0.62;
      ro = p + n * 1e-3;
      rd = reflect(rd, n);
      // Brushed on by hand: what it mirrors is soft, more so with distance.
      spread = max(spread, 0.055);
      continue;
    }
    // The desk: honed stone.
    let alb = limestone(p);
    let ao = ambientOcclusion(p, n);
    let near = length(max(abs(p.xz) - BX.xz, vec2f(0.0)));
    let contact = 1.0 - 0.6 * exp(-near * 22.0);
    let back = 1.0 - 0.45 * exp(-(p.z - WALL) * 6.0);
    let lit = keyLight(p, n) * 1.2 + sunLight(p, n) + (vec3f(0.150, 0.165, 0.150) + KEY_COL * 0.10 / (1.0 + 0.25 * dot(p.xz, p.xz))) * ao * contact;
    col += thr * alb * lit * contact * back;
    break;
  }
  return col;
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let ro = view.eye.xyz;
  let ww = normalize(view.look.xyz - ro);
  let uu = normalize(cross(ww, vec3f(0.0, 1.0, 0.0)));
  let vv = cross(uu, ww);
  let f = view.eye.w;
  let pxa = 1.0 / (view.res.y * f);
  var col = vec3f(0.0);
  // Two rays a pixel, on a diagonal, so the mirror edges stay clean.
  for (var k = 0; k < 2; k++) {
    let o = select(vec2f(-0.25, 0.25), vec2f(0.25, -0.25), k == 1) / view.res;
    let q = uv + o;
    let s = vec2f((q.x - 0.5) * view.aspect, 0.5 - q.y) + view.shift.xy;
    let rd = normalize(s.x * uu + s.y * vv + f * ww);
    let h = trace(ro, rd, 40.0, RF);
    var c = radiance(ro, rd, pxa);
    c = lines(ro, rd, select(h.t, 40.0, h.m == MISS), c, pxa);
    // Tone mapped one by one, or a window in the steel leaves jagged rims.
    col += aces(c * 1.05) * 0.5;
  }
  col = pow(col, vec3f(1.0 / 2.2));
  col *= 1.0 - 0.28 * smoothstep(0.4, 1.0, length((uv - 0.5) * vec2f(1.0, 1.1)) * 1.25);
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

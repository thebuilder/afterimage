// A hanging mobile in a white gallery: seven painted steel plates on a chain
// of balanced wire arms, turning slowly in the air. Two spotlights pick it
// out, a warm one high on the left and a weaker cool one on the right, so
// every plate and wire throws two shadows on the plaster wall behind, sharp
// where the piece is near the wall and softening as it turns away.
//
// Plates are flat shapes on vertical planes, wires are thin capsules, and
// both are drawn with coverage from their distance to the pixel, so edges
// stay clean without extra rays. The wall and floor look back at each light
// through the plates and wires for their shadows; a plate's penumbra is its
// edge distance where the shadow ray crosses it, widened by how far that
// crossing is from the wall over how far from the light.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,               // camera position, focal length
  look: vec4f,              // camera target, wire count
  shift: vec4f,             // lens shift x, y, light level, unused
  plate: array<vec4f, 7>,   // centre xyz, facing angle (radians around y)
  shape: array<vec4f, 7>,   // half width, half height, bean warp, in-plane turn
  paint: array<vec4f, 7>,   // colour, gloss
  wire: array<vec4f, 64>,   // pairs: a.xyz and radius, then b.xyz and whether it ends in an eye
}
@group(0) @binding(0) var<uniform> view: View;

const WALL = -1.15;
const FLOOR = -0.78;
const THICK = 0.0075;  // the sheet the plates are cut from

// Two spotlights: position, radius of the lamp, aim point, cone (cos inner, cos outer).
const L1 = vec3f(-1.7, 2.7, 2.3);
const L1R = 0.045;
const L1AIM = vec3f(0.2, 0.25, -1.15);
const L1COL = vec3f(1.0, 0.86, 0.68) * 1.05;
const L2 = vec3f(1.6, 2.4, 3.0);
const L2R = 0.07;
const L2AIM = vec3f(0.35, 0.15, -1.15);
const L2COL = vec3f(0.62, 0.78, 1.0) * 0.33;

fn sq(x: f32) -> f32 { return x * x; }

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn plateN(i: i32) -> vec3f {
  let a = view.plate[i].w;
  return vec3f(-sin(a), 0.0, cos(a));
}

fn plateU(i: i32) -> vec3f {
  let a = view.plate[i].w;
  return vec3f(cos(a), 0.0, sin(a));
}

/// Signed distance to a plate's outline in its own plane: an ellipse bent
/// into a bean or a leaf, the shapes cut from sheet steel.
fn plateSd(i: i32, q0: vec2f) -> f32 {
  let s = view.shape[i];
  let c = cos(s.w);
  let n = sin(s.w);
  var q = vec2f(c * q0.x + n * q0.y, -n * q0.x + c * q0.y);
  // Bend: the shape's spine curves, so one long edge is hollow.
  q.y += s.z * (q.x * q.x / s.x - s.x * 0.35);
  // A pointed end on one side, like a leaf.
  let tip = 1.0 + 0.35 * smoothstep(0.0, 1.0, q.x / s.x) * abs(s.z) * 3.0;
  let ab = vec2f(s.x, s.y / tip);
  let k = length(q / ab);
  return (k - 1.0) * min(ab.x, ab.y) * mix(1.0, 0.7, smoothstep(1.0, 2.0, k));
}

/// Where a ray crosses plate i's plane: t, and the point in plate coordinates.
fn plateHit(ro: vec3f, rd: vec3f, i: i32) -> vec3f {
  let n = plateN(i);
  let d = dot(rd, n);
  if (abs(d) < 1e-4) { return vec3f(-1.0, 0.0, 0.0); }
  let c = view.plate[i].xyz;
  let t = dot(c - ro, n) / d;
  let p = ro + rd * t - c;
  return vec3f(t, dot(p, plateU(i)), p.y);
}

/// Closest approach of a ray to wire k: t along the ray, distance.
fn wireHit(ro: vec3f, rd: vec3f, k: i32) -> vec2f {
  let a = view.wire[k * 2].xyz;
  let b = view.wire[k * 2 + 1].xyz;
  let ba = b - a;
  let oa = ro - a;
  let bb = dot(ba, ba);
  let rb = dot(rd, ba);
  let den = bb - rb * rb;
  let s = clamp((dot(oa, ba) - rb * dot(rd, oa)) / max(den, 1e-8), 0.0, 1.0);
  let q = a + ba * s;
  let t = dot(q - ro, rd);
  return vec2f(t, length(ro + rd * t - q));
}

/// How much of a spotlight reaches p, past every plate and wire.
fn visible(p: vec3f, lp: vec3f, lr: f32) -> f32 {
  let toL = lp - p;
  let dl = length(toL);
  let l = toL / dl;
  var v = 1.0;
  for (var i = 0; i < 7; i++) {
    let h = plateHit(p, l, i);
    if (h.x <= 0.0 || h.x >= dl) { continue; }
    // The lamp's disc, seen from p through the plate's plane.
    // A plate nearly edge on to the light squeezes the disc across it.
    let w = (lr * h.x / (dl - h.x) + 0.0015) / max(abs(dot(l, plateN(i))), 0.08);
    let d = plateSd(i, h.yz);
    v *= smoothstep(-w, w, d);
  }
  let n = i32(view.look.w);
  for (var k = 0; k < n; k++) {
    let h = wireHit(p, l, k);
    if (h.x <= 0.0 || h.x >= dl) { continue; }
    let w = lr * h.x / (dl - h.x) + 0.001;
    let WR = view.wire[k * 2].w;
    // A thin wire hides at most its own width of the lamp.
    let depth = clamp(WR / w, 0.0, 1.0);
    v *= 1.0 - depth * smoothstep(w + WR, 0.0, h.y);
  }
  return v;
}

fn spot(p: vec3f, n: vec3f, lp: vec3f, aim: vec3f, ci: f32, co: f32) -> f32 {
  let l = normalize(lp - p);
  let axis = normalize(aim - lp);
  let cone = smoothstep(co, ci, dot(-l, axis));
  return cone * max(dot(n, l), 0.0);
}

fn lightAt(p: vec3f, n: vec3f) -> vec3f {
  var c = vec3f(0.0);
  let s1 = spot(p, n, L1, L1AIM, 0.94, 0.78);
  if (s1 > 0.0) { c += L1COL * s1 * visible(p, L1, L1R); }
  let s2 = spot(p, n, L2, L2AIM, 0.9, 0.76);
  if (s2 > 0.0) { c += L2COL * s2 * visible(p, L2, L2R); }
  return c * view.shift.z;
}

fn plaster(p: vec2f) -> vec3f {
  let n = vnoise(p * 9.0) * 0.5 + vnoise(p * 37.0) * 0.3 + vnoise(p * 140.0) * 0.2;
  // Rolled on by hand: broad passes, and a faint orange peel up close.
  let pass_ = vnoise(vec2f(p.x * 5.5, p.y * 0.7 + 3.0)) * 0.6 + vnoise(vec2f(p.x * 1.1 + 9.0, p.y * 1.4)) * 0.4;
  return vec3f(0.80, 0.785, 0.76) * (0.935 + 0.05 * n + 0.055 * pass_);
}

/// The room behind the piece: wall, floor, and the shadows on both.
fn room(ro: vec3f, rd: vec3f) -> vec3f {
  var t = (WALL - ro.z) / rd.z;
  var p = ro + rd * t;
  var n = vec3f(0.0, 0.0, 1.0);
  var alb = plaster(p.xy);
  if (p.y < FLOOR) {
    // Pale polished concrete.
    t = (FLOOR - ro.y) / rd.y;
    p = ro + rd * t;
    n = vec3f(0.0, 1.0, 0.0);
    let g = vnoise(p.xz * 3.0) * 0.45 + vnoise(p.xz * 11.0 + 4.0) * 0.3 + vnoise(p.xz * 70.0) * 0.25;
    alb = vec3f(0.50, 0.485, 0.465) * (0.74 + 0.42 * g);
    // Saw cuts between the slabs.
    let cut = min(abs(p.x - 0.55), abs(p.z + 0.42));
    alb *= mix(0.45, 1.0, smoothstep(0.002, 0.006 + 0.002 * t, cut));
  } else {
    // The label beside the work.
    let q = p.xy - vec2f(1.33, -0.12);
    let card = max(abs(q.x) - 0.085, abs(q.y) - 0.055);
    alb *= 1.0 - 0.30 * smoothstep(0.012, 0.0, max(abs(q.x - 0.006) - 0.085, abs(q.y + 0.008) - 0.055)) * step(0.0, card);
    let row = floor((0.042 - q.y) / 0.016);
    let print = smoothstep(0.0032, 0.0022, abs(fract((0.042 - q.y) / 0.016) - 0.5) * 0.016) * step(abs(q.x + 0.012), 0.055 - 0.018 * fract(row * 0.37)) * step(0.0, row) * step(row, 4.0) * smoothstep(0.35, 0.45, vnoise(vec2f(q.x * 260.0, row * 7.0)));
    alb = mix(alb, mix(vec3f(0.90, 0.89, 0.86), vec3f(0.16), print * select(0.6, 0.9, row < 0.5)), smoothstep(0.0012, -0.0012, card));
    // A low skirting, set back by a shadow gap.
    let sk = p.y - FLOOR;
    alb *= mix(0.30, 1.0, smoothstep(0.004, 0.010, abs(sk - 0.075)));
    alb *= mix(0.95, 1.0, smoothstep(0.070, 0.080, sk));
  }
  // Light bounced round a white room, darker into the corner.
  let corner = smoothstep(0.0, 0.35, abs(p.y - FLOOR) + 0.02 * step(p.y, FLOOR) * 10.0 * abs(p.z - WALL));
  let amb = vec3f(0.085, 0.085, 0.09) * (0.55 + 0.45 * corner);
  var c = alb * (amb + lightAt(p, n));
  if (n.y > 0.5) {
    // Waxed: the lit wall comes back in it, smeared by the grind.
    let back = (p.z - WALL) / max(-rd.z, 0.05);
    let w = p + vec3f(rd.x, -rd.y, rd.z) * back;
    let shine = 0.035 + 0.60 * pow(1.0 - abs(rd.y), 5.0);
    let face = vec3f(0.0, 0.0, 1.0);
    let far = exp(-max(w.y - FLOOR, 0.0) * 0.4);
    c += shine * far * plaster(w.xy) * (amb + (L1COL * spot(w, face, L1, L1AIM, 0.94, 0.72) + L2COL * spot(w, face, L2, L2AIM, 0.9, 0.70)) * view.shift.z * 0.85) * (0.9 + 0.2 * vnoise(p.xz * 11.0 + 4.0));
    c *= 1.0 - 0.45 * exp(-(p.z - WALL) * 22.0);
  } else {
    c *= 1.0 - 0.45 * exp(-(p.y - FLOOR) * 45.0);
  }
  return c;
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
  let s = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y) + view.shift.xy;
  let rd = normalize(s.x * uu + s.y * vv + f * ww);
  let pxa = 1.0 / (view.res.y * f);
  // The rays one pixel across and one pixel down, to measure each plate's
  // outline in pixels wherever it is seen, square on or nearly edge on.
  let e = 1.0 / view.res.y;
  let rdx = normalize((s.x + e) * uu + s.y * vv + f * ww);
  let rdy = normalize(s.x * uu + (s.y - e) * vv + f * ww);

  var col = room(ro, rd);

  // Everything in front of the wall that this pixel touches, back to front.
  var ts: array<f32, 14>;
  var cs: array<vec4f, 14>;
  var m = 0;
  for (var i = 0; i < 7; i++) {
    let c0 = view.plate[i].xyz;
    let n0 = plateN(i);
    let u0 = plateU(i);
    let dn = dot(rd, n0);
    let off = dot(c0 - ro, n0);
    // Where the ray goes in and comes out of the sheet, and where it passes
    // nearest the middle: a plate seen edge on is a line of its own thickness.
    let tm = dot(c0 - ro, rd);
    let inv = 1.0 / select(min(dn, -1e-4), max(dn, 1e-4), dn >= 0.0);
    let ta = off * inv - 0.5 * THICK * abs(inv);
    let tb = off * inv + 0.5 * THICK * abs(inv);
    if (tb <= 0.0 || tb < tm - 0.5 || ta > tm + 0.5) { continue; }
    let tc = clamp(tm, max(ta, tm - 0.5), min(tb, tm + 0.5));
    let qa = ro + rd * max(ta, tm - 0.5) - c0;
    let qb = ro + rd * min(tb, tm + 0.5) - c0;
    let qc = ro + rd * tc - c0;
    let fa = vec2f(dot(qa, u0), qa.y);
    let da = plateSd(i, fa);
    let db = plateSd(i, vec2f(dot(qb, u0), qb.y));
    let dc = plateSd(i, vec2f(dot(qc, u0), qc.y));
    let d = min(da, min(db, dc));
    if (d > 0.03) { continue; }
    let hx = plateHit(ro, rdx, i);
    let hy = plateHit(ro, rdy, i);
    let h0 = plateHit(ro, rd, i);
    let d0 = plateSd(i, h0.yz);
    var w = pxa * tm;
    if (hx.x > 0.0 && hy.x > 0.0) {
      w = clamp(abs(plateSd(i, hx.yz) - d0) + abs(plateSd(i, hy.yz) - d0), pxa * tm * 0.7, 0.05);
    }
    // Edge on, the pixel is wider than the sheet and only partly filled.
    let fill = clamp((THICK + abs(dn) * 0.4) / (pxa * tm), 0.0, 1.0);
    let a = smoothstep(w * 0.7, -w * 0.7, d) * fill;
    if (a <= 0.0) { continue; }
    let p = c0 + qa;
    var n = n0;
    if (dn > 0.0) { n = -n; }
    // How much of the pixel is the painted face, the rest being cut edge.
    let front = smoothstep(w * 0.7, -w * 0.7, da) * step(ta, tm + 0.5) * step(tm - 0.5, ta);
    // Sheet steel under enamel laid on with a broad brush: strokes that shift
    // the tone and tip the sheen, thinner and darker round the rim, a few
    // chips where it has knocked against its neighbours.
    let pa = view.paint[i];
    let turn = view.shape[i].w + 0.5;
    let bq = vec2f(cos(turn) * fa.x + sin(turn) * fa.y, -sin(turn) * fa.x + cos(turn) * fa.y);
    let brush = vnoise(vec2f(bq.x * 7.0, bq.y * 95.0) + f32(i) * 7.0) * 0.6 + vnoise(vec2f(bq.x * 16.0, bq.y * 260.0) + f32(i) * 3.0) * 0.4;
    let rim = smoothstep(-0.007, -0.0005, da);
    var alb = pa.rgb * (0.86 + 0.24 * brush) * (1.0 - 0.18 * rim);
    let chip = smoothstep(0.90, 0.95, vnoise(fa * 130.0 + f32(i) * 11.0) + 0.05 * rim);
    alb = mix(alb, vec3f(0.30, 0.28, 0.26), chip * rim);
    let tilt = normalize(n + vec3f(0.0, 1.0, 0.0) * (brush - 0.5) * 0.11 + u0 * (vnoise(fa * 9.0) - 0.5) * 0.10 - u0 * fa.x * 1.5 - vec3f(0.0, 1.0, 0.0) * fa.y * 1.1);
    // The sheet is dished a little by the hammer, so the light rolls off across it.
    let lit = lightAt(p + n * 0.002, tilt);
    var c = alb * (vec3f(0.11, 0.105, 0.1) + lit);
    let edgeN = normalize(u0 * sign(dot(u0, -rd)) + vec3f(0.0, 0.35, 0.0));
    var cut = vec3f(0.34, 0.33, 0.32) * (vec3f(0.20) + (L1COL * spot(p, edgeN, L1, L1AIM, 0.94, 0.78) * 1.6 + L2COL * spot(p, edgeN, L2, L2AIM, 0.9, 0.76)) * view.shift.z) + pa.rgb * 0.05;
    for (var k = 0; k < 2; k++) {
      let lp = select(L1, L2, k == 1);
      let lc = select(L1COL, L2COL, k == 1);
      let l = normalize(lp - p);
      let hv = normalize(l - rd);
      let nh = max(dot(tilt, hv), 0.0);
      c += lc * (pow(nh, 22.0) * 0.075 + pow(nh, 160.0) * 0.40) * pa.w * step(0.0, dot(n, l)) * view.shift.z;
    }
    // The bright room behind the eye, faint in the enamel at a slant.
    c += vec3f(0.42, 0.42, 0.44) * (0.03 + 0.5 * pow(1.0 - abs(dn), 5.0)) * pa.w;
    // The hole its wire goes through, with a worn ring of bare steel.
    let hole = length(fa - vec2f(0.0, view.shape[i].y * 0.66)) ;
    let hw = pxa * tm;
    c = mix(c, vec3f(0.40, 0.385, 0.36) * (0.25 + lit), smoothstep(0.0115 + hw, 0.0115 - hw, hole) * 0.85);
    c = mix(c, vec3f(0.02), smoothstep(0.0062 + hw, 0.0062 - hw, hole));
    c = mix(cut, c, front);
    if (m < 14) {
      ts[m] = max(ta, tm - 0.3);
      cs[m] = vec4f(c, a);
      m++;
    }
  }
  let nw = i32(view.look.w);
  for (var k = 0; k < nw; k++) {
    let h = wireHit(ro, rd, k);
    if (h.x <= 0.0) { continue; }
    let WR = view.wire[k * 2].w;
    let w = h.x * pxa;
    let a3 = view.wire[k * 2].xyz;
    let b3 = view.wire[k * 2 + 1].xyz;
    // The little eye turned at the end of each wire, where the next hooks on.
    let toB = b3 - ro;
    let eyeR = 0.0105;
    let ring = abs(length(toB - rd * dot(toB, rd) + vec3f(0.0, eyeR * 0.6, 0.0)) - eyeR) - 0.0021;
    let dist = select(h.y - WR, min(h.y - WR, ring), view.wire[k * 2 + 1].w > 0.5);
    let a = clamp(2.0 * WR / w, 0.0, 1.0) * clamp(0.5 - dist / w, 0.0, 1.0);
    if (a <= 0.0) { continue; }
    let p = ro + rd * h.x;
    // Black steel wire, round, so each lamp draws a thin line down it.
    let ax = normalize(b3 - a3);
    var side = p - a3 - ax * dot(p - a3, ax);
    let sl = clamp(length(side) / WR, 0.0, 1.0);
    let fv = normalize(-rd + ax * dot(rd, ax));
    let n = normalize(normalize(side + fv * 1e-6) * sl + fv * sqrt(1.0 - sl * sl));
    let l1 = normalize(L1 - p);
    let l2 = normalize(L2 - p);
    var c = vec3f(0.020, 0.019, 0.019) + vec3f(0.030) * max(dot(n, l1), 0.0);
    c += L1COL * pow(max(dot(n, normalize(l1 - rd)), 0.0), 24.0) * 0.42 * view.shift.z + L2COL * pow(max(dot(n, normalize(l2 - rd)), 0.0), 24.0) * 0.4 * view.shift.z;
    if (m < 14) {
      ts[m] = h.x - 0.004;
      cs[m] = vec4f(c, a);
      m++;
    }
  }
  // Composite far to near.
  for (var j = 0; j < m; j++) {
    var far = j;
    for (var q = j + 1; q < m; q++) {
      if (ts[q] > ts[far]) { far = q; }
    }
    let tt = ts[j];
    ts[j] = ts[far];
    ts[far] = tt;
    let cc = cs[j];
    cs[j] = cs[far];
    cs[far] = cc;
    col = mix(col, cs[j].rgb, cs[j].a);
  }

  col = aces(col * 0.95);
  col = pow(col, vec3f(1.0 / 2.2));
  col *= 1.0 - 0.22 * smoothstep(0.45, 1.0, length((uv - 0.5) * vec2f(1.0, 1.1)) * 1.25);
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

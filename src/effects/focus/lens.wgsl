// The picture: the still street from the cached pass, plus everything that
// moves, drawn every frame through the same lens: the traffic, bodies and
// lights, its shadows and beams on the road and its long reflections in it, the signals changing at the crossings, and
// the string lights swaying across the balcony. Then a film-like shoulder
// and the lens's vignette.
import { hash21 } from "../../shaders/common.wgsl";
import { Lens, PARAPET_Y, D_PARAPET, coc, project, pointLight, rowRange, aboveParapet, pools, F, H0, CAM_H, BLOCK, KERB_L, KERB_R, Z_END } from "./scene.wgsl";

struct Params {
  res: vec2f,
  aspect: f32,
  time: f32,
  focus: f32,
  aperture: f32,
  exposure: f32,
  breath: f32,
  ends: array<vec4f, 2>,   // string lights: from x, y, to x, y (screen)
  str: array<vec4f, 2>,    // sag, diopters, bulb spacing, sway phase
}
@group(0) @binding(0) var still: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var glow: texture_2d<f32>;

/// A car in a lane slot: where it is and what it is.
struct Car {
  z: f32,      // the end nearest the camera
  x: f32,      // lane centre
  L: f32,      // length
  W: f32,      // width
  top: f32,    // height of the body (the bonnet line)
  hc: f32,     // cabin height above the body
  a: f32,      // cabin roof length
  sf: f32,     // run of the windscreen and rear window
  cab: f32,    // cabin centre, as a share of the length from the near end
  kind: f32,   // 0 saloon, 1 hatch or SUV, 2 van, 3 taxi, 4 bus
  seed: f32,
  coming: bool,
}

const SP = 26.0;
const LANE_X0 = KERB_L + 2.25;

fn laneShift(lane: i32, time: f32) -> f32 {
  let coming = lane < 2;
  let v = select(11.0, 13.5, coming) + f32(lane % 2) * 2.0;
  return select(1.0, -1.0, coming) * v * time;
}

/// The car in slot n of a lane, if the slot holds one (z < 0 when empty).
fn carAt(lane: i32, n: f32, shift: f32) -> Car {
  let coming = lane < 2;
  let fl = f32(lane);
  var c = Car(-1.0, LANE_X0 + 4.5 * fl, 4.7, 1.82, 0.82, 0.52, 1.25, 0.75, 0.55, 0.0, 0.0, coming);
  if (hash21(vec2f(n, fl + 50.0)) > 0.6) { return c; }
  let k = hash21(vec2f(n, fl + 52.0));
  c.seed = hash21(vec2f(n, fl + 53.0));
  let outer = lane == 0 || lane == 3;
  if (outer && k < 0.07) {
    c.kind = 4.0; c.L = 12.0; c.W = 2.5; c.top = 3.05; c.hc = 0.0;
  } else if (k < 0.22) {
    c.kind = 2.0; c.L = 5.2; c.W = 2.0; c.top = 1.05; c.hc = 0.95; c.a = 3.1; c.sf = 0.35; c.cab = 0.6;
  } else if (k < 0.48) {
    c.kind = 1.0; c.L = 4.5; c.W = 1.88; c.top = 0.95; c.hc = 0.68; c.a = 1.8; c.sf = 0.45; c.cab = 0.58;
  } else if (k < 0.58) {
    c.kind = 3.0;
  }
  if (!coming) { c.cab = 1.0 - c.cab; }
  c.z = n * SP + (SP - c.L - 4.0) * hash21(vec2f(n, fl + 51.0)) + shift;
  if (c.z < 9.0 || c.z > Z_END) { c.z = -1.0; }
  return c;
}

fn paint(c: Car) -> vec3f {
  if (c.kind == 3.0) { return vec3f(0.62, 0.4, 0.05); }
  if (c.kind == 4.0) { return select(vec3f(0.5, 0.05, 0.04), vec3f(0.45, 0.45, 0.42), c.seed > 0.5); }
  let h = c.seed;
  if (h < 0.25) { return vec3f(0.018); }
  if (h < 0.45) { return vec3f(0.06, 0.062, 0.066); }
  if (h < 0.6) { return vec3f(0.32, 0.33, 0.34); }
  if (h < 0.74) { return vec3f(0.6, 0.6, 0.58); }
  if (h < 0.84) { return vec3f(0.02, 0.035, 0.09); }
  if (h < 0.93) { return vec3f(0.24, 0.02, 0.025); }
  return vec3f(0.03, 0.07, 0.05);
}

/// The half-extent of a 2D zonotope (a sum of segments g) along unit n, and
/// its signed distance from d along every edge normal: exact inside, close
/// enough outside to soften an outline by a disc.
fn zono(d: vec2f, g0: vec2f, g1: vec2f, g2: vec2f, g3: vec2f) -> f32 {
  var s = -1e9;
  for (var i = 0; i < 4; i++) {
    var g = g0;
    if (i == 1) { g = g1; }
    if (i == 2) { g = g2; }
    if (i == 3) { g = g3; }
    let len = length(g);
    if (len < 1e-7) { continue; }
    let n = vec2f(-g.y, g.x) / len;
    let ext = abs(dot(g0, n)) + abs(dot(g1, n)) + abs(dot(g2, n)) + abs(dot(g3, n));
    s = max(s, abs(dot(d, n)) - ext);
  }
  return s;
}

fn smax(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

/// A vehicle in its own metres: x across, y up, z back from its front bumper.
/// Pressed steel has no sharp corners: the bonnet falls to the nose, the
/// cabin leans in, the wheels sit in cut arches.
fn carShape(p: vec3f, c: Car) -> f32 {
  let ax = abs(p.x);
  let s = p.z - 0.5 * c.L;
  let e = abs(s) / (0.5 * c.L);
  let bus = c.kind == 4.0;
  let hw = c.W * 0.5 * (1.0 - select(0.13, 0.03, bus) * e * e * e * e);
  var top = c.top;
  if (!bus) { top -= 0.17 * smoothstep(1.3, 0.0, p.z) + 0.05 * smoothstep(c.L - 0.6, c.L, p.z); }
  let r = select(0.15, 0.20, bus);
  let b = vec3f(ax, abs(p.y - 0.5 * (top + 0.2)), abs(s)) - vec3f(hw, 0.5 * (top - 0.2), 0.5 * c.L) + r;
  var d = length(max(b, vec3f(0.0))) + min(max(b.x, max(b.y, b.z)), 0.0) - r;
  if (bus) {
    // Air conditioning and hatches on the roof.
    let h = vec3f(ax, abs(p.y - 3.12), abs(abs(s) - 3.0)) - vec3f(0.62, 0.12, 0.95) + 0.06;
    d = min(d, length(max(h, vec3f(0.0))) + min(max(h.x, max(h.y, h.z)), 0.0) - 0.06);
  } else {
    let from_ = select(1.0 - c.cab, c.cab, c.coming) * c.L;
    let up = p.y - c.top;
    let sl = vec2f(c.hc, c.sf + 0.12) / length(vec2f(c.hc, c.sf + 0.12));
    let ends = dot(vec2f(abs(p.z - from_) - 0.5 * c.a - c.sf, up), sl);
    let sides = (ax - (c.W * 0.5 - 0.07) + 0.26 * up) * 0.968;
    let roof = up - c.hc + 0.05 * (ax * ax + 0.5 * (p.z - from_) * (p.z - from_) / c.a);
    let cab = max(smax(smax(ends, sides, 0.16), roof, 0.20), -up - 0.3);
    d = smin(d, cab, 0.07);
  }
  // Wheels, and the arches they turn in.
  let wr = select(0.33, 0.48, bus);
  let axle = vec2f(select(0.88, 2.6, bus), c.L - select(0.92, 3.2, bus));
  let wz = min(abs(p.z - axle.x), abs(p.z - axle.y));
  let round_ = length(vec2f(wz, p.y - wr));
  d = max(d, -max(round_ - wr - 0.055, hw - 0.26 - ax));
  return min(d, max(round_ - wr, abs(ax - hw + 0.15) - 0.11));
}

/// What a polished panel mirrors down in the avenue: evening sky overhead,
/// the lit fronts to each side, embers at the far end.
fn streetSeen(R: vec3f, z: f32) -> vec3f {
  var e = mix(vec3f(0.17, 0.13, 0.19), vec3f(0.060, 0.090, 0.210), smoothstep(0.1, 0.8, R.y));
  let side = smoothstep(0.62, 0.35, R.y) * smoothstep(0.25, 0.7, abs(R.x));
  let rows = step(0.45, fract(R.y * 7.0)) * step(0.42, fract((R.z / max(abs(R.x), 0.2)) * 2.2 + z * 0.15));
  e = mix(e, vec3f(0.11, 0.075, 0.06) + vec3f(1.0, 0.68, 0.38) * 0.75 * rows, side);
  return mix(e, vec3f(0.030, 0.028, 0.034), smoothstep(0.02, -0.15, R.y));
}

/// One vehicle as seen by the pixel: premultiplied colour and coverage. Far
/// out of focus it is the outline of two zonotopes (the body box and the
/// cabin) softened by the lens's disc. As it comes into focus the pixel's ray
/// is marched into the real shape and shaded there.
fn carBody(l: Lens, q: vec2f, c: Car) -> vec4f {
  let zC = c.z + 0.5 * c.L;
  let yB = 0.5 * (c.top + 0.18);
  let r = coc(l, 1.0 / zC);
  // The car's centre on screen, and how its axes project there.
  let cs = F * vec2f(c.x, yB - CAM_H) / zC;
  let reachS = F * (0.6 * c.L + c.W + c.hc) / c.z * 0.8 + r + 2.0 * l.px;
  if (abs(q.x - cs.x) > reachS || abs(q.y - cs.y) > reachS) { return vec4f(0.0); }
  let jx = vec2f(F / zC, 0.0);
  let jy = vec2f(0.0, F / zC);
  let jz = -F * vec2f(c.x, yB - CAM_H) / (zC * zC);
  let hb = 0.5 * (c.top - 0.18);
  var sd = zono(q - cs, jx * c.W * 0.5, jy * hb, jz * c.L * 0.5, vec2f(0.0));
  let zCab = c.z + c.cab * c.L;
  let wc = c.W * 0.5 - 0.1;
  if (c.hc > 0.0) {
    let cc = F * vec2f(c.x, c.top - CAM_H) / zCab;
    let s2 = zono(q - cc, jx * wc, jz * c.a * 0.5, jy * c.hc * 0.5 + jz * c.sf * 0.5, jy * c.hc * 0.5 - jz * c.sf * 0.5);
    sd = min(sd, s2);
  }
  let w = max(l.px, 2.0 * r);
  let size = F * sqrt(c.W * (c.top + c.hc) + 0.25 * c.L * (c.top + c.hc)) / zC;
  let detail = 1.0 - smoothstep(0.05, 0.22, r / size);
  var cov = clamp(0.5 - sd / w, 0.0, 1.0);
  if (cov <= 0.0 && (detail <= 0.0 || sd > 0.12 * size + w)) { return vec4f(0.0); }
  // A disc wider than the car spreads its shadow thin.
  cov *= size * size / (size * size + 0.6 * r * r);

  let albedo = paint(c);
  let lamp = pools(c.x, zC);
  let amb = vec3f(1.0, 0.78, 0.54) * (0.05 + 0.42 * lamp) + vec3f(0.13, 0.18, 0.34);
  let avg = albedo * amb * 0.8 + vec3f(0.014, 0.015, 0.023);
  if (detail <= 0.0) { return vec4f(avg * cov, cov); }

  // The pixel's ray in the car's own space.
  let dir = select(-1.0, 1.0, c.coming);
  let O = vec3f(-c.x, CAM_H, select(c.z + c.L, -c.z, c.coming));
  let D = normalize(vec3f(q.x / F, q.y / F, dir));
  let high = c.top + c.hc + 0.3;
  var t = max((CAM_H - high) / max(-D.y, 1e-3), (c.z - 0.5) / abs(D.z));
  let stop = (CAM_H + 0.1) / max(-D.y, 1e-3);
  let cone = max(l.px * 0.75, r) / F;
  var near = 1e3;
  var hit = false;
  for (var i = 0; i < 26; i++) {
    let d = carShape(O + D * t, c);
    near = min(near, d / (cone * t));
    if (d < max(0.004, 0.3 * cone * t)) { hit = true; break; }
    t += d * 0.9;
    if (t > stop) { break; }
  }
  let crisp = select(clamp(1.0 - near, 0.0, 1.0), 1.0, hit);
  let edge = mix(cov, crisp, detail);
  if (edge <= 0.0) { return vec4f(0.0); }
  if (!hit) { return vec4f(avg * 0.8 * edge, edge); }

  let P = O + D * t;
  let h = 0.012;
  let N = normalize(vec3f(
    carShape(P + vec3f(h, 0.0, 0.0), c) - carShape(P - vec3f(h, 0.0, 0.0), c),
    carShape(P + vec3f(0.0, h, 0.0), c) - carShape(P - vec3f(0.0, h, 0.0), c),
    carShape(P + vec3f(0.0, 0.0, h), c) - carShape(P - vec3f(0.0, 0.0, h), c)));
  let R = reflect(D, N);
  let fres = 0.045 + 0.955 * pow(1.0 - clamp(-dot(D, N), 0.0, 1.0), 5.0);
  // Smooth steps no thinner than the pixel.
  let fine = max(1.5 * cone * t, 0.012);
  // The nearest street lamp on each kerb, as light and as a spark in the paint.
  let zk = 14.0 + 32.0 * round((zC - 14.0) / 32.0);
  let world = vec3f(P.x + c.x, P.y, select(c.z + c.L - P.z, c.z + P.z, c.coming));
  var lampLit = vec3f(0.0);
  var spark = 0.0;
  for (var s = 0; s < 2; s++) {
    var to = vec3f(select(KERB_R + 0.8, KERB_L - 0.8, s == 0), 9.0, zk) - world;
    let far2 = dot(to, to);
    to = normalize(to);
    to.z *= dir;
    lampLit += vec3f(1.0, 0.76, 0.48) * max(dot(N, to), 0.0) * 85.0 / (40.0 + far2);
    spark += pow(max(dot(R, to), 0.0), 220.0) * 260.0 / (60.0 + far2);
  }
  let skyLit = vec3f(0.115, 0.150, 0.290) * (0.35 + 0.65 * max(N.y, 0.0)) * smoothstep(-0.1, 0.7, P.y + 0.3);
  let seen = streetSeen(R, world.z);
  let shine = seen * fres * 1.6 + vec3f(1.0, 0.82, 0.60) * spark * 1.1;
  let paintC = albedo * (lampLit + skyLit) + shine;
  let glassC = vec3f(0.006, 0.007, 0.010) + seen * max(fres, 0.16) * 1.5 + vec3f(1.0, 0.82, 0.60) * spark * 1.4;
  let trim = vec3f(0.010) + shine * 0.4;
  let side = smoothstep(0.55, 0.75, abs(N.x));
  let nose = 1.0 - smoothstep(0.0, 0.5, P.z);
  let tail = smoothstep(c.L - 0.5, c.L - 0.05, P.z);
  let ax = abs(P.x);
  var col = paintC;
  if (c.kind == 4.0) {
    // A city bus: lit saloon behind tall windows, riders in it, a pale roof
    // over the livery, the route lit up over the windscreen.
    col = mix(paintC, vec3f(0.42, 0.42, 0.40) * (lampLit + skyLit) + shine, smoothstep(2.70, 2.70 + fine * 2.0, P.y));
    let band = smoothstep(1.15, 1.15 + fine, P.y) * smoothstep(2.55 + fine, 2.55, P.y);
    let along = P.z / 1.45;
    let pane = smoothstep(0.05, 0.05 + fine, fract(along)) * smoothstep(0.95 + fine, 0.95, fract(along) + fine);
    let rider = hash21(vec2f(floor(P.z / 0.72), 3.0 + c.seed * 40.0));
    let head = length(vec2f((fract(P.z / 0.72) - 0.5) * 0.72, P.y - 1.62)) - 0.15;
    let shoulders = max(length(vec2f((fract(P.z / 0.72) - 0.5) * 0.72, P.y - 1.12)) - 0.33, P.y - 1.46);
    let who = smoothstep(0.03, -0.03, min(head, shoulders)) * step(rider, 0.55);
    var room = vec3f(1.0, 0.86, 0.62) * (0.42 + 0.34 * smoothstep(1.2, 2.5, P.y));
    room = mix(room, vec3f(0.06, 0.045, 0.04), who * 0.85);
    let win = band * side * smoothstep(0.35, 0.5, P.z) * smoothstep(c.L - 0.35, c.L - 0.5, P.z);
    col = mix(col, trim, win);
    col = mix(col, room + shine * 0.8, win * pane);
    col = mix(col, vec3f(0.010) + shine, side * smoothstep(0.62, 0.62 - fine, P.y) * 0.6);
    let screen = smoothstep(0.95, 0.95 + fine, P.y) * smoothstep(2.45 + fine, 2.45, P.y) * smoothstep(1.12, 1.08, ax) * max(nose, tail) * (1.0 - side);
    col = mix(col, glassC + vec3f(0.24, 0.20, 0.14) * smoothstep(1.2, 2.4, P.y), screen);
    let sign_ = smoothstep(2.55, 2.55 + fine, P.y) * smoothstep(2.82 + fine, 2.82, P.y) * smoothstep(0.75, 0.73, ax) * max(nose, tail) * (1.0 - side);
    col = mix(col, vec3f(1.0, 0.62, 0.18) * (0.35 + 0.9 * step(0.35, hash21(vec2f(floor(P.x * 13.0), floor(P.y * 14.0))))), sign_);
  } else {
    // Glass all round the cabin, between pillars and under a painted roof.
    let from_ = select(1.0 - c.cab, c.cab, c.coming) * c.L;
    let rise = (P.y - c.top) / c.hc;
    let run = abs(P.z - from_);
    let edgeAt = 0.5 * c.a + c.sf * (1.0 - rise);
    let band = smoothstep(0.03, 0.03 + fine, P.y - c.top) * smoothstep(0.86 + fine, 0.86, rise);
    let sideGlass = side * band * smoothstep(edgeAt - 0.02, edgeAt - 0.12, run) * smoothstep(0.03, 0.03 + fine, abs(P.z - from_ - 0.05)) * select(1.0, step(P.z, from_ - 0.3), c.kind == 2.0);
    let screens = (1.0 - side) * band * smoothstep(0.5 * c.a - 0.06, 0.5 * c.a + 0.02, run) * smoothstep(c.W * 0.5 - 0.10 - 0.26 * rise * c.hc, c.W * 0.5 - 0.16 - 0.26 * rise * c.hc, ax);
    col = mix(col, glassC, max(sideGlass, screens));
    // Shut lines of the doors and the bonnet, and the dark sills.
    let shut = min(min(abs(P.z - from_ - 0.05), abs(abs(P.z - from_ - 0.05) - 1.02)), 1.0);
    col *= 1.0 - 0.55 * smoothstep(fine * 0.8, 0.0, shut) * side * smoothstep(0.32, 0.40, P.y) * smoothstep(c.top + 0.02, c.top - 0.04, P.y);
    col = mix(col, trim, smoothstep(0.34, 0.34 - fine, P.y));
    // Nose: grille, lamp glasses. Tail: lamps, plate.
    let low = P.y - (c.top - 0.36);
    let lampBox = smoothstep(c.W * 0.5 - 0.50, c.W * 0.5 - 0.44, ax) * smoothstep(0.02, 0.05, low) * smoothstep(0.22, 0.18, low);
    col = mix(col, vec3f(0.010) + shine, nose * smoothstep(c.W * 0.5 - 0.50, c.W * 0.5 - 0.56, ax) * smoothstep(-0.10, -0.06, low) * smoothstep(0.14, 0.10, low) * smoothstep(0.30, 0.12, P.z));
    col = mix(col, vec3f(1.3, 1.22, 1.05), nose * lampBox * smoothstep(0.35, 0.2, P.z));
    col = mix(col, vec3f(0.85, 0.035, 0.02), tail * smoothstep(c.W * 0.5 - 0.46, c.W * 0.5 - 0.40, ax) * smoothstep(0.10, 0.13, low) * smoothstep(0.32, 0.28, low));
    col = mix(col, vec3f(0.34, 0.33, 0.29), tail * smoothstep(0.27, 0.25, ax) * smoothstep(-0.08, -0.05, low) * smoothstep(0.07, 0.04, low));
    if (c.kind == 3.0) {
      col = mix(col, vec3f(1.0, 0.72, 0.30), smoothstep(0.40, 0.38, ax) * smoothstep(0.16, 0.14, run) * smoothstep(0.9, 0.97, rise));
    }
  }
  // Tyres, and rims that catch the lamps.
  let bus = c.kind == 4.0;
  let wr = select(0.33, 0.48, bus);
  let axle = vec2f(select(0.88, 2.6, bus), c.L - select(0.92, 3.2, bus));
  let rr = length(vec2f(min(abs(P.z - axle.x), abs(P.z - axle.y)), P.y - wr)) / wr;
  let rim = vec3f(0.20) * (lampLit + skyLit) * (0.6 + 0.4 * smoothstep(0.1, 0.5, rr));
  col = mix(col, mix(vec3f(0.007), rim, smoothstep(0.66, 0.60, rr)), smoothstep(1.05, 1.0, rr));
  return vec4f(mix(avg, col, detail) * edge, edge);
}

/// The bodies of the traffic, front to back, and on the road under and
/// before them: their shadows, the beams of headlights, the glow of brake lights.
struct Traffic {
  body: vec4f,
  shade: f32,
  glow: vec3f,
}

fn traffic(l: Lens, p: vec2f) -> Traffic {
  let q = p - l.centre;
  var out = Traffic(vec4f(0.0), 1.0, vec3f(0.0));
  if (q.y > 0.0) { return out; }
  let m = -q.y;
  let tr = m / (F * CAM_H);
  let zr = 1.0 / max(tr, 1e-4);
  let xr = q.x / (F * tr);
  let R = coc(l, tr) + 3.0 * l.px;
  let zLo = F * (CAM_H - 3.3) / (m + R) - 12.0;
  let zHi = F * CAM_H / max(m - R, 0.004);
  var nearest = 1e9;
  for (var lane = 0; lane < 4; lane++) {
    let shift = laneShift(lane, l.time);
    let x = LANE_X0 + 4.5 * f32(lane);
    // The road around the pixel: shadows, beams, glows.
    // Out where a row's worth of road falls within one blurred pixel they
    // run together into an even tone.
    let even = smoothstep(0.35, 1.2, zr * R / (m * SP));
    if (abs(xr - x) < 6.0 && even < 1.0) {
      let k0 = floor((zr - 16.0 - shift) / SP) - 1.0;
      for (var n = k0; n <= k0 + 2.0; n += 1.0) {
        let c = carAt(lane, n, shift);
        if (c.z < 0.0) { continue; }
        let blurM = R / (F * tr) ;
        let o = abs(vec2f(xr - c.x, zr - (c.z + 0.5 * c.L))) - vec2f(0.5 * c.W, 0.5 * c.L);
        let rs = length(max(o, vec2f(0.0))) + min(max(o.x, o.y), 0.0);
        out.shade *= 1.0 - 0.72 * (1.0 - even) * (1.0 - smoothstep(-0.3, 0.7 + blurM, rs));
        let ahead = c.z - zr;
        if (ahead > 0.0) {
          let lat = (xr - c.x) / (0.75 + ahead * 0.17);
          if (c.coming) {
            out.glow += vec3f(1.0, 0.9, 0.74) * 0.11 * (1.0 - even) * exp(-ahead / 15.0) * smoothstep(0.0, 1.5, ahead) * exp(-lat * lat);
          } else {
            out.glow += vec3f(1.0, 0.08, 0.04) * 0.03 * (1.0 - even) * exp(-ahead / 2.2) * exp(-lat * lat * 0.5);
          }
        }
      }
    }
    // Bodies that can cover the pixel.
    let n0 = floor((zLo - shift) / SP) - 1.0;
    let n1 = min(floor((zHi - shift) / SP), n0 + 6.0);
    for (var n = n0; n <= n1; n += 1.0) {
      let c = carAt(lane, n, shift);
      if (c.z < 0.0) { continue; }
      let b = carBody(l, q, c);
      if (b.a <= 0.0) { continue; }
      // Composite in depth order: two bodies rarely overlap, so "over" by
      // the nearer one is enough.
      if (c.z < nearest) {
        out.body = b + out.body * (1.0 - b.a);
        nearest = c.z;
      } else {
        out.body = out.body + b * (1.0 - out.body.a);
      }
    }
  }
  return out;
}

/// Head lights coming, tail lights going, at the corners of each car, and
/// in the wet road their long reflections.
fn carLights(l: Lens, p: vec2f, mirror: bool) -> vec3f {
  var sum = vec3f(0.0);
  for (var lane = 0; lane < 4; lane++) {
    let coming = lane < 2;
    let x = LANE_X0 + 4.5 * f32(lane);
    let y0 = select(0.85, 0.66, coming);
    let shift = laneShift(lane, l.time);
    let rr = rowRange(l, p, x, select(y0, -y0, mirror), 0.02);
    let n0 = floor((rr.y - shift) / SP) - 1.0;
    let n1 = min(floor((rr.z - shift) / SP), n0 + 28.0);
    for (var n = n0; n <= n1; n += 1.0) {
      let c = carAt(lane, n, shift);
      if (c.z < 0.0) { continue; }
      let z = c.z - 0.05;
      var y = select(0.85, 0.66, coming);
      if (c.kind == 4.0) { y = select(1.0, 0.75, coming); }
      if (c.kind == 2.0 && !coming) { y = 1.0; }
      let ly = select(y, -y, mirror);
      let col = select(vec3f(1.0, 0.1, 0.05), vec3f(1.0, 0.96, 0.88), coming);
      let e = select(0.8, 2.2, coming) * select(1.0, 0.35, mirror) * min(pow(45.0 / z, 1.5), 2.0);
      let stretch = select(1.0, 6.0, mirror);
      let d = 1.0 / z;
      let dx = c.W * 0.5 - select(0.17, 0.24, coming);
      sum += pointLight(l, p, project(l, vec3f(c.x - dx, ly, z)), d, e, col, F * 0.13 / z, stretch, 1.0);
      sum += pointLight(l, p, project(l, vec3f(c.x + dx, ly, z)), d, e, col, F * 0.13 / z, stretch, 1.0);
      if (c.kind == 3.0 && !mirror) {
        let zs = c.z + c.cab * c.L;
        sum += pointLight(l, p, project(l, vec3f(c.x, c.top + c.hc + 0.12, zs)), 1.0 / zs, 0.25 * min(pow(45.0 / zs, 1.5), 2.0), vec3f(1.0, 0.7, 0.3), F * 0.25 / zs, 1.0, 1.0);
      }
    }
  }
  return sum;
}

/// Signals at each crossing, changing on their own cycles.
fn signals(l: Lens, p: vec2f, mirror: bool) -> vec3f {
  var sum = vec3f(0.0);
  for (var s = 0; s < 2; s++) {
    let x = select(KERB_R + 0.4, KERB_L - 0.4, s == 0);
    let y = select(5.5, -5.5, mirror);
    let rr = rowRange(l, p, x, y, 0.02);
    let m0 = max(1.0, floor(rr.y / BLOCK));
    let m1 = min(floor(rr.z / BLOCK) + 1.0, m0 + 8.0);
    for (var m = m0; m <= m1; m += 1.0) {
      let z = m * BLOCK + 1.0;
      let ph = fract((l.time + hash21(vec2f(m, 3.0)) * 16.0) / 16.0) * 16.0;
      var col = vec3f(0.15, 1.0, 0.45);
      if (ph > 9.0) { col = vec3f(1.0, 0.55, 0.08); }
      if (ph > 11.0) { col = vec3f(1.0, 0.1, 0.06); }
      let stretch = select(1.0, 5.0, mirror);
      sum += pointLight(l, p, project(l, vec3f(x, y, z)), 1.0 / z, select(1.0, 0.3, mirror) * min(pow(60.0 / z, 1.5), 1.0), col, F * 0.18 / z, stretch, 1.0);
    }
  }
  return sum;
}

fn stringY(i: i32, x: f32) -> f32 {
  let e = params.ends[i];
  let s = (x - e.x) / (e.z - e.x);
  return mix(e.y, e.w, s) - params.str[i].x * 4.0 * s * (1.0 - s);
}

/// String lights across the balcony, in screen space since they hang so close.
fn bulbs(l: Lens, p: vec2f) -> vec4f {
  var sum = vec3f(0.0);
  var wires = 1.0;
  for (var s = 0; s < 2; s++) {
    let S = params.str[s];
    let e = params.ends[s];
    let r = l.A * abs(S.y - l.focus);
    let reach = r + 0.03;
    let sway = 0.006 * sin(l.time * 0.7 + S.w);
    let off = p.y - stringY(s, p.x) - sway;
    if (abs(off) > reach + 0.03) { continue; }
    // The flex itself, thinned by the disc it is spread over.
    let wire = 0.0016 * S.y;
    let soft = max(r, l.px);
    wires *= 1.0 - 0.92 * min(1.0, 2.0 * wire / (wire + soft)) * smoothstep(wire + soft, max(wire - soft, 0.0), abs(off));
    let sp = S.z;
    let k0 = max(0.0, floor((p.x - reach - e.x) / sp));
    let k1 = min(floor((e.z - e.x) / sp), floor((p.x + reach - e.x) / sp) + 1.0);
    for (var k = k0; k <= k1; k += 1.0) {
      let bx = e.x + k * sp;
      let at = vec2f(bx, stringY(s, bx) + 0.006 * sin(l.time * 0.7 + S.w + k * 0.3) - 0.009);
      let h = hash21(vec2f(k, f32(s) + 70.0));
      // The nearer string stands a little out of the depth it would have, so its
      // discs stay apart.
      sum += pointLight(l, p, at, mix(S.y, l.focus, 0.28), (0.45 + 0.9 * h * h) * (1.0 + 18.0 * r), mix(vec3f(1.0, 0.56, 0.20), vec3f(1.0, 0.70, 0.36), h), 0.0075 * S.y, 1.0, 1.0);
    }
  }
  return vec4f(sum, wires);
}

/// Rain standing on the balcony's coping: beads that each hold a spark of
/// the lights overhead, opening into small discs as the focus leaves them.
fn beads(l: Lens, p: vec2f) -> vec3f {
  let r = min(coc(l, D_PARAPET), 0.03);
  if (p.y > PARAPET_Y + r) { return vec3f(0.0); }
  var sum = vec3f(0.0);
  let cell = vec2f(0.034, 0.030);
  let c0 = floor(p / cell);
  let R = i32(ceil((r + 0.004) / 0.030));
  for (var j = -R; j <= R; j++) {
    for (var i = -R; i <= R; i++) {
      let c = c0 + vec2f(f32(i), f32(j));
      let h = hash21(c + 131.0);
      if (h > 0.30) { continue; }
      let at = (c + vec2f(hash21(c + 17.0), hash21(c + 29.0))) * cell;
      if (at.y > PARAPET_Y - 0.012 || at.y < 0.0) { continue; }
      let e = 0.10 + 0.5 * pow(hash21(c + 61.0), 4.0);
      let twinkle = 0.85 + 0.15 * sin(l.time * 0.9 + h * 90.0);
      sum += pointLight(l, p, at, D_PARAPET, e * twinkle, mix(vec3f(1.0, 0.62, 0.34), vec3f(0.75, 0.80, 1.0), step(0.22, h)), 0.0010, 1.0, 0.03);
    }
  }
  return sum;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = params.aspect;
  let px = 1.0 / params.res.y;
  let raw = vec2f(uv.x * a, 1.0 - uv.y);
  let mid = vec2f(a * 0.5, 0.5);
  let p = mid + (raw - mid) * params.breath;
  let l = Lens(vec2f(a * 0.5, H0), params.focus, params.aperture, px, params.time);

  let st = textureSampleLevel(still, samp, uv, 0.0);
  let road = st.a;
  let above = aboveParapet(l, p);
  let tf = traffic(l, p);
  // The road under the traffic: shadows and the light the cars throw on it,
  // then everything the wet road mirrors.
  var col = st.rgb * mix(1.0, tf.shade, road * above);
  var under = tf.glow;
  if (road > 0.0) {
    under += carLights(l, p, true) + signals(l, p, true);
  }
  under /= 1.0 + 1.1 * max(under.r, max(under.g, under.b));
  col += under * road * above;
  // The bodies cover what is behind them, then the lights shine on top.
  let body = tf.body * above;
  col = col * (1.0 - body.a) + body.rgb;
  // A mile of headlights piles up at the end of the road; let it glow in
  // its own colour rather than burn out.
  let far = carLights(l, p, false);
  col += (far / (1.0 + 0.95 * max(far.r, max(far.g, far.b))) * 1.15 + signals(l, p, false)) * above;
  // What every lens does with bright points at night: a veil of their light.
  col += textureSampleLevel(glow, samp, uv, 0.0).rgb * mix(0.35, 1.0, above);
  col += beads(l, p);
  let lit = bulbs(l, p);
  col = col * lit.w + lit.rgb;

  col *= params.exposure;
  col = 1.0 - exp(-col * 1.6);
  col = pow(col, vec3f(0.92));
  let q = uv - 0.5;
  col *= 1.0 - 0.45 * smoothstep(0.25, 0.85, length(q * vec2f(1.0, 1.15)) * 1.2);
  col += (hash21(uv * params.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

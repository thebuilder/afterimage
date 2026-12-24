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
  if (u < -0.08 || u > 1.08) { return vec3f(0.0); }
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

fn lightning(p: vec2f, t: f32, soft: f32) -> vec3f {
  var c = vec3f(0.0);
  for (var i = 0; i < ARCS; i++) {
    let k = bolts[i];
    if (k.power < 0.004) { continue; }
    var l = channel(p, k.a, k.b, k.seed, t, 0.7, soft);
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

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let aspect = params.res.x / params.res.y;
  let t = params.time;
  let wide = smoothstep(0.6, 1.5, aspect);

  // The coil stands right of centre on a wide screen, and in the middle of a tall one.
  let shift = vec2f(0.36 * wide, 0.02);
  let ro = vec3f(0.0, 1.22, mix(-6.3, -4.75, wide));
  let focal = 1.42;
  let rd = normalize(vec3f(p - shift, focal));
  let toPlane = -ro.z / focal;
  let here = ro.xy + (p - shift) * toPlane;

  // Aim the bolts. Each lives for a beat, then strikes again somewhere else.
  let hand = ro.xy + (centered(params.mouse, params.res) - shift) * toPlane;
  let grip = params.hand.x;
  var total = 0.0;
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
    if (i == 1 || i == 2) { pull = params.hand.y; }
    let near = hand + vec2f(h - 0.5, h2 - 0.5) * 0.05;
    b = mix(b, near, smoothstep(0.25, 0.6, pull));
    power = mix(power, 1.15 + 0.25 * params.hand.y, smoothstep(0.25, 0.6, pull));
    // Leave the toroid on the side facing the target.
    let away = b - vec2f(0.0, TOP);
    let e = normalize(away + vec2f(1e-3, 0.0));
    let root = vec2f(e.x * (RING + TUBE * 0.8), TOP + e.y * TUBE * 0.95);
    bolts[i] = Bolt(root, b, power * params.energy, h * 0.9 + f * 0.31 + 0.05);
    total += power;
  }

  var col = vec3f(0.0);
  // The coil, inside a box so the empty room costs nothing.
  var dist = 1e5;
  var part = 0.0;
  if (abs(here.x) < 0.95 && here.y < TOP + 0.4) {
    var d = -ro.z - 1.0;
    for (var i = 0; i < 60; i++) {
      let h = coil(ro + rd * d);
      if (h.x < 0.0015) { dist = d; part = h.y; break; }
      d += h.x;
      if (d > -ro.z + 1.4) { break; }
    }
  }

  let floorAt = select(1e5, -ro.y / rd.y, rd.y < -1e-4);
  let wallZ = 3.6;
  let wallAt = (wallZ - ro.z) / rd.z;
  let idle = vec3f(0.010, 0.012, 0.026);

  if (part > 0.0) {
    let pos = ro + rd * dist;
    let e = vec2f(1.0, -1.0) * 0.0012;
    let n = normalize(e.xyy * coil(pos + e.xyy).x + e.yyx * coil(pos + e.yyx).x +
      e.yxy * coil(pos + e.yxy).x + e.xxx * coil(pos + e.xxx).x);
    let r = reflect(rd, n);
    let fres = pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    if (part < 1.5) {
      // Spun aluminium: a mirror of a dark room, a pale floor line, and the bolts.
      // The lathe leaves rings, which spread each light into a streak.
      let glow = 0.35 + 0.30 * total;
      var env = mix(vec3f(0.006, 0.007, 0.018), vec3f(0.035, 0.040, 0.085), smoothstep(0.0, 1.0, r.y));
      env += vec3f(0.20, 0.23, 0.55) * smoothstep(-0.02, -0.10, r.y) * smoothstep(-0.75, -0.12, r.y) * glow * 0.7;
      env += vec3f(0.55, 0.62, 1.0) * smoothstep(0.30, 0.34, r.y) * (1.0 - smoothstep(0.42, 0.46, r.y)) *
        (0.5 + 0.5 * smoothstep(-0.4, 0.8, abs(r.x))) * glow * 0.42;
      // The winding below shows as a copper stain on the underside.
      env += vec3f(0.60, 0.22, 0.08) * smoothstep(-0.55, -0.95, r.y) * glow * 0.7;
      let spun = 0.94 + 0.06 * sin(length(pos.xz) * 900.0) * (1.0 - smoothstep(0.3, 0.9, dist * 143.0 / (focal * params.res.y)));
      col = (env + lit(pos, n, r, 220.0) * 1.3 + lit(pos, n, r, 18.0) * vec3f(0.5, 0.55, 1.0) * 0.10) * spun;
      col += vec3f(0.45, 0.50, 1.0) * fres * 0.35 * glow;
    } else if (part < 2.5) {
      // Copper wire, turn on turn, faded out where they pass under a pixel.
      let y = pos.y * 62.0;
      let w = dist * 62.0 / (focal * params.res.y);
      let wire = mix(0.5 + 0.5 * cos(y * TAU), 0.5, smoothstep(0.25, 0.7, w));
      col = vec3f(0.95, 0.36, 0.13) * (lit(pos, n, r, 14.0) * vec3f(1.6, 1.3, 1.0) + idle) * (0.22 + 0.98 * wire);
      col += vec3f(0.9, 0.45, 0.25) * fres * 0.12;
    } else if (part < 3.5) {
      col = vec3f(0.10, 0.10, 0.12) * lit(pos, n, r, 20.0) * 1.2 + idle * 0.5;
      // A machined groove round the drum.
      col *= 1.0 - 0.6 * (1.0 - smoothstep(0.004, 0.010, abs(pos.y - 0.24)));
    } else {
      col = vec3f(0.98, 0.45, 0.20) * (lit(pos, n, r, 24.0) + vec3f(0.03, 0.03, 0.07)) * 1.4;
    }
  } else if (floorAt < wallAt) {
    // Wet concrete: matt where dry, a mirror in the puddles.
    let pos = ro + rd * floorAt;
    let g = fbm(pos.xz * 1.1 + 4.0);
    let fine = fbm(pos.xz * 7.0);
    let wet = smoothstep(0.30, 0.62, g + 0.10 * (fine - 0.5));
    let slab = min(abs(fract(pos.x / 2.4 + 0.21) - 0.5), abs(fract(pos.z / 2.4 + 0.3) - 0.5)) * 2.4;
    let joint = 1.0 - 0.6 * (1.0 - smoothstep(0.008, 0.012 + 0.004 * floorAt, slab));
    // The coil's own shadow is a dark pool under the plinth.
    let foot = smoothstep(0.55, 1.25, length(pos.xz));
    var dl = 0.0;
    for (var i = 0; i < ARCS; i++) {
      for (var j = 0; j < 3; j++) {
        let c = mix(bolts[i].a, bolts[i].b, 0.15 + 0.4 * f32(j));
        let v = vec3f(c, 0.0) - pos;
        let l2 = dot(v, v) + 0.06;
        dl += bolts[i].power * max(v.y, 0.03) / (l2 * sqrt(l2));
      }
    }
    let albedo = mix(0.16 + 0.26 * fine, 0.07 + 0.05 * fine, wet) * joint;
    col = (vec3f(0.26, 0.31, 0.92) * dl * 0.34 + idle) * albedo * (0.25 + 0.75 * foot);
    // Mirror: where the reflected ray crosses the plane of the bolts.
    if (pos.z < 0.0) {
      let ripple = (vec2f(vnoise(pos.xz * 9.0), vnoise(pos.xz * 9.0 + 31.0)) - 0.5) * mix(0.10, 0.012, wet);
      let mr = normalize(vec3f(rd.x + ripple.x, -rd.y + ripple.y, rd.z));
      let q = pos.xy + mr.xy * (-pos.z / mr.z);
      let fres = 0.10 + 0.90 * pow(1.0 - max(-rd.y, 0.0), 5.0);
      var seen = lightning(q, t, mix(0.030, 0.0035, wet));
      // The dark column and toroid block what is behind them.
      let body = smoothstep(0.02, 0.0, min(abs(q.x) - 0.165, 2.0)) * step(q.y, TOP) +
        smoothstep(0.02, 0.0, length(vec2f(max(abs(q.x) - RING, 0.0), q.y - TOP)) - TUBE);
      seen = mix(seen, vec3f(0.16, 0.09, 0.10) * (0.3 + 0.2 * total), clamp(body, 0.0, 1.0) * 0.8);
      col += seen * mix(0.25, 1.0, wet) * fres * joint * foot;
    }
  } else {
    // The far wall: poured concrete with formwork seams and tie holes.
    let pos = ro + rd * wallAt;
    let cell = vec2f(1.8, 1.2);
    let g = abs(fract(pos.xy / cell + vec2f(0.5, 0.08)) - 0.5) * cell;
    let seam = smoothstep(0.004, 0.022, min(g.x, g.y));
    let hole = smoothstep(0.030, 0.045, length(vec2f(g.x, g.y) - vec2f(0.32, 0.26)));
    let grain = 0.55 + 0.55 * fbm(pos.xy * vec2f(1.3, 0.7)) + 0.2 * (fbm(pos.xy * 9.0) - 0.5);
    var dl = 0.0;
    for (var i = 0; i < ARCS; i++) {
      let c = mix(bolts[i].a, bolts[i].b, 0.5);
      let v = vec3f(c, 0.0) - pos;
      dl += bolts[i].power / dot(v, v);
    }
    col = (vec3f(0.20, 0.21, 0.70) * dl * 0.75 + idle * 1.6) * grain * (0.35 + 0.65 * seam) * (0.5 + 0.5 * hole) * 0.62;
    // The coil throws its own soft shadow behind it.
    col *= 1.0 - 0.35 * exp(-pow(pos.x / 0.9, 2.0)) * smoothstep(3.0, 1.0, pos.y);
  }

  // The air on the plane of the bolts, unless something stands in front of it.
  if (dist > -ro.z / rd.z - 0.45 && floorAt > -ro.z / rd.z) {
    col += lightning(here, t, 0.0);
  }
  // Corona: the violet breath round the toroid, and a spark at the fingertip.
  let ring = length(vec2f(max(abs(here.x) - RING, 0.0), here.y - TOP));
  let open = select(1.0, 0.0, part > 0.0);
  col += vec3f(0.30, 0.20, 0.95) * open * exp(-max(ring - TUBE, 0.0) * 5.5) * 0.20 * params.energy * (0.7 + 0.2 * total);
  let tip = length(here - hand);
  col += vec3f(0.60, 0.66, 1.0) * (0.0022 / (tip * tip + 0.0016)) * smoothstep(0.3, 0.8, grip) * params.energy * 0.6;

  col = filmic(col * 1.05);
  col = pow(col, vec3f(1.0 / 1.25));
  col *= 1.0 - 0.45 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.15, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

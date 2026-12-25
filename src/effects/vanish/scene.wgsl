// An endless enfilade: thick plaster walls, each with a doorway cut through
// it, standing in a shallow pool. The walls follow a slow winding path, so
// the doors ahead swing off to one side and the vanishing point wanders. The
// opening changes as you go, circle to hexagon to square to triangle and
// back, a little at a time from wall to wall, and so does the paint.
//
// Every pixel walks the walls from near to far and stops at the first one it
// does not pass through. Between two walls it may meet the water, where it
// bounces and carries on, so the reflections come out of the same walk. The
// sun slants in over the shoulder and only reaches a wall through the
// openings before it, which leaves a hard-edged crescent of light on each.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21, rot2 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cam: vec4f,                 // vanishing point x, y (board units), travel, speed 0..1
  look: vec4f,                // sun offset per wall x, y, roll, light
  pool: vec4f,                // water below the eye, board units to slope, eye x, y in the corridor
  walls: array<vec4f, 28>,    // centre of the opening from the eye, distance, index
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;
const PI = 3.14159265;
const GAP = 0.5;
const THICK = 0.15;
const HAZE = vec3f(1.30, 0.94, 0.62);

/// Signed distance to an opening with n sides, all of about the same area;
/// n of 12 or more is a circle.
fn door(p: vec2f, n: f32) -> f32 {
  let r = length(p);
  if (n > 11.0) { return r - 0.56; }
  let seg = TAU / n;
  let a = atan2(p.y, p.x) - 0.5 * PI;
  let b = a - seg * floor(a / seg) - 0.5 * seg;
  let R = select(select(0.60, 0.68, n < 5.0), 0.86, n < 4.0);
  let q = r * vec2f(cos(b), abs(sin(b)));
  let ap = R * cos(PI / n);
  let half_ = R * sin(PI / n);
  // Corners are eased a little, as a plasterer would.
  let e = 0.05;
  let v = vec2f(q.x - ap + e, q.y - half_ + e);
  return select(q.x - ap, length(max(v, vec2f(0.0))) - e, v.x > 0.0 && v.y > 0.0);
}

/// 24 walls of each shape, the last 8 easing into the next one's.
fn opening(p: vec2f, i: f32) -> f32 {
  // A narrow slot below every door carries the pool through, so no sill ever
  // stands out of the water.
  let slot = max(abs(p.x) - 0.30, p.y + 0.46);
  return min(shape(p, i), slot);
}

fn shape(p: vec2f, i: f32) -> f32 {
  let room = floor(i / 24.0);
  let f = smoothstep(15.0, 24.0, i - room * 24.0);
  let seq = array<f32, 4>(12.0, 6.0, 4.0, 3.0);
  let k = i32(room) % 4;
  let q = rot2(i * 0.022) * p;
  let d = door(q, seq[k]);
  if (f <= 0.0) { return d; }
  return mix(d, door(q, seq[(k + 1) % 4]), f);
}

fn paint(i: f32) -> vec3f {
  let c = array<vec3f, 7>(
    vec3f(0.82, 0.075, 0.13), vec3f(0.90, 0.20, 0.055), vec3f(0.92, 0.46, 0.06), vec3f(0.88, 0.22, 0.32),
    vec3f(0.50, 0.08, 0.42), vec3f(0.10, 0.12, 0.58), vec3f(0.02, 0.34, 0.46),
  );
  let k = i * 0.23;
  let a = i32(floor(k)) % 7;
  return mix(c[a], c[(a + 1) % 7], smoothstep(0.25, 0.75, fract(k)));
}

/// How much sun lands at p on wall k, `back` further on than its face: it has
/// to come through the three openings before it.
fn sunAt(p: vec2f, k: i32, back: f32) -> f32 {
  var s = 1.0;
  let idx = view.walls[k].w;
  for (var j = 1; j <= 3; j++) {
    if (k - j < 0) {
      // The wall just behind the eye: close enough to the last one's line.
      s *= smoothstep(0.004, -0.004, opening(p + view.look.xy * (f32(j) + back / GAP), idx - f32(j)));
      continue;
    }
    let w = view.walls[k - j];
    let away = f32(j) + (back - THICK) / GAP;
    let q = p + view.walls[k].xy - w.xy + view.look.xy * away;
    let soft = 0.004 + 0.012 * away;
    s *= smoothstep(soft, -soft, opening(q, w.w));
  }
  return s;
}

/// Net of light thrown up off the pool.
fn net(p: vec2f, t: f32) -> f32 {
  let w = vec2f(simplex2d(p * 1.7 + vec2f(t * 0.31, 3.0)), simplex2d(p * 1.7 - vec2f(5.0, t * 0.27)));
  let a = 1.0 - abs(simplex2d(p * 2.6 + w * 0.55 + vec2f(0.0, t * 0.4)));
  let b = 1.0 - abs(simplex2d(p * 3.4 - w * 0.45 - vec2f(t * 0.33, 7.0)));
  return pow(a * b, 3.2) * 0.85;
}

fn filmic(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let speed = view.cam.w;
  let t = view.time;
  let roll = view.look.z;
  let depth = view.pool.x;
  let k = view.pool.y;
  let px = k / view.res.y;

  // The ray, as a slope per unit of distance down the corridor.
  var dir = rot2(-roll) * ((x - view.cam.xy) * k);
  var at = vec2f(0.0);        // where it is at distance `from_`
  var from_ = 0.0;
  var zWater = 1e6;
  if (dir.y < -1e-4) {
    zWater = -depth / dir.y;
    // The surface heaves a little, so where it meets a wall is never a ruled line.
    let g = vec2f(dir.x * zWater + view.pool.z, zWater + view.cam.z);
    let swell = simplex2d(g * vec2f(3.4, 2.2) + vec2f(t * 0.35, t * 0.5)) + 0.5 * simplex2d(g * vec2f(8.0, 5.0) - vec2f(t * 0.6, t * 0.3));
    zWater *= 1.0 - (0.022 + 0.02 * speed) * swell;
  }
  var wet = 0.0;
  var mirror = 1.0;
  var deep = vec3f(0.0);

  var col = vec3f(0.0);
  var left = 1.0;
  var last = 14.0;
  for (var i = 0; i < 28; i++) {
    let w = view.walls[i];
    let z = w.z;
    if (z <= 0.01) { continue; }
    if (wet == 0.0 && zWater < z) {
      // Off the water: tilt the mirror by the ripples, then carry on.
      wet = 1.0;
      let hit = dir * zWater;
      let g = vec2f(hit.x + view.pool.z, zWater + view.cam.z);
      let calm = 1.0 / (1.0 + 0.5 * zWater);
      let e = 0.02 + 0.01 * zWater;
      let amp = (0.0030 + 0.0062 * speed) * calm;
      let r0 = simplex2d(g * vec2f(6.8, 4.6) + vec2f(t * 0.35, t * 0.6)) + 0.45 * simplex2d(g * vec2f(17.0, 12.5) - vec2f(t * 0.7, t * 0.4));
      let rx = simplex2d((g + vec2f(e, 0.0)) * vec2f(6.8, 4.6) + vec2f(t * 0.35, t * 0.6)) + 0.45 * simplex2d((g + vec2f(e, 0.0)) * vec2f(17.0, 12.5) - vec2f(t * 0.7, t * 0.4));
      let rz = simplex2d((g + vec2f(0.0, e)) * vec2f(6.8, 4.6) + vec2f(t * 0.35, t * 0.6)) + 0.45 * simplex2d((g + vec2f(0.0, e)) * vec2f(17.0, 12.5) - vec2f(t * 0.7, t * 0.4));
      let slope = vec2f(rx - r0, rz - r0) / e * amp;
      let c = clamp((-dir.y + slope.y) / length(vec3f(dir, 1.0)), 0.02, 1.0);
      mirror = 0.10 + 0.90 * pow(1.0 - c, 3.3);
      // What is under the surface: a pale floor going blue-green with depth,
      // with the net of light on it.
      let into = vec3f(dir, 1.0) / length(vec3f(dir, 1.0)) / 1.33;
      let run = into.xz / max(-into.y, 0.10) * 0.30 + slope * 0.45;
      let floor_ = g + run;
      let bed = net(floor_ * 1.3, t);
      // Laid with big square stones, which the ripples bend.
      let sq = floor_ / 0.42;
      let slab = floor(sq);
      let j = min(abs(fract(sq.x) - 0.5), 1.0);
      let joint = max(j, abs(fract(sq.y) - 0.5));
      let clear = exp(-zWater * 0.55);
      let tone = (0.86 + 0.28 * hash21(slab + 3.0)) * (1.0 + 0.12 * simplex2d(floor_ * 9.0));
      let stone = mix(1.0, tone * mix(1.0, 0.66, smoothstep(0.44, 0.49, joint)), clear);
      deep = mix(vec3f(0.006, 0.075, 0.105), vec3f(0.03, 0.30, 0.33), exp(-zWater * 0.5)) * (0.42 + 1.05 * bed) * stone;
      at = hit;
      from_ = zWater;
      dir = vec2f(dir.x + slope.x * 1.4, -dir.y + slope.y * 1.4);
      dir.y = max(dir.y, 0.002);
    }
    let p0 = at + dir * (z - from_) - w.xy;
    let p1 = p0 + dir * THICK;
    // Seen in the water, everything is a little soft.
    let e = 0.75 * px * z + 0.0006 + wet * (0.012 + 0.010 * (z - from_));
    let d0 = opening(p0, w.w);
    let face = smoothstep(-e, e, d0);
    let d1 = opening(p1, w.w);
    let side = smoothstep(-e, e, d1);
    let cover = max(face, side);
    if (cover <= 0.001) { continue; }

    let base = paint(w.w);
    let next = paint(w.w - 3.0);
    let up = p0.y + w.y + depth;                 // height over the water
    // The painted face: a soft fall of skylight, the wall behind it bouncing
    // its own colour back, and the crescent of sun.
    let fine = 1.0 / (1.0 + 0.35 * z * z);
    let trowel = simplex2d(p0 * vec2f(5.0, 9.0) + w.w * 3.7) * 0.55 + simplex2d(p0 * 23.0 + w.w * 1.9) * 0.25 * fine + simplex2d(p0 * 160.0) * 0.34 * fine + simplex2d(p0 * 61.0 + 7.0) * 0.22 * fine;
    // Limewash: broad clouds of thicker and thinner coats, brushed grain on top.
    let wash_ = simplex2d(p0 * 1.1 + w.w * 5.3) * 0.6 + simplex2d(p0 * 2.7 - w.w * 2.1) * 0.4;
    let plaster = (1.0 + 0.13 * trowel) * (1.0 + 0.15 * wash_);
    let sky = mix(0.16, 0.50, smoothstep(-0.1, 1.5, up)) * mix(0.55, 1.0, smoothstep(0.0, 0.30, d0))
      * mix(1.35, 0.42, smoothstep(0.0, 1.9, length(p0 - vec2f(0.5, 0.1)) - 0.4));
    var lit = 0.0;
    if (face > 0.0) { lit = sunAt(p0, i, 0.0); }
    let wave = net(vec2f(p0.x + w.x + view.pool.z, up * 1.5 + w.w) * 1.6, t) * exp(-max(up, 0.0) * 2.4);
    let sunc = vec3f(1.0, 0.86, 0.66) * 2.0 * view.look.w;
    var fc = base * plaster * (vec3f(0.62, 0.78, 1.0) * sky + next * 0.16 + sunc * lit * (0.90 + 0.10 * trowel));
    fc += base * vec3f(0.95, 1.0, 0.85) * wave * (0.50 + 0.45 * lit);
    // The tide line: wet plaster, darker and ragged at its top, and a dark
    // hairline where the water stands against it.
    let tide = 0.050 + 0.016 * simplex2d(vec2f((p0.x + w.x) * 7.0, w.w));
    let wetline = mix(0.50, 1.0, smoothstep(tide - 0.026, tide + 0.022, up)) * mix(mix(0.35, 1.0, wet), 1.0, smoothstep(0.0, 0.004 + 2.5 * px * z, up));
    fc *= wetline;

    // The cut through the wall: its normal is the outline's.
    let h = 0.004;
    let pm = mix(p0, p1, clamp(-d0 / max(d1 - d0, 1e-4), 0.0, 1.0));
    let g = vec2f(opening(pm + vec2f(h, 0.0), w.w) - opening(pm - vec2f(h, 0.0), w.w), opening(pm + vec2f(0.0, h), w.w) - opening(pm - vec2f(0.0, h), w.w));
    let n = -g / max(length(g), 1e-5);
    let fr = clamp(-d0 / max(d1 - d0, 1e-4), 0.0, 1.0);
    let toSun = normalize(vec3f(-view.look.xy, -GAP));
    let key = max(-dot(n, normalize(view.look.xy)), 0.0) * length(view.look.xy) / length(vec3f(view.look.xy, GAP));
    var ls = 0.0;
    if (side > face && key > 0.0) { ls = sunAt(pm + n * 0.012, i, fr * THICK); }
    // The far side of the cut looks out on the bright end of the corridor.
    let beyond = mix(0.18, 0.62, fr) * (0.75 + 0.25 * n.y);
    let sideUp = pm.y + w.y + depth;
    let under = net(vec2f(atan2(pm.y, pm.x) * 0.56, fr * THICK + w.w) * 2.0, t) * max(-n.y, 0.0) * exp(-max(sideUp, 0.0) * 1.4);
    var sc = base * (HAZE * beyond * 0.85 + sunc * ls * key * 1.5 + vec3f(0.95, 1.0, 0.85) * under * 0.5) * (1.0 + 0.09 * trowel);
    sc *= mix(0.5, 1.0, smoothstep(0.038, 0.060, sideUp)) * mix(mix(0.35, 1.0, wet), 1.0, smoothstep(0.0, 0.004 + 2.5 * px * z, sideUp));

    var c = mix(sc, fc, face / max(cover, 1e-3));
    // The arris catches a thread of light.
    let edge = exp(-pow(d0 / (0.004 + 0.8 * px * z), 2.0));
    c += base * edge * (0.16 + 0.7 * lit) * (1.0 - 0.9 * wet);

    // Warm air between here and there.
    let far = z + 0.0;
    c = mix(HAZE, c, exp(-far * 0.026 - far * far * 0.0042));
    col += left * cover * c;
    left *= 1.0 - cover;
    if (left < 0.004) { break; }
  }
  col += left * HAZE * 0.92;
  if (wet > 0.0) {
    col = mix(deep, col, mirror);
  } else if (zWater < 14.0) {
    col = mix(deep, col, mirror);
  }

  // Low sun in the air: brightest down the corridor.
  // It stands at the far end of the winding path, not in the middle of the view.
  let dv = x - view.cam.xy;
  let end = dv - rot2(roll) * (view.walls[24].xy / view.walls[24].z) / k;
  let glow = dot(end, end);
  col += HAZE * (0.07 + 0.08 * speed) * exp(-glow / 0.045) + vec3f(1.5, 1.15, 0.80) * (exp(-glow / 0.0030) * 0.80 + exp(-glow / 0.012) * 0.16);

  // Droplets thrown up as you speed along the water.
  if (speed > 0.02) {
    let ang = atan2(dv.y, dv.x);
    let rad = length(dv);
    for (var L = 0; L < 2; L++) {
      let bins = 60.0 + 50.0 * f32(L);
      let b = floor((ang / TAU + 0.5) * bins);
      let h1 = hash21(vec2f(b, 17.0 + f32(L) * 31.0));
      let h2 = hash21(vec2f(b * 1.3, 5.0 + f32(L) * 13.0));
      let ph = fract(h1 + view.cam.z * (0.05 + 0.03 * h2));
      let zz = mix(5.0, 0.3, ph);
      let rm = (0.18 + 0.5 * h2) / zz;
      if (h2 < 0.45) { continue; }
      let len = 0.004 + 0.034 * speed / zz;
      let ac = (b + 0.5) / bins * TAU - PI;
      let dA = abs(ang - ac) * rad;
      let dR = max(abs(rad - rm) - len * 0.5, 0.0);
      // Drawn out thin, each one fading back toward where it came from.
      let wd = 0.6 / view.res.y + 0.00045 / zz;
      let tail = smoothstep(rm - len * 0.6, rm + len * 0.5, rad);
      col += vec3f(1.2, 1.1, 0.95) * exp(-(dA * dA + dR * dR) / (wd * wd)) * smoothstep(0.0, 0.2, ph) * smoothstep(0.35, -0.5, sin(ac)) * speed * 0.26 * tail;
    }
  }

  let ev = uv * (1.0 - uv);
  col *= mix(0.50, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.30));
  col = pow(filmic(col * 0.98 - 0.006), vec3f(1.0 / 2.2));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

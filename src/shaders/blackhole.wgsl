// Event Horizon: photons integrated through a Schwarzschild-like potential,
// with an accretion disk sampled where a ray crosses the equatorial plane.
import { centered, filmic, dither, hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  disk: f32,
  spin: f32,
  tilt: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const STEPS: i32 = 180;
const RS: f32 = 1.0;          // horizon radius, in units where the sim is written
const DISK_IN: f32 = 2.6;
const DISK_OUT: f32 = 8.0;

fn vnoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  let k = vec2f(37.0, 17.0);
  let a = i.xy + k * i.z;
  let b = a + k;
  let e = vec2f(1.0, 0.0);
  let lo = mix(mix(hash21(a), hash21(a + e), u.x), mix(hash21(a + e.yx), hash21(a + e.xx), u.x), u.y);
  let hi = mix(mix(hash21(b), hash21(b + e), u.x), mix(hash21(b + e.yx), hash21(b + e.xx), u.x), u.y);
  return mix(lo, hi, u.z);
}

/// The sky behind, sampled by the bent direction, so it smears into arcs round
/// the hole. That smear is what makes the lensing legible.
fn starField(dir: vec3f) -> vec3f {
  var col = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let s = 34.0 * pow(1.9, f32(i));
    let cell = floor(dir * s);
    let h = hash21(cell.xy + cell.z * 71.0);
    if (h > 0.930 - 0.020 * f32(i)) {
      // Keep the star inside its cell, off the walls, or it is cut in half.
      let j = vec3f(hash21(cell.yz + 3.1), hash21(cell.zx + 9.7), hash21(cell.xy + 5.3)) * 0.4 + 0.3;
      let d = length(fract(dir * s) - j);
      let mag = pow(fract(h * 137.0), 5.0);
      let core = smoothstep(0.10 + 0.10 * mag, 0.0, d);
      col += core * core * (0.18 + 2.6 * mag) * mix(vec3f(0.62, 0.76, 1.0), vec3f(1.0, 0.82, 0.62), fract(h * 53.0));
    }
  }
  // The galaxy: a dusty band with dark lanes through it.
  let axis = normalize(vec3f(0.62, 0.72, 0.30));
  let lat = dot(dir, axis);
  let cloud = vnoise(dir * 5.0) * 0.55 + vnoise(dir * 11.0) * 0.26 + abs(vnoise(dir * 27.0 + 3.0) - 0.5) * 0.34 + abs(vnoise(dir * 61.0) - 0.5) * 0.22;
  let band = exp(-pow(lat * 2.2 + (cloud - 0.5) * 0.8, 2.0));
  let lane = smoothstep(0.30, 0.62, cloud);
  col += band * lane * mix(vec3f(0.030, 0.050, 0.135), vec3f(0.150, 0.095, 0.110), band * lane) * (0.55 + 1.1 * smoothstep(0.50, 0.75, cloud));
  // A far emission nebula, rose and teal, off to one side of it.
  let far = vnoise(dir * 3.1 + 7.0) * 0.6 + vnoise(dir * 8.3 + 2.0) * 0.4;
  col += smoothstep(0.52, 0.86, far) * mix(vec3f(0.020, 0.075, 0.095), vec3f(0.130, 0.030, 0.070), cloud) * 1.7;
  return col;
}

/// Disk emission at a point in the equatorial plane. `beam` is how much the gas
/// there is moving toward the eye: it brightens, and it turns bluer.
/// `foot` is the width one pixel covers there: streaks finer than that fade to
/// their average, because the lens squeezes the far images down to a few pixels.
fn diskColor(pos: vec3f, t: f32, beam: f32, foot: f32) -> vec4f {
  let r = length(pos.xz);
  if (r < DISK_IN || r > DISK_OUT) { return vec4f(0.0); }

  // Keplerian shear winds any pattern up for ever, so two copies run on
  // staggered clocks and each fades out before it winds too tight.
  let omega = 3.4 / pow(r, 1.5);
  var n = 0.0;
  var lumps = 0.0;
  for (var i = 0; i < 2; i++) {
    let clock = fract(t / 16.0 + 0.5 * f32(i));
    let age = clock * 16.0 + 4.0;
    let q = rot2(age * omega) * pos.xz;
    let w = 1.0 - abs(clock * 2.0 - 1.0);
    // How many times faster the winding makes the pattern change along r.
    let wound = 1.0 + 1.5 * age * omega;
    let seed = f32(i) * 19.0;
    let bend = (vnoise(vec3f(q * 0.55, seed)) - 0.5) * 1.6;
    var amp = 0.50;
    var freq = 0.42;
    for (var o = 0; o < 6; o++) {
      let keep = 1.0 - smoothstep(0.20, 0.70, foot * freq * wound);
      if (keep <= 0.0) { break; }
      n += w * keep * amp * (vnoise(vec3f(q * freq + bend, r * freq * 1.6 + seed)) - 0.5) * 2.0;
      amp *= 0.74;
      freq *= 2.03;
    }
    lumps += w * vnoise(vec3f(q * 0.30 + 5.0, seed + 3.0));
  }
  // Bright knots and thin, ragged gaps the stars show through.
  let gas = pow(smoothstep(-0.62, 0.78, n), 1.5) * (0.65 + 1.25 * lumps) * 1.25 + 0.10;

  let radial = smoothstep(DISK_IN, DISK_IN + 0.35, r) * (1.0 - smoothstep(DISK_OUT * 0.55, DISK_OUT, r));
  // A press drops a cloud of gas onto the disk. It falls in along a spiral,
  // shearing into an arc, and flares as it reaches the inner edge.
  let age = params.tap.z;
  var flare = 0.0;
  if (age < 9.0) {
    let fall = mix(7.0, DISK_IN + 0.1, 1.0 - exp(-age * 0.45));
    let a0 = params.tap.x * 6.0 + age * 3.4 / pow(fall, 1.5) * 1.7;
    let ang = atan2(pos.z, pos.x) + a0;
    let da = abs(ang - 6.2831853 * floor(ang / 6.2831853 + 0.5));
    flare = exp(-pow((r - fall) / (0.35 + age * 0.05), 2.0)) * exp(-pow(da / (0.35 + age * 0.32), 2.0)) *
      smoothstep(0.0, 0.25, age) * smoothstep(9.0, 5.0, age) * 5.0;
  }

  let temp = pow(clamp(DISK_IN / r, 0.0, 1.0), 1.5) * pow(beam, 0.55) + flare * 0.12;
  // Blackbody ramp: ember, orange, straw, white, and blue where it comes at you.
  var hot = mix(vec3f(0.85, 0.13, 0.02), vec3f(1.0, 0.44, 0.10), smoothstep(0.05, 0.38, temp));
  hot = mix(hot, vec3f(1.0, 0.80, 0.52), smoothstep(0.38, 1.05, temp));
  hot = mix(hot, vec3f(0.80, 0.90, 1.12), smoothstep(1.15, 1.9, temp));
  let glow = hot * radial * (gas + flare) * (0.16 + pow(temp, 1.4) * 1.35) * beam;
  return vec4f(glow, clamp(smoothstep(DISK_IN, DISK_IN + 0.35, r) * (1.0 - smoothstep(DISK_OUT * 0.72, DISK_OUT, r)) * (0.80 + gas * 0.8 + flare), 0.0, 0.985));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let m = (params.mouse - 0.5) * params.hand.x;
  let aspect = params.res.x / params.res.y;

  // Camera sits just above the disk plane; the shallow angle is what lets the far
  // side of the disk bend up over the hole.
  let yaw = t * 0.045 * params.spin + m.x * 1.2;
  let pitch = 0.05 + params.tilt * 0.34 - m.y * 0.75;
  // A narrow screen steps back until the whole disk fits it.
  let dist = 15.5;
  let lens = 2.4 * mix(0.46, 1.0, smoothstep(0.45, 1.25, aspect));
  let ro = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * dist;

  let fwd = normalize(-ro);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd));
  let upv = cross(fwd, right);
  // Hold the horizon a little off level, and the hole a little right of centre.
  let q = rot2(-0.16) * (p - vec2f(0.17 * smoothstep(0.8, 1.6, aspect), 0.03));
  let eye = normalize(fwd * lens + right * q.x * 2.0 + upv * q.y * 2.0);
  var rd = normalize(fwd * lens + right * q.x * 2.0 + upv * q.y * 2.0);

  var pos = ro;
  var col = vec3f(0.0);
  var captured = false;
  // What the nearer layers of gas still let through.
  var clear = 1.0;
  var crossed = 0.0;
  let pixel = 1.0 / (lens * params.res.y);

  // Conserved specific angular momentum of the photon. The deflection term
  // -1.5 h² r̂ / r⁵ is the standard weak-field correction that produces the
  // photon ring at r = 1.5 rs.
  let h2 = dot(cross(pos, rd), cross(pos, rd));

  for (var i = 0; i < STEPS; i++) {
    let r = length(pos);
    if (r < RS) { captured = true; break; }
    if (r > 40.0 && dot(pos, rd) > 0.0) { break; }

    // Step size grows with distance: fine detail only matters near the hole.
    let dt = clamp(r * 0.055, 0.02, 0.55);
    let prevY = pos.y;
    let accel = -1.5 * h2 * pos / pow(r, 5.0);
    rd = normalize(rd + accel * dt);
    pos += rd * dt;

    // Thin hot gas stands above and below the sheet. It gives the disk a body
    // when it is seen edge on, and a glow that spills over the hole's rim.
    let plane = length(pos.xz);
    if (plane > DISK_IN * 0.72 && plane < DISK_OUT * 1.1) {
      let tall = 0.10 + 0.055 * plane;
      let puff = exp(-pos.y * pos.y / (tall * tall));
      if (puff > 0.02) {
        let reach = smoothstep(DISK_IN * 0.72, DISK_IN * 1.15, plane) * smoothstep(DISK_OUT * 1.1, DISK_OUT * 0.45, plane);
        let heat = pow(DISK_IN / plane, 1.6);
        let side = 1.0 - 0.42 * dot(vec3f(-pos.z, 0.0, pos.x) / plane, rd);
        let wisps = 0.35 + 1.3 * vnoise(vec3f(rot2(t * 3.4 / pow(plane, 1.5) * 0.12) * pos.xz * 1.3, pos.y * 3.0));
        col += mix(vec3f(0.75, 0.16, 0.04), vec3f(1.0, 0.62, 0.30), clamp(heat, 0.0, 1.0)) * puff * reach * heat * side * side * wisps * dt * 0.16 * clear;
      }
    }

    // Equatorial plane crossing: interpolate to the exact crossing point so the
    // disk has a clean edge instead of a stair-stepped one.
    if (prevY * pos.y < 0.0) {
      let f = prevY / (prevY - pos.y);
      let hitP = mix(pos - rd * dt, pos, f);
      // Relativistic beaming: the side turning toward the camera is brighter.
      let vel = normalize(vec3f(-hitP.z, 0.0, hitP.x));
      let speed = 0.40 / sqrt(max(length(hitP.xz) / DISK_IN, 1.0));
      let doppler = 1.0 / (1.0 + speed * dot(vel, rd));
      let foot = length(hitP - ro) * pixel / max(abs(rd.y), 0.06) * (1.0 + 7.0 * crossed + 7.0 * (1.0 - dot(rd, eye)));
      crossed += 1.0;
      let e = diskColor(hitP, t, pow(doppler, 2.0), foot);
      col += e.rgb * clear;
      clear *= 1.0 - e.a;
    }
  }

  if (!captured) {
    col += starField(rd) * clear;
  }

  col *= params.disk;
  col = pow(filmic(col * 0.9), vec3f(1.0 / 1.15));
  col *= 0.62 + 0.38 * smoothstep(1.35, 0.10, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

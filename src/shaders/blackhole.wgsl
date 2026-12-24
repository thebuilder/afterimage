// Event Horizon: photons integrated through a Schwarzschild-like potential,
// with an accretion disk sampled where a ray crosses the equatorial plane.
import { centered, filmic, dither, hash21, rot2 } from "./common.wgsl";
import { fbmSimplex2d } from "@vgpu/wgsl-std/noise/simplex";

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
    if (h > 0.978 - 0.006 * f32(i)) {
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
  let cloud = vnoise(dir * 5.0) * 0.55 + vnoise(dir * 11.0) * 0.30 + vnoise(dir * 24.0) * 0.15;
  let band = exp(-pow(lat * 2.2 + (cloud - 0.5) * 0.8, 2.0));
  let lane = smoothstep(0.30, 0.62, cloud);
  col += band * lane * mix(vec3f(0.030, 0.045, 0.120), vec3f(0.090, 0.070, 0.110), band) * 1.5;
  return col;
}

/// Disk emission at a point in the equatorial plane. `beam` is how much the gas
/// there is moving toward the eye: it brightens, and it turns bluer.
fn diskColor(pos: vec3f, t: f32, beam: f32) -> vec4f {
  let r = length(pos.xz);
  if (r < DISK_IN || r > DISK_OUT) { return vec4f(0.0); }

  // Keplerian shear winds any pattern up for ever, so two copies run on
  // staggered clocks and each fades out before it winds too tight.
  let omega = 3.4 / pow(r, 1.5);
  var n = 0.0;
  for (var i = 0; i < 2; i++) {
    let clock = fract(t / 24.0 + 0.5 * f32(i));
    let a = (clock * 24.0 + 6.0) * omega;
    let q = rot2(a) * pos.xz;
    let w = 1.0 - abs(clock * 2.0 - 1.0);
    let ringy = fbmSimplex2d(vec2f(r * 2.0, f32(i) * 9.0) + q * 0.34, 4, 2.2, 0.55);
    let fine = fbmSimplex2d(q * 1.1 + vec2f(0.0, r * 2.2), 3, 2.3, 0.55);
    n += w * (ringy * 0.75 + fine * 0.45);
  }
  let gas = pow(smoothstep(-0.65, 0.80, n), 1.35) * 1.35 + 0.16;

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
  return vec4f(glow, clamp(radial * (gas * 0.75 + flare), 0.0, 0.92));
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
  let lens = 2.4 * mix(0.52, 1.0, smoothstep(0.45, 1.25, aspect));
  let ro = vec3f(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * dist;

  let fwd = normalize(-ro);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd));
  let upv = cross(fwd, right);
  // Hold the horizon a little off level, and the hole a little right of centre.
  let q = rot2(-0.16) * (p - vec2f(0.17 * smoothstep(0.8, 1.6, aspect), 0.03));
  var rd = normalize(fwd * lens + right * q.x * 2.0 + upv * q.y * 2.0);

  var pos = ro;
  var col = vec3f(0.0);
  var captured = false;
  // What the nearer layers of gas still let through.
  var clear = 1.0;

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

    // Equatorial plane crossing: interpolate to the exact crossing point so the
    // disk has a clean edge instead of a stair-stepped one.
    if (prevY * pos.y < 0.0) {
      let f = prevY / (prevY - pos.y);
      let hitP = mix(pos - rd * dt, pos, f);
      // Relativistic beaming: the side turning toward the camera is brighter.
      let vel = normalize(vec3f(-hitP.z, 0.0, hitP.x));
      let speed = 0.40 / sqrt(max(length(hitP.xz) / DISK_IN, 1.0));
      let doppler = 1.0 / (1.0 + speed * dot(vel, rd));
      let e = diskColor(hitP, t, pow(doppler, 2.0));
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

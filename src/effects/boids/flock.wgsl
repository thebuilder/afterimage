// A flock in three dimensions, one invocation per bird, ping-ponged so the
// update never reads a half-written neighbour.
//
// Every bird looks at every other bird. That is O(n²) and it is the wrong
// algorithm above a few thousand, but at this population it beats a spatial
// hash: no grid to build, no bucket to sort, and the loop is a straight run
// through coalesced memory. Each of these birds leads fifteen more, which only
// exist when they are drawn.
import { hash11 } from "../../shaders/common.wgsl";

struct Bird {
  /// w is alarm: 1 the moment a bird is startled, falling through 0 to a short
  /// rest at -1 during which it cannot be startled again.
  pos: vec4f,
  /// w is bank, in radians.
  vel: vec4f,
}

struct Sim {
  falcon: vec4f,
  /// Where the flock wants to be, and half the width it may use.
  roost: vec4f,
  dt: f32,
  time: f32,
  cohesion: f32,
  separation: f32,
  speed: f32,
  count: u32,
  reset: u32,
  _pad: f32,
}

@group(0) @binding(0) var<storage, read> src: array<Bird>;
@group(0) @binding(1) var<storage, read_write> dst: array<Bird>;
@group(0) @binding(2) var<uniform> sim: Sim;

const VIEW: f32 = 0.34;
const SPACE: f32 = 0.10;
const HEARD: f32 = 0.20;

/// A slow swirling wind shared by the whole flock. It has no sources or sinks,
/// so it folds and stretches the crowd without bunching it.
fn swirl(p: vec3f, t: f32) -> vec3f {
  let a = p * 1.9 + vec3f(0.0, t * 0.21, 1.7);
  let b = p * 3.4 + vec3f(t * 0.27, 4.0, 0.0);
  return vec3f(sin(a.y) + cos(a.z), sin(a.z) + cos(a.x), sin(a.x) + cos(a.y)) +
    0.55 * vec3f(sin(b.y) + cos(b.z), sin(b.z) + cos(b.x), sin(b.x) + cos(b.y));
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= sim.count) { return; }
  var me = src[i];
  let seed = f32(i);

  if (sim.reset == 1u) {
    let a = hash11(seed * 0.013) * 6.2831853;
    let h = hash11(seed * 0.031 + 5.0) * 2.0 - 1.0;
    let r = pow(hash11(seed * 0.029 + 3.0), 0.4);
    let ring = sqrt(1.0 - h * h);
    me.pos = vec4f(sim.roost.xyz + vec3f(cos(a) * ring * 0.85, h * 0.30 + cos(a) * 0.16, sin(a) * ring * 0.5) * r, 0.0);
    me.vel = vec4f(0.45, 0.12 * cos(a), 0.25 * sin(a * 2.0), 0.0);
    dst[i] = me;
    return;
  }

  let p = me.pos.xyz;
  let v = me.vel.xyz;
  var centre = vec3f(0.0);
  var heading = vec3f(0.0);
  var push = vec3f(0.0);
  var n = 0.0;
  var cry = 0.0;

  for (var j = 0u; j < sim.count; j++) {
    let other = src[j];
    let delta = other.pos.xyz - p;
    let d2 = dot(delta, delta);
    if (d2 > VIEW * VIEW || d2 < 1e-9) { continue; }
    let d = sqrt(d2);
    let near = 1.0 - d / VIEW;
    centre += delta * near;
    heading += other.vel.xyz * near;
    n += near;
    push -= delta / d * max(SPACE - d, 0.0) / SPACE;
    // Alarm is caught from a neighbour a moment after it was startled, so it
    // runs through the flock as a wave rather than all at once.
    if (d < HEARD && other.pos.w < 0.86 && other.pos.w > 0.60) { cry = 1.0; }
  }

  var accel = vec3f(0.0);
  if (n > 0.0) {
    accel += centre / n * sim.cohesion * 5.0;
    accel += (heading / n - v) * 3.0;
    accel += push * sim.separation * 2.6;
  }

  let home = sim.roost.xyz - p;
  accel += home * (0.55 + 1.3 * smoothstep(0.5, 1.4, length(home))) * vec3f(1.0, 2.2, 1.7);
  accel += swirl(p - sim.roost.xyz * 0.6, sim.time) * 0.95;

  // The falcon is judged as the eye sees it, so where it crosses the flock on
  // screen is where the flock opens.
  let flee = (p - sim.falcon.xyz) * vec3f(1.35, 0.72, 0.45);
  let fd = length(flee);
  let reach = 0.56;
  if (fd < reach) {
    let k = 1.0 - fd / reach;
    accel += flee / max(fd, 1e-3) * k * k * 34.0 * sim.falcon.w;
    if (k * sim.falcon.w > 0.22) { cry = 1.0; }
  }

  var alarm = me.pos.w;
  if (alarm == 0.0 && cry > 0.0) { alarm = 1.0; }
  else if (alarm > 0.0) { alarm -= sim.dt * 1.7; if (alarm <= 0.0) { alarm = -1.0; } }
  else if (alarm < 0.0) { alarm = min(alarm + sim.dt * 0.75, 0.0); }
  let fright = max(alarm, 0.0);

  // Stay over the marsh and inside the frame.
  let w = sim.roost.w;
  accel.x += (max(-w - p.x, 0.0) - max(p.x - w, 0.0)) * 26.0;
  accel.y += (max(-0.34 - p.y, 0.0) - max(p.y - 0.52, 0.0)) * 26.0;

  var vel = v + accel * sim.dt;
  let cruise = 0.50 * sim.speed * (1.0 + 0.45 * fright);
  let sp = max(length(vel), 1e-4);
  vel = vel / sp * mix(sp, clamp(sp, cruise * 0.7, cruise * 1.5), 0.6);

  // A bird rolls into its turns, and startled ones throw a wing over: that is
  // the dark band that runs through a real flock.
  let side = normalize(cross(vel, vec3f(0.0, 1.0, 0.0)) + 1e-5);
  let want = clamp(dot(accel, side) * 0.30, -1.1, 1.1) + fright * sign(dot(accel, side) + 1e-3) * 0.9;
  let bank = mix(me.vel.w, want, 1.0 - exp(-sim.dt * 7.0));

  dst[i] = Bird(vec4f(p + vel * sim.dt, alarm), vec4f(vel, bank));
}

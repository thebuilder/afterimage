// The night shore shared by the glow sim and the picture. The camera stands
// on the beach, one unit above the sand, looking out to sea. World points on
// the ground are (x, z): x across the view, z distance ahead. s is distance out
// to sea from the resting waterline, u runs along the beach.

export const WAVES: i32 = 4;
export const PERIOD: f32 = 10.0;
/// The waterline's resting distance from the camera.
export const SHORE: f32 = 3.3;
/// How far out a crest starts, in s.
export const REACH: f32 = 17.0;
/// The part of a wave's cycle spent travelling in; the rest is swash.
export const ARRIVE: f32 = 0.70;
/// The part of a cycle the swash spends running up the sand.
export const RUN: f32 = 0.13;

/// Ground point (x, z) under screen point p, and whether there is one (below
/// the horizon). p is in screen heights with y up; the camera's focal length
/// and height are both 1.
export fn ground(p: vec2f, horizon: f32, aspect: f32) -> vec3f {
  let dy = horizon - p.y;
  if (dy <= 0.0005) { return vec3f(0.0, 4000.0, 0.0); }
  let z = 1.0 / dy;
  return vec3f((p.x - 0.5 * aspect) * z, z, 1.0);
}

/// Screen point of a world point at height h above the ground.
export fn toScreen(x: f32, z: f32, h: f32, horizon: f32, aspect: f32) -> vec2f {
  let zz = max(z, 0.05);
  return vec2f(0.5 * aspect + x / zz, horizon - (1.0 - h) / zz);
}

/// How far the waterline wanders toward or away from the camera at u.
export fn wander(u: f32) -> f32 {
  return 0.35 * sin(u * 0.33 + 0.7) + 0.15 * sin(u * 0.91 + 2.1);
}

export fn shoreS(x: f32, z: f32) -> f32 {
  return z - SHORE + wander(x);
}

fn whash(n: f32) -> f32 {
  return fract(sin(n * 91.7 + 13.1) * 43758.5453);
}

fn wander1(x: f32) -> f32 {
  let i = floor(x);
  let f = fract(x);
  return mix(whash(i), whash(i + 1.0), f * f * (3.0 - 2.0 * f));
}

/// Wave i's cycle position (fract) and which wave it is (floor), at u. Every
/// crest bends its own way, so no two of them run parallel to the beach.
export fn cycle(i: i32, u: f32, t: f32, surf: f32) -> vec2f {
  let k = f32(i);
  let ph = t * (0.75 + 0.25 * surf) / PERIOD + k / f32(WAVES) + 0.2
    + 0.026 * sin(u * 0.30 + k * 2.4) + 0.010 * sin(u * 0.83 + k * 4.1 + 2.0) + 0.004 * u * (k - 1.5) * 0.5;
  return vec2f(fract(ph), floor(ph) * f32(WAVES) + k);
}

/// How high the wave stands at u against its own best: a wave is a run of peaks
/// with low shoulders between them, never a level wall.
fn peak(c: vec2f, u: f32) -> f32 {
  let a = wander1(u * 0.46 + c.y * 5.7);
  let b = wander1(u * 1.15 + c.y * 3.1 + 40.0);
  return smoothstep(0.12, 0.80, a * 0.76 + b * 0.24);
}

export fn waveSize(c: vec2f) -> f32 {
  return 0.75 + 0.5 * whash(c.y);
}

/// How far up the sand a wave's swash runs at most.
export fn runupMax(size: f32, surf: f32) -> f32 {
  return (0.5 + 0.42 * surf) * size;
}

/// Wave i at u: x = where its front is in s (the crest offshore, the swash's
/// leading edge once ashore, negative up the sand), y = how hard it is
/// breaking 0..1, z = height of its face, w = how far up the sand its water
/// reaches (0 until it arrives).
///
/// The crest arrives at exactly the speed the swash sets off at, and the swash
/// slows evenly to a stop at the top of its run, then drains back, so the
/// front never jumps.
export fn wave(i: i32, u: f32, t: f32, surf: f32) -> vec4f {
  let c = cycle(i, u, t, surf);
  let size = waveSize(c);
  let R = runupMax(size, surf);
  let vA = 2.0 * R / RUN;
  if (c.x < ARRIVE) {
    let w = c.x / ARRIVE;
    let b = clamp(vA * ARRIVE / REACH, 0.15, 0.95);
    let x = REACH * (1.0 - w) * (b + (1.0 - b) * (1.0 - w));
    // Peaks trip on the bottom first and the break runs out along the shoulders.
    let top = peak(c, u);
    let brk = max(smoothstep(7.2, 3.6, x + (1.0 - top) * 5.4), smoothstep(1.8, 0.3, x));
    let h = size * (0.42 + 0.80 * top) * (0.07 + 0.52 * smoothstep(13.0, 4.5, x)) * smoothstep(0.1, 2.4, x) * mix(1.0, 0.80, brk);
    return vec4f(x, brk, h, 0.0);
  }
  let tau = c.x - ARRIVE;
  if (tau < RUN) {
    let up = vA * tau - 0.5 * (vA / RUN) * tau * tau;
    return vec4f(-up, 1.0 - tau / RUN, 0.0, up);
  }
  let q = clamp((tau - RUN) / (1.0 - ARRIVE - RUN), 0.0, 1.0);
  let up = R * (1.0 - q * q * (3.0 - 2.0 * q));
  return vec4f(-up, 0.0, 0.0, up);
}

/// Height of a wave at distance d from its crest, d growing out to sea. A swell is
/// a smooth hill; as it breaks its front rears up and turns into a blunt, rolling
/// step of white water.
export fn profile(d: f32, h: f32, brk: f32) -> f32 {
  if (h < 0.002) { return 0.0; }
  if (d >= 0.0) {
    let k = d / (0.55 + 1.7 * h + 0.5 * brk * h);
    return h * exp(-k * k);
  }
  let t = min(-d / front(h, brk), 1.0);
  let hill = 1.0 - t * t * (3.0 - 2.0 * t);
  let step_ = pow(max(1.0 - t * t, 0.0), 0.75);
  return h * mix(hill, step_, brk * brk);
}
/// How far the front of a wave reaches ahead of its crest.
export fn front(h: f32, brk: f32) -> f32 { return mix(0.42 + 1.9 * h, 0.16 + 1.15 * h, brk); }

/// The water's edge in s: as far up the sand as any swash reaches right now.
export fn edge(u: f32, t: f32, surf: f32) -> f32 {
  var e = 0.0;
  for (var i = 0; i < WAVES; i++) {
    e = max(e, wave(i, u, t, surf).w);
  }
  // It never runs up in a clean arc: every tongue of water gets its own way.
  return -e * (1.0 + 0.10 * sin(u * 2.3 + 1.0) + 0.07 * sin(u * 5.1 + 0.4)) - 0.02;
}

// One step of the sheet's temperature. r holds heat: 0 is the cool room, 1 is
// a warm hand held still. The hand warms the sheet along its stroke, heat
// spreads sideways through the film, and everything slowly cools.
struct Sim {
  texel: vec2f,
  hand: vec2f,
  prev: vec2f,
  dt: f32,
  time: f32,
  warmth: f32,
  cool: f32,
  touch: f32,
  aspect: f32,
  palm: vec4f, // where an unseen hand presses: centre, tilt, how firmly
  mirror: f32, // 1 for a right hand, -1 for a left
  _p0: f32,
  _p1: f32,
  _p2: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> sim: Sim;

fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

/// A finger from a to b, a little thinner at its tip.
fn finger(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - a - ba * h) - mix(ra, rb, h);
}

/// A finger with one bend in it.
fn digit(p: vec2f, a: vec2f, b: vec2f, c: vec2f, ra: f32, rb: f32) -> f32 {
  let mid = mix(ra, rb, 0.55);
  return min(finger(p, a, b, ra, mid), finger(p, b, c, mid, rb));
}

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/// A flat right hand, fingers up, in screen units of height 1: negative inside.
/// The palm is no wider than the four fingers that grow from its top edge,
/// and narrows a little toward the wrist.
fn hand(q: vec2f) -> f32 {
  // Three pads make the palm: the row under the fingers, the mound of the
  // thumb, and the longer one down the other side to the heel.
  var d = finger(q, vec2f(-0.030, 0.031), vec2f(0.028, 0.029), 0.0275, 0.0255);
  d = smin(d, finger(q, vec2f(-0.026, 0.006), vec2f(-0.017, -0.047), 0.0300, 0.0265), 0.020);
  d = smin(d, finger(q, vec2f(0.026, 0.016), vec2f(0.017, -0.052), 0.0275, 0.0245), 0.020);
  // Knuckles sit in a gentle arc along the palm's top edge; the fingers fan
  // out, and each bends a little toward the middle one.
  d = smin(d, digit(q, vec2f(-0.040, 0.054), vec2f(-0.052, 0.102), vec2f(-0.055, 0.149), 0.0174, 0.0142), 0.012);
  d = smin(d, digit(q, vec2f(-0.0135, 0.062), vec2f(-0.018, 0.120), vec2f(-0.018, 0.176), 0.0180, 0.0148), 0.012);
  d = smin(d, digit(q, vec2f(0.0135, 0.060), vec2f(0.020, 0.114), vec2f(0.021, 0.164), 0.0172, 0.0140), 0.012);
  d = smin(d, digit(q, vec2f(0.039, 0.048), vec2f(0.053, 0.088), vec2f(0.059, 0.127), 0.0150, 0.0120), 0.012);
  // The thumb leaves from low on the palm's side, bends at its joint and
  // points up and out.
  d = smin(d, digit(q, vec2f(-0.024, -0.046), vec2f(-0.066, -0.014), vec2f(-0.086, 0.032), 0.0300, 0.0158), 0.030);
  return d;
}

/// How firmly the skin lies on the sheet at q: the pads press, the creases at
/// the finger joints and the lines of the palm do not.
fn skin(q: vec2f) -> f32 {
  var near = 1.0;
  var keep = 1.0;
  let root = array<vec2f, 5>(vec2f(-0.04, 0.056), vec2f(-0.013, 0.064), vec2f(0.014, 0.062), vec2f(0.04, 0.05), vec2f(-0.026, -0.050));
  let tip = array<vec2f, 5>(vec2f(-0.056, 0.150), vec2f(-0.019, 0.177), vec2f(0.022, 0.165), vec2f(0.060, 0.128), vec2f(-0.088, 0.032));
  for (var i = 0; i < 5; i++) {
    let a = root[i];
    let b = tip[i] - a;
    let h = dot(q - a, b) / dot(b, b);
    var off = length(q - a - b * clamp(h, 0.0, 1.0));
    // The thumb's root lies in the palm and has no say there.
    if (i == 4) { off += 0.06 * smoothstep(0.62, 0.34, h); }
    if (off < near && h > 0.02) {
      near = off;
      let first = select(0.36, 0.30, i == 4);
      let second = select(0.70, 0.62, i == 4);
      let bow = off * off * 60.0;
      keep = 1.0 - (select(0.42, 0.0, i == 4) * exp(-pow((h - first + bow) / 0.040, 2.0)) + 0.40 * exp(-pow((h - second + bow) / 0.032, 2.0))) * smoothstep(0.02, 0.14, h);
      // The pads bulge between the joints.
      keep *= 0.97 + 0.03 * cos((h - 0.88) * 19.0);
    }
  }
  let palm = max(smoothstep(0.010, 0.022, near), smoothstep(0.075, 0.045, q.y) * smoothstep(-0.058, -0.030, q.x));
  if (palm > 0.0) {
    // Heart line, head line and the long curve round the thumb's mound.
    let heart = q.y - 0.034 - 1.9 * (q.x + 0.012) * (q.x + 0.012) - 0.12 * q.x;
    let head = q.y - 0.012 + 0.30 * (q.x + 0.045) + 2.2 * (q.x + 0.045) * (q.x + 0.045);
    let life = length(q - vec2f(-0.060, -0.040)) - 0.054;
    let taper = smoothstep(0.056, 0.030, abs(q.x));
    var open = 1.0 - taper * (0.26 * exp(-pow(heart / 0.0017, 2.0)) + 0.22 * exp(-pow(head / 0.0015, 2.0)) + 0.26 * exp(-pow(life / 0.0017, 2.0)) * smoothstep(-0.056, -0.038, q.x));
    // The hollow of the palm barely touches.
    let hollow = q - vec2f(0.004, -0.010);
    open *= 1.0 - 0.62 * exp(-dot(hollow * vec2f(1.35, 0.8), hollow * vec2f(1.35, 0.8)) / 0.00062);
    keep = mix(keep, open, palm);
  }
  return max(keep, 0.12);
}

fn heatAt(uv: vec2f) -> f32 {
  return textureSampleLevel(state, samp, uv, 0.0).r;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let o = sim.texel * 2.6;
  let t0 = heatAt(uv);
  let around = 0.25 * (heatAt(uv + vec2f(o.x, 0.0)) + heatAt(uv - vec2f(o.x, 0.0)) + heatAt(uv + vec2f(0.0, o.y)) + heatAt(uv - vec2f(0.0, o.y)));
  // Heat creeps sideways through the film.
  var t = mix(t0, around, clamp(sim.dt * 1.5, 0.0, 0.24));
  // And bleeds away into the room, the last of it all at once.
  t = max(t * exp(-sim.dt * 0.125 * sim.cool) - sim.dt * 0.004, 0.0);

  // The hand. Each frame it gives the same heat, spread along however far it
  // moved, so a slow touch burns hot and a quick swipe barely tints the sheet.
  if (sim.touch > 0.0) {
    let asp = vec2f(sim.aspect, 1.0);
    let a = sim.prev * asp;
    let b = sim.hand * asp;
    let r = 0.038;
    let d = segDist(uv * asp, a, b);
    let spread = 1.0 + 0.6 * length(b - a) / r;
    let fall = exp(-d * d / (r * r));
    t += sim.dt * 2.2 * sim.warmth * sim.touch * fall / spread;
    // Even a passing touch warms the film a little, so a swipe leaves a line.
    t = max(t, 0.15 * sim.touch * fall);
  }

  // The unseen hand: a palm pressed flat, warmest in its middle.
  if (sim.palm.w > 0.0) {
    let asp = vec2f(sim.aspect, 1.0);
    let rel = (uv * asp - sim.palm.xy * asp) * vec2f(sim.mirror, -1.0);
    let c = cos(sim.palm.z);
    let s = sin(sim.palm.z);
    let q = vec2f(c * rel.x + s * rel.y, -s * rel.x + c * rel.y);
    // Smaller on a narrow screen, so the whole hand fits across it.
    let size = 2.75 * mix(0.56, 1.0, clamp((sim.aspect - 0.5) / 0.7, 0.0, 1.0));
    let d = hand(q / size) * size;
    // The palm's middle is the warmest part of a hand, the fingertips the coolest.
    let qc = (q / size - vec2f(0.0, -0.03)) * vec2f(1.25, 1.0);
    let core = exp(-dot(qc, qc) / 0.0035);
    let inside = smoothstep(0.006, -0.022, d) * (0.60 + 0.30 * smoothstep(0.0, -0.07, d) + 0.38 * core) * skin(q / size);
    // Skin has one temperature: the film climbs toward it and no further.
    // A new hand lifts the last one's warmth off the film around it.
    t *= 1.0 - (1.0 - inside) * smoothstep(0.36, 0.10, d) * min(sim.dt * 1.7 * sim.palm.w, 0.5);
    let skinHeat = 1.34 * inside * sim.warmth;
    t += max(skinHeat - t, 0.0) * (1.0 - exp(-sim.dt * 2.6 * sim.palm.w)) + sim.dt * 0.10 * inside * sim.palm.w;
  }

  return vec4f(min(t, 1.75), 0.0, 0.0, 1.0);
}

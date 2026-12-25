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

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

/// A flat right hand, fingers up, in screen units of height 1: negative inside.
/// The palm is no wider than the four fingers that grow from its top edge,
/// and narrows a little toward the wrist.
fn hand(q: vec2f) -> f32 {
  let taper = 1.0 + 0.22 * clamp(-(q.y + 0.02) / 0.09, 0.0, 1.0);
  let pd = abs(vec2f(q.x * taper, q.y + 0.006)) - vec2f(0.019, 0.038);
  var d = length(max(pd, vec2f(0.0))) + min(max(pd.x, pd.y), 0.0) - 0.038;
  // Knuckles sit in a gentle arc along the palm's top edge; the fingers fan out.
  d = smin(d, finger(q, vec2f(-0.04, 0.056), vec2f(-0.056, 0.148), 0.0162, 0.0128), 0.014);
  d = smin(d, finger(q, vec2f(-0.013, 0.064), vec2f(-0.017, 0.172), 0.0172, 0.0136), 0.014);
  d = smin(d, finger(q, vec2f(0.014, 0.062), vec2f(0.022, 0.162), 0.0165, 0.0128), 0.014);
  d = smin(d, finger(q, vec2f(0.04, 0.05), vec2f(0.058, 0.128), 0.0142, 0.0110), 0.014);
  // The thumb leaves from low on the palm's side and angles out and up.
  d = smin(d, finger(q, vec2f(-0.026, -0.050), vec2f(-0.094, 0.014), 0.0275, 0.0150), 0.022);
  return d;
}

/// How firmly the skin lies on the sheet at q: the pads press, the creases at
/// the finger joints and the lines of the palm do not.
fn skin(q: vec2f) -> f32 {
  var near = 1.0;
  var keep = 1.0;
  let root = array<vec2f, 5>(vec2f(-0.04, 0.056), vec2f(-0.013, 0.064), vec2f(0.014, 0.062), vec2f(0.04, 0.05), vec2f(-0.026, -0.050));
  let tip = array<vec2f, 5>(vec2f(-0.058, 0.151), vec2f(-0.017, 0.173), vec2f(0.023, 0.164), vec2f(0.061, 0.128), vec2f(-0.094, 0.014));
  for (var i = 0; i < 5; i++) {
    let a = root[i];
    let b = tip[i] - a;
    let h = dot(q - a, b) / dot(b, b);
    let off = length(q - a - b * clamp(h, 0.0, 1.0));
    if (off < near && h > 0.02) {
      near = off;
      let first = select(0.36, 0.30, i == 4);
      let second = select(0.70, 0.62, i == 4);
      let bow = off * off * 60.0;
      keep = 1.0 - (0.34 * exp(-pow((h - first + bow) / 0.050, 2.0)) + 0.30 * exp(-pow((h - second + bow) / 0.045, 2.0))) * smoothstep(0.02, 0.14, h);
      // The pads bulge between the joints.
      keep *= 0.93 + 0.08 * cos((h - 0.88) * 19.0);
    }
  }
  let palm = max(smoothstep(0.010, 0.022, near), smoothstep(0.075, 0.045, q.y) * step(-0.045, q.x));
  if (palm > 0.0) {
    // Heart line, head line and the long curve round the thumb's mound.
    let heart = q.y - 0.034 - 1.9 * (q.x + 0.012) * (q.x + 0.012) - 0.12 * q.x;
    let head = q.y - 0.012 + 0.30 * (q.x + 0.045) + 2.2 * (q.x + 0.045) * (q.x + 0.045);
    let life = length(q - vec2f(-0.060, -0.040)) - 0.054;
    let taper = smoothstep(0.052, 0.036, abs(q.x));
    var open = 1.0 - taper * (0.60 * exp(-pow(heart / 0.0022, 2.0)) + 0.52 * exp(-pow(head / 0.0020, 2.0)) + 0.60 * exp(-pow(life / 0.0022, 2.0)) * step(-0.055, q.x));
    // The hollow of the palm barely touches.
    let hollow = q - vec2f(0.004, -0.010);
    open *= 1.0 - 0.42 * exp(-dot(hollow, hollow) / 0.00055);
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
    let inside = smoothstep(0.004, -0.012, d) * (0.62 + 0.25 * smoothstep(0.0, -0.06, d) + 0.42 * core) * skin(q / size);
    // Skin has one temperature: the film climbs toward it and no further.
    let skinHeat = 1.12 * inside * sim.warmth;
    t += max(skinHeat - t, 0.0) * (1.0 - exp(-sim.dt * 2.6 * sim.palm.w)) + sim.dt * 0.10 * inside * sim.palm.w;
  }

  return vec4f(min(t, 1.75), 0.0, 0.0, 1.0);
}

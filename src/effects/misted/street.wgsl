// What stands outside the window: a shopping street in the blue hour, wet from
// the rain. Drawn small, since it is only ever seen out of focus.
import { hash21 } from "../../shaders/common.wgsl";

struct Scene {
  res: vec2f,
  time: f32,
  aspect: f32,
}
@group(0) @binding(0) var<uniform> scene: Scene;

/// Where the street runs to, and how high the eye stands over the pavement.
const EYE: f32 = 0.52;

fn vanish() -> vec2f { return vec2f(0.17 * clamp(scene.aspect - 0.6, 0.0, 1.0), -0.055); }

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn sky(p: vec2f) -> vec3f {
  let h = p.y - vanish().y;
  var c = mix(vec3f(0.62, 0.36, 0.30), vec3f(0.17, 0.25, 0.46), smoothstep(0.0, 0.22, h));
  c = mix(c, vec3f(0.050, 0.095, 0.230), smoothstep(0.12, 0.62, h));
  let cloud = vnoise(vec2f(p.x * 2.2, h * 9.0)) * 0.6 + vnoise(vec2f(p.x * 5.0, h * 19.0)) * 0.4;
  return mix(c, c * vec3f(0.62, 0.62, 0.76), smoothstep(0.42, 0.75, cloud));
}

/// One side of the street at distance z and height y over the pavement.
fn front(z: f32, y: f32, side: f32) -> vec3f {
  let lot = floor(z / 1.35);
  let u = z / 1.35 - lot;
  let id = vec2f(lot, side * 7.0 + 3.0);
  let h = hash21(id);
  let h2 = hash21(id + 5.0);
  let wall = mix(vec3f(0.105, 0.075, 0.075), vec3f(0.085, 0.100, 0.135), h) * (0.75 + 0.5 * h2);
  if (y < 0.62) {
    // The shop: a lit window full of things, a door, a sign and an awning.
    let glowC = mix(mix(vec3f(1.0, 0.62, 0.28), vec3f(1.0, 0.83, 0.60), h2), vec3f(0.62, 0.85, 1.0), step(0.80, h));
    let open = step(0.16, fract(h * 13.0));
    var c = wall * 0.8;
    let pane = smoothstep(0.05, 0.08, u) * smoothstep(0.95, 0.92, u) * smoothstep(0.05, 0.08, y) * smoothstep(0.45, 0.43, y);
    let goods = 0.40 + 0.90 * vnoise(vec2f(u * 17.0 + lot * 9.0, y * 26.0));
    let mullion = 1.0 - 0.8 * smoothstep(0.018, 0.008, abs(u - 0.34)) - 0.8 * smoothstep(0.018, 0.008, abs(u - 0.62));
    c += glowC * pane * goods * mullion * mix(0.10, 1.75, open) * (0.7 + 0.5 * smoothstep(0.0, 0.45, y));
    // Awnings in two colours, and a lettered sign above.
    let cloth = mix(vec3f(0.55, 0.075, 0.060), vec3f(0.055, 0.21, 0.17), step(0.5, h2));
    let aw = smoothstep(0.40, 0.42, y) * smoothstep(0.53, 0.52, y);
    c = mix(c, mix(cloth, vec3f(0.62, 0.52, 0.42), step(0.5, fract(u * 9.0))) * (0.20 + 0.75 * open), aw * step(0.35, h2) * smoothstep(0.03, 0.05, u) * smoothstep(0.97, 0.95, u));
    let sign = smoothstep(0.54, 0.55, y) * smoothstep(0.61, 0.60, y) * smoothstep(0.12, 0.14, u) * smoothstep(0.88, 0.86, u);
    let neon = select(glowC, select(vec3f(1.0, 0.10, 0.16), vec3f(0.12, 0.90, 0.80), h2 > 0.6), h > 0.55);
    c += neon * sign * step(0.30, vnoise(vec2f(u * 26.0, lot))) * 1.5 * open;
    return c;
  }
  // Upper floors: tall windows, some with somebody home.
  let floorAt = (y - 0.62) / 0.42;
  let win = vec2f(fract(u * 4.0) - 0.5, fract(floorAt) - 0.52);
  let wid = vec2f(floor(u * 4.0), floor(floorAt));
  let lit = hash21(wid + id * 3.1);
  let frame = smoothstep(0.27, 0.24, abs(win.x)) * smoothstep(0.36, 0.33, abs(win.y));
  let inside = select(vec3f(0.045, 0.070, 0.120), mix(vec3f(1.0, 0.60, 0.26), vec3f(1.0, 0.82, 0.58), fract(lit * 9.0)) * (0.55 + 0.6 * fract(lit * 23.0)), lit < 0.40);
  let sash = 1.0 - 0.7 * smoothstep(0.03, 0.015, abs(win.x));
  let ledge = 1.0 + 0.6 * smoothstep(0.06, 0.02, abs(fract(floorAt) - 0.02));
  return mix(wall * ledge * (0.65 + 0.35 * exp(-(y - 0.6) * 0.9)), inside * sash, frame);
}

fn topOf(z: f32, side: f32) -> f32 {
  let lot = floor(z / 1.35);
  return 1.46 + 0.42 * floor(3.6 * hash21(vec2f(lot, side * 7.0 + 21.0))) + 0.06;
}

/// Everything above the ground along a ray through p.
fn town(p: vec2f) -> vec3f {
  let v = p - vanish();
  let side = select(-1.0, 1.0, v.x > 0.0);
  let wall = select(1.02, 1.25, side > 0.0);
  let z = wall / max(abs(v.x), 1e-3);
  var c = sky(p);
  if (z < 26.0) {
    let y = v.y * z + EYE;
    let top = topOf(z, side);
    let edge = smoothstep(top + 0.004 * z, top - 0.004 * z, y);
    let air = 1.0 - exp(-z * 0.075);
    let near = front(z, max(y, 0.0), side) * mix(vec3f(1.0), vec3f(0.72, 0.78, 1.0), 0.25);
    c = mix(c, mix(near, vec3f(0.44, 0.31, 0.33), air), edge);
  } else {
    c = mix(c, vec3f(0.44, 0.31, 0.33), 0.6 * smoothstep(0.05, 0.0, abs(v.y)));
  }
  // The far end: a church tower against what is left of the light.
  let tower = max(abs(v.x + 0.012) - 0.0125 * smoothstep(0.180, 0.100, v.y) - 0.0015, v.y - 0.172);
  c = mix(c, vec3f(0.150, 0.130, 0.180), smoothstep(0.003, -0.003, tower) * step(-0.01, v.y));
  return c;
}

fn dot2(v: vec2f) -> f32 { return dot(v, v); }

/// The lights that burn out in the open: street lamps, cars and a signal.
/// `wet` draws their streaks in the road instead.
fn lights(p: vec2f, wet: bool) -> vec3f {
  let v = p - vanish();
  var sum = vec3f(0.0);
  let t = scene.time;
  for (var i = 0; i < 14; i++) {
    let z = 1.35 + f32(i / 2) * 1.55 + select(0.0, 0.7, i % 2 == 1);
    let side = select(-1.0, 1.0, i % 2 == 1);
    let at = vec2f(side * 0.80, 1.02 - EYE) / z;
    let r = 0.052 / z + 0.0032;
    let c = vec3f(1.0, 0.66, 0.30) * 3.0;
    if (wet) {
      let d = (v - vec2f(at.x, -(1.02 + EYE) / z)) / vec2f(r * 1.2, r * 6.0);
      sum += c * exp(-dot2(d)) * 0.42;
    } else {
      let d = length(v - at);
      sum += c * (smoothstep(r, r * 0.7, d) + 0.10 * exp(-d * d / (r * r * 14.0)) + 0.012 * exp(-d * 9.0));
      // Post and bracket.
      let post = smoothstep(0.012 / z + 0.0012, 0.0, abs(v.x - at.x - side * 0.07 / z)) * step(v.y, at.y + 0.02 / z) * step(-EYE / z, v.y);
      sum -= sum * post * 0.0;
    }
  }
  for (var i = 0; i < 9; i++) {
    let f = f32(i);
    let away = i % 2 == 0;
    let lane = select(-0.27, 0.25, away);
    let speed = 0.55 + 0.18 * hash21(vec2f(f, 2.0));
    let u = fract(t * speed * 0.055 + f * 0.137 + hash21(vec2f(f, 9.0)) * 0.05);
    let z = select(mix(15.0, 0.75, u), mix(0.75, 15.0, u), away);
    let fade = smoothstep(0.0, 0.04, u) * smoothstep(1.0, 0.94, u);
    let c = select(vec3f(1.0, 0.90, 0.72) * 5.0, vec3f(1.0, 0.055, 0.030) * 3.2, away);
    let r = select(0.040, 0.034, away) / z + 0.0028;
    for (var k = -1.0; k < 2.0; k += 2.0) {
      let at = vec2f(lane + k * 0.105, 0.115 - EYE) / z;
      if (wet) {
        let d = (v - vec2f(at.x, -(EYE + 0.115 + 0.12) / z)) / vec2f(r * 1.3, r * 5.0);
        sum += c * exp(-dot2(d)) * 0.36 * fade;
      } else {
        let d = length(v - at);
        sum += c * (smoothstep(r, r * 0.6, d) + 0.05 * exp(-d * d / (r * r * 18.0))) * fade;
      }
    }
  }
  // The signal over the crossing changes now and then.
  let phase = fract(t / 17.0);
  let sig = select(select(vec3f(1.0, 0.55, 0.05), vec3f(1.0, 0.05, 0.03), phase > 0.52), vec3f(0.05, 1.0, 0.45), phase < 0.45);
  let sy = select(select(0.80, 0.90, phase > 0.52), 0.70, phase < 0.45);
  for (var k = 0; k < 2; k++) {
    let z = 3.1 + 2.7 * f32(k);
    let at = vec2f(select(0.56, -0.60, k == 1), sy - EYE) / z;
    let r = 0.036 / z + 0.003;
    if (wet) {
      let d = (v - vec2f(at.x, -(EYE + sy) / z)) / vec2f(r * 1.3, r * 6.5);
      sum += sig * 2.4 * exp(-dot2(d)) * 0.4;
    } else {
      let d = length(v - at);
      sum += sig * 2.6 * (smoothstep(r, r * 0.6, d) + 0.07 * exp(-d * d / (r * r * 14.0)));
    }
  }
  return sum;
}

/// People under umbrellas, walking home. Returns their shade and colour.
fn walkers(p: vec2f, col: vec3f) -> vec3f {
  let v = p - vanish();
  var c = col;
  for (var i = 4; i >= 0; i--) {
    let f = f32(i);
    let z = 1.15 + f * 0.72;
    let side = select(-1.0, 1.0, i % 2 == 0);
    let walk = scene.time * 0.055 * side * select(1.0, -1.0, i == 2);
    let x = side * 0.74 + 0.12 * sin(walk + f * 1.9);
    let bob = 0.008 * sin(scene.time * 4.2 + f * 2.0);
    let q = v * z - vec2f(x, -EYE);
    let body = max(abs(q.x) - 0.052 - 0.020 * smoothstep(0.34, 0.12, q.y), abs(q.y - 0.17) - 0.17);
    let head = length(q - vec2f(0.0, 0.375 + bob)) - 0.034;
    let shape = min(body, head);
    c = mix(c, vec3f(0.020, 0.022, 0.034), smoothstep(0.012, -0.012, shape));
    let uq = q - vec2f(0.022, 0.415 + bob);
    let dome = max(length(uq * vec2f(1.0, 1.35)) - 0.155, -uq.y + 0.012 * cos(uq.x * 60.0));
    let cloth = select(select(vec3f(0.030, 0.036, 0.060), vec3f(0.86, 0.045, 0.045), i == 1), vec3f(0.95, 0.60, 0.060), i == 4);
    let lit = 0.35 + 1.1 * smoothstep(0.0, 0.13, uq.y) + 0.25 * cos(uq.x * 40.0);
    c = mix(c, cloth * lit, smoothstep(0.010, -0.010, dome));
  }
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f((uv.x - 0.5) * scene.aspect, 0.5 - uv.y);
  let v = p - vanish();
  let side = select(-1.0, 1.0, v.x > 0.0);
  let wall = select(1.02, 1.25, side > 0.0);
  // Ground where the ray meets it before it meets a house.
  let zg = EYE / max(-v.y, 1e-4);
  let ground = v.y < 0.0 && zg * abs(v.x) < wall;
  var c: vec3f;
  if (ground) {
    let x = v.x * zg;
    let kerb = smoothstep(0.545, 0.555, abs(x));
    let rough = vnoise(vec2f(x * 9.0, zg * 5.0)) * 0.6 + vnoise(vec2f(x * 31.0, zg * 17.0)) * 0.4;
    let puddle = smoothstep(0.42, 0.62, vnoise(vec2f(x * 2.6 + 4.0, zg * 1.1)));
    // The road gives the street back, drawn out long toward you and broken up
    // by its own grain.
    let wob = vec2f((rough - 0.5) * 0.030, (vnoise(vec2f(x * 14.0, zg * 9.0)) - 0.5) * 0.10) * (1.3 - puddle);
    var seen = vec3f(0.0);
    for (var k = 0; k < 5; k++) {
      let far = (f32(k) - 1.0) * 0.045;
      seen += town(vanish() + vec2f(v.x, -v.y + far * (1.2 - 0.8 * puddle)) + wob);
    }
    seen /= 5.0;
    let slabs = 0.75 + 0.25 * smoothstep(0.03, 0.07, abs(fract(zg * 2.2) - 0.5)) ;
    let dry = mix(vec3f(0.024, 0.026, 0.036), vec3f(0.060, 0.056, 0.060) * slabs, kerb) * (0.7 + 0.6 * rough);
    let wet = mix(0.34, 0.80, puddle) * mix(1.0, 0.65, kerb);
    c = dry + (seen * 0.85 + lights(p + wob * 0.6, true)) * wet;
    // White bars of a crossing.
    let bar = smoothstep(0.42, 0.38, abs(fract(x * 6.0) - 0.5) * 2.0) * step(abs(zg - 2.35), 0.30) * (1.0 - kerb);
    c += vec3f(0.17, 0.17, 0.19) * bar;
    let air = 1.0 - exp(-zg * 0.06);
    c = mix(c, vec3f(0.44, 0.31, 0.33), air * 0.7);
  } else {
    c = town(p);
  }
  c = walkers(p, c);
  c += lights(p, false);
  return vec4f(c, 1.0);
}

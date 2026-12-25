// The night shore from the sand: the Milky Way over a dark sea, breakers rolling
// in, and blue light from the plankton wherever water is thrown about. Each wave
// is a real ridge the view ray runs into: a dark glassy swell that rears up,
// spills at its peaks and rolls on as a tumbling step of glowing white water.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { WAVES, SHORE, ground, toScreen, wander, shoreS, edge, profile, front } from "./shore.wgsl";

struct View {
  res: vec2f,
  time: f32,
  aspect: f32,
  horizon: f32,
  surf: f32,
  glow: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;
/// One row for every wave, one texel for every column: distance, height, break.
@group(0) @binding(3) var rows: texture_2d<f32>;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), w.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), w.x), w.y);
}
const TURN: mat2x2f = mat2x2f(0.80, 0.60, -0.60, 0.80);
fn fbm(p0: vec2f) -> f32 {
  var p = p0;
  var s = 0.0;
  var a = 0.5;
  for (var i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = TURN * p * 2.07 + 5.3;
    a *= 0.5;
  }
  return s;
}

/// Foam as it hangs together on water: a net of threads round open cells, torn
/// at a second, finer scale. `px` is a pixel in the same units.
fn lace(p: vec2f, px: f32) -> f32 {
  let q = p + 0.45 * vec2f(vnoise(p * 0.8 + 3.0), vnoise(p * 0.8 + 21.0));
  let a = 1.0 - abs(vnoise(q * 1.6) * 2.0 - 1.0);
  let b = 1.0 - abs(vnoise(TURN * q * 3.9 + 7.0) * 2.0 - 1.0);
  let c = 1.0 - abs(vnoise(q * 9.1 + 2.0) * 2.0 - 1.0);
  let fine = 1.0 - smoothstep(0.03, 0.14, px * 9.0);
  let n = a * a * a * 0.62 + b * b * b * 0.40 + mix(0.35, c * c * c, fine) * 0.30;
  return smoothstep(0.30, 1.0, n);
}

/// The light itself: deep blue where it is faint, cyan, then almost white.
fn plankton(e: f32) -> vec3f {
  let x = max(e, 0.0);
  return vec3f(0.004, 0.085, 0.42) * x + vec3f(0.02, 0.42, 0.62) * x * x * 0.85 / (1.0 + 0.25 * x) + vec3f(0.55, 0.75, 0.70) * x * x * x * 0.22 / (1.0 + 0.4 * x * x);
}

/// One layer of stars, each in a cell of its own but anywhere within it.
fn starLayer(q: vec2f, seed: f32, rare: f32, t: f32) -> vec3f {
  let c = floor(q);
  let h = hash21(c + seed);
  if (h < rare) { return vec3f(0.0); }
  let at = 0.22 + 0.56 * vec2f(hash21(c + seed + 5.1), hash21(c + seed + 9.3));
  let k = fract(h * 91.7);
  let mag = pow(k, 7.0);
  let twinkle = 0.75 + 0.25 * sin(t * (1.0 + 3.0 * k) + h * 90.0);
  let d = length(fract(q) - at);
  let core = smoothstep(0.056 + 0.062 * mag, 0.0, d);
  return mix(vec3f(0.62, 0.76, 1.0), vec3f(1.0, 0.84, 0.66), fract(h * 37.0)) * core * core * (0.12 + 2.6 * mag) * twinkle;
}

/// Sky at height h over the horizon, x in screen heights from the middle.
fn sky(x: f32, h: f32, t: f32, sharp: f32) -> vec3f {
  var c = mix(vec3f(0.022, 0.046, 0.078), vec3f(0.0035, 0.0065, 0.018), smoothstep(-0.02, 0.36, h));
  // Airglow, a little green along the sea.
  c += vec3f(0.006, 0.026, 0.022) * exp(-h * 9.0);
  // The Milky Way leans up out of the sea to the right.
  var q = vec2f(x - 0.30, h) * mat2x2f(0.86, 0.51, -0.51, 0.86);
  q.y += (fbm(q * 2.2 + 31.0) - 0.47) * 0.22;
  let cloud = fbm(q * vec2f(2.4, 5.0) + 4.0);
  let band = exp(-pow((q.y - 0.12 + (cloud - 0.5) * 0.10) * 6.8, 2.0));
  let rift = smoothstep(0.38, 0.62, fbm(q * vec2f(6.0, 9.0) + 11.0) + 0.34 * exp(-pow((q.y - 0.12) * 17.0, 2.0)) - 0.12);
  c += band * (0.12 + 1.9 * cloud * cloud) * 0.80 * mix(vec3f(0.060, 0.068, 0.110), vec3f(0.105, 0.080, 0.090), smoothstep(0.2, 0.9, band)) * (1.0 - 0.72 * rift);
  if (sharp > 0.5) {
    let s = vec2f(x, h);
    let dim = smoothstep(0.005, 0.12, h);
    c += starLayer(TURN * s * 26.0, 3.0, 0.72, t) * 1.5 * dim;
    c += starLayer(s * mat2x2f(0.31, 0.95, -0.95, 0.31) * 61.0, 19.0, 0.62, t) * 0.75 * dim;
    c += starLayer(TURN * TURN * s * 118.0, 41.0, 0.84 - 0.74 * band, t) * 0.85 * dim;
  }
  return c;
}

/// Points of light: each cell of a turned grid holds one plankton that lights
/// once the glow there passes its own threshold, and twinkles.
fn sparks(p: vec2f, g: f32, t: f32, size: f32, seed: f32, ang: f32) -> f32 {
  let r = mat2x2f(cos(ang), sin(ang), -sin(ang), cos(ang));
  let q = r * p * view.res.y / (size * view.res.y / 900.0);
  let c = floor(q);
  let h = hash21(c + seed);
  let h2 = hash21(c + seed + 17.3);
  let at = fract(vec2f(h, h2) * 7.31) * 0.6 + 0.2;
  let d = length(fract(q) - at);
  let lit = smoothstep(h * 1.5 + 0.10, h * 1.5 + 0.7, g) * step(0.35, h2);
  let tw = 0.45 + 0.55 * sin(t * (4.0 + 9.0 * h2) + h * 40.0);
  return lit * max(tw, 0.0) * smoothstep(0.34, 0.0, d);
}

fn stateAt(x: f32, z: f32) -> vec4f {
  let q = toScreen(x, z, 0.0, view.horizon, view.aspect);
  return textureSampleLevel(state, samp, vec2f(q.x / view.aspect, 1.0 - q.y), 0.0);
}

struct Crest { z: f32, h: f32, brk: f32, u: f32, air: f32 }

var<private> crests: array<Crest, WAVES>;

/// Gradient noise, -1 to 1. Value noise shows its square cells up close.
fn swirl2(c: vec2f) -> vec2f {
  let a = hash21(c);
  return vec2f(a, fract(a * 57.31 + 0.13)) * 2.4 - 1.2;
}
fn gnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = dot(swirl2(i), f);
  let b = dot(swirl2(i + vec2f(1.0, 0.0)), f - vec2f(1.0, 0.0));
  let c = dot(swirl2(i + vec2f(0.0, 1.0)), f - vec2f(0.0, 1.0));
  let d = dot(swirl2(i + vec2f(1.0, 1.0)), f - vec2f(1.0, 1.0));
  return mix(mix(a, b, w.x), mix(c, d, w.x), w.y) * 1.5;
}
fn crease(v: f32) -> f32 { return min(sqrt(v * v * 1.6 + 0.010), 1.0); }

/// White water: torn heads with dark creases between them, tumbling shoreward.
/// v runs over the wave's surface, up its front as well as along the ground.
fn boil(u: f32, v: f32, t: f32) -> f32 {
  let q = TURN * vec2f(u, v + t * 0.55);
  let a = crease(gnoise(q * 3.3 + vec2f(0.0, t * 0.25)));
  let b = crease(gnoise(TURN * q * 7.9 + a * 0.6 + vec2f(3.0, t * 0.5)));
  let c = crease(gnoise(TURN * TURN * q * 18.1 + b * 0.7 + vec2f(9.0, t * 0.9)));
  return a * 0.32 + b * 0.36 + c * 0.32;
}
/// Where on that surface a point is, given how far it is from the crest and how high.
fn along(d: f32, h: f32) -> f32 { return d * 1.3 + h * 1.1; }

/// How far down its own front the white water of a wave has got, 0..1 covered.
fn spilled(c: Crest, d: f32, tear: f32) -> f32 {
  let down = -d / front(c.h, c.brk);
  // In some places it has only just gone over and the dark face shows below.
  let got = c.brk * mix(1.0, 0.35 + 1.2 * vnoise(vec2f(c.u * 0.9, c.brk * 1.5)), smoothstep(0.25, 0.55, c.h)) * 1.55;
  let ahead = smoothstep(got - 0.10, got - 0.50, down + (tear - 0.45) * 0.75);
  let behind = exp(-max(d, 0.0) / (0.10 + 0.9 * c.h * c.brk));
  return select(ahead, behind, d > 0.0) * smoothstep(0.04, 0.30, c.brk);
}

/// The sea at distance z down this column: height, and which wave it is on.
fn swell(z: f32) -> vec2f {
  var h = 0.0;
  var at = 0.0;
  for (var k = 0; k < WAVES; k++) {
    let d = z - crests[k].z;
    if (d > 4.0 || d < -2.6 || crests[k].h <= h) { continue; }
    let v = profile(d, crests[k].h, crests[k].brk);
    if (v > h) { h = v; at = f32(k); }
  }
  return vec2f(h, at);
}

/// The same with the heads of the white water standing on it.
fn rough(z: f32, x: f32, t: f32) -> f32 {
  let s = swell(z);
  if (s.x <= 0.0) { return 0.0; }
  let c = crests[i32(s.y)];
  let d = z - c.z;
  let whole = spilled(c, d, 0.9);
  if (whole * c.h < 0.004) { return s.x; }
  let b = boil(x, along(d, s.x), t);
  return s.x + (b - 0.25) * spilled(c, d, b) * (0.03 + 0.10 * c.h) * smoothstep(0.03, 0.12, c.h) * smoothstep(0.0, 0.07, s.x);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.aspect;
  let p = vec2f(uv.x * aspect, 1.0 - uv.y);
  let px = 1.0 / max(view.res.y, 1.0);
  let t = view.time;
  let hz = view.horizon;
  let across = p.x - 0.5 * aspect;
  let fall = hz - p.y;

  // Where each crest crosses this column of the picture was worked out once for
  // the whole column, in crests.wgsl.
  let column = i32(uv.x * f32(textureDimensions(rows).x));
  for (var i = 0; i < WAVES; i++) {
    let c = textureLoad(rows, vec2i(column, i), 0);
    crests[i] = Crest(c.x, c.y, c.z, across * c.x, c.w);
  }

  // Run the ray out over the sand and water until something stands in its way.
  var z = 0.0;
  var last = 0.0;
  var hit = false;
  // Nothing stands higher than this, so the ray can start where it gets there.
  var top = 0.02;
  for (var k = 0; k < WAVES; k++) { top = max(top, crests[k].h * 1.2 + 0.05); }
  // How closely the ray clears the nearest crest, in screen heights: a crest
  // covers part of the pixels along its edge and throws a little spray.
  var gap = 1.0;
  var graze = 0.0;
  if (fall > -0.10) {
    z = select(1.2, max(min((1.0 - min(top, 0.95)) / max(fall, 1e-3), 40.0), 0.6), fall > 0.0);
    last = z;
    for (var i = 0; i < 60; i++) {
      var h = swell(z).x;
      var over = 1.0 - fall * z - h;
      // Close to a broken wave the heads of the foam count as well.
      if (over < 0.08 + h * 0.2 && h > 0.02) { h = rough(z, across * z, t); over = 1.0 - fall * z - h; }
      if (over < 0.0) { hit = true; break; }
      if (h > 0.03 && over / z < gap) { gap = over / z; graze = z; }
      last = z;
      z += clamp(over * 0.50 / (0.9 + max(fall, 0.0)), z * 0.007, 1.2 + z * 0.10);
      if (z > 60.0) { break; }
    }
    if (hit) {
      var lo = last;
      var hi = z;
      for (var i = 0; i < 8; i++) {
        let m = 0.5 * (lo + hi);
        if (1.0 - fall * m - rough(m, across * m, t) < 0.0) { hi = m; } else { lo = m; }
      }
      z = hi;
    } else if (fall > 0.0005) {
      // Out of steps while skimming a wave's back: stay where the ray got to.
      z = select(min(z, 1.0 / fall), 1.0 / fall, z > 60.0);
      hit = true;
    }
  }

  var col = vec3f(0.0);
  var glow = 0.0;
  var mist = 0.0;
  if (graze > 0.0 && (!hit || z - graze > 0.16)) {
    var at = 0;
    for (var k = 0; k < WAVES; k++) { if (abs(graze - crests[k].z) < 0.6) { at = k; } }
    let c = crests[at];
    let g = max(gap, 0.0);
    // The edge covers part of its pixel; over the break hangs a little torn spray.
    let high = g * graze;
    let spray = vnoise(vec2f(c.u * 26.0 + t, high * 30.0 - t * 2.0)) * (0.3 + vnoise(vec2f(c.u * 5.0 + t * 0.6, high * 6.0 - t)));
    mist = c.brk * smoothstep(0.05, 0.25, c.h) * (exp(-g / (1.0 * px)) * 0.25 + exp(-high * 26.0) * 0.45 * smoothstep(0.30, 0.85, spray));
  }
  if (!hit) {
    col = sky(across, -fall, t, 1.0);
  } else {
    let x = across * z;
    let s = shoreS(x, z);
    let foot = px * z * max(z * 0.35, 1.0);
    let fog = 1.0 - exp(-max(z - 5.0, 0.0) * 0.055);

    // Which wave this is on, if any, and where on it.
    let on = swell(z);
    let tall = on.x;
    let c = crests[i32(on.y)];
    let d = z - c.z;
    let onWave = smoothstep(0.015, 0.07, tall);
    let e = 0.012 + 0.004 * z;
    var slope = 0.0;
    var lay = 0.0;
    if (tall > 0.004) {
      slope = (rough(z + e, x, t) - rough(z - e, x, t)) / (2.0 * e);
      lay = (rough(z, x + e, t) - rough(z, x - e, t)) / (2.0 * e);
    }
    let down = clamp(-d / front(c.h, c.brk), 0.0, 1.0);

    let st = stateAt(x, z);
    let shoreline = edge(x, t, view.surf);
    let depth = s - shoreline;
    let water = smoothstep(-1.2 * foot, 1.2 * foot, depth);

    // Dry sand under starlight, then wet sand that holds the sky and the surf.
    let near = smoothstep(9.0, 1.5, z);
    let wetness = clamp(smoothstep(0.05, 0.75, st.g) + 0.10, 0.0, 1.0);
    var shore = vec3f(0.0);
    if (water < 0.999) {
      // Grains are laid on the ground, so they shrink away with it.
      let grit = vec2f(x, z * 1.0) * 150.0;
      let grain = ((vnoise(grit * 2.1) - 0.5) * 0.9 + (vnoise(TURN * grit) - 0.5) * 0.6) * smoothstep(2.6, 0.9, z);
      let lie = fbm(vec2f(x * 1.3, z * 2.6));
      let ribs = sin(z * 26.0 + x * 1.7 + fbm(vec2f(x, z) * 1.7) * 9.0) * smoothstep(0.35, 0.65, lie) * near;
      shore = vec3f(0.036, 0.040, 0.052) * (0.72 + 0.65 * lie + grain * 0.55 + ribs * 0.13);
      // The mirror: the breaker beyond the waterline, its light drawn out long.
      var mirrored = 0.0;
      for (var k = 0; k < WAVES; k++) {
        let ck = crests[k];
        let top = toScreen(ck.u, ck.z, ck.h, hz, aspect).y;
        let base = toScreen(x, SHORE - wander(x) + shoreline, 0.0, hz, aspect).y;
        let up = 2.0 * base - p.y;
        let width = 0.020 + 0.30 * abs(p.y - base);
        let near_ = exp(-abs(p.y - base) * 6.0);
        mirrored += near_ * ck.brk * smoothstep(0.02, 0.2, ck.h) * exp(-pow((up - top + 0.02) / width, 2.0)) * (0.5 + 0.8 * vnoise(vec2f(ck.u * 2.2, t * 0.5)));
      }
      let ruffle = 0.65 + 0.7 * vnoise(vec2f(x * 7.0, z * 34.0 + t * 0.3));
      let shine = 0.35 + 0.65 * smoothstep(1.0, 4.0, z);
      let wetSand = shore * 0.38 + sky(across, 0.10 + 1.4 * fall, t, 0.0) * (0.40 + 0.5 * shine) * ruffle + plankton(mirrored * 1.1) * ruffle * 0.8;
      shore = mix(shore, wetSand, wetness);
    }

    // Open water: black, with the sky lying on it where the ripples lean away.
    let small = 1.0 - smoothstep(0.10, 0.45, foot * 26.0);
    let rip = vec2f(
      gnoise(vec2f(x * 2.6 + t * 0.15, z * 8.0 - t * 0.6)) * 0.22 + gnoise(TURN * vec2f(x * 7.3, z * 19.0) + vec2f(0.0, t * 1.0)) * 0.34,
      gnoise(vec2f(x * 5.1 - t * 0.2, z * 15.0 + t * 1.1)) * 0.36 + gnoise(vec2f(x * 14.0 + t * 0.5, z * 43.0 - t * 1.6)) * 0.62 * small);
    let lean = clamp(slope * 0.95 + (rip.x * 0.9 + rip.y * 0.7) * (1.0 - fog), -3.0, 3.0);
    let n = normalize(vec3f(rip.y * 0.25 - lay * 0.8 * onWave, 1.0, -lean));
    let rd = normalize(vec3f(across, -fall, 1.0));
    let fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
    let r = reflect(rd, n);
    var sea = vec3f(0.0025, 0.0065, 0.0130) + mix(sky(across + r.x * 0.3 + rip.y * 0.25, sqrt(r.y * r.y + 0.006) * 0.6 + rip.x * 0.12, t, 0.0), vec3f(0.012, 0.022, 0.036), 0.45) * fres * 0.72;

    var face = 0.0;
    var foam = 0.0;
    var up = 1.0;
    var heads = 0.0;
    let face2 = vec2f(x, select(z * 1.6, along(d, tall), tall > 0.0));
    if (onWave > 0.0) {
      // The front stands up thin and lets the light behind it through, drawn into
      // long streaks by the water climbing it.
      face = onWave * smoothstep(0.02, -0.04, d);
      let streak = vnoise(vec2f(c.u * 3.2 + down * 1.2, down * 2.6 - t * 0.5)) * 0.6 + vnoise(vec2f(c.u * 9.0 + down * 2.5, down * 4.0 - t * 0.9)) * 0.4;
      let thin = face * smoothstep(0.75, 0.0, down) * smoothstep(0.06, 0.40, c.h);
      glow += thin * (0.16 + 0.42 * smoothstep(0.0, 0.35, c.brk)) * (0.35 + 0.9 * streak);
      // The lip feathers in one bright line just before it goes.
      let feather = onWave * exp(-(d * d) / (0.0016 + 0.0009 * z)) * smoothstep(0.03, 0.22, c.brk) * smoothstep(0.75, 0.30, c.brk);
      glow += feather * (0.45 + 0.9 * vnoise(vec2f(c.u * 6.0, t * 0.8)));

      // The white water. Light comes from inside it, so the heads are bright and
      // the creases between them deep blue, and it is brightest where it lands.
      let v = along(d, tall);
      let b = boil(x, v, t);
      foam = spilled(c, d, b) * onWave;
      up = 1.0 / sqrt(1.0 + slope * slope + lay * lay);
      heads = smoothstep(0.10, 0.62, b);
      // Up close the heads are made of bubbles, fine and always turning over.
      let close = smoothstep(11.0, 3.5, z);
      let bub = vec2f(x * 27.0, v * 27.0 + t * 2.4);
      let fizz = mix(0.45, crease(gnoise(TURN * bub)) * 0.55 + crease(gnoise(bub * 2.3 + 7.0)) * 0.55, close);
      let froth = 0.42 + 1.25 * fizz;
      glow = mix(glow, (0.10 + 1.15 * heads * heads * heads + 0.30 * heads) * froth * (0.72 + 0.50 * up) * mix(1.0, 1.22, down), foam * mix(smoothstep(0.05, 0.30, b + 0.25 * fizz), 1.0, 0.25 * c.brk));
    }
    // It lights the flat water it is about to run over.
    var ahead = 0.0;
    var toe = 0.0;
    var rags = heads * 0.45 + crease(gnoise(TURN * face2 * 16.0 + vec2f(0.0, t * 1.6))) * 0.55;
    if (tall < 0.012) {
      let flat_ = vec2f(x, z * 1.7);
      rags = crease(gnoise(flat_ * 7.0 + vec2f(0.0, t * 1.3))) * 0.55 + crease(gnoise(TURN * flat_ * 19.0 + vec2f(0.0, t * 2.0))) * 0.6;
    }
    for (var k = 0; k < WAVES; k++) {
      let ck = crests[k];
      let run = ck.z - front(ck.h, ck.brk) - z;
      // Its toe is thrown out over the water in ragged tongues.
      let tongue = 0.06 + 1.10 * vnoise(vec2f(ck.u * 2.3, t * 0.7)) * vnoise(vec2f(ck.u * 7.0 + 4.0, t * 1.1 + 9.0));
      toe = max(toe, smoothstep(0.12, 0.62, rags) * ck.brk * smoothstep(0.05, 0.25, ck.h) * smoothstep(tongue, tongue * 0.3, max(run, -run * 5.0)));
      ahead += ck.brk * smoothstep(0.04, 0.3, ck.h) * exp(-max(run, 0.0) * 1.9) * step(-0.05, run);
    }

    // What the sea remembers: lace behind the breakers, and the hand's trail.
    // Foam lies about in patches: whole here, worn to threads there, gone between.
    let patchy = smoothstep(0.30, 0.66, fbm(vec2f(x * 0.8 + 3.0, z * 1.5 - t * 0.04)));
    let suds = crease(gnoise(vec2f(x * 21.0, z * 34.0))) * (1.0 - smoothstep(0.02, 0.08, foot * 8.0));
    let web = mix(0.35, 1.0, patchy) * lace(vec2f(x * 1.9, z * 3.4) + vec2f(t * 0.03, 0.0), foot * 1.9);
    let far = 1.0 - smoothstep(6.0, 30.0, z);
    let surfGlow = st.r * mix(0.55, 1.0, far);
    glow += toe * water * (1.0 - foam) * (0.70 + 0.7 * suds);
    glow += surfGlow * (0.04 + 0.42 * web + 0.50 * patchy * patchy * (0.25 + 0.75 * suds)) * (1.0 - 0.75 * max(face, foam)) * mix(0.35, 1.0, water);
    glow += ahead * water * (1.0 - onWave) * (0.07 + 0.42 * smoothstep(-0.05, 0.45, gnoise(vec2f(x * 4.0, z * 19.0 + t * 1.2))));
    // The hand's own light: a churned cloud of it that lies on whatever it is
    // over, the flat or a wave's front, and does not show past a crest.
    let churn = 0.5 + 0.5 * gnoise(face2 * 3.4 + vec2f(t * 0.2, 0.0)) + 0.35 * gnoise(TURN * face2 * 9.5 - vec2f(0.0, t * 0.5));
    let threads = lace(face2 * vec2f(2.6, 2.1) - vec2f(0.0, t * 0.05), foot * 2.6) * mix(1.0, 0.35, onWave);
    var past = 1.0;
    for (var k = 0; k < WAVES; k++) {
      let beyond = z - crests[k].z;
      past *= 1.0 - 0.92 * smoothstep(0.10, 0.30, crests[k].h) * smoothstep(0.02, 0.12, beyond) * smoothstep(5.0, 2.0, beyond);
    }
    glow += min(st.b, 1.8) * past * (0.10 + 0.85 * smoothstep(0.10, 1.0, churn) + 0.50 * threads) * mix(0.75, 1.0, water) * (1.0 - 0.45 * max(face, foam));
    // The swash runs up in a bright, thin edge and leaves scallops of foam.
    let lap = 0.35 + 1.5 * vnoise(vec2f(x * 2.3, t * 0.25 + 5.0));
    let edgeAt = depth / (0.022 * lap + foot * 1.4);
    let rim = exp(-edgeAt * edgeAt) * smoothstep(-0.10, 0.02, depth);
    glow += rim * (0.12 + 0.9 * st.r) * (0.25 + 1.2 * vnoise(vec2f(x * 6.0, t * 0.2))) * (0.4 + 0.6 * lap);

    sea += vec3f(0.050, 0.075, 0.100) * (foam * (0.35 + heads) * up + web * st.r * 0.3) * 0.5;
    col = mix(shore, sea, water);
    col = mix(col, vec3f(0.020, 0.044, 0.070), fog * water * 0.85);
    glow *= 1.0 - 0.55 * fog;

    let tw = sparks(p, glow, t, 4.2, 0.0, 0.61) + 0.8 * sparks(p, glow * 0.85, t, 7.4, 7.0, -0.93);
    col += vec3f(0.30, 0.85, 1.0) * tw * (0.35 + 0.5 * min(glow, 1.5)) * view.glow;
  }

  // A headland closes the bay on the right, with one house still awake.
  let hx = across - 0.5 * aspect;
  let hill = (0.050 + 0.030 * fbm(vec2f(across * 7.0, 2.0)) + 0.006 * vnoise(vec2f(across * 90.0, 5.0))) * smoothstep(-0.62, -0.10, hx) - 0.004;
  if (-fall < hill && -fall > -0.004 && (!hit || z > 24.0)) {
    col = mix(col, vec3f(0.0045, 0.0085, 0.0145) + vec3f(0.010, 0.022, 0.032) * exp(fall * -0.0 - max(-fall, 0.0) * 60.0), smoothstep(hill, hill - px * 1.5, -fall) * smoothstep(-0.003, 0.001, -fall));
    let house = length((vec2f(hx + 0.24, -fall - 0.018)) * vec2f(1.0, 1.3));
    col += vec3f(1.0, 0.62, 0.26) * (exp(-house * house / 0.0000045) * 0.9 + 0.00002 / (house * house + 0.0004));
  }

  // The wet air round the breakers takes some of their light.
  var halo = 0.0;
  for (var k = 0; k < WAVES; k++) {
    let c = crests[k];
    let top = toScreen(c.u, c.z, c.h * 0.7, hz, aspect).y;
    halo += c.air * exp(-abs(p.y - top) * (7.0 + c.z)) * (0.3 + vnoise(vec2f(c.u * 0.9, t * 0.3)));
  }
  var near4 = 0.0;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 2.399963;
    let q = uv + vec2f(cos(a) / aspect, sin(a)) * 0.045 * sqrt((f32(i) + 0.5) / 8.0);
    let v = textureSampleLevel(state, samp, q, 0.0);
    near4 += v.b + v.r * 0.5;
  }
  glow += mist * (1.0 - smoothstep(0.0, 1.2, glow)) * 0.95;
  col += plankton(glow * 0.78) * view.glow;
  col += vec3f(0.006, 0.070, 0.190) * (halo * 0.42 + near4 / 8.0 * 0.30) * view.glow;

  col *= 1.0 - 0.30 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  col = pow(filmic(col * 1.75), vec3f(1.0 / 1.25));
  return vec4f(col + dither(uv, view.res), 1.0);
}

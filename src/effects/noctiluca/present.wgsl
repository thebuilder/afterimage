// The night shore from the sand: the Milky Way over a dark sea, breakers rolling
// in, and blue light from the plankton wherever water is thrown about. Each wave
// is a real ridge the view ray runs into, with a hollow face, a lip that spills
// down it in glowing foam and lace trailing off its back.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { WAVES, SHORE, ground, toScreen, wander, shoreS, edge, wave, profile, front } from "./shore.wgsl";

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
  let core = smoothstep(0.052 + 0.036 * mag, 0.0, d);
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
    c += starLayer(TURN * TURN * s * 118.0, 41.0, 0.86 - 0.62 * band, t) * 0.55 * dim;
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

struct Crest { z: f32, h: f32, brk: f32, u: f32 }

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.aspect;
  let p = vec2f(uv.x * aspect, 1.0 - uv.y);
  let px = 1.0 / max(view.res.y, 1.0);
  let t = view.time;
  let hz = view.horizon;
  let across = p.x - 0.5 * aspect;
  let fall = hz - p.y;

  // Where each crest crosses this column of the picture. The guess is put
  // right twice against the crest itself.
  var crests: array<Crest, 3>;
  for (var i = 0; i < WAVES; i++) {
    var u = across * 7.0;
    var f = wave(i, u, t, view.surf);
    var z = SHORE + f.x - wander(u);
    for (var k = 0; k < 3; k++) {
      u = across * z;
      f = wave(i, u, t, view.surf);
      z = SHORE + f.x - wander(u);
    }
    // The lip is never level: it throws up in places and sags in others.
    let ragged = 0.80 + 0.40 * vnoise(vec2f(u * 1.1 + f32(i) * 9.0, t * 0.35)) + (0.20 * (vnoise(vec2f(u * 4.0, t * 1.4)) - 0.5) + 0.13 * (vnoise(vec2f(u * 11.0, t * 2.3)) - 0.5) + 0.07 * (vnoise(vec2f(u * 31.0, t * 3.7)) - 0.5)) * f.y;
    crests[i] = Crest(z, f.z * ragged, f.y, u);
  }

  // Run the ray out over the sand and water until something stands in its way.
  var z = 0.0;
  var last = 0.0;
  var hit = false;
  // How closely the ray clears the nearest crest, in screen heights: a crest
  // covers part of the pixels along its edge and throws a little spray.
  var gap = 1.0;
  var graze = 0.0;
  if (fall > -0.10) {
    z = select(1.2, max(min(0.9 / max(fall, 1e-3), 1.6), 0.6), fall > 0.0);
    last = z;
    for (var i = 0; i < 72; i++) {
      var h = 0.0;
      for (var k = 0; k < WAVES; k++) { h = max(h, profile(z - crests[k].z, crests[k].h, crests[k].brk)); }
      let over = 1.0 - fall * z - h;
      if (over < 0.0) { hit = true; break; }
      if (h > 0.03 && over / z < gap) { gap = over / z; graze = z; }
      last = z;
      z += clamp(over * 0.55 / (0.9 + max(fall, 0.0)), z * 0.016, 1.2 + z * 0.10);
      if (z > 60.0) { break; }
    }
    if (hit) {
      var lo = last;
      var hi = z;
      for (var i = 0; i < 6; i++) {
        let m = 0.5 * (lo + hi);
        var h = 0.0;
        for (var k = 0; k < WAVES; k++) { h = max(h, profile(m - crests[k].z, crests[k].h, crests[k].brk)); }
        if (1.0 - fall * m - h < 0.0) { hi = m; } else { lo = m; }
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
    // Look for the true closest point between the steps of the march.
    var st0 = graze * 0.05;
    var at = 0;
    for (var i = 0; i < 6; i++) {
      for (var j = 0; j < 2; j++) {
        let m = graze + st0 * select(-1.0, 1.0, j == 1);
        var h = 0.0;
        for (var k = 0; k < WAVES; k++) { h = max(h, profile(m - crests[k].z, crests[k].h, crests[k].brk)); }
        let g = (1.0 - fall * m - h) / m;
        if (h > 0.02 && g < gap) { gap = g; graze = m; }
      }
      st0 *= 0.62;
    }
    for (var k = 0; k < WAVES; k++) { if (abs(graze - crests[k].z) < 0.6) { at = k; mist = crests[k].brk * smoothstep(0.05, 0.3, crests[k].h); } }
    let c = crests[at];
    let g = max(gap, 0.0);
    // Edge light first, then torn spray thrown up off the lip.
    let spray = vnoise(vec2f(c.u * 46.0, p.y * 420.0 / graze + t * 5.0)) * vnoise(vec2f(c.u * 15.0, t * 2.0 - p.y * 90.0));
    mist *= exp(-g / (1.1 * px)) * 1.15 + exp(-g * graze * 26.0) * (0.10 + 1.5 * smoothstep(0.22, 0.62, spray));
  }
  if (!hit) {
    col = sky(across, -fall, t, 1.0);
  } else {
    let x = across * z;
    let s = shoreS(x, z);
    let foot = px * z * max(z * 0.35, 1.0);
    let fog = 1.0 - exp(-max(z - 5.0, 0.0) * 0.055);

    // Which wave this is on, if any, and where on it.
    var best = 0;
    var tall = 0.0;
    for (var k = 0; k < WAVES; k++) {
      let h = profile(z - crests[k].z, crests[k].h, crests[k].brk);
      if (h > tall) { tall = h; best = k; }
    }
    let c = crests[best];
    let d = z - c.z;
    let onWave = smoothstep(0.02, 0.10, tall);
    let e = 0.02 + 0.004 * z;
    let slope = (profile(d + e, c.h, c.brk) - profile(d - e, c.h, c.brk)) / (2.0 * e);
    let down = clamp(-d / front(c.h, c.brk), 0.0, 1.0);

    let st = stateAt(x, z);
    let shoreline = edge(x, t, view.surf);
    let depth = s - shoreline;
    let water = smoothstep(-1.2 * foot, 1.2 * foot, depth);

    // Dry sand under starlight, then wet sand that holds the sky and the surf.
    let near = smoothstep(9.0, 1.5, z);
    // Grains are laid on the ground, so they shrink away with it.
    let grit = vec2f(x, z * 1.0) * 150.0;
    let grain = ((vnoise(grit * 2.1) - 0.5) * 0.9 + (vnoise(TURN * grit) - 0.5) * 0.6) * smoothstep(2.6, 0.9, z);
    let lie = fbm(vec2f(x * 1.3, z * 2.6));
    let ribs = sin(z * 26.0 + x * 1.7 + fbm(vec2f(x, z) * 1.7) * 9.0) * smoothstep(0.35, 0.65, lie) * near;
    let wetness = clamp(smoothstep(0.05, 0.75, st.g) + 0.10, 0.0, 1.0);
    var shore = vec3f(0.036, 0.040, 0.052) * (0.72 + 0.65 * lie + grain * 0.55 + ribs * 0.13);
    // The mirror: the breaker beyond the waterline, its light drawn out long.
    var mirrored = 0.0;
    for (var k = 0; k < WAVES; k++) {
      let ck = crests[k];
      let top = toScreen(ck.u, ck.z, ck.h, hz, aspect).y;
      let base = toScreen(x, SHORE - wander(x) + shoreline, 0.0, hz, aspect).y;
      let up = 2.0 * base - p.y;
      let width = 0.020 + 0.30 * abs(p.y - base);
      mirrored += ck.brk * smoothstep(0.02, 0.2, ck.h) * exp(-pow((up - top + 0.02) / width, 2.0)) * (0.5 + 0.8 * vnoise(vec2f(ck.u * 2.2, t * 0.5)));
    }
    let ruffle = 0.65 + 0.7 * vnoise(vec2f(x * 7.0, z * 34.0 + t * 0.3));
    let shine = 0.35 + 0.65 * smoothstep(1.0, 4.0, z);
    let wetSand = shore * 0.38 + sky(across, 0.10 + 1.4 * fall, t, 0.0) * (0.40 + 0.5 * shine) * ruffle + plankton(mirrored * 0.85) * ruffle * 0.55;
    shore = mix(shore, wetSand, wetness);

    // Open water: black, with the sky lying on it where the ripples lean away.
    let rip = vec2f(vnoise(vec2f(x * 1.9 + t * 0.15, z * 4.2 - t * 0.6)) - 0.5, vnoise(vec2f(x * 5.1 - t * 0.2, z * 11.0 + t * 1.1)) - 0.5);
    let lean = clamp(slope * 0.9 + (rip.x * 0.9 + rip.y * 0.7) * (1.0 - fog), -3.0, 3.0);
    let n = normalize(vec3f(rip.y * 0.25, 1.0, -lean));
    let rd = normalize(vec3f(across, -fall, 1.0));
    let fres = 0.03 + 0.97 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
    let r = reflect(rd, n);
    var sea = vec3f(0.0025, 0.0065, 0.0130) + mix(sky(across + r.x * 0.3 + rip.y * 0.25, max(r.y, 0.02) * 0.6 + rip.x * 0.12, t, 0.0), vec3f(0.012, 0.022, 0.036), 0.45) * fres * 0.72;

    // The face stands up thin and lets a little of the glow through from inside.
    let lines = vnoise(vec2f(c.u * 9.0 + down * 1.5, down * 1.7 - t * 0.6)) * 0.6 + vnoise(vec2f(c.u * 23.0 + down * 2.0, down * 2.6 - t * 1.0)) * 0.4;
    let face = onWave * step(d, 0.0);
    let thin = face * smoothstep(0.85, 0.05, down) * smoothstep(0.10, 0.45, c.h);
    glow += thin * (0.20 + 0.55 * c.brk) * (0.35 + 1.1 * lines * lines) * 0.75;

    // The lip goes over: foam pours down the face in tongues, brightest where
    // it lands, and what is left behind trails off the wave's back.
    let tongue = fbm(vec2f(c.u * 2.6, t * 0.55 + f32(best) * 7.0));
    let reach = c.brk * (0.10 + 1.45 * smoothstep(0.30, 0.70, tongue));
    let torn = fbm(vec2f(c.u * 9.0, down * 5.0 - t * 2.4));
    let pour = face * smoothstep(reach + 0.34, reach - 0.16, down + (torn - 0.5) * 0.75) * smoothstep(0.05, 0.4, c.brk) * mix(1.0, 0.42, smoothstep(0.0, 0.8, down));
    let net = lace(vec2f(c.u * 3.4, down * 2.4 - t * 0.9), px * z * 3.4);
    // Under the lip the face is hollow and lies in its own shade; at its foot
    // the falling water boils up again.
    let hollow = 1.0 - 0.80 * smoothstep(0.10, 0.30, down) * smoothstep(0.90, 0.55, down) * smoothstep(0.62, 0.40, tongue + (torn - 0.5) * 0.5);
    let boil = face * smoothstep(0.62, 0.92, down) * smoothstep(1.0, 0.94, down) * c.brk * smoothstep(0.08, 0.35, c.h);
    glow *= mix(1.0, hollow, face);
    glow += boil * (0.15 + 1.5 * torn * net + 0.6 * net);
    glow += hollow * pour * (0.10 + 1.15 * torn * torn * 1.6 + 0.95 * net) * (0.55 + 0.75 * lines);
    let lip = onWave * exp(-pow(d / (0.035 + 0.010 * z), 2.0)) * smoothstep(0.02, 0.5, c.brk) * (0.25 + 1.3 * torn);
    glow += lip * 0.85;

    // What the sea remembers: lace behind the breakers, and the hand's trail.
    let web = lace(vec2f(x * 1.5, z * 2.3) + vec2f(t * 0.03, 0.0), foot * 1.5);
    let far = 1.0 - smoothstep(6.0, 30.0, z);
    let surfGlow = st.r * mix(0.55, 1.0, far);
    glow += surfGlow * (0.09 + 0.98 * web) * (1.0 - 0.7 * face) * mix(0.35, 1.0, water);
    let swirl = lace(vec2f(x * 2.6, z * 3.4) - vec2f(0.0, t * 0.05), foot * 2.6);
    glow += st.b * (0.34 + 0.95 * swirl) * mix(0.75, 1.0, water);
    // The swash runs up in a bright, thin edge and leaves scallops of foam.
    let rim = exp(-pow(depth / (0.018 + foot * 1.4), 2.0)) * smoothstep(-0.10, 0.02, depth);
    glow += rim * (0.20 + 0.9 * st.r) * (0.4 + 0.9 * vnoise(vec2f(x * 6.0, t * 0.2)));

    sea += vec3f(0.050, 0.075, 0.100) * (pour * (0.4 + net) + lip * 0.6 + web * st.r * 0.4) * 0.5;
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
    halo += c.brk * smoothstep(0.02, 0.25, c.h) * exp(-abs(p.y - top) * (7.0 + c.z)) * (0.3 + vnoise(vec2f(c.u * 0.9, t * 0.3)));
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

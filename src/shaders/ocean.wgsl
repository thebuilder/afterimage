// Deep Water: a sum-of-waves sea solved per pixel by Newton iteration against
// the ray, under a cloudy sky with the sun almost down.
import { filmic, dither, centered, hash21 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  swell: f32,
  wind: f32,
  sun: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

const TURN: mat2x2f = mat2x2f(0.80, 0.60, -0.60, 0.80);

fn fbm(p0: vec2f) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = TURN * p * 2.07 + 11.3;
    a *= 0.5;
  }
  return s;
}

/// Wave height and its slope at a point on the water plane, in one loop.
///
/// Travelling waves with falling amplitude and rising frequency. The
/// `exp(sin - 1)` shape gives them sharp crests and flat troughs, and because
/// its derivative is just `w * cos`, the slope comes free, with no extra
/// samples. `lod` drops the waves that would be smaller than a pixel.
fn waves(xz: vec2f, t: f32, swell: f32, octaves: i32, lod: f32) -> vec3f {
  var p = xz;
  var amp = 1.0;
  var freq = 0.34;
  var speed = 1.05;
  var h = 0.0;
  var g = vec2f(0.0);
  var norm = 0.0;
  for (var i = 0; i < octaves; i++) {
    let a = f32(i) * 2.399 + 0.35 + 0.5 * sin(f32(i) * 1.3) * params.wind;
    let dir = vec2f(cos(a), sin(a));
    let x = dot(p, dir) * freq + t * speed;
    let w = exp(sin(x) - 1.0);
    let dw = w * cos(x);
    let keep = 1.0 - smoothstep(0.25, 0.9, lod * freq);
    h += w * amp * keep;
    g += dir * dw * amp * freq * keep;
    norm += amp;
    // Drag the domain along the wave, so the octaves never line up into a grid.
    p -= dir * dw * amp * 0.30;
    amp *= 0.80 - 0.04 * params.wind;
    freq *= 1.24;
    speed *= 1.075;
  }
  let k = 1.75 * swell / norm;
  return vec3f(h * k, g * k * 1.35);
}

struct Sun { dir: vec3f, low: f32 }

/// The sky without cloud: gold at the sun, rose round the horizon, blue above.
fn air(rd: vec3f, s: Sun) -> vec3f {
  let up = clamp(rd.y, 0.0, 1.0);
  let toward = 0.5 + 0.5 * dot(normalize(vec3f(rd.x, 0.0, rd.z)), normalize(vec3f(s.dir.x, 0.0, s.dir.z)));
  let zenith = mix(vec3f(0.055, 0.16, 0.42), vec3f(0.030, 0.065, 0.20), s.low);
  let rim = mix(mix(vec3f(0.42, 0.55, 0.72), vec3f(0.33, 0.20, 0.36), s.low),
    mix(vec3f(0.95, 0.78, 0.58), vec3f(1.25, 0.44, 0.14), s.low), pow(toward, 5.0));
  var c = mix(rim, zenith, 1.0 - exp(-up * 4.6));
  let sd = max(dot(rd, s.dir), 0.0);
  c += vec3f(1.0, 0.52, 0.20) * (pow(sd, 14.0) * 0.32 + pow(sd, 180.0) * 0.75);
  return c;
}

/// The full sky, with the disc and two decks of cloud lit from below.
fn sky(rd: vec3f, s: Sun, t: f32) -> vec3f {
  var c = air(rd, s);
  let sd = max(dot(rd, s.dir), 0.0);
  c += vec3f(1.0, 0.80, 0.52) * smoothstep(0.99955, 0.99972, sd) * 9.0;
  if (rd.y > 0.0) {
    let q = rd.xz / (rd.y + 0.085);
    let drift = vec2f(t * 0.010, t * 0.004);
    let far = smoothstep(0.0, 0.10, rd.y);
    // High streaks, stretched along the wind.
    let cirrus = smoothstep(0.52, 0.86, fbm(TURN * q * vec2f(0.55, 1.5) + drift * 2.0));
    c = mix(c, mix(vec3f(0.62, 0.42, 0.50), vec3f(1.7, 0.72, 0.30), pow(sd, 6.0)), cirrus * 0.50 * far);
    // Low broken bank. A second sample nearer the sun tells how thick the cloud
    // is on the way to the light, which is what gives it a lit edge.
    let b = q * 0.62 + drift + 3.7;
    let d = fbm(b);
    let toSun = normalize(s.dir.xz) * 0.16;
    let thick = fbm(b + toSun);
    let cover = smoothstep(0.50, 0.70, d);
    let edge = clamp((d - thick) * 5.0 + 0.45, 0.0, 1.0);
    let dark = mix(vec3f(0.115, 0.095, 0.165), vec3f(0.30, 0.145, 0.16), pow(sd, 4.0));
    let bright = mix(vec3f(0.55, 0.30, 0.36), vec3f(2.6, 1.05, 0.36), pow(sd, 3.0));
    c = mix(c, mix(dark, bright, edge * edge), cover * 0.90 * smoothstep(0.015, 0.14, rd.y));
  }
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let m = (params.mouse - 0.5) * vec2f(1.0, -1.0);
  let aspect = params.res.x / params.res.y;

  // The sun sits right of centre on a wide screen and in the middle of a tall one.
  let off = 0.36 * smoothstep(0.7, 1.6, aspect);
  let el = 0.035 + params.sun * 0.42;
  let s = Sun(normalize(vec3f(off, el, 1.0)), 1.0 - smoothstep(0.08, 0.36, el));

  // A press calls the swell up; letting go lets the sea lie down again.
  let swell = params.swell * (1.0 + 0.55 * params.hand.y);

  // Afloat: the camera rides the water below it.
  let track = vec2f(t * 0.22, t * 0.75);
  let ride = waves(track, t, swell, 7, 1.0).x;
  let ro = vec3f(track.x, ride * 0.65 + 1.45, track.y);
  let yaw = m.x * 0.55;
  let roll = 0.018 * sin(t * 0.43) + m.x * 0.03;
  let q = vec2f(p.x * cos(roll) - p.y * sin(roll), p.x * sin(roll) + p.y * cos(roll));
  let fwd = normalize(vec3f(sin(yaw), -0.045 + m.y * 0.16, cos(yaw)));
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd));
  let rd = normalize(fwd * 1.05 + right * q.x + cross(fwd, right) * q.y);

  var col = vec3f(0.0);
  let level = swell * 0.62;
  if (rd.y > -0.004) {
    col = sky(rd, s, t);
  } else {
    // Walk in from the height of the tallest crests, never faster than the
    // slopes allow, then settle with two proper Newton steps. Out where a step
    // that short would never arrive, the sea lies on its mean level instead.
    let px = 1.6 / params.res.y;
    let mean = min((ro.y - level) / -rd.y, 400.0);
    var d = max((ro.y - swell * 1.25) / -rd.y, 0.3);
    for (var i = 0; i < 9; i++) {
      let pos = ro + rd * d;
      let h = waves(pos.xz, t, swell, 9, d * px).x;
      d = max(d + (pos.y - h) / (0.34 - rd.y), 0.3);
    }
    for (var i = 0; i < 2; i++) {
      let pos = ro + rd * d;
      let v = waves(pos.xz, t, swell, 14, d * px);
      d = max(d + clamp((pos.y - v.x) / max(dot(v.yz, rd.xz) / 1.35 - rd.y, 0.12), -0.8, 0.8), 0.3);
    }
    d = mix(d, mean, smoothstep(9.0, 26.0, mean));
    let pos = ro + rd * d;
    let w = waves(pos.xz, t, swell, 26, d * px * mix(0.7, 2.0, smoothstep(3.0, 30.0, d)));
    // Far water shows only the faces turned to you, so its slopes flatten out.
    let calm = 1.0 / (1.0 + d * 0.022);
    // Cat's paws: the wind's own small ripples, only where you can see them.
    let near = exp(-d * 0.16);
    let rp = pos.xz * 5.5 + vec2f(t * 0.9, t * 0.6);
    let paw = vec2f(fbm(rp) - fbm(rp + vec2f(0.22, 0.0)), fbm(rp + 9.0) - fbm(rp + vec2f(9.0, 9.22))) *
      2.4 * near * params.wind * smoothstep(0.30, 0.62, vnoise(pos.xz * 0.8 + 5.0));
    var n = normalize(vec3f(-w.y * calm + paw.x, 1.0, -w.z * calm + paw.y));
    // A face turned just past edge-on is really the crest in front of it.
    n = normalize(n - rd * max(0.035 - dot(n, -rd), 0.0));

    var r = reflect(rd, n);
    r.y = abs(r.y);
    let fres = 0.02 + 0.98 * pow(1.0 - max(dot(-rd, n), 0.0), 5.0);

    // Reflected sky without cloud detail: the chop would shred it anyway.
    var mirror = air(r, s);
    mirror *= 0.86;
    // Light coming through the thin tops of the waves on the sun's side.
    let crest = clamp((pos.y - level * 0.75) / max(swell, 0.05) * 1.7, 0.0, 1.0);
    let through = pow(max(dot(rd, vec3f(s.dir.x, -0.05, s.dir.z)), 0.0), 3.0);
    let body = vec3f(0.004, 0.022, 0.042) + vec3f(0.010, 0.095, 0.105) * crest * (0.35 + 0.9 * through) +
      vec3f(0.10, 0.10, 0.02) * crest * crest * through;
    col = mix(body, mirror, fres);

    // The path of the sun: every facet that happens to face it, tight up close
    // and spread wide where a pixel holds many of them.
    let gloss = mix(420.0, 70.0, smoothstep(4.0, 90.0, d));
    let glint = pow(max(dot(r, s.dir), 0.0), gloss) * gloss * 0.020;
    col += vec3f(1.0, 0.58, 0.24) * glint * (0.35 + fres * 2.4);

    // Foam breaks off the steepest crests and trails behind them in lace.
    let lace = fbm(pos.xz * 2.3 + w.yz * 0.4);
    let steep = length(w.yz);
    let foam = smoothstep(0.42, 0.95, steep * 0.62 + crest * 0.42) * smoothstep(0.42, 0.66, lace) * exp(-d * 0.03);
    col = mix(col, vec3f(0.62, 0.48, 0.44) * (0.45 + 0.75 * through), foam * 0.62);

    // Distance pulls the far water up into the haze.
    let haze = 1.0 - exp(-max(d - 6.0, 0.0) * 0.0085);
    col = mix(col, air(normalize(vec3f(rd.x, 0.012, rd.z)), s) * 0.80, haze);
  }

  col = filmic(col * 0.92);
  col = pow(col, vec3f(1.0 / 1.22));
  col *= 1.0 - 0.34 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

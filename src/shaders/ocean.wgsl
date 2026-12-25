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
/// samples. `lod` drops the waves that would be smaller than a pixel, and what
/// they would have done to the slope comes back in `w` as roughness.
fn waves(xz: vec2f, t: f32, swell: f32, octaves: i32, lod: f32) -> vec4f {
  var p = xz;
  var amp = 1.0;
  var freq = 0.34;
  var speed = 1.05;
  var h = 0.0;
  var g = vec2f(0.0);
  var norm = 0.0;
  var lost = 0.0;
  for (var i = 0; i < octaves; i++) {
    let a = f32(i) * 2.399 + 0.35 + 0.5 * sin(f32(i) * 1.3) * params.wind;
    let dir = vec2f(cos(a), sin(a));
    let x = dot(p, dir) * freq + t * speed;
    let w = exp(sin(x) - 1.0);
    let dw = w * cos(x);
    let keep = 1.0 - smoothstep(0.10, 0.52, lod * freq);
    h += w * amp * keep;
    g += dir * dw * amp * freq * keep;
    norm += amp;
    lost += amp * amp * freq * freq * (1.0 - keep * keep) * 0.16;
    // Drag the domain along the wave, so the octaves never line up into a grid.
    p -= dir * dw * amp * 0.30;
    amp *= 0.77 - 0.03 * params.wind;
    freq *= 1.24;
    speed *= 1.075;
  }
  let k = 1.75 * swell / norm;
  return vec4f(h * k, g * k, lost * k * k * 1.8);
}

struct Sun { dir: vec3f, low: f32 }

/// The sky without cloud: gold at the sun, rose round the horizon, blue above.
fn air(rd: vec3f, s: Sun) -> vec3f {
  let up = clamp(rd.y, 0.0, 1.0);
  let toward = 0.5 + 0.5 * dot(normalize(vec3f(rd.x, 0.0, rd.z)), normalize(vec3f(s.dir.x, 0.0, s.dir.z)));
  let zenith = mix(vec3f(0.055, 0.16, 0.42), vec3f(0.030, 0.065, 0.20), s.low);
  let rim = mix(mix(vec3f(0.42, 0.55, 0.72), vec3f(0.36, 0.17, 0.33), s.low),
    mix(vec3f(0.95, 0.78, 0.58), vec3f(1.10, 0.36, 0.12), s.low), pow(toward, 6.0));
  var c = mix(rim, zenith, 1.0 - exp(-up * 4.6));
  let sd = max(dot(rd, s.dir), 0.0);
  c += vec3f(1.0, 0.50, 0.18) * (pow(sd, 14.0) * 0.30 + pow(sd, 90.0) * 0.45 + pow(sd, 500.0) * 1.0 + pow(sd, 1600.0) * 1.8);
  return c;
}

/// The full sky, with the disc and two decks of cloud lit from below.
fn sky(rd: vec3f, s: Sun, t: f32) -> vec3f {
  var c = air(rd, s);
  let sd = max(dot(rd, s.dir), 0.0);
  // The disc: yellow-white in the middle, orange at the limb, squashed a little
  // and reddened from below by the air it sits in.
  let disc = acos(min(sd, 1.0)) / 0.026;
  let limb = sqrt(max(1.0 - disc * disc, 0.0));
  let sink = smoothstep(-0.026, 0.030, rd.y - s.dir.y);
  c += mix(vec3f(1.0, 0.30, 0.05), vec3f(1.0, 0.66, 0.24), limb * (0.45 + 0.55 * sink)) * smoothstep(1.06, 0.78, disc) * (1.3 + 3.2 * limb) * (0.55 + 0.45 * sink);
  if (rd.y > 0.0) {
    let q = rd.xz / (rd.y + 0.085);
    let drift = vec2f(t * 0.010, t * 0.004);
    let far = smoothstep(0.0, 0.10, rd.y);
    // High streaks, stretched along the wind.
    let comb = TURN * q * vec2f(0.55, 1.5) + drift * 2.0;
    let fibre = fbm(comb * vec2f(2.2, 7.0) + 4.0 * vnoise(comb));
    let cirrus = smoothstep(0.50, 0.88, fbm(comb) * 0.80 + fibre * 0.24);
    c = mix(c, mix(vec3f(0.62, 0.42, 0.50), vec3f(1.7, 0.72, 0.30), pow(sd, 6.0)), cirrus * 0.50 * far);
    // Low broken bank. A second sample nearer the sun tells how thick the cloud
    // is on the way to the light, which is what gives it a lit edge.
    let b = q * 0.62 + drift + 3.7;
    let curl = fbm(b * 5.3 + 9.0) - 0.48;
    let wisp = fbm(b * 15.0 + curl * 2.0) - 0.48;
    let d = fbm(b) + curl * 0.20 + wisp * 0.075;
    let toSun = normalize(s.dir.xz) * 0.16;
    let thick = fbm(b + toSun) + curl * 0.05;
    let cover = smoothstep(0.51, 0.66, d);
    let edge = clamp((d - thick) * 5.0 + 0.45, 0.0, 1.0);
    let dark = mix(vec3f(0.115, 0.095, 0.165), vec3f(0.30, 0.145, 0.16), pow(sd, 4.0));
    let bright = mix(vec3f(0.55, 0.30, 0.36), vec3f(2.1, 0.86, 0.34), pow(sd, 3.0)) * (0.92 + 0.9 * wisp + 0.7 * curl);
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
  let el = 0.022 + params.sun * 0.34;
  let s = Sun(normalize(vec3f(off, el, 1.0)), 1.0 - smoothstep(0.08, 0.36, el));

  // A press calls the swell up; letting go lets the sea lie down again.
  let swell = params.swell * (1.0 + 0.42 * params.hand.y);

  // Afloat: the camera rides the water below it.
  let track = vec2f(t * 0.22, t * 0.75);
  let ride = waves(track, t, swell, 7, 1.0).x;
  let ro = vec3f(track.x, ride * 0.80 + 1.45 + 0.95 * params.hand.y, track.y);
  let yaw = m.x * 0.55;
  let roll = 0.018 * sin(t * 0.43) + m.x * 0.03;
  let q = vec2f(p.x * cos(roll) - p.y * sin(roll), p.x * sin(roll) + p.y * cos(roll));
  let fwd = normalize(vec3f(sin(yaw), -0.045 + m.y * 0.16, cos(yaw)));
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), fwd));
  let rd = normalize(fwd * 1.05 + right * q.x + cross(fwd, right) * q.y);

  var col = vec3f(0.0);
  let level = swell * 0.62;
  // One pixel of the horizon, for blending the far edge of the sea into the sky.
  let line = 1.6 / params.res.y;
  if (rd.y > -line) {
    col = sky(vec3f(rd.x, max(rd.y, 0.0), rd.z), s, t);
  }
  if (rd.y < 0.0) {
    let above = col;
    // Walk in from the height of the tallest crests, never faster than the
    // slopes allow, then settle with two proper Newton steps. Out where a step
    // that short would never arrive, the sea lies on its mean level instead.
    let px = 1.6 / params.res.y;
    let mean = min((ro.y - level) / -rd.y, 900.0);
    var d = max((ro.y - swell * 1.25) / -rd.y, 0.3);
    for (var i = 0; i < 9; i++) {
      let pos = ro + rd * d;
      let h = waves(pos.xz, t, swell, 9, d * px).x;
      d = max(d + (pos.y - h) / (0.34 - rd.y), 0.3);
    }
    for (var i = 0; i < 2; i++) {
      let pos = ro + rd * d;
      let v = waves(pos.xz, t, swell, 14, d * px);
      d = max(d + clamp((pos.y - v.x) / max(dot(v.yz, rd.xz) - rd.y, 0.12), -0.8, 0.8), 0.3);
    }
    d = mix(d, mean, smoothstep(9.0, 26.0, mean));
    let pos = ro + rd * d;
    // A pixel far out covers a long strip of water, so its waves are averaged
    // along the strip and turned into roughness.
    // The back of a crest seen edge-on does the same however near it is.
    let broad = waves(pos.xz, t, swell, 10, d * px * 2.0);
    let edgeOn = max((-rd.y + dot(broad.yz, rd.xz)) / sqrt(1.0 + dot(broad.yz, broad.yz)), 0.0);
    let strip = d * px * clamp(0.22 / max(edgeOn, 0.010), 0.7, 10.0);
    let w = waves(pos.xz, t, swell, 26, strip);
    let rough = w.w + 0.0012;
    // Cat's paws: the wind's own small ripples, only where you can see them.
    let near = exp(-d * 0.10) * (0.35 + 0.65 * smoothstep(0.0, 0.20, edgeOn));
    let gust = smoothstep(0.25, 0.62, vnoise(pos.xz * 0.45 + vec2f(5.0 - t * 0.25, 5.0)));
    let rp = pos.xz * 5.5 + vec2f(t * 0.9, t * 0.6);
    let sp = TURN * pos.xz * 17.0 - vec2f(t * 1.7, t * 1.1);
    let sq = TURN * sp * 2.6 + vec2f(t * 1.3, -t * 0.7);
    let paw = (vec2f(fbm(rp) - fbm(rp + vec2f(0.22, 0.0)), fbm(rp + 9.0) - fbm(rp + vec2f(9.0, 9.22))) * 2.6 +
      vec2f(vnoise(sp) - vnoise(sp + vec2f(0.4, 0.0)), vnoise(sp + 4.0) - vnoise(sp + vec2f(4.0, 4.4))) * 0.95 +
      vec2f(vnoise(sq) - vnoise(sq + vec2f(0.4, 0.0)), vnoise(sq + 4.0) - vnoise(sq + vec2f(4.0, 4.4))) * 0.80 * exp(-d * 0.25)) *
      near * params.wind * (0.55 + 0.45 * gust);
    // Far water shows only the faces turned to you, so its slopes flatten out.
    // Close by, where you look down on it, the water lies flatter than it seems.
    let calm = (0.58 + 0.42 * smoothstep(1.5, 9.0, d)) / (1.0 + d * 0.012);
    var n = normalize(vec3f(-w.y * calm + paw.x, 1.0, -w.z * calm + paw.y));
    // A face turned just past edge-on is really the crest in front of it.
    let facing = dot(n, -rd);
    let seen = 0.5 * (facing + sqrt(facing * facing + 0.050 + 0.85 * rd.y * rd.y));
    n = normalize(n - rd * (seen - facing));

    // Rough water leans its visible faces toward the eye, so the far sea takes
    // its colour from higher in the sky and meets the horizon a shade darker.
    let spread = sqrt(rough);
    var r = reflect(rd, n);
    r.y = sqrt(r.y * r.y + 0.045 * near) + spread * 0.9;
    r = normalize(r);
    let fres = 0.02 + 0.98 * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 3.1) / (1.0 + spread * 5.0);

    // The cloud bank darkens the sky the water sees, softly.
    let rq = r.xz / (r.y + 0.12) * 0.62 + vec2f(t * 0.010, t * 0.004) + 3.7;
    let shade = smoothstep(0.36, 0.72, vnoise(rq) * 0.65 + vnoise(rq * 2.1 + 11.3) * 0.35);
    // Ripples too small to draw blur the sky they mirror up and down.
    let up = normalize(vec3f(r.x, r.y * 1.7 + 0.05, r.z));
    let mirror = (air(r, s) * 0.55 + air(up, s) * 0.45) * mix(0.96, 0.55, shade * smoothstep(0.02, 0.22, r.y));

    // Light coming through the thin tops of the waves on the sun's side.
    let crest = clamp((pos.y - level * 0.75) / max(swell, 0.05) * 1.7, 0.0, 1.0);
    let through = pow(max(dot(rd, vec3f(s.dir.x, -0.05, s.dir.z)), 0.0), 3.0);
    let thin = crest * smoothstep(0.05, 0.55, length(w.yz));
    // Daylight sinks in through the faces that lean to the sun and comes back
    // out, so the water has a light side and a dark side under the reflections.
    let lean = dot(vec2f(w.y, w.z) * -1.0 + paw * 0.22, normalize(-s.dir.xz));
    let inside = clamp(0.95 + 1.5 * lean, 0.25, 2.4);
    let body = (vec3f(0.010, 0.050, 0.086) + vec3f(0.008, 0.100, 0.105) * crest * (0.35 + 0.9 * through) +
      vec3f(0.030, 0.200, 0.150) * thin * (0.25 + through) + vec3f(0.10, 0.10, 0.02) * crest * crest * through) * inside;
    col = mix(body, mirror, fres);

    // The path of the sun: facets that happen to face it. Up close each is a
    // hard spark, far out they melt into one broad lane.
    let h = normalize(s.dir - rd);
    let tilt = h.xz / max(h.y, 0.05) - n.xz / n.y;
    let wide = rough * 1.6 + 0.0016;
    let lobe = exp(-dot(tilt, tilt) / wide) / wide;
    let sparkle = mix(1.0, 0.25 + 1.9 * vnoise(pos.xz * vec2f(9.0, 5.0) + t * 1.3) * vnoise(pos.xz * 23.0 - t * 2.1) * 2.2, near * 0.85);
    let glint = min(lobe * 0.020, 5.0) * sparkle;
    col += vec3f(1.0, 0.50, 0.17) * glint * (0.12 + 2.0 * fres);

    // Foam breaks off the steepest crests and trails behind them in lace.
    let lp = pos.xz * 1.9 + w.yz * 0.45;
    let holes = abs(vnoise(lp * 2.3) - 0.5) + abs(vnoise(TURN * lp * 5.1 + 3.0) - 0.5) * 0.6;
    let lace = fbm(lp) + (0.24 - holes) * 0.9 * near;
    let steep = length(w.yz);
    let whip = smoothstep(0.40, 0.95, steep * 0.62 + crest * 0.42 + 0.04 * params.hand.y);
    let foam = whip * smoothstep(0.47, 0.60, lace) * exp(-d * 0.03) * smoothstep(2.0, 6.0, d);
    let bubbles = 0.75 + 0.5 * vnoise(pos.xz * 60.0) * near;
    col = mix(col, vec3f(0.66, 0.50, 0.46) * (0.40 + 0.85 * through) * bubbles, foam * 0.75);

    // Distance lays haze over the far water, which mirrors the sky well above the
    // glow and so stays cooler than it.
    let haze = 1.0 - exp(-max(d - 10.0, 0.0) * 0.0075);
    col = mix(col, air(normalize(vec3f(rd.x, 0.17, rd.z)), s) * vec3f(0.62, 0.74, 0.92), haze * 0.86);
    col = mix(col, above, smoothstep(-line, 0.0, rd.y));
  }
  // Mist lies along the horizon and glows under the sun.
  let mist = exp(-abs(rd.y) * 34.0);
  col += vec3f(1.0, 0.42, 0.18) * mist * pow(max(dot(normalize(vec3f(rd.x, 0.0, rd.z)), normalize(vec3f(s.dir.x, 0.0, s.dir.z))), 0.0), 40.0) * 0.16 * (0.3 + 0.7 * s.low);

  col = filmic(col * 0.92);
  col = pow(col, vec3f(1.0 / 1.22));
  col *= 1.0 - 0.34 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

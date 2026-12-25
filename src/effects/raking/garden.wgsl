// Raking Light: a dry garden late in the day. Pale gravel raked into furrows,
// four split boulders in collars of moss, a few maple leaves come down from
// somewhere, and a sun low enough to draw every line.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { stones, footprint, noise3 } from "./stones.wgsl";

struct View {
  res: vec2f,
  time: f32,
  wide: f32,
  eye: vec4f,     // the camera, and its focal length in screen heights
  fwd: vec4f,     // where it looks, and where that lands across the screen
  sun: vec4f,     // toward the sun, and where the look lands down the screen
  tone: vec4f,    // the sun's colour
  size: vec2f,    // the patch of ground that is kept
  middle: vec2f,
}
@group(0) @binding(0) var bed: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn h22(p: vec2f) -> vec2f { return vec2f(hash21(p + 3.1), hash21(p + 17.7)); }

fn ground(p: vec2f) -> vec3f { return textureSampleLevel(bed, samp, (p - view.middle) / view.size + 0.5, 0.0).rgb; }
fn high(p: vec2f) -> f32 { return ground(p).r; }

/// How much of the sun the stones let through to a point.
fn cast1(p: vec3f, l: vec3f) -> f32 {
  var s = 1.0;
  var t = 0.012;
  for (var i = 0; i < 26; i++) {
    let q = p + l * t;
    if (q.y > 0.34) { break; }
    let d = stones(q, view.wide);
    s = min(s, 0.5 + 0.5 * d / (0.045 * t + 0.002));
    if (s < 0.01) { return 0.0; }
    t += clamp(d * 0.85, 0.010, 0.20);
    if (t > 1.7) { break; }
  }
  return smoothstep(0.0, 1.0, s);
}

/// The branches of a tree out of sight, on the wall of air between it and here:
/// broad soft patches of shade that stir now and then.
fn boughs(p: vec2f) -> f32 {
  let q = p * 1.5 + vec2f(0.05 * sin(view.time * 0.5), 0.04 * cos(view.time * 0.37));
  let big = vnoise(q * 1.3 + 4.0) * 0.6 + vnoise(q * 3.1 + 1.0) * 0.4;
  let leaf = vnoise(q * 9.0 + vec2f(view.time * 0.05, 0.0)) * 0.55 + vnoise(q * 21.0) * 0.45;
  return smoothstep(0.50, 0.66, big + (leaf - 0.5) * 0.34);
}

/// A Japanese maple leaf, tip up, one unit from stalk to point: distance-like,
/// negative inside. y holds how near the pixel is to a vein.
fn maple(p: vec2f) -> vec2f {
  let a = atan2(p.x, p.y);
  let r = length(p);
  let k = a / 0.80;
  let id = clamp(round(k), -3.0, 3.0);
  let m = (a - id * 0.80);
  let long = 1.0 - 0.10 * id * id + 0.018 * abs(id * id * id);
  // Each finger is a narrow blade that meets its neighbours in the palm.
  let x = abs(sin(m)) * r;
  let y = cos(m) * r / long;
  let saw = 0.012 * abs(fract(y * 15.0) - 0.5);
  let blade = x - 0.400 * pow(clamp(y, 0.0, 1.0), 0.70) * pow(clamp(1.0 - y, 0.0, 1.0), 0.92) - saw * step(0.25, y);
  let d = max(blade, y - 1.0);
  let stalk = max(abs(p.x + 0.12 * p.y * p.y) - 0.014, max(p.y, -p.y - 0.75));
  return vec2f(min(min(d, r - 0.33), stalk), x);
}

const LEAVES: i32 = 8;
fn leafAt(i: i32) -> vec4f {
  let f = f32(i);
  let h = h22(vec2f(f * 3.7, 1.0));
  if (view.wide > 0.5) {
    let at = array<vec2f, 8>(vec2f(0.10, 0.12), vec2f(0.74, 0.19), vec2f(-0.36, -0.44), vec2f(0.80, -0.30), vec2f(0.27, 0.46), vec2f(-0.72, -0.02), vec2f(1.22, 0.02), vec2f(0.58, -0.66))[i];
    return vec4f(at, h.x * 6.28, 0.050 + 0.022 * h.y);
  }
  let at = array<vec2f, 8>(vec2f(-0.22, -0.12), vec2f(0.02, 0.10), vec2f(0.33, -0.66), vec2f(-0.36, -0.52), vec2f(0.38, 0.02), vec2f(-0.12, 0.52), vec2f(0.05, -1.05), vec2f(0.20, 0.62))[i];
  return vec4f(at, h.x * 6.28, 0.050 + 0.022 * h.y);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.res.x / max(view.res.y, 1.0);
  let fwd = view.fwd.xyz;
  let right = vec3f(1.0, 0.0, 0.0);
  let up = cross(right, fwd);
  let rd = normalize(fwd * view.eye.w + right * (uv.x - view.fwd.w) * aspect + up * (view.sun.w - uv.y));
  let ro = view.eye.xyz;
  let L = view.sun.xyz;
  let flatL = normalize(L.xz);
  let steep = L.y / max(length(L.xz), 1e-3);
  let sky = vec3f(0.33, 0.41, 0.55);

  let tg = -ro.y / rd.y;
  let px = tg / (view.res.y * view.eye.w);

  // The stones, looked for between their tops and the ground.
  var t = (0.30 - ro.y) / rd.y;
  var hit = false;
  for (var i = 0; i < 44; i++) {
    let d = stones(ro + rd * t, view.wide);
    if (d < 0.0008) { hit = true; break; }
    t += d * 0.92;
    if (t > tg) { break; }
  }

  var col = vec3f(0.0);
  if (hit) {
    let p = ro + rd * t;
    let e = vec2f(1.0, -1.0) * 0.0014;
    var n = normalize(e.xyy * stones(p + e.xyy, view.wide) + e.yyx * stones(p + e.yyx, view.wide) + e.yxy * stones(p + e.yxy, view.wide) + e.xxx * stones(p + e.xxx, view.wide));
    let g1 = noise3(p * 90.0);
    let g2 = noise3(p * 210.0 + 7.0);
    n = normalize(n + (vec3f(g1, noise3(p * 90.0 + 31.0), noise3(p * 90.0 + 57.0)) - 0.5) * 0.42 + (vec3f(g2, noise3(p * 210.0 + 3.0), noise3(p * 210.0 + 91.0)) - 0.5) * 0.34);
    // Blue-grey granite: darker in the beds of the stone, salt and pepper close to.
    let bedding = noise3(vec3f(p.x * 5.0, p.y * 24.0 + p.x * 6.0, p.z * 5.0));
    var a = mix(vec3f(0.115, 0.125, 0.140), vec3f(0.245, 0.240, 0.235), bedding * 0.7 + 0.3 * noise3(p * 12.0));
    a *= 0.72 + 0.55 * g2;
    // Lichen in pale rosettes, moss where the wet sits.
    let ros = noise3(p * 26.0 + 5.0) + 0.42 * noise3(p * 74.0) + 0.34 * noise3(p * 230.0) - 0.20;
    a = mix(a, vec3f(0.46, 0.47, 0.36) * (0.75 + 0.4 * g1), smoothstep(0.90, 1.02, ros) * smoothstep(-0.1, 0.5, n.y) * 0.8);
    let wetness = noise3(p * 9.0 + 2.0) * 0.8 + 0.30 * n.y - p.y * 4.2;
    let moss = smoothstep(0.18, 0.40, wetness + 0.25 * (g1 - 0.5));
    a = mix(a, mix(vec3f(0.050, 0.080, 0.016), vec3f(0.180, 0.220, 0.045), g1 * 0.6 + g2 * 0.4), moss);
    let open = clamp(stones(p + n * 0.05, view.wide) / 0.05, 0.0, 1.0) * mix(0.35, 1.0, smoothstep(0.0, 0.09, p.y));
    let lit = max(dot(n, L), 0.0) * cast1(p + n * 0.004, L) * (1.0 - 0.55 * boughs(p.xz - flatL * p.y / max(steep, 0.1)));
    let back = 0.5 - 0.5 * n.y;
    col = a * (view.tone.rgb * lit * 3.4 + sky * (0.55 + 0.45 * n.y) * 0.75 * open + view.tone.rgb * vec3f(0.42, 0.36, 0.28) * back * open * 0.8);
    let hv = normalize(L - rd);
    col += view.tone.rgb * pow(max(dot(n, hv), 0.0), 24.0) * 0.14 * lit * (1.0 - moss);
  } else {
    // The gravel stands a little above the plane, so look again at its height.
    var p = ro.xz + rd.xz * tg;
    for (var i = 0; i < 2; i++) { p = ro.xz + rd.xz * ((high(p) - ro.y) / rd.y); }
    let here = ground(p);
    let e = max(view.size.x / f32(textureDimensions(bed).x) * 1.2, px);
    let grad = vec2f(high(p + vec2f(e, 0.0)) - high(p - vec2f(e, 0.0)), high(p + vec2f(0.0, e)) - high(p - vec2f(0.0, e))) / (2.0 * e);

    // Every pebble: a rounded chip lying its own way, in its own grey.
    let size = 0.0056;
    let q = mat2x2f(0.81, 0.59, -0.59, 0.81) * p / size;
    let c = floor(q);
    var d1 = 9.0;
    var d2 = 9.0;
    var who = vec2f(0.0);
    var to = vec2f(0.0);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let id = c + vec2f(f32(i), f32(j));
        let o = id + h22(id) - q;
        let d = dot(o, o);
        if (d < d1) { d2 = d1; d1 = d; who = id; to = o; } else if (d < d2) { d2 = d; }
      }
    }
    to = mat2x2f(0.81, -0.59, 0.59, 0.81) * to;
    let seen = clamp(1.6 - px / size * 3.2, 0.0, 1.0);
    let h = hash21(who + 71.0);
    let tilt = h22(who + 40.0) - 0.5;
    let gap = sqrt(d2) - sqrt(d1);
    let moss = here.b;
    var n = normalize(vec3f(-grad.x, 1.0, -grad.y) + vec3f(-to.x * 0.75 + tilt.x * 0.55, 0.0, -to.y * 0.75 + tilt.y * 0.55) * seen * (1.0 - moss));
    var a = mix(vec3f(0.50, 0.485, 0.46), vec3f(0.70, 0.675, 0.63), h);
    a = mix(a, vec3f(0.30, 0.30, 0.31), step(0.86, hash21(who + 5.0)) * 0.75 * seen);
    a = mix(a, vec3f(0.62, 0.50, 0.38), step(0.90, hash21(who + 9.0)) * 0.6 * seen);
    a *= 1.0 - 0.50 * seen * smoothstep(0.24, 0.0, gap);
    a *= 0.90 + 0.18 * vnoise(p * 3.0);
    // Gravel that has just been turned is still damp underneath.
    a *= 1.0 - 0.24 * here.g;
    // Moss: soft cushions with a nap that catches the light.
    if (moss > 0.01) {
      let m1 = vnoise(p * 260.0);
      let m2 = vnoise(p * 620.0 + 4.0);
      let green = mix(vec3f(0.040, 0.062, 0.016), vec3f(0.150, 0.172, 0.044), m1 * 0.5 + m2 * 0.3 + 0.35 * vnoise(p * 18.0));
      a = mix(a, green, moss);
      n = normalize(n + vec3f(m1 - 0.5, 0.0, m2 - 0.5) * 0.9 * moss);
    }

    // The furrows shade one another; a short walk toward the sun is enough.
    var self1 = 1.0;
    for (var i = 1; i <= 9; i++) {
      let w = f32(i) * 0.0052;
      self1 = min(self1, 0.5 + (here.r + 0.0006 + w * steep - high(p + flatL * w)) / (0.0034 + w * 0.17));
    }
    self1 = clamp(self1, 0.0, 1.0);
    let stand = vec3f(p.x, here.r + 0.002, p.y);
    let shade = cast1(stand, L) * (1.0 - 0.62 * boughs(p));
    let foot = footprint(p, view.wide);
    let near = 1.0 - 0.72 * exp(-max(foot, 0.0) * 26.0);
    // Down in a furrow there is less sky.
    let low = mix(0.68, 1.0, smoothstep(0.0, 0.0075, here.r));

    var lift = 0.0;
    // Leaves lie on the ridges with the sun half through them.
    for (var i = 0; i < LEAVES; i++) {
      let f = leafAt(i);
      let o = p - f.xy;
      if (dot(o, o) > f.w * f.w * 1.9) { continue; }
      let cs = cos(f.z);
      let sn = sin(f.z);
      let turn = mat2x2f(cs, sn, -sn, cs);
      let under = maple(turn * (o + flatL * 0.0075) / f.w).x * f.w;
      lift = max(lift, smoothstep(0.003, -0.002, under));
    }
    let sunny = max(dot(n, L), 0.0) * self1 * shade * (1.0 - 0.80 * lift);
    col = a * (view.tone.rgb * sunny * 3.5 + sky * (0.55 + 0.45 * n.y) * 0.72 * near * low * (1.0 - 0.35 * lift));
    for (var i = 0; i < LEAVES; i++) {
      let f = leafAt(i);
      let o = p - f.xy;
      if (dot(o, o) > f.w * f.w * 1.6) { continue; }
      let cs = cos(f.z);
      let sn = sin(f.z);
      let lf = mat2x2f(cs, sn, -sn, cs) * o / f.w;
      let m = maple(lf);
      let on = smoothstep(px * 0.7, -px * 0.7, m.x * f.w);
      if (on <= 0.0) { continue; }
      let hh = hash21(vec2f(f32(i), 4.0));
      var red = mix(vec3f(0.330, 0.022, 0.016), vec3f(0.520, 0.105, 0.026), hh * 0.8 + 0.35 * vnoise(lf * 3.0 + f32(i) * 5.0) - 0.1);
      red *= 0.80 + 0.35 * vnoise(lf * 12.0);
      red = mix(red, vec3f(0.56, 0.22, 0.09), smoothstep(0.016, 0.002, m.y) * 0.45 * step(-0.1, lf.y));
      // It curls: each finger is a shallow gutter.
      let ln = normalize(vec3f(lf.x * 0.5 + 0.35 * sin(atan2(lf.x, lf.y) * 7.85), 1.0, -lf.y * 0.4));
      col = mix(col, red * (view.tone.rgb * (max(dot(ln, L), 0.0) * 2.9 + 0.40) * shade + sky * 0.42), on);
    }
  }

  // Quieter in the lower left, where the title sits.
  col *= 1.0 - 0.16 * smoothstep(0.95, 0.2, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 0.92), vec3f(1.0 / 1.75));
  col *= 1.0 - 0.24 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

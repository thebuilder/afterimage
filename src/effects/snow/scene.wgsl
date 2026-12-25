// A garden table after the first snow, seen by someone standing at it. The
// snow is a height field met by marching the eye's ray down into it: a low
// winter sun behind the garden rakes across it, soaks in and comes back out
// blue, and flashes off single crystals. A sprig of winterberry and two dry
// leaves lie on it, the garden behind is out of focus, and new flakes are
// still coming down.
import { AREA, DEEP, board, gfbm, ghash, gnoise, toUv } from "./table.wgsl";
import { filmic } from "../../shaders/common.wgsl";

struct View {
  eye: vec4f,      // camera, pixel size at distance 1
  u: vec4f,        // right, half width
  v: vec4f,        // up, half height
  w: vec4f,        // forward, time
  sun: vec4f,      // direction toward the sun (unit), strength
  finger: vec4f,   // fingertip x, z, radius, how present its shadow is
  res: vec2f,
  fine: f32,       // size of a texel of the snow, metres
  _p: f32,
  sprig: vec4f,    // middle x, z of the sprig, its reach, _
  flake: array<vec4f, 48>, // on screen: x, y (heights), radius, brightness
  leaf: array<vec4f, 2>,   // x, z, turn, size
  berry: array<vec4f, 12>, // x, y, z, radius
  twig: array<vec4f, 8>,   // a.xz, b.xz
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var shade: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> view: View;

const SUNC = vec3f(1.0, 0.77, 0.52);
const SKYC = vec3f(0.36, 0.52, 0.86);
const TWIG_Y = 0.004;

/// Depth of the snow as seen: what is left after digging, plus the ridge of
/// pushed snow beside a trench, where the blurred dug-out amount exceeds
/// what was dug right there.
fn deepAt(p: vec2f) -> f32 {
  let v = textureSampleLevel(state, samp, toUv(p), 0.0);
  let dug = max(v.g - v.r, 0.0);
  return v.r + 0.95 * max(v.b - dug, 0.0);
}
fn heightAt(p: vec2f) -> f32 {
  if (p.y < AREA.y) { return -1.0; }
  return deepAt(p) * DEEP;
}

/// How much sun reaches a point past the snow's own ridges.
fn reliefShadow(p: vec2f, h0: f32) -> f32 {
  let L = view.sun.xyz;
  let run = length(L.xz);
  let dir = L.xz / run;
  let slope = L.y / run;
  var vis = 1.0;
  var t = 0.0022;
  for (var i = 0; i < 14; i++) {
    let h = heightAt(p + dir * t);
    vis = min(vis, clamp((h0 + t * slope - h) / (0.0007 + t * 0.09) + 0.5, 0.0, 1.0));
    t *= 1.34;
  }
  return vis;
}

/// A dry beech leaf (stem down, about one long): its outline, below 0
/// inside, and its veins.
fn leafShape(q0: vec2f) -> vec2f {
  let q = vec2f(q0.x + 0.16 * q0.y * q0.y, q0.y);
  let y = clamp((q.y + 0.82) / 1.72, 0.0, 1.0);
  let teeth = 0.022 * abs(fract(y * 11.0) - 0.5);
  let w = 1.02 * pow(y, 0.62) * pow(1.0 - y, 0.78) + teeth * step(0.02, y);
  let edge = max(abs(q.x) - w * 0.88, abs(q.y - 0.04) - 0.86);
  let mid = smoothstep(0.030, 0.008, abs(q.x));
  let side = abs(fract(y * 11.0 - abs(q.x) * 2.6) - 0.5);
  let ribs = smoothstep(0.42, 0.48, side) * 0.55;
  let stem = max(abs(q.x) - 0.022, max(-1.18 - q.y, q.y + 0.7));
  return vec2f(min(edge, stem), max(mid, ribs));
}

fn seg2(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  return length(p - a - ab * clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0));
}

/// Light kept from the snow by the sprig: its berries and twigs.
fn sprigShade(p: vec3f) -> f32 {
  let L = view.sun.xyz;
  var lit = 1.0;
  if (length(p.xz - view.sprig.xy) > view.sprig.z + 0.05) { return 1.0; }
  for (var i = 0; i < 12; i++) {
    let b = view.berry[i];
    let d = b.xyz - p;
    let s = dot(d, L);
    if (s < 0.0) { continue; }
    let off = length(d - L * s);
    let soft = 0.0014 + 0.12 * s;
    lit = min(lit, 0.16 + 0.84 * smoothstep(b.w - soft, b.w + soft, off));
  }
  let g = p.xz + L.xz * ((TWIG_Y + DEEP - p.y) / L.y);
  for (var i = 0; i < 8; i++) {
    let t = view.twig[i];
    lit = min(lit, 0.25 + 0.75 * smoothstep(0.0010, 0.0042, seg2(g, t.xy, t.zw)));
  }
  return lit;
}

/// How much of an out of focus shape covers a point: d outside it, w the blur.
fn soft(d: f32, w: f32) -> f32 { return smoothstep(w, -w, d); }

/// The garden, far out of focus: drifts crossed by the long shadows of the
/// trees, a red cabin under a snowy roof with its lamps lit, firs behind it,
/// birches with branches nearer by, and the low sun coming through them.
fn garden(rd: vec3f) -> vec3f {
  let L = view.sun.xyz;
  let az = atan2(rd.x, -rd.z);
  let el = rd.y / length(rd.xz);
  let sunAz = atan2(L.x, -L.z);
  let near = exp(-(az - sunAz) * (az - sunAz) * 5.0);
  // The lie of the land, and the shadows running toward us from the sun.
  let line = -0.172 + 0.010 * sin(az * 5.0 + 1.0) + 0.006 * sin(az * 13.0);
  let far = 0.75 / max(-el, 0.02);
  let g = vec2f(sin(az), cos(az)) * far;
  let across = g.x * cos(sunAz) - g.y * sin(sunAz);
  let down = g.x * sin(sunAz) + g.y * cos(sunAz);
  let bend = 0.10 * sin(down * 1.3 + across * 0.8) + 0.05 * sin(down * 3.1);
  let limbs = gnoise(vec2f((across + bend) * 2.9 + 3.0, 0.5)) * 0.62 + gnoise(vec2f((across + bend * 1.6) * 7.3 + 1.0, down * 0.35)) * 0.38;
  let bars = smoothstep(0.26, 0.66, limbs);
  let drift = 0.5 + 0.5 * sin(down * 2.1 + 1.4 * sin(across * 1.7) + 0.6);
  var col = mix(vec3f(0.30, 0.40, 0.66), vec3f(1.05, 0.83, 0.68), bars * (0.40 + 0.60 * near));
  col *= 0.86 + 0.24 * drift;
  col = mix(col, vec3f(1.25, 0.90, 0.66), smoothstep(-0.26, line, el) * (0.15 + 0.6 * near));

  // Above the ground: a pale sky warming toward the sun, then firs, two rows,
  // with snow on their shoulders.
  let sky = mix(vec3f(0.55, 0.66, 0.90), vec3f(1.9, 1.24, 0.72), near) * (1.0 - 1.2 * (el + 0.05));
  col = mix(col, sky, smoothstep(line - 0.010, line + 0.010, el));
  for (var k = 0; k < 2; k++) {
    let kf = f32(k);
    let step_ = 0.105 - 0.022 * kf;
    let u = az / step_ + kf * 0.37;
    for (var i = -1; i <= 1; i++) {
      let id = floor(u) + f32(i);
      let h = ghash(vec2f(id, 3.0 + kf * 7.0));
      let x = (u - id - 0.5 - 0.5 * (h - 0.5)) * step_;
      let tall = mix(0.075, 0.135, h) * (1.0 + 0.25 * kf);
      let y = (el - line + 0.012) / tall;
      let half_ = tall * 0.30 * max(1.0 - y, 0.0) * (0.78 + 0.22 * abs(fract(y * 5.0) * 2.0 - 1.0));
      let m = soft(abs(x) - half_, 0.0085) * smoothstep(-0.05, 0.05, y) * smoothstep(1.12, 0.9, y);
      var fir = mix(vec3f(0.050, 0.085, 0.100), vec3f(0.42, 0.26, 0.15), near * (0.85 - 0.35 * kf)) + sky * mix(0.20, 0.06, kf);
      fir = mix(fir, vec3f(0.62, 0.70, 0.88), 0.22 * smoothstep(0.15, 0.75, fract(y * 5.0)) * smoothstep(1.0, 0.75, fract(y * 5.0)) * smoothstep(half_ * 0.6, -half_, x));
      col = mix(col, fir, m * 0.94);
    }
  }

  // The cabin.
  let cx = (az + 0.175) / 0.098;
  let y0 = line - 0.014;
  let cy = (el - y0) / 0.098;
  let wallM = soft(abs(cx) - 1.0, 0.085) * smoothstep(-0.07, 0.07, cy) * smoothstep(0.86, 0.72, cy);
  var wall = vec3f(0.44, 0.060, 0.036) * (0.78 + 0.22 * smoothstep(-1.0, 1.0, cx)) * (0.90 + 0.10 * smoothstep(0.3, 0.7, abs(fract(cx * 5.0) - 0.5) * 2.0));
  wall *= mix(0.55, 1.0, smoothstep(0.78, 0.55, cy));
  // White corner boards, a door, and two windows with crossbars, lit inside.
  wall = mix(wall, vec3f(0.60, 0.60, 0.66), 0.75 * soft(abs(abs(cx) - 0.95) - 0.03, 0.05));
  for (var i = 0; i < 2; i++) {
    let wx = cx - (f32(i) * 1.12 - 0.56);
    let wy = cy - 0.40;
    let frame = max(abs(wx) - 0.24, abs(wy) - 0.21);
    wall = mix(wall, vec3f(0.66, 0.64, 0.66), soft(frame - 0.05, 0.05));
    let bars2 = min(abs(wx), abs(wy + 0.02));
    wall = mix(wall, vec3f(3.3, 1.85, 0.62) * (0.75 + 0.35 * smoothstep(0.03, 0.10, bars2)), soft(frame, 0.05));
  }
  let door = max(abs(cx) - 0.15, abs(cy - 0.24) - 0.27);
  wall = mix(wall, vec3f(0.10, 0.16, 0.15), soft(door, 0.05));
  col = mix(col, wall, wallM);
  let roofY = 1.42 - abs(cx) * 0.56;
  let roof = soft(max(abs(cx) - 1.16, max(cy - roofY, 0.80 - cy + 0.05 * sin(cx * 9.0))), 0.07);
  col = mix(col, mix(vec3f(0.62, 0.72, 0.96), vec3f(1.35, 1.05, 0.82), smoothstep(-0.2, 0.9, cx)) * (0.82 + 0.18 * smoothstep(0.75, 1.2, cy)), roof);
  let chim = soft(max(abs(cx + 0.50) - 0.10, abs(cy - 1.34) - 0.16), 0.05);
  col = mix(col, vec3f(0.23, 0.10, 0.08), chim);
  let sy = cy - 1.5;
  let puff = exp(-pow((cx + 0.50 - 0.35 * sy - 0.14 * sin(sy * 4.0 - view.w.w * 0.5)) / (0.12 + 0.24 * sy), 2.0)) * smoothstep(0.0, 0.15, sy) * smoothstep(2.4, 0.3, sy);
  col = mix(col, sky * 0.55 + vec3f(0.50, 0.50, 0.56), puff * 0.55);
  // Lamplight thrown out over the snow in front of it.
  let spill = vec2f((az + 0.175) / 0.15, (el - y0 + 0.030) / 0.034);
  col += vec3f(0.80, 0.36, 0.08) * exp(-dot(spill, spill)) * smoothstep(line + 0.01, line - 0.02, el) * 0.55;

  // Birches nearer by: pale bark with dark scars, drifts at their feet, and
  // branches forking off into the sky.
  for (var i = 0; i < 5; i++) {
    let fi = f32(i);
    let h = ghash(vec2f(fi, 4.7));
    let at = array<f32, 5>(-0.72, -0.37, 0.085, 0.41, 0.66)[i];
    let wide = array<f32, 5>(0.017, 0.013, 0.0085, 0.024, 0.012)[i];
    let blur = 0.0055 + wide * 0.22;
    let lean = 0.16 * (h - 0.5);
    let x = az - at - (el + 0.1) * lean;
    let base = -0.150 - wide * 5.0;
    let grow = wide * (1.0 + 0.9 * smoothstep(base + 0.05, base, el));
    let m = soft(abs(x) - grow, blur) * smoothstep(base - 0.007, base + 0.007, el + 0.004 * sin(x * 160.0));
    let side = clamp(x / wide, -1.0, 1.0);
    var bark = mix(vec3f(0.30, 0.31, 0.37), vec3f(0.98, 0.68, 0.44), smoothstep(-0.5, 1.0, side) * (0.35 + 0.65 * near));
    let scar = smoothstep(0.60, 0.80, gnoise(vec2f(x / wide * 0.9 + fi * 9.0, el / wide * 1.6)));
    bark = mix(bark, vec3f(0.085, 0.065, 0.060), scar * 0.78);
    bark = mix(bark, vec3f(0.78, 0.84, 0.98), 0.6 * smoothstep(-0.55, -0.95, side));
    col = mix(col, bark, m);
    // Two limbs each way.
    for (var j = 0; j < 3; j++) {
      let jf = f32(j);
      let sg = select(-1.0, 1.0, (i + j) % 2 == 0);
      let y1 = -0.115 + 0.040 * jf + 0.02 * h;
      let run = (az - at - (y1 + 0.1) * lean) * sg;
      let yy = y1 + run * (0.75 + 0.3 * h) + run * run * 2.0;
      let bw = wide * 0.24 * max(1.0 - run / 0.16, 0.0);
      let bm = soft(abs(el - yy) * 0.8 - bw, 0.0038) * smoothstep(0.0, 0.006, run) * smoothstep(0.16, 0.05, run);
      col = mix(col, mix(vec3f(0.11, 0.09, 0.10), vec3f(0.50, 0.28, 0.15), near), bm * 0.8);
    }
    // The drift it stands in.
    let foot = exp(-pow(x / (wide * 3.4), 2.0)) * smoothstep(0.012, 0.0, abs(el - base + 0.004));
    col = mix(col, mix(vec3f(0.60, 0.70, 0.95), vec3f(1.3, 1.0, 0.8), near), foot * 0.55);
  }

  // The sun through the twigs, as the discs a lens makes of it.
  let d = vec2f(az - sunAz, el + 0.02);
  col += vec3f(1.9, 1.05, 0.48) * (0.50 * exp(-dot(d, d) * 26.0) + 0.13 * exp(-dot(d, d) * 4.0));
  for (var i = 0; i < 9; i++) {
    let fi = f32(i);
    let o = vec2f(ghash(vec2f(fi, 1.3)) - 0.5, ghash(vec2f(fi, 2.9)) - 0.72) * vec2f(0.62, 0.22);
    let r = 0.013 + 0.012 * ghash(vec2f(fi, 6.1));
    let q = length(d - o);
    let tw = 0.75 + 0.25 * sin(view.w.w * (0.4 + 0.3 * ghash(vec2f(fi, 3.3))) + fi * 2.0);
    col += vec3f(1.5, 0.92, 0.46) * 0.34 * tw * smoothstep(r + 0.004, r - 0.004, q) * (0.55 + 0.45 * smoothstep(r * 0.4, r, q));
  }
  return col * 0.92;
}

/// Nearest approach of a ray to a segment: how far off, how far along the
/// ray, and how far along the segment.
fn raySeg(ro: vec3f, rd: vec3f, a: vec3f, b: vec3f) -> vec3f {
  let ab = b - a;
  let ao = a - ro;
  let e = dot(ab, ab);
  let f = dot(ab, rd);
  let c = dot(ao, rd);
  let k = clamp((f * c - dot(ab, ao)) / max(e - f * f, 1e-9), 0.0, 1.0);
  let q = ao + ab * k;
  let t = dot(q, rd);
  return vec3f(length(q - rd * t), t, k);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let rd = normalize(view.w.xyz + view.u.xyz * s.x * view.u.w + view.v.xyz * s.y * view.v.w);
  let ro = view.eye.xyz;
  let L = view.sun.xyz;
  let sun = SUNC * view.sun.w;
  let time = view.w.w;

  // Down into the snow: even steps through the layer that can hold it, then
  // halvings to land on the surface.
  let top = DEEP * 1.75;
  let t0 = (top - ro.y) / rd.y;
  let t1 = (0.0 - ro.y) / rd.y;
  var a = t0;
  var b = t1;
  var met = false;
  for (var i = 1; i <= 18; i++) {
    let t = mix(t0, t1, f32(i) / 18.0);
    let p = ro + rd * t;
    if (p.z > AREA.y && p.y < heightAt(p.xz)) { b = t; met = true; break; }
    a = t;
  }
  let onTable = (ro + rd * t1).z > AREA.y;
  if (onTable && !met) { a = t1 - 0.0001; b = t1; met = true; }

  var col = garden(rd);
  var tHit = 1e3;
  if (met) {
    for (var i = 0; i < 7; i++) {
      let m = (a + b) * 0.5;
      let p = ro + rd * m;
      if (p.y < heightAt(p.xz)) { b = m; } else { a = m; }
    }
    tHit = b;
    let hit = ro + rd * b;
    let p = hit.xz;
    let foot = b * view.eye.w;
    let e = max(view.fine * 1.1, foot * 0.8);
    let d = deepAt(p);
    let hC = d * DEEP;
    let g = clamp(vec2f(heightAt(p + vec2f(e, 0.0)) - heightAt(p - vec2f(e, 0.0)), heightAt(p + vec2f(0.0, e)) - heightAt(p - vec2f(0.0, e))) / (2.0 * e), vec2f(-2.6), vec2f(2.6));
    // Grain of the snow: clumps a few millimetres across, then crystals.
    let near = smoothstep(0.0016, 0.0005, foot);
    let clump = vec2f(gnoise(p * 210.0) - gnoise(p * 210.0 + vec2f(0.45, 0.0)), gnoise(p * 210.0 + 3.0) - gnoise(p * 210.0 + vec2f(3.0, 3.45)));
    let fineG = vec2f(gnoise(p * 760.0) - 0.5, gnoise(p * 760.0 + 7.0) - 0.5);
    let n = normalize(vec3f(-g.x + clump.x * 0.34 + fineG.x * 0.42 * near, 1.0, -g.y + clump.y * 0.34 + fineG.y * 0.42 * near));

    // Hollows hold their own shade: compare with the snow around, near and far.
    let r2 = 0.010;
    let ring = (heightAt(p + vec2f(r2, 0.0)) + heightAt(p - vec2f(r2, 0.0)) + heightAt(p + vec2f(0.0, r2)) + heightAt(p - vec2f(0.0, r2))) * 0.25;
    let cav = clamp((hC - max(ring, 0.0)) / (DEEP * 0.35), -1.0, 0.6);
    let ao = 0.55 + 0.45 * (cav + 1.0) / 1.6;

    var tree = textureSampleLevel(shade, samp, toUv(p), 0.0).r;
    var block = tree * sprigShade(hit);
    // The hand's own soft shadow, falling toward us from where it hovers.
    if (view.finger.w > 0.01) {
      let fp = p + L.xz / L.y * 0.02 - view.finger.xy;
      block *= 1.0 - 0.5 * view.finger.w * smoothstep(view.finger.z * 1.5, view.finger.z * 0.5, length(fp));
    }

    // Two dry leaves, lying a little proud of the snow, and their shadows.
    var leafCol = vec4f(0.0);
    for (var i = 0; i < 2; i++) {
      let lf = view.leaf[i];
      let cs = cos(lf.z);
      let sn = sin(lf.z);
      let up = 0.004;
      let q0 = ((p - rd.xz / rd.y * up * -1.0) - lf.xy) / lf.w;
      let q = vec2f(cs * q0.x + sn * q0.y, -sn * q0.x + cs * q0.y);
      if (dot(q0, q0) < 2.5) {
        let k0 = ((p + L.xz / L.y * up) - lf.xy) / lf.w;
        let kq = vec2f(cs * k0.x + sn * k0.y, -sn * k0.x + cs * k0.y);
        block *= 1.0 - 0.85 * smoothstep(0.06, -0.06, leafShape(kq).x);
        let sh = leafShape(q);
        let cov = clamp(0.5 - sh.x * lf.w / (foot * 1.6), 0.0, 1.0);
        var lc = mix(vec3f(0.50, 0.15, 0.035), vec3f(0.78, 0.36, 0.07), gnoise(q * 2.4 + f32(i) * 7.0));
        lc = mix(lc, lc * vec3f(0.45, 0.35, 0.35), sh.y * 0.75);
        lc *= 0.75 + 0.45 * gnoise(q * 14.0);
        let curl = 0.72 + 0.6 * dot(q, vec2f(0.5, -0.4)) + 0.28 * sin(q.x * 5.0 + q.y * 2.0);
        var lit = lc * (sun * 0.42 * curl * tree + SKYC * 0.55);
        // Rime along its rim.
        let rime = smoothstep(0.55, 0.85, 0.35 * gnoise(q * 16.0 + 3.0) + 0.62 * smoothstep(-0.075, -0.005, sh.x));
        lit = mix(lit, vec3f(0.85, 0.90, 1.0) * (sun * 0.40 * tree + SKYC * 0.7), rime * 0.75);
        leafCol = mix(leafCol, vec4f(lit, 1.0), cov);
      }
    }

    let vis = reliefShadow(p, hC + 0.0005) * block;
    let ndl = dot(n, L);
    // Snow: light soaks in and comes back out, so the shaded side of a ridge
    // glows; what comes through is warm where thin, blue where deep.
    let wrap = clamp((ndl + 0.14) / 1.14, 0.0, 1.0);
    let through = pow(max(dot(rd, L), 0.0), 3.0);
    var snow = vec3f(0.94, 0.955, 0.98) * (sun * wrap * vis * 0.92 + SKYC * (0.24 + 0.50 * ao) * (0.65 + 0.35 * n.y));
    snow += sun * vec3f(1.0, 0.72, 0.50) * through * 0.30 * clamp(0.6 - ndl, 0.0, 1.0) * block;
    snow += vec3f(0.06, 0.20, 0.52) * 0.40 * (1.0 - smoothstep(0.1, 0.9, d)) * (0.35 + 0.65 * vis);
    // A sheen toward the sun at a low angle, broken by the grain.
    let h = normalize(L - rd);
    snow += sun * pow(max(dot(n, h), 0.0), 22.0) * 0.30 * vis;

    // Glints: crystals turned just right flash white. The grid they live on
    // grows with distance so each is about a pixel or two.
    let oct = max(ceil(log2(max(foot * 2.4 / 0.0013, 1.0))), 0.0);
    let cs = 0.0013 * exp2(oct);
    let gc = floor(p / cs);
    let gh = ghash(gc + oct * 13.0);
    let gp = (gc + 0.25 + 0.5 * vec2f(ghash(gc + 3.1), ghash(gc + 5.7))) * cs;
    let gn = normalize(vec3f(ghash(gc + 1.3) - 0.5, 0.62, ghash(gc + 2.9) - 0.5) + n * 0.25);
    let tw = 0.5 + 0.5 * sin(time * (0.5 + gh * 1.6) + gh * 40.0);
    let flash = pow(max(dot(gn, h), 0.0), 90.0) * step(0.55, gh) * smoothstep(cs * 0.46, cs * 0.12, length(p - gp));
    snow += vec3f(1.0, 0.93, 0.85) * flash * vis * (0.35 + 0.65 * tw) * 9.0 * smoothstep(0.2, 0.5, d);

    // Under it the table: oiled boards, wet where the snow has been wiped.
    let bd = board(p);
    let gx = p.x + bd.y * 3.7;
    let ring2 = sin((p.y * 190.0 + 5.0 * gnoise(vec2f(gx * 2.6, p.y * 16.0))) * 1.5) * 0.5 + 0.5;
    let grain = gnoise(vec2f(gx * 16.0, p.y * 900.0)) * 0.45 + ring2 * 0.40 + gnoise(vec2f(gx * 3.0, p.y * 60.0)) * 0.3;
    var wood = mix(vec3f(0.17, 0.092, 0.050), vec3f(0.47, 0.285, 0.155), grain) * (0.8 + 0.4 * ghash(vec2f(bd.y, 2.0)));
    wood *= mix(0.12, 1.0, smoothstep(0.0012, 0.0045, bd.x));
    let wn = normalize(vec3f(clump.x * 0.12, 1.0, clump.y * 0.12));
    let wet = pow(max(dot(wn, h), 0.0), 160.0) * 1.6 * vis;
    let woodCol = wood * (sun * max(L.y, 0.0) * vis * 1.3 + SKYC * 0.55 * ao) + sun * wet * 0.5 + SKYC * 0.05;
    // The last grains cling on.
    let film = smoothstep(0.05, 0.24, d + 0.10 * (gnoise(p * 620.0) - 0.4));
    col = mix(mix(woodCol, snow, film), leafCol.rgb, leafCol.a);

    // Haze of light toward the sun, over the far part of the table.
    col += SUNC * 0.12 * smoothstep(0.7, 1.7, b) * (0.3 + through);
  }

  // The far edge lies just past the sharp zone, so it melts into the garden
  // over a few pixels instead of being cut out against it.
  let te = (AREA.y + 0.035 - ro.z) / rd.z;
  let pe = ro + rd * te;
  let gap = (pe.y - heightAt(pe.xz)) / te;
  let blur = 0.0042;
  if (abs(gap) < blur) {
    let k = smoothstep(blur, -blur, gap);
    let lit0 = textureSampleLevel(shade, samp, toUv(pe.xz), 0.0).r;
    let rim = vec3f(0.94, 0.955, 0.98) * (sun * 0.42 * lit0 + SKYC * 0.62) + sun * vec3f(1.0, 0.72, 0.50) * 0.12 * lit0 + SUNC * 0.05;
    let table = mix(rim, col, select(0.0, smoothstep(0.0, -blur, gap), met));
    col = mix(garden(rd), table, k);
  }

  // The sprig: twigs lying just over the snow, then the berries on them.
  let near2 = length((ro + rd * ((TWIG_Y + DEEP - ro.y) / rd.y)).xz - view.sprig.xy);
  let close = near2 < view.sprig.z + 0.08;
  for (var i = 0; i < 8; i++) {
    if (!close) { break; }
    let t = view.twig[i];
    let bow = 0.004 * f32(i % 3);
    let a3 = vec3f(t.x, TWIG_Y + DEEP - 0.002 + bow, t.y);
    let b3 = vec3f(t.z, TWIG_Y + DEEP + 0.004 - bow, t.w);
    let k = raySeg(ro, rd, a3, b3);
    let main = i < 3;
    // Knuckled where buds sit, thinner toward its tip.
    let thick = select(mix(0.0026, 0.0014, k.z), mix(0.0050, 0.0036, k.z), main) * (1.0 + 0.30 * smoothstep(0.80, 1.0, cos(k.z * 25.0 + f32(i))));
    let wpx = k.y * view.eye.w;
    let tc = clamp(0.5 - (k.x - thick) / wpx, 0.0, 1.0);
    if (tc <= 0.0) { continue; }
    let q = ro + rd * k.y;
    let ax = normalize(b3 - a3);
    let side = q - (a3 + (b3 - a3) * k.z);
    let off = clamp(k.x / thick, 0.0, 1.0);
    let n = normalize(side / max(k.x, 1e-6) * off - (rd - ax * dot(rd, ax)) * sqrt(1.0 - off * off));
    let grain = gnoise(vec2f(k.z * 60.0, off * 3.0 * sign(side.y) + f32(i) * 5.0));
    let bark = mix(vec3f(0.085, 0.040, 0.028), vec3f(0.24, 0.125, 0.080), grain);
    var c = bark * (sun * (max(dot(n, L), 0.0) + 0.10) + SKYC * (0.35 + 0.35 * n.y));
    let cap = smoothstep(0.62, 0.80, n.y + 0.55 * (gnoise(vec2f(k.z * 14.0, f32(i))) - 0.5));
    c = mix(c, vec3f(0.94, 0.955, 0.98) * (sun * (max(dot(n, L), 0.0) * 0.7 + 0.2) + SKYC * 0.7), cap);
    col = mix(col, c, tc);
  }
  var best = 1e3;
  for (var i = 0; i < 12; i++) {
    if (!close) { break; }
    let bc = view.berry[i];
    let oc = bc.xyz - ro;
    let tca = dot(oc, rd);
    let off = length(oc - rd * tca);
    let w = tca * view.eye.w;
    let cov = clamp(0.5 - (off - bc.w) / w, 0.0, 1.0);
    if (cov <= 0.0 || tca > best) { continue; }
    let half2 = sqrt(max(bc.w * bc.w - off * off, 0.0));
    let q = ro + rd * (tca - half2);
    let n = normalize(q - bc.xyz);
    let h0 = ghash(vec2f(f32(i), 3.0));
    let skin = mix(vec3f(0.30, 0.004, 0.012), vec3f(0.86, 0.085, 0.012), h0);
    let ndl = max(dot(n, L), 0.0);
    let glowR = pow(max(dot(rd, L), 0.0), 2.0) * 0.35;
    // Ripeness and bloom vary over the skin; light bleeds a little past its edge.
    let soak = max((dot(n, L) + 0.35) / 1.35, 0.0);
    let bloomS = 0.80 + 0.40 * gnoise(q.xz * 260.0 + q.y * 190.0 + h0 * 30.0);
    var c = skin * bloomS * (sun * (mix(ndl, soak * soak, 0.5) * 0.80 + glowR) + SKYC * (0.35 + 0.35 * n.y) + vec3f(0.55, 0.62, 0.80) * max(-n.y, 0.0) * 0.6);
    let rr = reflect(rd, n);
    let fres = 0.04 + 0.6 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
    c += fres * mix(vec3f(0.75, 0.80, 0.92), vec3f(0.45, 0.60, 0.95), smoothstep(-0.2, 0.6, rr.y));
    c += sun * pow(max(dot(rr, L), 0.0), 220.0) * 5.0;
    // The dark crown at the end of each berry.
    let axis = normalize(vec3f(1.6 * h0 - 0.8, 0.10 - 0.5 * fract(h0 * 7.0), 0.55));
    let crown = dot(n, axis);
    c *= 1.0 - 0.70 * smoothstep(0.982, 0.994, crown + 0.006 * sin(atan2(n.x - axis.x, n.y - axis.y) * 5.0));
    // The window of sky in the wet skin.
    c += vec3f(0.55, 0.66, 0.90) * 0.22 * smoothstep(0.35, 0.75, rr.y) * smoothstep(0.98, 0.80, rr.y);
    // A cap of snow.
    let cap = smoothstep(0.66, 0.74, n.y + 0.22 * (gnoise(q.xz * 420.0) - 0.5) - 0.12 * h0);
    c = mix(c, vec3f(0.94, 0.955, 0.98) * (sun * (ndl * 0.7 + 0.22) + SKYC * 0.72), cap);
    col = mix(col, c, cov);
    if (cov > 0.5) { best = tca; }
  }

  // Falling flakes: soft discs, larger and fainter the nearer they are.
  let sp = vec2f(uv.x * view.res.x / view.res.y, 1.0 - uv.y);
  for (var i = 0; i < 48; i++) {
    let f = view.flake[i];
    if (f.w <= 0.0) { continue; }
    let d = length(sp - f.xy);
    if (d > f.z * 1.4) { continue; }
    let k = smoothstep(f.z * 1.25, f.z * 0.55, d) * f.w;
    col = mix(col, vec3f(1.05, 0.98, 0.95) * (0.75 + 0.3 * SUNC), k);
  }

  let c2 = (uv - 0.5) * vec2f(1.0, 0.9);
  col *= 1.0 - 0.55 * dot(c2, c2);
  var outc = pow(filmic(col * 0.55), vec3f(1.0 / 2.2));
  outc += (ghash(uv * view.res) - 0.5) / 255.0;
  return vec4f(outc, 1.0);
}

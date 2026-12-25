// The sky, shown: a wide nebula with its dust and stars, a sun with a boiling
// face and streamers, a ringed giant and a small blue world lit by it, the
// long exposure of every comet's path, and the comets themselves, their tails
// always blown straight away from the sun. While you aim, the band you are
// pulling and a dotted line of where the throw will go.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21, rot2 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  aim: vec4f,                  // anchor xy, pointer xy (board units)
  aimOn: vec4f,                // aiming 0..1, exposure, _, _
  mass: array<vec4f, 3>,       // xy, strength, radius: sun, giant, world
  head: array<vec4f, 12>,      // xy, brightness, palette index
  path: array<vec4f, 20>,      // predicted path, two points per entry
}
@group(0) @binding(0) var plate: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;
@group(0) @binding(3) var sky: texture_2d<f32>;

fn palette(i: f32) -> vec3f {
  let k = i32(i) % 5;
  if (k == 0) { return vec3f(0.35, 0.8, 1.0); }
  if (k == 1) { return vec3f(1.0, 0.42, 0.7); }
  if (k == 2) { return vec3f(1.0, 0.74, 0.35); }
  if (k == 3) { return vec3f(0.6, 1.0, 0.7); }
  return vec3f(0.72, 0.55, 1.0);
}

fn segD(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0);
  return length(p - a - ba * h);
}

const TURN = mat2x2f(0.8, 0.6, -0.6, 0.8);

fn cloud(p0: vec2f, oct: i32) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < oct; i++) {
    s += a * simplex2d(p);
    p = TURN * p * 2.03 + 11.7;
    a *= 0.52;
  }
  return s;
}

fn stars(x: vec2f, scale: f32, dens: f32, px: f32) -> vec3f {
  let g = x * scale;
  let id = floor(g);
  let h = vec2f(hash21(id + scale), hash21(id * 1.31 + scale + 9.7));
  // Strewn in drifts, with thin places between.
  let drift = 0.30 + 1.15 * smoothstep(-0.55, 0.75, simplex2d(id / scale * 2.4 + 5.0));
  if (hash21(id * 1.7 + scale * 0.3) > dens * drift) { return vec3f(0.0); }
  let off = length(fract(g) - 0.24 - 0.52 * h);
  let d = off / scale;
  // A few bright ones among many faint, and none cut off by its cell.
  let mag = pow(hash21(id * 2.3 + scale) * 0.97 + 0.03, 11.0) * 1.7 * (1.0 - smoothstep(0.12, 0.24, off));
  let tint = mix(vec3f(1.0, 0.72, 0.48), vec3f(0.62, 0.80, 1.0), h.y);
  let tw = 0.85 + 0.15 * sin(view.time * (1.0 + 2.0 * h.y) + h.x * 40.0);
  return tint * tw * mag * (1.9 * exp(-d * d / (px * px * 0.8)) + 0.10 * exp(-d / (px * 3.5)));
}

/// The part of a ball toward the viewer: normal, or z < 0 outside it.
fn ball(d: vec2f, r: f32) -> vec3f {
  let q = d / r;
  let k = 1.0 - dot(q, q);
  return vec3f(q, select(-1.0, sqrt(max(k, 0.0)), k > 0.0));
}

fn filmic(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let t = view.time;
  let sun = view.mass[0].xy;
  let sr = view.mass[0].w;

  var col = textureSampleLevel(sky, samp, uv, 0.0).rgb;
  col += stars(x, 37.0, 0.30, px) + stars(TURN * x + 3.3, 15.0, 0.30, px) * 2.0 + stars(TURN * TURN * x + 8.1, 78.0, 0.5, px) * 0.55;

  // The sun's glow and its streamers.
  let sd = x - sun;
  let sl = length(sd);
  let sa = atan2(sd.y, sd.x);
  let dirn = sd / max(sl, 1e-5);
  let ray = 0.5 + 0.5 * simplex2d(dirn * 2.2 + vec2f(t * 0.03, 0.0)) * 0.7 + 0.3 * simplex2d(dirn * 6.5 - vec2f(0.0, t * 0.05));
  let fall = max(sl - sr * 0.92, 0.0) / sr;
  // The gas behind sinks back a little, so the sun and the comets carry the light.
  col *= 0.62;
  col += vec3f(1.0, 0.50, 0.20) * (1.8 * exp(-fall * 2.6) * (0.45 + ray) + 0.30 * exp(-fall * 0.62) * (0.35 + 0.9 * ray) + 0.035 * exp(-fall * 0.14));

  // The exposure.
  let L = textureSampleLevel(plate, samp, uv, 0.0).rgb * view.aimOn.y;
  let lum = max(max(L.r, L.g), L.b);
  col += mix(L * 0.62, vec3f(lum) * 0.8, smoothstep(1.2, 5.0, lum) * 0.5);

  // The sun's face: granules drifting on a ball, dark spots, a cooler limb.
  let sb = ball(sd, sr);
  // Its rim is not a line: short flames stand on it, and the light swells out
  // past them.
  let flame = simplex2d(dirn * 9.0 + vec2f(t * 0.11, sl / sr * 1.5)) * 0.6 + simplex2d(dirn * 23.0 - vec2f(t * 0.17, sl / sr * 3.0 - t * 0.3)) * 0.4;
  let spike = max(sl / sr - 0.985, 0.0) / (0.045 + 0.055 * max(flame + 0.25, 0.0));
  col += vec3f(2.6, 0.72, 0.10) * exp(-spike * spike * 1.6 - spike * 0.6) * 1.1;
  let sEdge = smoothstep(sr * 1.01 + px, sr * 0.90 - px, sl);
  if (sEdge > 0.0) {
    let z = max(sb.z, 0.05);
    let sp = sb.xy / (0.55 + 0.45 * z);
    let g = cloud(sp * 3.2 + vec2f(t * 0.05, t * 0.02), 3);
    // Granules, fine and small, that melt into one glow where the ball turns
    // away or the screen is too coarse for them.
    let fine = 1.0 - smoothstep(0.10, 0.40, px / sr * 15.0 / z);
    let cell = simplex2d(sp * 13.0 + g * 1.4 + vec2f(-t * 0.06, t * 0.09)) * 0.6 + 0.4 * simplex2d(sp * 29.0 - g * 2.0) * fine;
    let grit = simplex2d(sp * 19.0 + g * 2.0 - vec2f(t * 0.12, t * 0.05)) * fine;
    let spot = smoothstep(0.30, 0.55, simplex2d(sp * 2.3 + vec2f(t * 0.02, 4.0)));
    // White hot straight on, orange where we look along the surface.
    var f = mix(vec3f(2.4, 1.05, 0.30), vec3f(3.6, 1.9, 0.62), smoothstep(0.02, 0.35, z));
    f = mix(f, vec3f(4.9, 3.0, 1.25), smoothstep(0.30, 0.92, z));
    f *= 0.90 + 0.13 * cell + 0.20 * g + 0.30 * grit;
    f = mix(f, f * vec3f(0.42, 0.24, 0.12), spot * spot * 0.65 * smoothstep(0.15, 0.5, z));
    col = mix(col, f, sEdge);
  }

  // The giant, its ring passing behind and before it.
  {
    let m = view.mass[1];
    let d = x - m.xy;
    let l = length(d);
    let toSun = normalize(vec3f(normalize(sun - m.xy), 0.42));
    let tiltR = rot2(0.42);
    let q = tiltR * d;
    let rr = length(vec2f(q.x, q.y / 0.26)) / m.w;
    let cover = smoothstep(m.w + px, m.w - px, l);
    // Rings: many fine grooves and one dark gap; the ball's shade crosses them.
    let rw = px / m.w * 2.0;
    var ring = smoothstep(1.32 - rw, 1.32 + rw, rr) * smoothstep(2.22 + rw, 2.22 - rw, rr);
    ring *= 0.55 + 0.30 * simplex2d(vec2f(rr * 5.0, 2.0)) + 0.18 * simplex2d(vec2f(rr * 14.0, 5.0)) * (1.0 - smoothstep(0.02, 0.06, rw));
    ring *= 1.0 - 0.9 * exp(-pow((rr - 1.86) / 0.045, 2.0));
    let anti = -normalize(sun - m.xy);
    let lane = abs(d.x * anti.y - d.y * anti.x);
    let shade = 1.0 - 0.92 * smoothstep(m.w * 1.02, m.w * 0.86, lane) * smoothstep(-0.3, 0.7, dot(d, anti) / m.w);
    let front = step(q.y, 0.0);
    let ringC = vec3f(0.92, 0.74, 0.52) * 0.85 * shade;
    col = mix(col, ringC, clamp(ring, 0.0, 1.0) * 0.86 * (1.0 - front));
    if (cover > 0.0) {
      let n = ball(d, m.w * 1.002);
      let nz = max(n.z, 0.02);
      let b = tiltR * n.xy;
      let lat = b.y;
      let lon = b.x / (0.4 + 0.6 * nz) + t * 0.035;
      let swirl = simplex2d(vec2f(lon * 2.2, lat * 7.0)) * 0.055 + simplex2d(vec2f(lon * 5.5, lat * 17.0)) * 0.022;
      let bands = 0.5 + 0.5 * sin((lat + swirl) * 17.0 + 1.6 * sin((lat + swirl) * 6.0));
      var c = mix(vec3f(0.60, 0.27, 0.115), vec3f(0.95, 0.74, 0.50), bands);
      c = mix(c, vec3f(0.36, 0.42, 0.52), smoothstep(0.55, 0.95, abs(lat)) * 0.7);
      let eye = length(vec2f((b.x - 0.30) * 1.0, (lat + 0.30) * 2.2)) / 0.20;
      c = mix(c, vec3f(0.78, 0.22, 0.10), smoothstep(1.0, 0.55, eye) * 0.8);
      let nd = dot(vec3f(n.xy, nz), toSun);
      // The ring's shadow falls across the belly.
      let rs = 1.0 - 0.55 * exp(-pow((lat + 0.10) / 0.07, 2.0)) * step(0.0, nd);
      c *= (smoothstep(-0.08, 0.9, nd) * 1.75 * rs + 0.012);
      c += vec3f(1.0, 0.62, 0.34) * pow(1.0 - nz, 3.0) * smoothstep(-0.1, 0.5, nd) * 0.55;
      col = mix(col, c, cover);
    }
    col = mix(col, ringC * 1.1, clamp(ring, 0.0, 1.0) * 0.92 * front);
  }

  // The small world: sea, land and cloud under a thin blue air.
  {
    let m = view.mass[2];
    let d = x - m.xy;
    let l = length(d);
    let toSun = normalize(vec3f(normalize(sun - m.xy), 0.42));
    let air = exp(-max(l - m.w, 0.0) / (m.w * 0.10)) * smoothstep(-0.55, 0.6, dot(d / max(l, 1e-5), toSun.xy));
    col += vec3f(0.16, 0.48, 1.0) * air * 0.85 * step(m.w, l);
    let cover = smoothstep(m.w + px, m.w - px, l);
    if (cover > 0.0) {
      let n = ball(d, m.w * 1.002);
      let nz = max(n.z, 0.02);
      let s = n.xy / (0.45 + 0.55 * nz) + vec2f(t * 0.03, 0.0);
      let land = cloud(s * 1.05 + 2.0, 2);
      let wx = cloud(s * vec2f(1.3, 2.0) + vec2f(t * 0.012, 9.0) + land * 0.35, 2);
      var c = mix(vec3f(0.010, 0.060, 0.170), vec3f(0.030, 0.19, 0.27), smoothstep(-0.25, 0.05, land));
      c = mix(c, mix(vec3f(0.10, 0.17, 0.055), vec3f(0.40, 0.27, 0.13), smoothstep(0.08, 0.4, land)), smoothstep(-0.05, 0.22, land));
      c = mix(c, vec3f(0.80, 0.86, 0.90), smoothstep(-0.1, 0.7, wx) * 0.8);
      let nn = vec3f(n.xy, nz);
      let nd = dot(nn, toSun);
      c *= smoothstep(-0.06, 0.85, nd) * 2.0 + 0.008;
      c += vec3f(1.0, 0.8, 0.55) * pow(max(dot(nn, normalize(toSun + vec3f(0.0, 0.0, 1.0))), 0.0), 60.0) * 0.8 * smoothstep(0.04, -0.05, land);
      c += vec3f(0.16, 0.46, 1.0) * pow(1.0 - nz, 2.2) * smoothstep(-0.15, 0.5, nd) * 1.15;
      col = mix(col, c, cover);
    }
  }

  // The comets: a hard nucleus in a green-white coma, a broad curved tail of
  // dust and a straight one of ions, both blown off by the sun.
  for (var i = 0; i < 12; i++) {
    let h = view.head[i];
    if (h.z <= 0.0) { continue; }
    let d = x - h.xy;
    let l = length(d);
    if (l > 0.55) { continue; }
    let off = h.xy - sun;
    let far = length(off);
    let a = off / max(far, 1e-4);
    let u = dot(d, a);
    let v = d.x * a.y - d.y * a.x;
    let pc = palette(h.w);
    let heat = clamp(0.24 / (far + 0.06), 0.35, 1.8);
    // Both tails are gone well before the edge of the patch they are drawn in.
    let len = 0.135 * heat + 0.04;
    let gone = 1.0 - smoothstep(0.30, 0.54, l);
    if (u > -0.004) {
      let k = max(u, 0.0) / len;
      let wd = 0.0026 + 0.020 * k * heat;
      let fil = 0.72 + 0.28 * simplex2d(vec2f(v / wd * 1.6, k * 1.4 - t * 0.9 + f32(i)));
      col += pc * exp(-k * 1.9) * exp(-v * v / (wd * wd)) * 1.05 * heat * h.z * fil * gone;
      let bow = v - 0.42 * k * k * len * 0.35;
      let wd2 = 0.0016 + 0.0045 * k;
      col += mix(pc, vec3f(0.8, 0.95, 1.0), 0.6) * exp(-k * 1.2) * exp(-bow * bow / (wd2 * wd2)) * 0.95 * heat * h.z * gone;
    }
    col += (vec3f(4.0) * exp(-d.x * d.x / (px * px * 6.0) - d.y * d.y / (px * px * 6.0)) + mix(pc, vec3f(1.0), 0.45) * (1.6 * exp(-l * l / 0.000050) + 0.34 * exp(-l / 0.013))) * h.z * (0.6 + 0.4 * heat);
  }

  // Aiming: the band from where you pressed to the pointer, and the
  // predicted path as dots that fade with time.
  let aimK = view.aimOn.x;
  if (aimK > 0.0) {
    let ab = view.aim.zw - view.aim.xy;
    let al = max(length(ab), 1e-4);
    let along = clamp(dot(x - view.aim.xy, ab) / (al * al), 0.0, 1.0);
    let band = segD(x, view.aim.xy, view.aim.zw);
    // It thins as it stretches.
    let bw = mix(0.0024, 0.0012, clamp(al / 0.35, 0.0, 1.0));
    let beam = mix(vec3f(1.0, 1.1, 1.3), vec3f(1.5, 0.50, 0.16), along) * mix(1.0, 0.35, along);
    col += beam * (exp(-band * band / (bw * bw)) * 1.3 + exp(-band / 0.007) * 0.35) * aimK;
    let gl = length(x - view.aim.zw);
    col += vec3f(1.5, 0.55, 0.20) * (exp(-gl * gl / 0.000030) + 0.4 * exp(-gl / 0.012)) * aimK;
    let ad = length(x - view.aim.xy);
    col += vec3f(3.0) * exp(-ad * ad / 0.000022) * aimK + vec3f(0.5, 0.6, 0.7) * exp(-ad / 0.012) * aimK;
    for (var i = 0; i < 20; i++) {
      let e = view.path[i];
      let k = f32(i) / 20.0;
      let d0 = length(x - e.xy);
      let d1 = length(x - e.zw);
      let r = max(mix(0.0030, 0.0014, k), px);
      let dots = exp(-d0 * d0 / (r * r)) + exp(-d1 * d1 / (r * r)) + 0.16 * (exp(-d0 / (r * 2.5)) + exp(-d1 / (r * 2.5)));
      col += vec3f(1.2, 1.3, 1.5) * dots * (1.0 - k * 0.85) * aimK;
    }
  }

  let ev = uv * (1.0 - uv);
  col *= mix(0.55, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.3));
  col = pow(filmic(col), vec3f(1.0 / 2.2));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// The lido in the sun: pale stone with a palm's shadow on it, a rounded coping,
// and deep blue water with a rubber ring adrift. The look through a pixel is
// followed down to the water, bent, and followed on to the tiles, so the wall
// and floor swim as they should; the light on them comes from light.wgsl.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  time: f32,
  sun: f32,        // strength of the threads of light
  eye: vec4f,      // the camera over the pool, and its focal length
  fwd: vec4f,      // where it looks; where that lands across the screen
  right: vec4f,    // screen right in the pool's axes; where the look lands down the screen
  field: vec4f,    // the patch of water that is simulated: middle and size
  ring: vec4f,     // the rubber ring: where, how high it rides, its turn
  tilt: vec4f,     // how it leans, across and along; depth of the pool; lane's middle
}
@group(0) @binding(0) var slope: texture_2d<f32>;
@group(0) @binding(1) var light: texture_2d<f32>;
@group(0) @binding(2) var samp: sampler;
@group(0) @binding(3) var<uniform> view: View;

// Axes: x runs from the wall out over the water, z along the wall, y up.
/// Toward the sun, high over the deck.
const SUN: vec3f = vec3f(-0.420, 0.840, -0.343);
/// The same light once it is in the water.
const DEEP: vec3f = vec3f(-0.316, 0.914, -0.258);
const TILE: f32 = 0.062;
const MAJOR: f32 = 0.42;
const MINOR: f32 = 0.135;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  return 0.52 * vnoise(p) + 0.28 * vnoise(p * 2.13 + 7.1) + 0.14 * vnoise(p * 4.37 - 3.3) + 0.06 * vnoise(p * 9.1 + 2.0);
}
fn fieldUv(p: vec2f) -> vec2f { return (p - view.field.xy) / view.field.z + 0.5; }

/// Shade of a palm standing behind the camera: fronds of long leaflets, swaying.
fn palm(p: vec2f) -> f32 {
  var shade = 0.0;
  for (var i = 0; i < 4; i++) {
    let f = f32(i);
    let sway = 0.05 * sin(view.time * (0.55 + 0.1 * f) + f * 2.0) + 0.02 * sin(view.time * 1.7 + f);
    let a = -0.15 + f * 0.40 + sway;
    let q0 = p - select(vec2f(-2.05, -1.75), vec2f(-3.55, -2.75), view.res.x >= view.res.y);
    var q = vec2f(q0.x * cos(a) + q0.y * sin(a), -q0.x * sin(a) + q0.y * cos(a));
    let long = 3.3 - 0.35 * abs(f - 1.4);
    let u = clamp(q.x / long, 0.0, 1.0);
    // The rib bends down under its own weight.
    q.y -= 0.42 * u * u * (1.0 - 0.3 * f);
    // Leaflets sweep forward and droop at their ends, none spaced quite alike.
    let along = q.x - abs(q.y) * 0.72 - q.y * q.y * (0.55 + 0.5 * u) + 0.05 * (vnoise(vec2f(q.x * 5.0, abs(q.y) * 1.5 + f * 7.0 + sign(q.y))) - 0.5);
    let k = along / 0.118;
    let id = floor(k);
    let reach = 0.62 * sin(clamp(along / long, 0.0, 1.0) * 2.7 + 0.35) * (0.52 + 0.70 * hash21(vec2f(id, f + sign(q.y))));
    let v = abs(q.y) / max(reach, 0.01);
    // The higher a leaf hangs the softer its shade.
    let high = 0.10 + 0.34 * u + 0.22 * v;
    let slim = 0.30 + 0.12 * hash21(vec2f(id, f + 3.0));
    let leaf = (1.0 - 0.35 * high) * smoothstep(slim + high * 0.5, slim - high * 0.5, abs(fract(k) - 0.5) + 0.24 * v * v) * smoothstep(1.05, 0.62, v) * step(0.0, along) * step(along, long);
    let stem = 0.030 * (1.0 - 0.85 * u);
    let rib = smoothstep(stem + 0.012, stem - 0.008, abs(q.y)) * smoothstep(1.0, 0.86, u) * step(0.0, q.x) * step(q.x, long);
    shade = max(shade, max(leaf, rib));
  }
  return shade;
}

/// The ring's own space, and its distance.
fn toRing(p: vec3f) -> vec3f {
  let q = p - vec3f(view.ring.x, view.ring.z, view.ring.y);
  return vec3f(q.x, q.y - q.x * view.tilt.x - q.z * view.tilt.y, q.z);
}
fn torus(p: vec3f) -> f32 { return length(vec2f(length(p.xz) - MAJOR, p.y)) - MINOR; }

/// How much sun a point misses because the ring is in the way.
fn ringShade(p: vec2f, soft: f32) -> f32 {
  let d = abs(length(p - view.ring.xy) - MAJOR) - MINOR;
  return smoothstep(soft, -soft, d);
}

/// Vinyl in fat stripes, coral and white, with a welded seam round the inside.
fn vinyl(q: vec3f, n0: vec3f, rd: vec3f, sun: f32) -> vec3f {
  let a = atan2(q.z, q.x) + view.ring.w;
  // Soft vinyl is never quite tight: it puckers toward the welds.
  let inner = smoothstep(0.02, 0.12, length(q.xz) - MAJOR + MINOR);
  let pucker = (vnoise(vec2f(a * 13.0, q.y * 9.0)) - 0.5) * 0.10 + sin(a * 46.0 + 3.0 * vnoise(vec2f(a * 5.0, 1.0))) * 0.13 * (1.0 - inner);
  let n = normalize(n0 + vec3f(-sin(a - view.ring.w), 0.0, cos(a - view.ring.w)) * pucker);
  let k = a / 6.2831853 * 12.0;
  let f = abs(fract(k) - 0.5);
  let red = smoothstep(0.235, 0.265, f) * 1.0;
  var c = mix(vec3f(0.88, 0.86, 0.80), vec3f(0.90, 0.085, 0.060), red * step(fract(k * 0.5), 0.5) + red * step(0.5, fract(k * 0.5)));
  let seam = abs(length(q.xz) - MAJOR + MINOR * 0.96);
  c *= 1.0 - 0.35 * smoothstep(0.012, 0.004, seam);
  let dif = max(dot(n, SUN), 0.0);
  // Thin and full of air: light comes through from the far side.
  let through = pow(clamp(1.0 - abs(dot(n, SUN)), 0.0, 1.0), 2.0) * 0.18;
  let sky = 0.5 + 0.5 * n.y;
  var o = c * (vec3f(1.0, 0.95, 0.86) * (dif * 2.1 * sun + through) + vec3f(0.34, 0.50, 0.66) * sky * 0.80 + vec3f(0.05, 0.42, 0.50) * (1.0 - sky) * 0.95);
  let r = reflect(rd, n);
  let fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  o += (vec3f(0.55, 0.75, 1.0) * (0.35 + 0.5 * smoothstep(0.0, 0.8, r.y))) * fres * 0.9;
  o += vec3f(1.0, 0.97, 0.90) * smoothstep(0.985, 0.996, dot(r, SUN)) * 5.0 * sun;
  // Wrinkles where it is pinched at the welds.
  return o * (0.95 + 0.08 * sin(a * 70.0) * smoothstep(0.05, 0.0, seam));
}

/// Mosaic on the floor and walls: small glass tiles, each fired its own blue.
fn mosaic(p: vec2f, px: f32, line: f32) -> vec3f {
  let k = p / TILE;
  let id = floor(k);
  let f = fract(k);
  let e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * TILE;
  let h = hash21(id + 0.5);
  var c = mix(vec3f(0.50, 0.80, 0.86), vec3f(0.70, 0.92, 0.94), h);
  c = mix(c, vec3f(0.27, 0.63, 0.80), step(0.86, hash21(id + 9.1)));
  c = mix(c, vec3f(0.018, 0.050, 0.180) * (0.8 + 0.6 * h), line);
  // Fine joints vanish before they can shimmer.
  let w = 0.0038;
  let grout = clamp((w + px * 0.5 - e) / px, 0.0, 1.0) * min(1.0, 2.0 * w / px + 0.15);
  return mix(c, vec3f(0.62, 0.74, 0.76) * (1.0 - 0.35 * line), grout * 0.75);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.res.x / max(view.res.y, 1.0);
  let fwd = view.fwd.xyz;
  let right = view.right.xyz;
  let up = cross(right, fwd);
  let rd = normalize(fwd * view.eye.w + right * (uv.x - view.fwd.w) * aspect + up * (view.right.w - uv.y));
  let ro = view.eye.xyz;
  let t0 = -ro.y / rd.y;
  let p = ro + rd * t0;
  let px = t0 / (view.res.y * view.eye.w);
  let foot = px / max(-rd.y, 0.2);
  let sunlight = vec3f(1.0, 0.95, 0.85);
  let skylight = vec3f(0.36, 0.55, 0.85);
  let deep = view.tilt.z;

  var col = vec3f(0.0);
  let lip = 0.085;       // how far the coping overhangs and rounds over
  let level = 0.10;      // the water stands this far below the deck
  // The deck is a little higher than the water: meet it first.
  let tD = (level - ro.y) / rd.y;
  let d = ro + rd * tD;

  // Water. Its slope bends the look; small capillary ripples only bend the sky.
  let ws = textureSampleLevel(slope, samp, fieldUv(p.xz), 0.0).rgb;
  if (d.x > 0.0) {
    let n = normalize(vec3f(-ws.x, 1.0, -ws.y));
    var into = refract(rd, n, 0.752);
    if (dot(into, into) < 0.5) { into = rd; }
    // On to the floor, or to the wall under the coping if that comes first.
    var tt = deep / max(-into.y, 0.05);
    var hit = p + into * tt;
    var wall = false;
    if (hit.x < 0.0) {
      wall = true;
      tt = p.x / max(-into.x, 1e-4);
      hit = p + into * tt;
    }
    // Where the sunlight that reaches this point came through the surface.
    let up1 = -hit.y / DEEP.y;
    let gate = hit.xz + DEEP.xz * up1;
    var sun = 0.0;
    // Colours part a little on the way down, so the threads have warm and cool sides.
    let base = hit.xz + DEEP.xz * deep * 0.0;
    let spread = vec2f(0.006, 0.004);
    let g0 = fieldUv(gate);
    let thread = vec3f(
      textureSampleLevel(light, samp, g0 + spread / view.field.z, 0.0).r,
      textureSampleLevel(light, samp, g0, 0.0).r,
      textureSampleLevel(light, samp, g0 - spread / view.field.z, 0.0).r);
    // The coping shades a band of the floor, the ring a hoop of it.
    let edge = smoothstep(0.02, 0.16, gate.x) * (1.0 - 0.85 * ringShade(gate, 0.05 + 0.03 * up1));
    let caustic = mix(vec3f(1.0), pow(max(thread, vec3f(0.0)), vec3f(1.7)), clamp(view.sun, 0.0, 1.8) * mix(0.35, 1.0, clamp(-hit.y / deep, 0.0, 1.0)));
    let along = hit.z - view.tilt.w;
    var tile = vec3f(0.0);
    var face = 1.0;
    if (wall) {
      // A dark band of tile at the waterline, then the same blue as the floor.
      let band = step(-hit.y, 0.19) * step(0.06, -hit.y);
      tile = mosaic(vec2f(hit.z, hit.y), foot, band);
      face = 0.42;
      sun = 0.30;
    } else {
      let ae = foot * 0.75;
      let lane = smoothstep(ae, -ae, abs(along) - TILE * 2.0) * smoothstep(-ae, ae, hit.x - TILE * 15.0);
      let bar = smoothstep(ae, -ae, abs(hit.x - TILE * 18.0) - TILE * 2.0) * smoothstep(ae, -ae, abs(along) - TILE * 8.0);
      tile = mosaic(vec2f(hit.x, along), foot, max(lane, bar));
      sun = 1.0;
      // It is dimmer in the corner where the floor meets the wall.
      face = 0.45 + 0.55 * smoothstep(0.0, 0.55, hit.x);
    }
    let path = tt + up1 * 0.9;
    let fade = exp(-path * vec3f(0.62, 0.075, 0.036) * 1.12);
    col = tile * (sunlight * caustic * edge * sun * 1.55 + skylight * 0.50 * face) * fade;
    // Light scattered back by the water itself.
    col += vec3f(0.004, 0.115, 0.170) * (1.0 - exp(-tt * 0.42)) * (0.55 + 0.45 * edge);

    // The surface: sky, a pale cloud, and the sun where a facet finds it.
    let tiny = vec2f(vnoise(p.xz * 21.0 + view.time * 1.3) - vnoise(p.xz * 21.0 - view.time * 1.1 + 4.0), vnoise(p.xz * 19.0 - view.time * 1.2 + 9.0) - vnoise(p.xz * 19.0 + view.time * 1.4)) * 0.045;
    let ns = normalize(vec3f(-ws.x - tiny.x, 1.0, -ws.y - tiny.y));
    let r = reflect(rd, ns);
    let fres = 0.02 + 0.98 * pow(1.0 - max(dot(ns, -rd), 0.0), 5.0);
    let cloud = smoothstep(0.42, 0.75, fbm(r.xz / max(r.y, 0.1) * 1.3 + 3.0));
    let sky = mix(vec3f(0.28, 0.52, 0.95), vec3f(1.25, 1.25, 1.22), cloud * 0.8);
    col = mix(col, sky, fres * 1.4);
    let glint = max(dot(r, SUN), 0.0);
    col += vec3f(1.0, 0.96, 0.88) * (smoothstep(0.9925, 0.9985, glint) * 5.0 + pow(glint, 70.0) * 0.10) * (1.0 - ringShade(p.xz, 0.04));
    // The ring and the coping stand mirrored in it, close in.
    let near = ringShade(p.xz - r.xz / max(r.y, 0.2) * 0.10, 0.06);
    col = mix(col, vec3f(0.62, 0.20, 0.17), near * fres * 3.0);
    // Water climbs the stone, and the shade under the lip is deep.
    col *= 1.0 - 0.55 * smoothstep(0.10, 0.0, p.x);
  }

  // Stone. The slab's edge rolls over toward the water.
  if (d.x <= foot * 2.0) {
    let q = d.xz;
    let sun0 = 1.0 - 0.86 * palm(q + vec2f(0.012 * vnoise(q * 9.0), 0.0));
    // Slabs of shell limestone laid in courses along the pool, each cut from its
    // own part of the bed.
    let course = floor((-q.x - lip * 3.4) / 0.62);
    let shift = q.y / 1.05 + 0.37 * course;
    let sid = vec2f(course, floor(shift));
    let sf = vec2f(fract((-q.x - lip * 3.4) / 0.62), fract(shift));
    let kerb = -q.x < lip * 3.4;
    let own = hash21(sid + 3.0);
    let bed = fbm(vec2f(q.x * 2.3 + own * 30.0, q.y * 6.5 + own * 9.0)) ;
    let shell = smoothstep(0.70, 0.86, vnoise(q * vec2f(63.0, 40.0) + own * 40.0)) * 0.8 + smoothstep(0.80, 0.92, vnoise(q * 150.0 + own * 20.0)) * 0.6;
    let grain = vnoise(q * 420.0) * smoothstep(0.004, 0.0015, foot);
    var stone = mix(vec3f(0.60, 0.485, 0.365), vec3f(0.72, 0.625, 0.505), bed) * (0.90 + 0.16 * own);
    stone *= 1.0 - 0.20 * shell;
    stone *= 0.95 + 0.10 * grain;
    var joint = 0.0;
    var nx = 0.0;
    if (kerb) {
      let kf = fract(q.y / 0.92 + 0.2);
      joint = smoothstep(0.005 + foot, 0.003, min(kf, 1.0 - kf) * 0.92);
      // Bullnose: flat on top, then round, turning away from the sun.
      let x = clamp((q.x + lip) / lip, 0.0, 1.0);
      nx = x * x * 1.6;
      joint = max(joint, smoothstep(0.004 + foot, 0.002, lip * 3.4 + q.x));
    } else {
      let e = min(min(sf.x, 1.0 - sf.x) * 0.62, min(sf.y, 1.0 - sf.y) * 1.05);
      joint = smoothstep(0.005 + foot, 0.0025, e);
      stone *= 1.0 - 0.10 * smoothstep(0.03, 0.0, e);
    }
    let bump = vec2f(vnoise(q * 38.0) - 0.5, vnoise(q * 38.0 + 7.0) - 0.5) * 0.10 + vec2f(vnoise(q * 130.0) - 0.5, vnoise(q * 130.0 + 7.0) - 0.5) * 0.12 * smoothstep(0.006, 0.002, foot);
    let n = normalize(vec3f(nx + bump.x, 1.0, bump.y));
    // Wet where people climb out: darker, and it shines.
    let splash = fbm(q * 2.6 + 40.0) + 0.50 * smoothstep(-0.75, 0.0, q.x) - 0.12;
    let wet = smoothstep(0.64, 0.80, splash);
    stone = mix(stone, stone * stone * vec3f(0.80, 0.78, 0.80), wet * 0.80);
    var c = stone * (sunlight * max(dot(n, SUN), 0.0) * 2.35 * sun0 + skylight * 0.40);
    // The pool throws its own restless light up on the kerb.
    let danced = textureSampleLevel(light, samp, fieldUv(vec2f(-q.x * 1.6 + 0.1, q.y)), 0.0).r;
    c += stone * vec3f(0.25, 0.70, 0.80) * 0.30 * max(danced - 0.75, 0.0) * exp(q.x * 5.0);
    c *= 1.0 - 0.62 * joint;
    let r = reflect(rd, normalize(vec3f(nx * 0.8 + bump.x * 0.15, 1.0, bump.y * 0.15)));
    c = mix(c, vec3f(0.45, 0.65, 0.98), wet * (0.03 + 0.30 * pow(1.0 - max(r.y, 0.0), 3.0)));
    c += sunlight * wet * smoothstep(0.90, 0.99, dot(r, SUN)) * 1.2 * sun0;
    col = mix(c, col, smoothstep(-foot, foot, d.x));
  }

  // The ring, wherever it rides: above the water in full sun, below it blue.
  let oc = ro - vec3f(view.ring.x, view.ring.z, view.ring.y);
  let bq = dot(oc, rd);
  let R = MAJOR + MINOR + 0.02;
  let disc = bq * bq - dot(oc, oc) + R * R;
  if (disc > 0.0) {
    var t = -bq - sqrt(disc);
    let out = -bq + sqrt(disc);
    var least = 1.0;
    var at = t;
    for (var i = 0; i < 40; i++) {
      let g = torus(toRing(ro + rd * t));
      if (g < least) { least = g; at = t; }
      if (g < 0.0008 || t > out) { break; }
      t += g * 0.9;
    }
    let cover = smoothstep(px * 1.0, -px * 0.2, least - 0.0008);
    if (cover > 0.0) {
      let w = ro + rd * at;
      let q = toRing(w);
      let c0 = normalize(vec3f(q.x, 0.0, q.z)) * MAJOR;
      let n = normalize(q - c0);
      var c = vinyl(q, n, rd, 1.0);
      let line = textureSampleLevel(slope, samp, fieldUv(w.xz), 0.0).b - 0.012;
      // Under the waterline it goes blue and dim; a bright meniscus marks the line.
      let below = smoothstep(line + 0.006, line - 0.006, w.y);
      c = mix(c, c * vec3f(0.10, 0.42, 0.52) + vec3f(0.0, 0.05, 0.08), below);
      c += vec3f(0.65, 0.80, 0.85) * exp(-pow((w.y - line) / 0.006, 2.0)) * 0.35;
      c *= 1.0 - 0.25 * smoothstep(0.05, 0.0, w.y - line) * (1.0 - below);
      col = mix(col, c, cover);
    }
  }

  // Quieter toward the lower left, where the title sits.
  col *= 1.0 - 0.10 * smoothstep(0.9, 0.2, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 0.72), vec3f(1.0 / 1.75));
  col *= 1.0 - 0.20 * smoothstep(0.55, 1.15, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

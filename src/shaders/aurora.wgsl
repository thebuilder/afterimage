// Aurora Veil: curtains of light marched up through the high air, over a ridge
// of snow peaks and a still lake that carries them a second time.
import { centered, filmic, dither, hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  brightness: f32,
  drift: f32,
  fringe: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const LAYERS: i32 = 44;
/// Screen height of the waterline.
const SHORE: f32 = -0.215;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Seen from above, an aurora is a few long folded lines. This is how close a
/// point is to one, with the rays that stand along it. `wide` is the length one
/// step of the march covers, so no line is ever thinner than the march can see.
fn curtain(p: vec2f, t: f32, storm: f32, wide: f32) -> f32 {
  let fold = vec2f(vnoise(p * 0.62 + vec2f(t * 0.05, 3.0)), vnoise(p * 0.62 + vec2f(8.0, -t * 0.04))) - 0.5;
  let kink = vnoise(p * 2.3 + fold * 3.0 + vec2f(-t * 0.14, t * 0.05)) - 0.5;
  let q = p + fold * 2.1 + kink * (0.24 + 0.26 * storm);
  // Lines running roughly east to west, one behind the other.
  let thin = max(0.050, wide * 0.9);
  let a = abs(q.y - 1.15) / thin;
  let b = abs(q.y - 1.95) / (thin * 1.2);
  let c = abs(q.y - 3.30 + 0.35 * sin(q.x * 0.6)) / (thin * 2.0);
  let sheet = (0.85 * exp(-a) + exp(-b) + 0.95 * exp(-c)) * 0.050 / thin + 0.050 * exp(-b * thin * 1.3);
  // Rays: bright and dim posts along the curtain, sliding sideways.
  let fine = 1.0 - smoothstep(0.010, 0.050, wide);
  let ray = vnoise(vec2f(q.x * 5.0 + t * 0.30, 1.7)) * 0.42 + vnoise(vec2f(q.x * 14.0 - t * 0.45, 5.0)) * 0.33 +
    mix(0.5, vnoise(vec2f(q.x * 37.0 + t * 0.7, 9.0)), fine) * 0.25;
  let patchy = smoothstep(0.20, 0.66, vnoise(vec2f(p.x * 0.42 - t * 0.05, p.y * 0.55 + 4.0)) + storm * 0.45);
  return sheet * (0.10 + 3.3 * pow(ray, 3.0)) * (0.14 + 0.86 * patchy) * (1.0 + 1.5 * storm);
}

fn narrow() -> f32 {
  return 1.0 - smoothstep(0.6, 1.3, params.res.x / params.res.y);
}

/// Where the hand points, in the map of the high air.
fn aim() -> vec2f {
  let mp = centered(params.mouse, params.res);
  let md = normalize(vec3f(mp.x, max(mp.y - SHORE, 0.03), 0.92)) + vec3f(0.40 * narrow() * 0.8, 0.0, 0.0);
  return md.xz * (1.18 / (md.y + 0.16));
}

/// Light gathered along one ray through the shining layer.
fn aurora(rd: vec3f, jitter: f32, t: f32) -> vec3f {
  var acc = vec3f(0.0);
  if (rd.y < 0.02) { return acc; }
  let at = aim();
  // A tall screen turns a little to the right, where a curtain comes down
  // behind the peak.
  let turn = 0.40 * narrow();
  let low = mix(0.10, 0.34, params.fringe);
  let reach = length(rd.xz) / (rd.y + 0.16);
  for (var i = 0; i < LAYERS; i++) {
    let k = (f32(i) + jitter) / f32(LAYERS);
    let h = 1.0 + k * k * 0.78;
    let p = vec2f(rd.x + turn * rd.z, rd.z) * (h / (rd.y + 0.16));
    let d = p - at;
    let storm = params.hand.x * exp(-dot(d, d) * 1.3) * (0.70 + 0.80 * params.hand.y);
    let wide = reach * 1.56 * k / f32(LAYERS) + 0.004;
    let e = curtain(p, t, storm, wide);
    // Emission by altitude: a hard lower hem, oxygen green, then a long red and
    // violet top that thins out. A storm drives the light lower and pinker.
    let hem = smoothstep(0.0, 0.05, k);
    let green = vec3f(0.10, 1.00, 0.40) * exp(-pow((k - 0.10) / 0.22, 2.0));
    let teal = vec3f(0.05, 0.52, 0.72) * exp(-pow((k - 0.38) / 0.20, 2.0)) * 0.60;
    let violet = vec3f(0.62, 0.12, 0.80) * exp(-pow((k - 0.62) / 0.30, 2.0)) * low * 2.5;
    let pink = vec3f(1.0, 0.16, 0.42) * exp(-pow((k - 0.03) / 0.035, 2.0)) * (0.40 + 2.4 * storm);
    acc += (green + teal + violet + pink) * e * hem;
  }
  let edge = smoothstep(0.02, 0.12, rd.y);
  return acc * edge * 8.6 / f32(LAYERS) * params.brightness;
}

fn stars(rd: vec3f, t: f32) -> vec3f {
  let q = rd.xy / (rd.z + 0.35) * 105.0;
  let cell = floor(q);
  let h = hash21(cell);
  if (h < 0.86) { return vec3f(0.0); }
  let at = 0.3 + 0.4 * vec2f(hash21(cell + 5.1), hash21(cell + 9.3));
  let mag = pow(fract(h * 91.7), 9.0);
  let twinkle = 0.8 + 0.2 * sin(t * (1.5 + h * 3.0) + h * 90.0);
  // Never smaller than a pixel and a half, or a star is a square.
  let size = max(0.16 + 0.20 * mag, 105.0 * 1.35 / (params.res.y * 1.2));
  let off = length(fract(q) - at) / size;
  let core = exp(-off * off * 3.2) + 0.22 * mag * exp(-off * 1.7);
  return core * smoothstep(1.0, 0.75, length(fract(q) - 0.5) * 2.0 - 0.1) * (0.07 + 1.5 * mag) * twinkle * mix(vec3f(0.70, 0.84, 1.0), vec3f(1.0, 0.88, 0.74), fract(h * 31.0));
}

/// Height of the far range over the lake: ridges that branch and sharpen
/// toward the tops, held down to a valley floor on the left. `octaves` drops
/// with distance and in the reflection.
fn alps(p: vec2f, octaves: i32) -> f32 {
  let q = p + vec2f(narrow() * 3.9, 0.0);
  let massif = 0.30 + 1.05 * exp(-pow((q.x - 3.9) * 0.34, 2.0)) + 0.55 * exp(-pow((q.x + 6.6) * 0.40, 2.0));
  let rise = smoothstep(6.2, 10.4, p.y);
  var h = 0.0;
  var a = 0.62;
  var w = 1.0;
  var f = q * 0.36 + vec2f(3.7, 1.9);
  f += (vec2f(vnoise(f * 1.3), vnoise(f * 1.3 + 17.0)) - 0.5) * 0.55;
  for (var i = 0; i < octaves; i++) {
    // Big forms fold into ridges; the small stuff is only rubble, or it would
    // draw worms across the snowfields.
    let n = vnoise(f);
    var r = 1.0 - abs(n * 2.0 - 1.0);
    r = mix(r * r, n * n, smoothstep(2.5, 4.5, f32(i)));
    h += a * r * w;
    w = clamp(r * 1.35, 0.0, 1.0);
    a *= 0.50;
    f = mat2x2f(0.80, 0.60, -0.60, 0.80) * f * 2.07 + 3.1;
  }
  return h * massif * rise * 2.25;
}

struct Land { col: vec3f, cover: f32 }

/// March the range. Rays that clear it return no cover.
fn range(rd: vec3f, glow: vec3f, t: f32, wet: bool) -> Land {
  if (rd.y > 0.34 * rd.z || rd.y < -0.001) { return Land(vec3f(0.0), 0.0); }
  let dir = rd / rd.z;
  let steps = select(90, 60, wet);
  var z = 6.2;
  var last = z;
  var hit = false;
  // A ray that just clears a ridge covers part of its pixel, by how little it
  // cleared it, so the skyline is a line and not a flight of steps.
  let pixel = 1.35 / params.res.y;
  var gap = 1.0;
  var graze = z;
  for (var i = 0; i < steps; i++) {
    let y = dir.y * z;
    let d = y - alps(vec2f(dir.x * z, z), 4);
    if (d < 0.0) { hit = true; break; }
    if (d / z < gap) { gap = d / z; graze = z; }
    last = z;
    z += max(d * 0.36, z * select(0.0045, 0.008, wet));
    if (z > 16.0) { break; }
  }
  // The march steps over the very top of a ridge, so look for it between steps.
  if (!hit && gap < pixel * 7.0) {
    var s = graze * select(0.005, 0.009, wet);
    for (var i = 0; i < 6; i++) {
      let a = max(graze - s, 6.2);
      let b = graze + s;
      let ga = dir.y - alps(vec2f(dir.x * a, a), 4) / a;
      let gb = dir.y - alps(vec2f(dir.x * b, b), 4) / b;
      if (ga < gap) { gap = ga; graze = a; }
      if (gb < gap) { gap = gb; graze = b; }
      s *= 0.6;
    }
    gap = max(gap, 0.0);
  }
  if (!hit && gap > pixel) { return Land(vec3f(0.0), 0.0); }
  let cover = select(1.0 - gap / pixel, 1.0, hit);
  var lo = last;
  var hi = z;
  for (var i = 0; i < 6; i++) {
    let m = 0.5 * (lo + hi);
    if (dir.y * m < alps(vec2f(dir.x * m, m), 4)) { hi = m; } else { lo = m; }
  }
  z = select(graze, hi, hit);
  let p = vec2f(dir.x * z, z);
  let oct = select(8, 6, wet);
  let e = z * select(1.4, 3.0, wet) / params.res.y;
  let h = alps(p, oct);
  let n = normalize(vec3f(alps(p - vec2f(e, 0.0), oct) - alps(p + vec2f(e, 0.0), oct), 2.0 * e, alps(p - vec2f(0.0, e), oct) - alps(p + vec2f(0.0, e), oct)));
  // Broad shape, for light that is too soft to see the small stones.
  let e2 = 0.16;
  let nb = normalize(vec3f(alps(p - vec2f(e2, 0.0), 3) - alps(p + vec2f(e2, 0.0), 3), 2.0 * e2, alps(p - vec2f(0.0, e2), 3) - alps(p + vec2f(0.0, e2), 3)));

  // Snow holds where it is not too steep; wind strips the ribs.
  let face3 = vec2f(p.x * 0.8 + p.y * 0.6, h);
  // Gullies run down the face, so what breaks up the snow is longer than wide.
  let fine = select(1.0, 0.0, wet);
  let warp = (vnoise(face3 * 5.0) - 0.5) * 0.22;
  let grit = vnoise(face3 * vec2f(6.0, 3.2) + warp * 6.0) * 0.36 + vnoise((face3 + warp) * vec2f(21.0, 6.5)) * 0.32 +
    mix(0.5, vnoise((face3 + warp * 0.6) * vec2f(57.0, 21.0)), fine) * 0.20 + mix(0.5, vnoise(face3 * vec2f(130.0, 78.0)), fine) * 0.12;
  // Ledges run level across the cliffs and each holds a little snow.
  let bed = h * 15.0 + vnoise(p * 2.2) * 2.6 + grit * 1.4;
  let ledge = smoothstep(0.55, 0.95, fract(bed)) * 0.035;
  let hold = 0.62 * n.y + 0.38 * nb.y;
  let snow = smoothstep(select(0.375, 0.32, wet), select(0.440, 0.50, wet), hold + (grit - 0.5) * 0.46 + ledge);
  let rock = mix(vec3f(0.105, 0.105, 0.120), vec3f(0.165, 0.150, 0.145), fract(floor(bed) * 0.37)) * (0.35 + 1.25 * grit);
  let skin = mix(rock, vec3f(0.60, 0.68, 0.80), snow);
  // A thin moon from the left, and the whole sky burning above.
  let moon = max(dot(n, normalize(vec3f(-0.72, 0.42, -0.55))), 0.0) * smoothstep(-0.05, 0.35, dot(nb, normalize(vec3f(-0.72, 0.42, -0.55))));
  let sky = 0.35 + 0.65 * smoothstep(-0.1, 0.9, 0.55 * n.y + 0.45 * nb.y - 0.25 * nb.x);
  let under = exp(-pow((dir.x - (centered(params.mouse, params.res).x) / 0.92) * 1.7, 2.0)) * params.hand.x;
  let wash = 0.65 + 0.6 * vnoise(vec2f(dir.x * 1.6 - t * 0.08, 2.0));
  var col = skin * (vec3f(0.34, 0.42, 0.60) * moon + glow * sky * wash * (1.0 + 1.5 * under * (1.0 + params.hand.y)) * 0.34);
  // The sky burning behind the range catches the edges that turn from us.
  let edge = pow(1.0 - clamp(dot(nb, -normalize(vec3f(dir.x, dir.y, 1.0))), 0.0, 1.0), 4.0);
  col += skin * glow * edge * (0.7 + 1.6 * under);
  // Cold air pools over the lake and between the ridges.
  let haze = 1.0 - exp(-max(z - 6.0, 0.0) * 0.075);
  col = mix(col, vec3f(0.006, 0.018, 0.030) + glow * 0.055, haze * 0.7);
  col = mix(col, vec3f(0.010, 0.026, 0.038) + glow * 0.085, 0.80 * exp(-dir.y * z * 3.6));
  return Land(col, cover);
}

/// One row of spruce along the shore: how much of the view it covers at a point.
fn spruce(x: f32, y: f32, dense: f32, size: f32, seed: f32, px: f32) -> f32 {
  var cover = 0.0;
  let u = x * dense;
  let c0 = floor(u);
  // Woods come in stands, with gaps where the shore is bare.
  for (var j = -2; j <= 2; j++) {
    let c = c0 + f32(j);
    let r = hash21(vec2f(c, seed));
    let r2 = hash21(vec2f(c, seed + 31.0));
    let stand = smoothstep(0.34, 0.62, vnoise(vec2f(c / dense * (4.0 + seed * 0.35), seed + 2.0)));
    let tall = size * (0.24 + 0.86 * r * r) * (0.06 + 1.10 * stand);
    let at = (c + 0.5 + (r2 - 0.5) * 0.9) / dense;
    let k = y / tall;
    if (k > 1.0) { continue; }
    let dx = x - at - (r2 - 0.5) * 0.16 * tall * k;
    // Boughs hang in tiers that droop at the tip, wider toward the ground.
    let tiers = 8.0 + 5.0 * r2;
    let side = select(-1.0, 1.0, dx > 0.0);
    let step = fract((1.0 - k) * tiers + 0.35 * side * r + abs(dx) / tall * 3.5);
    let half = tall * (0.012 + (0.135 + 0.085 * r) * pow(1.0 - k, 0.85) * (0.50 + 0.50 * step) * (0.85 + 0.3 * hash21(vec2f(floor((1.0 - k) * tiers), c + side))));
    cover = max(cover, smoothstep(half + px, half - px, abs(dx)));
  }
  return cover;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time * params.drift;
  let px = 0.7 / params.res.y;
  let pan = (params.mouse.x - 0.5) * 0.10;
  // Ordered jitter hides the layers without crawling like noise.
  let frag = uv * params.res;
  let jitter = fract(52.9829189 * fract(dot(frag, vec2f(0.06711056, 0.00583715))));

  let wet = p.y < SHORE;
  var y = p.y - SHORE;
  var x = p.x;
  var fade = 1.0;
  var soft = px;
  if (wet) {
    // The lake: fold the view over the waterline. Ripples draw every light out
    // into a tall streak, and the near water looks higher into the sky.
    let depth = -y;
    let z = 0.055 / (depth + 0.012);
    let rip = vnoise(vec2f(x * z * 4.0, z * 24.0 + params.time * 0.45)) + 0.5 * vnoise(vec2f(x * z * 11.0 + 7.0, z * 58.0 - params.time * 0.7)) - 0.75;
    // Cat's paws: patches where a breath of wind roughens the mirror.
    let paw = smoothstep(0.45, 0.80, vnoise(vec2f(x * z * 0.9 - params.time * 0.03, z * 2.4)));
    y = abs(depth + 2.1 * depth * depth + rip * (0.004 + depth * 0.10) * (0.5 + 1.2 * paw) + (jitter - 0.5) * (0.002 + 0.014 * depth));
    x += rip * depth * 0.030;
    fade = (0.74 - 0.22 * smoothstep(0.0, 0.40, depth)) * (1.0 - 0.18 * paw);
    soft = px * 4.0;
  }

  let rd = normalize(vec3f(x + pan, y, 0.92));
  let glow = (vec3f(0.05, 0.42, 0.22) + vec3f(0.16, 0.10, 0.18) * params.hand.x * (0.4 + 0.6 * params.hand.y)) * params.brightness;
  let far = range(rd, glow, t, wet);
  var col = far.col;
  if (far.cover < 1.0) {
    // The sky's own glow, brightest just over the hills.
    col = mix(vec3f(0.010, 0.036, 0.056), vec3f(0.003, 0.007, 0.022), smoothstep(0.0, 0.6, y));
    let light = aurora(rd, jitter, t);
    // Bright curtains drown the stars behind them.
    if (!wet) { col += stars(rd, params.time) * smoothstep(0.03, 0.25, y) * exp(-dot(light, vec3f(6.0))); }
    col = col * (1.0 - clamp(dot(light, vec3f(0.35)), 0.0, 0.8)) + light;
  }

  // The near shore: two rows of spruce, the back one lost in the cold air, on
  // a low snowy bank.
  let sx = x + pan * 0.35;
  let back = spruce(sx, y - 0.004, 118.0, 0.040, 7.0, soft);
  col = mix(col, vec3f(0.006, 0.014, 0.020) + glow * 0.030, back);
  let mid = spruce(sx + pan * 0.1, y - 0.003, 86.0, 0.060, 11.0, soft);
  col = mix(col, vec3f(0.004, 0.009, 0.013) + glow * 0.014, mid);
  // The nearest trees stand in a few dark groups, with snow on the boughs that
  // the light overhead just picks out.
  let front = spruce(sx + pan * 0.2, y - 0.002, 47.0, 0.128, 3.0, soft);
  let boughs = smoothstep(0.52, 0.86, vnoise(vec2f(sx * 260.0, y * 430.0 + sx * 90.0))) * smoothstep(0.002, 0.03, y);
  col = mix(col, vec3f(0.0022, 0.0045, 0.0070) + glow * (0.004 + 0.11 * boughs), front);
  let bank = 0.0010 + 0.0170 * pow(vnoise(vec2f(sx * 3.4, 2.0)), 2.0) + 0.0040 * vnoise(vec2f(sx * 17.0, 4.0)) + 0.0012 * vnoise(vec2f(sx * 90.0, 6.0));
  let ground = smoothstep(bank + soft, bank - soft, y);
  col = mix(col, vec3f(0.020, 0.030, 0.042) + glow * 0.10 * (0.6 + 0.8 * vnoise(vec2f(sx * 60.0, y * 500.0))), ground);

  if (wet) {
    col = col * fade * vec3f(0.78, 0.95, 1.0) + vec3f(0.001, 0.004, 0.007);
  }
  // Mist along the water.
  col += (vec3f(0.008, 0.022, 0.028) + glow * 0.045) * exp(-abs(p.y - SHORE) * 30.0) * (0.5 + 0.8 * vnoise(vec2f(p.x * 3.0 - params.time * 0.04, 1.0)));

  // A storm may burn bright, but never past its own colour.
  let peak = max(col.r, max(col.g, col.b));
  col = col / max(peak, 1e-4) * (peak / (1.0 + peak * 0.42));
  col = filmic(col * 1.45);
  col = pow(col, vec3f(1.0 / 1.12));
  col *= 1.0 - 0.40 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

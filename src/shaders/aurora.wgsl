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

const LAYERS: i32 = 40;
/// Screen height of the waterline, and how far the lens looks up.
const SHORE: f32 = -0.235;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Seen from above, an aurora is a few long folded lines. This is how close a
/// point is to one, with the rays that stand along it.
fn curtain(p: vec2f, t: f32, storm: f32) -> f32 {
  let fold = vec2f(vnoise(p * 0.75 + vec2f(t * 0.05, 3.0)), vnoise(p * 0.75 + vec2f(8.0, -t * 0.04))) - 0.5;
  let kink = vnoise(p * 2.6 + fold * 3.0 + vec2f(-t * 0.14, t * 0.05)) - 0.5;
  let q = p + fold * 1.9 + kink * (0.20 + 0.45 * storm);
  // Two lines running roughly east to west at different distances.
  let a = abs(q.y - 1.75);
  let b = abs(q.y - 3.35 + 0.35 * sin(q.x * 0.6));
  let sheet = exp(-a * 9.0) + 0.75 * exp(-b * 6.0) + 0.10 * exp(-a * 1.6);
  // Rays: brighter and dimmer posts along the curtain, sliding sideways.
  let ray = vnoise(vec2f(q.x * 7.0 + t * 0.35, q.y * 1.4)) * 0.6 + vnoise(vec2f(q.x * 19.0 - t * 0.6, q.y * 2.0)) * 0.4;
  let patchy = smoothstep(0.22, 0.72, vnoise(vec2f(p.x * 0.42 - t * 0.05, p.y * 0.3 + 4.0)) + storm * 0.5);
  return sheet * (0.08 + 1.75 * pow(ray, 2.4)) * (0.12 + 0.88 * patchy) * (1.0 + 1.6 * storm);
}

/// Light gathered along one ray through the shining layer.
fn aurora(rd: vec3f, jitter: f32, t: f32) -> vec3f {
  var acc = vec3f(0.0);
  if (rd.y < 0.02) { return acc; }
  // Where the hand points, in the same map of the high air.
  let mp = centered(params.mouse, params.res);
  let md = normalize(vec3f(mp.x, max(mp.y - SHORE, 0.03), 0.92));
  let at = md.xz * (1.28 / (md.y + 0.16));
  let low = mix(0.10, 0.34, params.fringe);
  for (var i = 0; i < LAYERS; i++) {
    let k = (f32(i) + jitter) / f32(LAYERS);
    let h = 1.0 + k * k * 0.92;
    let p = rd.xz * (h / (rd.y + 0.16));
    let d = p - at;
    let storm = params.hand.x * exp(-dot(d, d) * 1.7) * (0.75 + 0.75 * params.hand.y);
    let e = curtain(p, t, storm);
    // Emission by altitude: a hard lower hem, oxygen green, then a long red and
    // violet top that thins out. A storm drives the light lower and pinker.
    let hem = smoothstep(0.0, 0.05, k);
    let green = vec3f(0.10, 1.00, 0.42) * exp(-pow((k - 0.10) / 0.20, 2.0));
    let teal = vec3f(0.06, 0.55, 0.70) * exp(-pow((k - 0.36) / 0.20, 2.0)) * 0.55;
    let violet = vec3f(0.62, 0.13, 0.78) * exp(-pow((k - 0.60) / 0.30, 2.0)) * low * 1.9;
    let pink = vec3f(1.0, 0.18, 0.42) * exp(-pow((k - 0.03) / 0.035, 2.0)) * (0.35 + 2.2 * storm);
    acc += (green + teal + violet + pink) * e * hem;
  }
  let edge = smoothstep(0.02, 0.12, rd.y);
  // Overhead you look along the rays, not across them, and they thin out.
  let over = mix(1.0, 0.42, smoothstep(0.32, 0.62, rd.y));
  return acc * edge * over * 6.8 / f32(LAYERS) * params.brightness;
}

fn stars(rd: vec3f, t: f32) -> vec3f {
  let q = rd.xy / (rd.z + 0.35) * 62.0;
  let cell = floor(q);
  let h = hash21(cell);
  if (h < 0.90) { return vec3f(0.0); }
  let at = 0.3 + 0.4 * vec2f(hash21(cell + 5.1), hash21(cell + 9.3));
  let mag = pow(fract(h * 91.7), 6.0);
  let twinkle = 0.8 + 0.2 * sin(t * (1.5 + h * 3.0) + h * 90.0);
  let core = smoothstep(0.07 + 0.16 * mag, 0.0, length(fract(q) - at));
  return core * core * (0.16 + 1.7 * mag) * twinkle * mix(vec3f(0.70, 0.84, 1.0), vec3f(1.0, 0.88, 0.74), fract(h * 31.0));
}

/// Ridge line at `x`: big peaks, broken by smaller ones, with a sharp crest.
fn ridge(x: f32, seed: f32) -> f32 {
  var h = 0.0;
  var a = 0.5;
  var f = 1.0;
  for (var i = 0; i < 7; i++) {
    h += a * (1.0 - abs(vnoise(vec2f(x * f + seed * 7.3, seed)) * 2.0 - 1.0));
    a *= 0.47;
    f *= 2.13;
  }
  return h;
}

/// Outline of the far range: a tall group to the right, falling away to the left.
fn crest(x: f32) -> f32 {
  let r = clamp((ridge(x * 1.5 + 9.1, 1.0) - 0.36) / 0.36, 0.0, 1.15);
  let mass = 0.40 + 0.60 * smoothstep(-0.9, 0.55, x) * (1.0 - 0.45 * smoothstep(0.55, 1.1, x));
  return 0.020 + 0.150 * pow(r, 1.5) * mass * 1.25 + 0.012 * r;
}

/// The far shore. Returns the colour and how much of the sky it covers.
fn land(x: f32, y: f32, glow: vec3f, px: f32) -> vec4f {
  var col = vec3f(0.0);
  var cover = 0.0;
  // Far range, snow on it, lit from the sky.
  let far = crest(x);
  if (y < far + px) {
    // The mountain's body: ribs run down from every peak, drawn as the same
    // ridge noise dragged sideways, so light and shade fall in long facets.
    let depth = (far - y) / 0.12;
    let drag = x * 3.1 + (far - y) * 2.6;
    let slope = ridge(drag + 0.01, 5.0) - ridge(drag - 0.01, 5.0);
    let rock = vnoise(vec2f(x * 60.0 + (far - y) * 40.0, y * 46.0)) * 0.6 + vnoise(vec2f(x * 130.0, y * 120.0)) * 0.4;
    let snow = smoothstep(0.25, 0.70, rock + 0.42 - depth * 0.42);
    let face = 0.22 + 0.78 * smoothstep(-0.06, 0.10, slope);
    col = mix(vec3f(0.006, 0.010, 0.018), vec3f(0.045, 0.070, 0.105) * face, snow);
    col += glow * mix(0.02, 0.16, snow) * face;
    col = mix(col, vec3f(0.018, 0.034, 0.052) + glow * 0.06, smoothstep(0.09, 0.0, y) * 0.75);
    cover = smoothstep(far + px, far - px, y);
  }
  // Near shore: a low black line of spruce.
  let i = floor(x * 95.0);
  var top = 0.0;
  for (var j = -1; j <= 1; j++) {
    let c = i + f32(j);
    let hh = (0.012 + 0.030 * hash21(vec2f(c, 4.0))) * (0.35 + 0.95 * vnoise(vec2f(c * 0.05, 9.0)));
    let dx = abs(x * 95.0 - c - 0.5 - 0.5 * (hash21(vec2f(c, 1.0)) - 0.5));
    // Boughs: the outline steps out as it goes down.
    top = max(top, hh * (1.0 - dx * (0.80 + 0.25 * fract(y * 420.0 + hash21(vec2f(c, 2.0))))));
  }
  top += 0.006 + 0.010 * vnoise(vec2f(x * 3.0, 2.0));
  let near = smoothstep(top + px, top - px, y);
  return vec4f(mix(col, vec3f(0.0025, 0.005, 0.008) + glow * 0.006, near), max(cover, near));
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
  if (wet) {
    // The lake: fold the view over the waterline, stretched and stirred by
    // ripples that grow toward the viewer.
    let depth = -y;
    let z = 0.055 / (depth + 0.012);
    let rip = vnoise(vec2f(x * z * 5.0, z * 26.0 + params.time * 0.55)) + 0.5 * vnoise(vec2f(x * z * 13.0 + 7.0, z * 60.0 - params.time * 0.8)) - 0.75;
    y = depth * 1.05 + rip * (0.010 + depth * 0.13);
    x += rip * depth * 0.05;
    y = abs(y);
    fade = 0.88 - 0.30 * smoothstep(0.0, 0.40, depth);
  }

  let rd = normalize(vec3f(x + pan, y, 0.92));
  // The sky's own glow, brightest just over the hills.
  var col = mix(vec3f(0.010, 0.034, 0.052), vec3f(0.003, 0.006, 0.020), smoothstep(0.0, 0.6, y));
  col += stars(rd, params.time) * smoothstep(0.03, 0.25, y) * select(1.0, 0.0, wet);
  let light = aurora(rd, jitter, t);
  // Bright curtains drown the stars behind them.
  col = col * (1.0 - clamp(dot(light, vec3f(0.35)), 0.0, 0.8)) + light;

  // What the sky throws on the snow: a broad green, stronger under the hand.
  let glow = (vec3f(0.05, 0.42, 0.22) + vec3f(0.20, 0.10, 0.20) * params.hand.x) * params.brightness;
  let shore = land(x + pan * 0.35, y, glow, px * select(1.0, 5.0, wet));
  col = mix(col, shore.rgb, shore.a);

  if (wet) {
    col = col * fade * vec3f(0.80, 0.95, 1.0) + vec3f(0.001, 0.004, 0.007);
  }
  col += (vec3f(0.010, 0.030, 0.034) + glow * 0.030) * exp(-abs(p.y - SHORE) * 42.0);

  col = filmic(col * 1.15);
  col = pow(col, vec3f(1.0 / 1.12));
  col *= 1.0 - 0.40 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

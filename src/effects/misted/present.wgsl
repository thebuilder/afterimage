// The window itself: breath on cold glass. Wiped glass shows the street just
// out of focus; fogged glass keeps only its glow. Water stands on both in drops,
// and every drop holds the whole street upside down.
import { filmic, dither, hash21 } from "../../shaders/common.wgsl";
import { dripAt, dripCount } from "./drip.wgsl";

struct View {
  texel: vec2f,
  res: vec2f,
  time: f32,
  drips: f32,
  aspect: f32,
  _pad: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var street: texture_2d<f32>;
@group(0) @binding(2) var haze: texture_2d<f32>;
@group(0) @binding(3) var samp: sampler;
@group(0) @binding(4) var<uniform> view: View;

fn hash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn toUv(p: vec2f) -> vec2f { return vec2f(p.x / view.aspect + 0.5, 0.5 - p.y); }

/// The street out of focus, as it is when you look at the glass: a disc of
/// samples in which bright ones count for more, so lamps open into discs.
fn outside(p: vec2f, r: f32) -> vec3f {
  var c = vec3f(0.0);
  var n = 0.0;
  let turn = hash21(p * view.res.y) * 0.9;
  for (var i = 0; i < 28; i++) {
    let a = f32(i) * 2.399963 + turn;
    let d = sqrt((f32(i) + 0.5) / 28.0) * r;
    let k = textureSampleLevel(street, samp, toUv(p + vec2f(cos(a), sin(a)) * d), 0.0).rgb;
    let l = dot(k, vec3f(0.35, 0.45, 0.20));
    let w = 1.0 + 5.0 * l * l;
    c += k * w;
    n += w;
  }
  return c / n;
}

struct Drop {
  /// Offset from the drop's middle, -1..1 across it.
  at: vec2f,
  size: f32,
  on: f32,
}

/// Standing drops of one size, in turned cells so they never line up. `grow`
/// says how much water there is here to stand.
fn beads(p: vec2f, scale: f32, seed: f32, ang: f32, grow: f32, dense: f32) -> Drop {
  let r = mat2x2f(cos(ang), sin(ang), -sin(ang), cos(ang));
  let q = r * p * scale;
  let c = floor(q);
  var best = Drop(vec2f(0.0), 0.0, 0.0);
  let px = scale / view.res.y;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = c + vec2f(f32(i), f32(j));
      let h = hash22(id + seed);
      if (h.x > dense) { continue; }
      let h2 = hash22(id + seed + 31.7);
      let size = (0.12 + 0.36 * h.y * h.y) * grow;
      if (size < 0.04) { continue; }
      var o = transpose(r) * (q - id - 0.5 - (h2 - 0.5) * 0.62);
      // Drops sag: rounder below, drawn up above, and never quite round.
      let a = atan2(o.y, o.x);
      let lump = 1.0 + 0.10 * sin(a * 2.0 + h.x * 40.0) + 0.07 * sin(a * 3.0 + h2.x * 30.0);
      o.y *= mix(1.0, 0.80, smoothstep(0.0, size, o.y));
      let d = length(o) / (size * lump);
      let on = smoothstep(1.0 + px / size, 1.0 - px / size, d);
      if (on > best.on || (on > 0.0 && on == best.on && size > best.size)) { best = Drop(o / (size * lump), size / scale, on); }
    }
  }
  return best;
}

/// Light through a drop: the street upside down and small, dark at the lower
/// rim's far side, with the sky's glint on its shoulder.
fn through(under: vec3f, p: vec2f, d: Drop) -> vec3f {
  let r2 = min(dot(d.at, d.at), 1.0);
  let bulge = sqrt(1.0 - r2);
  let look = p - d.at * (0.30 + 0.34 * (1.0 - bulge)) ;
  var c = textureSampleLevel(street, samp, clamp(toUv(look), vec2f(0.02), vec2f(0.98)), 0.0).rgb * 1.05;
  c = mix(c, textureSampleLevel(haze, samp, clamp(toUv(look), vec2f(0.02), vec2f(0.98)), 0.0).rgb, 0.35);
  // The rim bends light clean away; the upper side goes darker than the lower.
  c *= mix(1.0, 0.16, smoothstep(0.55, 1.0, r2) * (0.45 + 0.55 * smoothstep(-0.4, 0.8, d.at.y)));
  c += vec3f(0.45, 0.55, 0.75) * smoothstep(0.42, 0.95, r2) * smoothstep(-0.1, -0.9, d.at.y) * 0.22;
  let g = d.at - vec2f(-0.34, 0.42);
  c += vec3f(1.0, 0.97, 0.92) * smoothstep(0.050, 0.010, dot(g, g)) * 0.75;
  // The smallest are too small to hold a picture and only grey the light.
  return mix(under, c, d.on * mix(0.45, 1.0, smoothstep(0.0016, 0.0042, d.size)));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y);
  let s = textureSampleLevel(state, samp, uv, 0.0).rg;

  // Breath lies in soft drifts, thinner toward the warm frame of the window.
  let drift = vnoise(p * 2.1 + 3.0) * 0.6 + vnoise(p * 5.3 + 9.0) * 0.4;
  let frame = min(min(uv.x * view.aspect, (1.0 - uv.x) * view.aspect), min(uv.y, 1.0 - uv.y));
  let body = (0.80 + 0.26 * drift) * (0.72 + 0.28 * smoothstep(0.0, 0.10, frame));
  let fog = body * (1.0 - smoothstep(0.10, 0.72, s.r));

  // Wiped glass is never quite dry: a skin of water left by the hand bends
  // what is behind it along the strokes.
  let film = vec2f(vnoise(p * vec2f(19.0, 7.0)) - 0.5, vnoise(p * vec2f(17.0, 9.0) + 5.0) - 0.5) * 0.012 * smoothstep(0.1, 0.6, s.r);
  let clear = outside(p + film, 0.0125);
  let soft = textureSampleLevel(haze, samp, uv, 0.0).rgb;

  // Fog scatters: the glow behind it, whitened, over the grey of the breath.
  let level = dot(soft, vec3f(0.30, 0.50, 0.20));
  // Breath is made of droplets too small to see singly; they glitter a little.
  let q1 = mat2x2f(0.83, 0.56, -0.56, 0.83) * p * view.res.y * 0.37;
  let q2 = mat2x2f(0.31, 0.95, -0.95, 0.31) * p * view.res.y * 0.21;
  let grain = (vnoise(q1) - 0.5) * 0.17 + (vnoise(q2) - 0.5) * 0.14;
  var breath = mix(vec3f(level), soft, 1.35) * 0.86 + vec3f(level) * vec3f(0.10, 0.11, 0.14) + vec3f(0.040, 0.050, 0.070);
  breath *= 1.0 + grain;
  var col = mix(clear, breath, fog);

  // The wipe pushes water ahead of it into a raised lip, lit from behind.
  let e = view.texel * 2.6;
  let gx = textureSampleLevel(state, samp, uv + vec2f(e.x, 0.0), 0.0).g - textureSampleLevel(state, samp, uv - vec2f(e.x, 0.0), 0.0).g;
  let gy = textureSampleLevel(state, samp, uv - vec2f(0.0, e.y), 0.0).g - textureSampleLevel(state, samp, uv + vec2f(0.0, e.y), 0.0).g;
  let lean = vec2f(gx, gy);
  let lip = smoothstep(0.10, 0.60, s.g);
  let bent = textureSampleLevel(street, samp, clamp(toUv(p - lean * 0.16), vec2f(0.01), vec2f(0.99)), 0.0).rgb;
  col = mix(col, bent * (0.85 + 0.9 * clamp(dot(lean, vec2f(-0.3, -0.8)), -0.6, 0.8)) + soft * 0.20, lip * 0.70);

  // Drops: fine ones all over the breath, larger ones where water has gathered,
  // few and scattered on the wiped glass.
  let wet = smoothstep(0.02, 0.30, s.g);
  // They gather in patches, where the glass is coldest.
  let crowd = smoothstep(0.34, 0.68, vnoise(p * 3.6 + 21.0) * 0.65 + vnoise(p * 9.0 + 2.0) * 0.35);
  let fine = beads(p, 118.0, 1.0, 0.37, (0.42 + 0.75 * drift * crowd) * mix(0.55, 1.0, fog), mix(0.06, 0.12 + 0.62 * crowd, fog));
  col = through(col, p, fine);
  let mid = beads(p, 47.0, 7.0, 1.13, mix(0.55, 0.95, max(wet, fog * drift)), mix(0.10, 0.34, max(wet, fog * 0.55)));
  col = through(col, p, mid);
  let big = beads(p, 17.0, 19.0, -0.52, 0.80, 0.13);
  col = through(col, p, big);

  // Drops that have grown too heavy run, one at a time, down paths of their own.
  let n = dripCount(view.aspect);
  let lane = uv.x * n;
  for (var k = -1; k <= 1; k++) {
    let c = floor(lane) + f32(k);
    let d = dripAt(c, n, view.time, view.drips);
    if (d.w <= 0.0) { continue; }
    let o = (uv - d.xy) * vec2f(view.aspect, -1.0);
    // A head like a tear: round below, tapering up into its trail.
    let up = max(o.y, 0.0) / (d.z * 2.7);
    let w = d.z * (1.0 - 0.72 * smoothstep(0.0, 1.0, up));
    let at = vec2f(o.x / w, select(o.y / d.z, up, o.y > 0.0));
    let r = length(at);
    let px = 1.0 / (view.res.y * d.z);
    col = through(col, p, Drop(at, d.z, smoothstep(1.0 + px, 1.0 - px, r)));
  }

  col *= 1.0 - 0.42 * smoothstep(0.42, 1.05, length((uv - vec2f(0.55, 0.46)) * vec2f(1.1, 1.0)));
  col = pow(filmic(col * 1.02), vec3f(1.0 / 1.35));
  col += dither(uv, view.res);
  return vec4f(col, 1.0);
}

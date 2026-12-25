// The bowl from above, on a walnut table by a window: a dark glaze that ran in
// streaks down the wall and pooled blue in the well, broken into shards that no
// longer lie quite true. Gold stands in the breaks as a raised, polished bead.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { fracture, crazing, bowl } from "./cracks.wgsl";

struct View {
  res: vec2f,
  lamp: vec3f,     // the hand's warm light: x, y in screen heights, strength
  time: f32,
  aspect: f32,
  shine: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

/// Direction to the middle of the window, x right, y up the screen, z to the eye.
const KEY: vec3f = vec3f(-0.560, 0.520, 0.645);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), w.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(p: vec2f) -> f32 {
  return vnoise(p) * 0.50 + vnoise(p * 2.13 + 7.1) * 0.27 + vnoise(p * 4.41 + 3.3) * 0.15 + vnoise(p * 9.2 + 1.7) * 0.08;
}

/// The room a glossy thing sees: a tall window of six panes with sky in it, its
/// light on the ceiling, a warm wall across from it. `rough` softens every edge.
fn room(r: vec3f, rough: f32) -> vec3f {
  let u = normalize(cross(vec3f(0.0, 0.0, 1.0), KEY));
  let v = cross(KEY, u);
  let k = dot(r, KEY);
  let q = vec2f(dot(r, u), dot(r, v)) / max(k, 0.05);
  let e = 0.012 + rough;
  let pane = smoothstep(0.36 + e, 0.36 - e, abs(q.x)) * smoothstep(0.54 + e, 0.54 - e, abs(q.y)) * step(0.05, k);
  let bar = 0.018;
  let bars = 1.0 - (1.0 - smoothstep(bar, bar + e * 1.4, abs(q.x))) * (1.0 - rough * 2.0) -
    (1.0 - smoothstep(bar, bar + e * 1.4, abs(abs(q.y) - 0.18))) * (1.0 - rough * 2.0);
  let sky = mix(vec3f(2.6, 2.9, 3.4), vec3f(6.6, 6.0, 5.0), smoothstep(-0.5, 0.5, q.y + 0.35 * q.x));
  var c = mix(vec3f(0.085, 0.070, 0.058), vec3f(0.16, 0.17, 0.19), smoothstep(-0.6, 0.9, dot(r, vec3f(-0.6, 0.55, 0.5))));
  c += vec3f(0.34, 0.20, 0.11) * smoothstep(0.35, 0.95, dot(r, normalize(vec3f(0.75, -0.55, 0.30))));
  c += vec3f(0.42, 0.45, 0.50) * exp(-max(length(q * vec2f(1.0, 0.75)) - 0.40, 0.0) * 3.5) * step(0.05, k);
  return mix(c, sky * clamp(bars, 0.0, 1.0), pane);
}

/// Slope of the bowl's inside at a share of its radius: a flat well, a wall that
/// steepens, and a lip that rolls over.
fn rise(s: f32) -> f32 {
  let wall = 0.88 * pow(smoothstep(0.30, 0.93, s), 1.5);
  // A shallow ring where the well meets the wall.
  let ring = 0.10 * exp(-pow((s - 0.40) / 0.018, 2.0));
  return mix(wall + ring, -1.9, smoothstep(0.945, 1.0, s));
}
/// Height above the well, in radii.
fn height(s: f32) -> f32 { return 0.36 * pow(smoothstep(0.24, 1.0, s), 1.9); }

/// How much gold stands at this point and how hot it is. Each texel of gold is a
/// small round drop, so the end of a run is a rounded tip and not a step.
fn gold(p: vec2f) -> vec2f {
  let size = vec2f(textureDimensions(state));
  let at = vec2f(p.x / view.aspect, 1.0 - p.y) * size;
  let ip = vec2i(floor(at));
  var best = vec2f(0.0);
  var sum = vec2f(0.0);
  for (var j = -3; j <= 3; j++) {
    for (var i = -3; i <= 3; i++) {
      let q = ip + vec2i(i, j);
      let c = textureLoad(state, clamp(q, vec2i(0), vec2i(size) - 1), 0);
      let near = smoothstep(3.6, 1.2, length(vec2f(q) + 0.5 - at));
      best.x = max(best.x, c.r * near);
      // Heat is averaged along the seam, or each texel glows on its own.
      sum += vec2f(c.b, 1.0) * near * step(0.02, c.r);
    }
  }
  best.y = sum.x / max(sum.y, 0.2);
  return best;
}

/// Oiled walnut boards, with a gap between them.
fn table(p: vec2f) -> vec4f {
  let across = p.y * 3.1 + 0.35;
  let board = floor(across);
  let f = fract(across);
  let q = vec2f(p.x * 0.55 + board * 7.3, p.y * 8.0 + board * 3.1);
  let bend = fbm(q * vec2f(0.8, 0.35)) * 3.2;
  let ring = 0.5 + 0.5 * sin((q.y * 0.9 + bend * 2.6 + vnoise(q * vec2f(1.8, 1.2))) * 5.0);
  let pore = vnoise(vec2f(p.x * 26.0 + board * 11.0, p.y * 420.0));
  var c = mix(vec3f(0.060, 0.030, 0.017), vec3f(0.155, 0.080, 0.043), ring * 0.55 + 0.45 * fbm(q * vec2f(0.6, 1.0)));
  c *= 0.75 + 0.45 * hash21(vec2f(board, 4.0));
  // Growth lines draw close together, and the pores are short dark scratches.
  let growth = 0.5 + 0.5 * sin((q.y * 0.9 + bend * 2.6) * 31.0 + vnoise(q * 3.0) * 4.0);
  c *= 0.84 + 0.22 * growth * vnoise(q * vec2f(3.0, 2.0));
  let scratch = smoothstep(0.66, 0.86, vnoise(vec2f(p.x * 34.0 + board * 3.0, p.y * 330.0))) * smoothstep(0.25, 0.6, vnoise(q * vec2f(2.0, 5.0)));
  c *= (0.90 + 0.16 * smoothstep(0.25, 0.75, pore)) * (1.0 - 0.45 * scratch);
  let gap = smoothstep(0.010, 0.022, min(f, 1.0 - f));
  // Edge of each board is eased over; w carries its tilt.
  let ease = (smoothstep(0.040, 0.012, f) - smoothstep(0.040, 0.012, 1.0 - f)) * 0.5;
  return vec4f(c * (0.12 + 0.88 * gap), ease + (pore - 0.5) * 0.05);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.aspect;
  let p = vec2f(uv.x * aspect, 1.0 - uv.y);
  let px = 1.0 / max(view.res.y, 1.0);
  let eye = vec3f(0.0, 0.0, 1.0);

  let b = bowl(aspect);
  // Thrown by hand, so it is not a perfect circle.
  let v = p - b.xy;
  let turn = atan2(v.y, v.x);
  let R = b.z * (1.0 + 0.006 * sin(turn * 2.0 + 0.6) + 0.003 * sin(turn * 5.0));
  let s = length(v) / R;
  let out = v / max(length(v), 1e-4);
  let toHand = vec3f(view.lamp.xy - p, 0.30);
  let hand2 = dot(toHand, toHand);
  let warm = vec3f(1.0, 0.66, 0.36) * view.lamp.z;

  // Table, with the bowl's shadow thrown away from the window.
  let wood = table(p);
  let nT = normalize(vec3f(0.0, wood.w, 1.0));
  let fall = 0.30 + 0.90 * exp(-length((p - vec2f(0.10 * aspect, 1.05)) * vec2f(0.75, 1.0)) * 1.1);
  let sv = v - vec2f(0.105, -0.098) * (b.z / 0.6);
  let thrown = smoothstep(0.80, 1.16, length(sv) / R);
  let touch = smoothstep(0.92, 1.07, length(v - vec2f(0.016, -0.014)) / R);
  let light = max(dot(nT, KEY), 0.0) * fall * (0.10 + 0.90 * thrown);
  var col = wood.rgb * (vec3f(1.0, 0.95, 0.88) * light * 2.1 + vec3f(0.10, 0.11, 0.13) * (0.25 + 0.75 * touch));
  let sheen = pow(max(dot(reflect(-eye, nT), KEY), 0.0), 6.0);
  col += vec3f(0.60, 0.66, 0.74) * sheen * 0.12 * fall * thrown * (0.4 + 1.6 * wood.r * 5.0);
  col += wood.rgb * warm * 0.05 / (hand2 + 0.05);

  if (s < 1.012) {
    let inside = smoothstep(1.0 + px / R, 1.0 - px / R, s);
    let br = fracture(p);
    // Each shard was set back by hand, a hair off true, and mirrors the window
    // from its own angle.
    let wobble = vec2f(vnoise(p * 5.0) - 0.5, vnoise(p * 5.0 + 9.0) - 0.5) * 0.050 + vec2f(vnoise(p * 17.0) - 0.5, vnoise(p * 17.0 + 4.0) - 0.5) * 0.016;
    var n = normalize(vec3f(-out * rise(s) + br.shard * 0.105 + wobble, 1.0));

    // Glaze: iron rust where it ran thin on the lip, dark streaks down the wall
    // breaking blue, and a deep pool of it in the well.
    let streak = vnoise(vec2f(turn * 34.0 + vnoise(v * 9.0) * 2.0, s * 5.0)) * 0.46 + vnoise(vec2f(turn * 95.0 + vnoise(v * 21.0) * 2.0, s * 7.0 + 3.0)) * 0.30 + vnoise(vec2f(turn * 260.0 + vnoise(v * 40.0) * 2.0, s * 12.0)) * 0.24;
    let run = smoothstep(0.98, 0.36, s + (streak - 0.5) * 0.34);
    let mottle = fbm(p * 7.0);
    var glaze = mix(vec3f(0.235, 0.085, 0.028), vec3f(0.030, 0.026, 0.034), smoothstep(-0.02, 0.40, run));
    // Where the two glazes met they went the colour of honey.
    glaze += vec3f(0.150, 0.062, 0.010) * exp(-pow((run - 0.16) / 0.085, 2.0)) * (0.4 + 0.9 * streak);
    glaze = mix(glaze, vec3f(0.018, 0.085, 0.150), smoothstep(0.22, 0.72, run) * (0.30 + 0.95 * smoothstep(0.35, 0.75, streak)));
    glaze = mix(glaze, vec3f(0.020, 0.170, 0.215), smoothstep(0.72, 1.0, run) * (0.35 + 0.9 * mottle));
    // Oil spots: small silver crystals that floated up while it was hot.
    let sc = p * 46.0;
    let ci = floor(sc);
    let h = hash21(ci);
    let sd = length(fract(sc) - 0.5 - (vec2f(hash21(ci + 3.3), hash21(ci + 7.1)) - 0.5) * 0.5);
    let spot = smoothstep(0.06 + 0.24 * h * h, 0.02, sd) * step(0.42, h) * smoothstep(0.96, 0.75, s);
    glaze = mix(glaze, vec3f(0.115, 0.190, 0.235), spot * 0.50);
    let craze = smoothstep(1.3 * px, 0.2 * px, crazing(p)) * smoothstep(0.95, 0.5, s);
    glaze *= 1.0 - 0.30 * craze * smoothstep(0.30, 0.62, vnoise(p * 3.1 + 20.0));

    // The rim nearest the window shades the wall under it and part of the well.
    let lean = v / R + KEY.xy / KEY.z * (0.36 - height(s));
    let shade = 1.0 - smoothstep(0.93, 1.05, length(lean)) * smoothstep(0.99, 0.93, s);
    let close = 0.45 + 0.55 * smoothstep(0.0, 0.5, abs(s - 0.62) + 0.22);
    let dif = max(dot(n, KEY), 0.0) * mix(0.16, 1.0, shade);
    var pot = glaze * (vec3f(1.0, 0.96, 0.90) * dif * 1.9 + vec3f(0.17, 0.19, 0.22) * close);
    pot += glaze * warm * 0.09 / (hand2 + 0.05) * max(dot(n, normalize(toHand)), 0.0);

    // Glass on top of it all.
    let r = reflect(-eye, n);
    let fres = 0.045 + 0.955 * pow(1.0 - max(n.z, 0.0), 5.0);
    pot += room(r, 0.010 + 0.30 * smoothstep(0.925, 0.955, s)) * fres * mix(0.45, 1.0, shade) * view.shine * 1.5;
    let half = normalize(normalize(toHand) + eye);
    pot += warm * (pow(max(dot(n, half), 0.0), 900.0) * 0.55 + pow(max(dot(n, half), 0.0), 60.0) * 0.030);

    // The break itself, and what has been poured into it.
    let wide = 0.0046 * (0.72 + 0.62 * vnoise(p * 21.0)) * smoothstep(1.003, 0.985, s);
    if (br.d < wide * 4.0) {
      let g = gold(p);
      let full = smoothstep(0.02, 0.42, g.x);
      let e = max(1.6 * px, 0.0012);
      let grad = vec2f(fracture(p + vec2f(e, 0.0)).d - br.d, fracture(p + vec2f(0.0, e)).d - br.d);
      let dir = grad / max(length(grad), 1e-6);
      // Open: a black line with a chipped, pale lip that catches the window.
      let gap = smoothstep(0.0013 + px * 0.5, 0.0005, br.d);
      let chip = smoothstep(0.0036, 0.0016, br.d + 0.0012 * vnoise(p * 160.0)) * (1.0 - gap);
      pot = mix(pot, vec3f(0.20, 0.145, 0.10) * (0.35 + 1.1 * max(dot(dir, KEY.xy), 0.0)) * mix(0.3, 1.0, shade), chip * 0.55 * (1.0 - full));
      pot *= 1.0 - 0.93 * gap * (1.0 - full);

      let w = wide * (0.30 + 0.70 * full);
      // The bead stands up from the glaze and shades it on the far side.
      pot *= 1.0 - 0.55 * full * smoothstep(w * 2.3, w, br.d + 0.0016 * dot(dir, KEY.xy));
      let x = clamp(br.d / w, 0.0, 1.0);
      let tall = sqrt(max(1.0 - x * x, 0.0));
      let hammered = vec2f(vnoise(p * 85.0) - 0.5, vnoise(p * 85.0 + 5.0) - 0.5) * 0.30;
      let nG = normalize(vec3f(dir * x / max(tall, 0.30) * 0.95 - out * rise(s) * 0.55 + hammered * 0.45, 1.0));
      let rG = reflect(-eye, nG);
      let tint = vec3f(1.0, 0.70, 0.29);
      var metal = tint * (room(rG, clamp(0.10 + 0.95 * px / w, 0.10, 0.45)) * 0.78 * view.shine * mix(0.40, 1.0, shade) + vec3f(0.16, 0.13, 0.10));
      metal += tint * warm * (pow(max(dot(nG, half), 0.0), 40.0) * 1.5 + 0.03 / (hand2 + 0.05));
      metal *= 0.50 + 0.50 * tall;
      // Just poured, it glows and lies as smooth as water.
      let hot = smoothstep(0.15, 1.0, g.y);
      metal = mix(metal, vec3f(1.0, 0.30, 0.045) * (0.45 + 1.0 * tall) + vec3f(1.0, 0.72, 0.30) * pow(tall, 3.0) * hot, hot * 0.88);
      let cover = smoothstep(w + px * 0.7, w - px * 0.7, br.d) * smoothstep(0.04, 0.14, full);
      pot = mix(pot, metal, cover);
      pot += vec3f(1.0, 0.34, 0.07) * hot * 0.28 * exp(-br.d / 0.007) * (1.0 - cover);
    }
    col = mix(col, pot, inside);
  }

  // Quieter toward the lower left, where the title sits.
  col *= 1.0 - 0.35 * smoothstep(0.9, 0.2, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 1.25), vec3f(1.0 / 1.2));
  col *= 1.0 - 0.30 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

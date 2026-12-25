// The Earth without its weather, drawn once: an ocean, shelves pale with
// sand, land in forest, steppe and mountain, ice in the north, and on the
// side where evening has come the lights of towns along the coasts.
import { EYE, RADIUS, SUN, fbm, globe, noise, rayAt, toChart } from "./chart.wgsl";
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  pad: f32,
}
@group(0) @binding(0) var<uniform> view: View;

/// Height of the land, the sea bed below zero.
fn relief(p: vec2f, octaves: i32) -> f32 {
  let q = p - vec2f(view.aspect * 0.5, 0.0);
  let bend = vec2f(fbm(q * 1.4 + 3.0, 4), fbm(q * 1.4 + 11.0, 4)) - 0.5;
  let broad = fbm(q * 1.15 + bend * 1.1 + 2.0, octaves) - 0.505;
  // Land to the right and in the far north west, open sea in the middle.
  let place = 0.16 * smoothstep(0.15, 1.0, q.x) + 0.15 * smoothstep(-0.35, -1.0, q.x) * smoothstep(0.25, 0.9, q.y) - 0.09 * exp(-dot(q - vec2f(-0.15, 0.45), q - vec2f(-0.15, 0.45)) * 2.5) - 0.05;
  return broad + place;
}

/// Ranges and valleys: noise folded along its middle, finer folds riding on
/// the coarse ones, and only where a slow noise says there are mountains.
fn peaks(p: vec2f) -> f32 {
  var q = p * 5.5 + vec2f(fbm(p * 3.0, 3), fbm(p * 3.0 + 9.0, 3)) * 1.4;
  var a = 0.5;
  var s = 0.0;
  var keep = 1.0;
  for (var i = 0; i < 7; i++) {
    let r = 1.0 - abs(noise(q) * 2.0 - 1.0);
    s += a * r * r * keep;
    keep = clamp(r * 1.5, 0.25, 1.0);
    a *= 0.52;
    q = mat2x2f(1.58, 1.27, -1.27, 1.58) * q + 4.1;
  }
  return s * mix(0.12, 1.0, smoothstep(0.42, 0.66, fbm(p * 1.9 + 23.0, 4))) * 0.055;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let rd = rayAt(uv, view.aspect);
  let hit = globe(rd);
  if (hit.x < 0.0) {
    // Space: stars, a few of them bright.
    let c = floor(uv * view.res / 3.0);
    let h = hash21(c * 0.73 + 4.0);
    let d = length(fract(uv * view.res / 3.0) - 0.5);
    let star = step(0.9955, h) * exp(-d * d * 9.0) * pow(fract(h * 977.0), 3.0) * 1.6;
    return vec4f(vec3f(0.0015, 0.002, 0.004) + star * mix(vec3f(1.0, 0.8, 0.62), vec3f(0.7, 0.82, 1.0), fract(h * 313.0)), -1.0);
  }
  let x = EYE + rd * hit.x;
  let n = (x + vec3f(0.0, 0.0, RADIUS)) / RADIUS;
  let p = toChart(x, view.aspect);
  let foot = hit.x * 0.88 / view.res.y;

  let h = relief(p, 8) + 0.014 * (fbm(p * 24.0, 5) - 0.5);
  let e = max(0.0022, foot);
  let k0 = peaks(p);
  let gx = peaks(p + vec2f(e, 0.0)) - k0;
  let gy = peaks(p + vec2f(0.0, e)) - k0;
  // Toward the limb a pixel takes in more ground than the noise is fine, so
  // the finest detail has to go before it breaks up.
  let near = smoothstep(0.0060, 0.0018, foot / max(dot(n, -rd), 0.05));
  let ragged = 0.0015 + 0.010 * (1.0 - near);
  let land = smoothstep(-ragged, ragged, h);

  // Sea: deep blue, lighter and greener over the shelves.
  let shelf = smoothstep(-0.075, 0.0, h);
  var sea = mix(vec3f(0.004, 0.016, 0.050), vec3f(0.007, 0.043, 0.078), shelf);
  sea = mix(sea, vec3f(0.030, 0.125, 0.135), smoothstep(-0.013, 0.0, h));
  let current = fbm(p * vec2f(5.0, 9.0) + fbm(p * 4.0, 3) * 3.0, 5) - 0.5;
  sea *= 1.0 + 0.5 * current;

  // Land: green where rain falls, dry inland, rock and snow high up.
  let wet = fbm(p * 2.6 + 40.0, 5) + 0.10 * smoothstep(0.08, 0.0, h);
  let high = smoothstep(0.022, 0.046, k0);
  var ground = mix(vec3f(0.185, 0.128, 0.076), vec3f(0.030, 0.060, 0.022), smoothstep(0.42, 0.60, wet));
  ground = mix(ground, vec3f(0.12, 0.085, 0.06), high * 0.8);
  ground *= (0.7 + 0.6 * fbm(p * 22.0, 4)) * (1.0 + 0.55 * (fbm(p * 95.0 + 3.0, 4) - 0.5) * near);
  let snow = smoothstep(0.98, 1.5, p.y + 1.2 * h + 0.25 * (fbm(p * 9.0, 3) - 0.5) + 0.10 * (fbm(p * 60.0, 3) - 0.5) * near);
  ground = mix(ground, vec3f(0.62, 0.68, 0.74), max(snow, smoothstep(0.045, 0.054, k0) * 0.7));
  sea = mix(sea, vec3f(0.50, 0.58, 0.66), smoothstep(1.35, 1.75, p.y + 0.35 * (fbm(p * 12.0, 3) - 0.5)) * 0.8);

  // Mountains stand up into the low sun.
  let up = normalize(n + vec3f(-gx, -gy, 0.0) / e * 0.62 * land);
  let sun = max(dot(up, SUN), 0.0);
  let day = smoothstep(-0.10, 0.20, dot(n, SUN));
  let warm = mix(vec3f(1.0, 0.46, 0.22), vec3f(1.0, 0.96, 0.90), smoothstep(0.0, 0.34, dot(n, SUN)));
  var col = mix(sea, ground, land) * (sun * warm * 3.0 * day + vec3f(0.020, 0.032, 0.060));

  // The sun on the water, spread by the waves.
  let hv = normalize(SUN - rd);
  let rough = 0.75 + 0.5 * fbm(p * 7.0 + 5.0, 4);
  let ndh = max(dot(n, hv), 0.0);
  // Wind lanes: smooth water flashes, ruffled water spreads the light thin.
  let lanes = smoothstep(0.30, 0.70, fbm(p * vec2f(14.0, 34.0) + 2.0 * fbm(p * 6.0, 3), 5));
  let flecks = pow(noise(p * 260.0) * noise(p * 171.0 + 40.0), 3.0) * near;
  let glint = pow(ndh, 420.0) * 1.5 * (0.45 + 0.75 * lanes) + pow(ndh, 90.0 * rough) * 0.30 * (0.35 + 0.95 * lanes) + pow(ndh, 40.0) * flecks * 5.0 + pow(ndh, 14.0) * 0.045;
  col += warm * glint * (1.0 - land) * day;

  // Towns: clusters of light that thicken along the coast.
  let dark = 1.0 - smoothstep(-0.02, 0.17, dot(n, SUN));
  if (dark > 0.0) {
    let shore = exp(-max(h, 0.0) * 26.0);
    let crowd = smoothstep(0.52, 0.80, fbm(p * 8.0 + 60.0, 4) + 0.18 * shore);
    let cell = p * 130.0;
    let id = floor(cell);
    let r = hash21(id * 0.37 + 8.0);
    let at = vec2f(hash21(id + 3.0), hash21(id + 17.0)) * 0.6 + 0.2;
    let town = exp(-dot(fract(cell) - at, fract(cell) - at) * 26.0) * step(1.0 - 0.75 * crowd, r) * (0.4 + 1.8 * fract(r * 71.0));
    col += vec3f(1.0, 0.60, 0.24) * land * dark * (town * 0.85 + crowd * 0.035 * noise(p * 60.0));
  }
  return vec4f(col, land);
}

// Overprint: a three-ink risograph poster that never finishes printing. Each
// ink is its own halftone screen at its own angle, the plates drift out of
// register with the pointer, and a loupe follows the cursor so the dots read up close.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21, rot2 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  screen: f32,
  slip: f32,
  gain: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const TAU: f32 = 6.2831853;
const PAPER = vec3f(0.962, 0.941, 0.898);
// Riso inks are translucent, so each one is a transmittance the paper is multiplied by.
const PINK = vec3f(0.99, 0.33, 0.56);
const BLUE = vec3f(0.13, 0.47, 0.84);
const YELLOW = vec3f(1.00, 0.86, 0.16);

/// One range of hills: height above the horizon at x, steep on one side of
/// each summit and long on the other.
fn hills(x: f32, seed: f32, rough: f32) -> f32 {
  let a = 1.0 - abs(simplex2d(vec2f(x * 1.15 + seed, seed * 3.1)));
  let b = 1.0 - abs(simplex2d(vec2f(x * 2.9 + seed * 2.0, 7.0 + seed)));
  let c = simplex2d(vec2f(x * 9.0 + seed, 3.0));
  return a * a * 0.62 + b * 0.28 + c * 0.05 * rough;
}

/// The artwork, already separated: x pink, y blue, z yellow, each a 0..1 tone.
fn scene(p: vec2f, t: f32, m: vec2f) -> vec3f {
  var pink = 0.05 + 0.24 * smoothstep(0.55, -0.15, p.y);
  var blue = 0.04 * smoothstep(0.1, 0.5, p.y);
  var yellow = 0.10 * smoothstep(0.35, -0.15, p.y);

  // Sun: solid yellow, flushed pink toward its lower edge.
  let tall = params.res.x < params.res.y;
  let c = vec2f(select(0.20, 0.02, tall) + 0.02 * sin(t * 0.11), 0.085 + 0.012 * sin(t * 0.17));
  let sr = select(0.275, 0.190, tall);
  let sun = 1.0 - smoothstep(sr - 0.003, sr + 0.003, length(p - c));
  yellow += sun * 0.88;
  // Bars of cloud lie across it, left as bare paper and pink.
  let cy = (p.y - c.y + sr * 0.18) / sr;
  let lane = floor(cy * 6.5);
  let bar = smoothstep(0.30, 0.22, abs(fract(cy * 6.5) - 0.5) + 0.20 * smoothstep(-0.5, 0.3, cy)) * step(cy, 0.30) * step(-0.95, cy);
  let reach = smoothstep(0.02, 0.0, abs(p.x - c.x - 0.10 * sin(lane * 2.4 + t * 0.05)) - sr * (0.75 + 0.45 * hash21(vec2f(lane, 4.0))));
  yellow -= sun * bar * reach * 0.62;
  pink += bar * reach * mix(0.22, 0.10, sun);
  pink += sun * mix(0.0, 0.62, smoothstep(c.y + sr, c.y - sr * 0.8, p.y));

  // A blue disc orbits the sun and leans toward the pointer. Where it crosses
  // the sun, blue over yellow and pink makes the colours the print never had.
  let orbit = c + rot2(t * 0.09) * vec2f(0.33, 0.0) * vec2f(1.0, 0.6);
  let oc = mix(orbit, m, 0.22);
  let disc = 1.0 - smoothstep(select(0.155, 0.115, tall), select(0.161, 0.121, tall), length(p - oc));
  blue += disc * 0.42;

  // Two ranges of hills across the water, and a headland near by, each its own
  // mix of the same three inks. They stand clear of the sun's face.
  let clear = smoothstep(sr * 0.35, sr * 1.7, abs(p.x - c.x));
  let far = -0.17 + (0.055 + 0.125 * clear) * hills(p.x + 0.004 * m.x, 2.3, 0.6);
  let farIn = smoothstep(0.0025, -0.0025, p.y - far);
  let near = -0.17 + (0.015 + 0.175 * smoothstep(sr * 0.9, sr * 2.5, abs(p.x - c.x - 0.06))) * hills(p.x * 1.2 - 0.010 * m.x, 5.7, 1.0);
  let nearIn = smoothstep(0.0025, -0.0025, p.y - near);
  let slopeF = smoothstep(-0.02, 0.05, hills(p.x + 0.02, 2.3, 0.6) - hills(p.x - 0.02, 2.3, 0.6));
  let slopeN = smoothstep(-0.03, 0.06, hills(p.x * 1.2 + 0.02, 5.7, 1.0) - hills(p.x * 1.2 - 0.02, 5.7, 1.0));
  let haze = smoothstep(-0.17, -0.05, p.y);
  let side = select(-1.0, 1.0, p.x > c.x);
  pink = mix(pink, 0.30 + 0.12 * haze, farIn);
  blue = mix(blue, mix(0.16, 0.34, haze) + 0.14 * mix(slopeF, 1.0 - slopeF, step(0.0, side)), farIn);
  yellow = mix(yellow, 0.16 * (1.0 - haze), farIn);
  pink = mix(pink, 0.52, nearIn);
  blue = mix(blue, mix(0.50, 0.74, haze) + 0.16 * mix(slopeN, 1.0 - slopeN, step(0.0, side)), nearIn);
  yellow = mix(yellow, 0.05, nearIn);

  // Three gulls, a stroke of blue each.
  for (var i = 0; i < 3; i++) {
    let f = f32(i);
    let at = vec2f(c.x - sr * (1.15 + 0.26 * f) + 0.05 * sin(t * 0.13 + f), c.y + sr * (0.62 + 0.22 * sin(f * 2.3)) + 0.012 * sin(t * 0.4 + f * 2.0));
    let q = (p - at) / (0.028 - 0.004 * f);
    let beat = 0.35 + 0.22 * sin(t * (3.0 + f * 0.5) + f * 2.0);
    let wing = abs(q.y - beat * (sin(min(abs(q.x), 1.0) * 2.4) - 0.2)) - 0.10 * (1.0 - min(abs(q.x), 1.0));
    blue = mix(blue, 0.92, smoothstep(0.05, -0.02, wing) * step(abs(q.x), 1.0));
  }

  // Sea: wave bands that get denser toward the viewer.
  let hz = -0.17;
  let below = hz - p.y;
  if (below > 0.0) {
    let depth = clamp(below / 0.35, 0.0, 1.0);
    // Ripple rings around the pointer, squashed for perspective.
    let dm = length((p - m) * vec2f(1.0, 3.2));
    let ring = sin(dm * 70.0 - t * 4.0) * exp(-dm * 6.0) * 0.6;
    let k = below * 1.4 + 0.02;
    let phase = log(k) * 9.0 + sin(p.x * 4.0 + t * 0.7 + below * 9.0) * 0.6 + ring - t * 0.35;
    // The bands run together toward the horizon, where the screen could not hold them.
    let band = 0.5 + 0.5 * sin(phase * TAU * 0.5) * smoothstep(0.004, 0.075, below);
    blue = 0.26 + 0.5 * depth + 0.3 * band;
    pink = 0.10 + 0.12 * (1.0 - depth) + 0.10 * band;
    yellow = 0.0;
    // Glitter under the sun, broken up by the same bands.
    let gx = (p.x - c.x) / (0.09 + below * 0.5);
    let glint = exp(-gx * gx) * (1.0 - depth * 0.7);
    yellow += glint * smoothstep(0.35, 0.85, band) * 0.95;
    pink += glint * band * 0.25;
    blue -= glint * smoothstep(0.35, 0.85, band) * 0.45;
  }

  // One line of blue holds the horizon, as a printer would draw it.
  blue = mix(blue, 0.86, smoothstep(0.0040, 0.0022, abs(p.y - hz)));

  // A boat with a tanned sail.
  let sail = p - vec2f(select(0.47, 0.13, tall) + 0.03 * sin(t * 0.05), hz - 0.020 + 0.0022 * sin(t * 1.1));
  let lean = vec2f(sail.x + sail.y * (0.05 + 0.03 * sin(t * 0.9)), sail.y);
  let hull = max(abs(lean.y - 0.002) - 0.008, abs(lean.x) - 0.036 - lean.y * 0.9);
  let mainS = max(max(-lean.x + 0.0025, lean.x - 0.036 * (1.0 - (lean.y - 0.014) / 0.098)), 0.014 - lean.y);
  let jib = max(max(lean.x + 0.0020, -lean.x - 0.026 * (1.0 - (lean.y - 0.014) / 0.078)), 0.014 - lean.y);
  let cloth = smoothstep(0.0012, -0.0012, min(mainS, jib));
  pink = mix(pink, 0.96 - 0.40 * step(lean.x, 0.0), cloth);
  blue = mix(blue, 0.0, cloth);
  yellow = mix(yellow, 0.92, cloth);
  let wood = smoothstep(0.0012, -0.0012, min(hull, max(abs(lean.x) - 0.0013, max(-lean.y, lean.y - 0.116))));
  pink = mix(pink, 0.95, wood);
  blue = mix(blue, 0.90, wood);
  let wake = exp(-abs(lean.x) * 26.0) * smoothstep(-0.006, -0.012, lean.y) * exp((lean.y) * 16.0) * (0.5 + 0.5 * sin(lean.y * 520.0 + 3.0 * sin(p.x * 60.0) + t * 2.0));
  blue -= wake * 0.45;

  // Nothing on a real print is flat: tones wander a little everywhere.
  let n = vec3f(
    simplex2d(p * 2.1 + vec2f(t * 0.04, 1.7)),
    simplex2d(p * 1.7 - vec2f(3.1, t * 0.05)),
    simplex2d(p * 2.6 + vec2f(5.3, t * 0.03)),
  );
  return clamp(vec3f(pink, blue, yellow) + n * 0.05, vec3f(0.0), vec3f(1.0));
}

/// Ink coverage of one plate. A cosine spot is a round dot at low tone, a
/// checkerboard at half and a round hole near solid, with no cell seams anywhere.
fn plate(q: vec2f, tone: f32, angle: f32, cells: f32, seed: f32) -> f32 {
  let g = rot2(angle) * q * cells;
  let s = 0.5 + 0.25 * (cos(TAU * g.x) + cos(TAU * g.y));
  // Rough dot edges: ink catches on the paper fibre.
  let rough = simplex2d(q * 260.0 + seed) * 0.07 * smoothstep(0.0, 0.2, tone);
  let e = s - (1.0 - tone) + rough;
  let aa = max(fwidth(s), 1e-4) * 0.8;
  let cov = smoothstep(-aa, aa, e);
  // Drum starvation: big soft patches where the plate laid down less ink, plus fine grain.
  let starve = 0.86 + 0.14 * simplex2d(q * 1.3 + seed * 7.0);
  let grain = 0.88 + 0.12 * simplex2d(q * 140.0 - seed * 3.0);
  return cov * starve * grain;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let m = vec2f((params.mouse.x - 0.5) * aspect, 0.5 - params.mouse.y);
  let t = params.time;

  // Loupe: inside, the print is read through a 3x glass.
  let R = select(0.185, 0.135, params.res.x < params.res.y);
  let d = length(p - m);
  // The change of scale hides under the ring; the glass bulges a little at its edge.
  let inside = step(d, R * 1.03);
  let zoom = mix(1.0, 3.2 - 0.5 * pow(min(d / R, 1.0), 4.0), inside);
  let pp = m + (p - m) / zoom;

  // Each plate sits at its own slight offset, and parallaxes against the
  // pointer by its own depth, as if three sheets were stacked loosely.
  // A press knocks the drums: they jump apart and shudder back into place.
  let knock = 6.0 * exp(-params.tap.z * 2.4) * cos(params.tap.z * 13.0) + 1.6 * params.hand.y;
  let reg = params.slip * (1.0 + knock);
  let wob = vec2f(sin(t * 0.37), cos(t * 0.29)) * 0.0015;
  let offP = (vec2f(0.0045, -0.0025) + m * 0.020 + wob) * reg;
  let offB = (vec2f(-0.0035, 0.0030) - m * 0.014 - wob.yx) * reg;
  let offY = (vec2f(0.0020, 0.0040) + m * 0.008) * reg;

  let cells = 92.0 * params.screen;
  let g = params.gain;
  let tp = pow(scene(pp - offP, t, m).x, 1.0 / g);
  let tb = pow(scene(pp - offB, t, m).y, 1.0 / g);
  let ty = pow(scene(pp - offY, t, m).z, 1.0 / g);

  let cp = plate(pp - offP, tp, 1.309, cells, 1.0); // 75°
  let cb = plate(pp - offB, tb, 0.262, cells, 2.0); // 15°
  let cy = plate(pp - offY, ty, 0.785, cells * 0.9, 3.0); // 45°, a coarser screen

  // Paper with a little tooth, then each ink multiplied over it in press order.
  let fibre = simplex2d(pp * vec2f(30.0, 180.0)) * 0.012 + (hash21(floor(uv * params.res)) - 0.5) * 0.02;
  var col = PAPER * (1.0 + fibre);
  col *= mix(vec3f(1.0), YELLOW, cy);
  col *= mix(vec3f(1.0), PINK, cp);
  col *= mix(vec3f(1.0), BLUE, cb);

  // The loupe: a turned black ring with a bright chamfer, its shade on the
  // sheet, and one long reflection across the glass.
  let e = 1.2 / params.res.y;
  let R2 = R * 1.075;
  let sd = length(p - m - vec2f(0.012, -0.018));
  col *= 1.0 - 0.34 * smoothstep(R2 + 0.045, R2 - 0.01, sd) * smoothstep(R2 - e, R2 + e, d);
  let a = atan2(p.y - m.y, p.x - m.x);
  let on = smoothstep(R2 + e, R2 - e, d) * smoothstep(R * 0.985 - e, R * 0.985 + e, d);
  let k = (d - R * 0.985) / (R2 - R * 0.985);
  let light = 0.5 + 0.5 * cos(a - 2.2);
  let knurl = 0.75 + 0.25 * smoothstep(-0.3, 0.3, sin(a * 190.0)) * smoothstep(0.45, 0.6, k);
  var metal = vec3f(0.050, 0.050, 0.058) + vec3f(0.42, 0.44, 0.48) * pow(light, 6.0) * knurl * smoothstep(0.1, 0.5, k);
  metal += vec3f(0.95, 0.93, 0.90) * exp(-pow((k - 0.10) / 0.09, 2.0)) * (0.20 + 0.75 * pow(1.0 - light, 3.0));
  metal += vec3f(0.80, 0.80, 0.82) * exp(-pow((k - 0.94) / 0.05, 2.0)) * (0.12 + 0.6 * pow(light, 3.0));
  col = mix(col, metal, on);
  let g2 = rot2(0.6) * (p - m) / R;
  let shine = smoothstep(0.10, 0.0, abs(g2.y - 0.62 + 0.10 * g2.x * g2.x) - 0.09) * smoothstep(0.98, 0.80, d / R);
  col = mix(col, vec3f(1.0), shine * 0.20 * smoothstep(R, R * 0.97, d));

  return vec4f(col, 1.0);
}

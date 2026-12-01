// The chamber as you see it: a black box with a sheet of light coming in
// from the right, low over a dark base. Droplets scatter that light, so a
// track glows white where it is fresh and dense, and the mist it sinks into
// is a faint grey haze. A thin rain of droplets falls through the light the
// whole time, and the source in your hand glints where the light catches it.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  source: vec4f, // x, y, glint 0..1, field 0..1 (for the faint tint of the magnet)
  light: vec4f,  // where the light sheet enters (x), its height (y), brightness, haze
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn fbm(p: vec2f) -> f32 {
  var s = 0.0;
  var a = 0.5;
  var q = p;
  for (var i = 0; i < 4; i++) {
    s += a * vnoise(q);
    q = q * 2.03 + vec2f(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let t = view.time;
  let st = textureSampleLevel(state, samp, uv, 0.0);

  // The light sheet: brightest where it enters, falling off across the box,
  // and strongest in the supersaturated layer low in the chamber.
  let across = clamp((view.light.x - p.x) / max(view.aspect, 0.5), 0.0, 1.5);
  let layer = exp(-pow((p.y - view.light.y) / 0.55, 2.0));
  let lit = view.light.z * (0.45 + 0.8 * exp(-across * 1.2)) * (0.6 + 0.4 * layer);

  // Droplets scatter more toward the eye when the light comes from behind
  // them, which gives the fresh tracks a slightly warmer, brighter core.
  let fresh = 1.0 - exp(-st.r * 0.8);
  let mist = 1.0 - exp(-st.g * 0.55);
  let trackCol = mix(vec3f(0.62, 0.74, 0.92), vec3f(1.0, 0.97, 0.92), fresh);
  var col = vec3f(0.006, 0.008, 0.013);
  // The dark base plate at the bottom, catching a sliver of the sheet.
  let base = smoothstep(0.06, 0.0, p.y);
  col += vec3f(0.02, 0.024, 0.03) * base * lit;

  // Background haze in the light, slowly turning.
  let haze = fbm(p * 2.5 + vec2f(t * 0.015, -t * 0.03)) * fbm(p * 1.2 - vec2f(t * 0.01, 0.0));
  col += vec3f(0.05, 0.065, 0.09) * haze * view.light.w * lit;
  // The sheet itself, a faint glow in the vapour where it is brightest.
  col += vec3f(0.018, 0.024, 0.034) * layer * exp(-across * 2.0) * (0.6 + 0.8 * haze) * view.light.w;

  col += trackCol * (fresh * 1.5 + mist * 0.45) * lit;

  // The rain: droplets too heavy to float, each a point of light falling
  // through the sheet.
  let cellSize = 0.035;
  for (var k = 0; k < 2; k++) {
    let speed = 0.05 + 0.03 * f32(k);
    let q = p * vec2f(1.0, 1.0) / cellSize + vec2f(f32(k) * 17.3, t * speed / cellSize);
    let c = floor(q);
    let h = hash21(c + f32(k) * 31.0);
    if (h > 0.82) {
      let off = vec2f(hash21(c + 4.1), hash21(c + 8.3)) * 0.7 + 0.15;
      let d = length((fract(q) - off) * cellSize) * view.res.y;
      let tw = 0.5 + 0.5 * sin(t * (2.0 + h * 5.0) + h * 40.0);
      col += vec3f(0.7, 0.8, 1.0) * exp(-d * d * 0.9) * 0.22 * tw * lit;
    }
  }

  // The source in your hand: a needle tip catching the light.
  let sd = length(p - view.source.xy) * view.res.y;
  col += vec3f(1.0, 0.86, 0.66) * view.source.z * (exp(-sd * sd * 0.12) * 0.9 + exp(-sd * 0.09) * 0.06);

  // The magnet under the base, when it is on, tints the base a cold blue.
  col += vec3f(0.01, 0.02, 0.05) * view.source.w * base;

  // Edges of the box fall into shadow.
  let e = uv * (1.0 - uv);
  col *= pow(clamp(e.x * e.y * 18.0, 0.0, 1.0), 0.22);

  col = col / (1.0 + col * 0.35);
  col += (hash21(uv * view.res + fract(t) * 7.0) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

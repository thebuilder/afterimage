// The chamber as you see it, from above and in front: a glass tank on a dark
// table, its floor a black plate kept cold, and a bar of white light along
// the right wall that shines in low across the plate. Droplets scatter that
// light, so a track glows white where it is fresh and dense, brightest near
// the bar, and the mist it becomes is a faint grey haze. The glass catches
// the bar along its rims, and the plate shows a dull sheen of it.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,    // camera position, focal length
  look: vec4f,   // look-at point, field 0..1 for the magnet's glow
  shift: vec4f,  // lens shift xy, light brightness, haze
  source: vec4f, // plate x, plate y, glint 0..1, _
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

const HX = 0.8;   // half width of the tank
const HZ = 0.5;   // half depth
const WALL = 0.32; // wall height
const LAYER = 0.03; // the sensitive layer, just above the plate
const BAR = vec3f(0.95, 0.97, 1.0);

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

/// Plate texture coordinates for a point on a horizontal plane.
fn plateUv(x: f32, z: f32) -> vec2f {
  return vec2f((x + HX) / (2.0 * HX), z + HZ);
}

/// How the bar lights a point in the tank: from the right wall, falling off
/// across the plate and with height above the bar's beam.
fn barLight(x: f32, y: f32) -> f32 {
  let across = HX - x;
  return (0.35 + 1.1 * exp(-across * 1.6)) * exp(-pow((y - 0.05) / 0.12, 2.0) * 0.5);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = view.time;
  let eye = view.eye.xyz;
  let ww = normalize(view.look.xyz - eye);
  let uu = normalize(cross(ww, vec3f(0.0, 1.0, 0.0)));
  let vv = cross(uu, ww);
  let s = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y) + view.shift.xy;
  let rd = normalize(s.x * uu + s.y * vv + view.eye.w * ww);
  let bright = view.shift.z;

  // The room: near black, a dark table below.
  var col = vec3f(0.004, 0.005, 0.007);
  var through = 1.0;

  // The glass walls the ray passes through on its way down, nearest first:
  // each reflects a little, and catches the bar along its rims.
  var glass = vec3f(0.0);
  let tFloor = -eye.y / min(rd.y, -1e-4);
  for (var w = 0; w < 4; w++) {
    var tw = -1.0;
    var along = 0.0;
    var hp = vec3f(0.0);
    if (w < 2) {
      let wx = select(-HX, HX, w == 1);
      tw = (wx - eye.x) / rd.x;
      hp = eye + rd * tw;
      along = hp.z / HZ;
    } else {
      let wz = select(-HZ, HZ, w == 3);
      tw = (wz - eye.z) / rd.z;
      hp = eye + rd * tw;
      along = hp.x / HX;
    }
    if (tw > 0.0 && tw < tFloor && hp.y > 0.0 && hp.y < WALL && abs(along) < 1.0) {
      let near = w == 3;
      // Rims: the top edge and the vertical corners glint.
      let px = 1.0 / (view.res.y * 0.6);
      let top = exp(-pow((WALL - hp.y) / (0.004 + px * tw), 2.0));
      let corner = exp(-pow((1.0 - abs(along)) * select(HZ, HX, w >= 2) / (0.003 + px * tw), 2.0));
      // The right wall holds the bar; the others see it reflected.
      let lit = select(0.35, 1.0, w == 1) * (0.4 + 0.6 * exp(-(HX - hp.x) * 1.2));
      glass += BAR * (top * 0.5 + corner * 0.25) * lit * bright;
      // The pane itself: a faint sheen, brighter toward its lit top edge.
      glass += vec3f(0.008, 0.011, 0.015) * (0.5 + 1.5 * hp.y / WALL) * lit * select(1.0, 0.5, near) * bright;
      through *= select(0.94, 0.9, near);
      if (w == 1) {
        // The bar itself, seen on the far side through the glass.
        let dy = abs(hp.y - 0.06);
        let barY = exp(-pow(dy / 0.008, 2.0)) * 1.6 + exp(-dy / 0.03) * 0.12;
        glass += BAR * barY * smoothstep(1.0, 0.92, abs(along)) * bright;
      }
    }
  }

  if (rd.y < 0.0) {
    let hp = eye + rd * tFloor;
    let inside = abs(hp.x) < HX && abs(hp.z) < HZ;
    if (inside) {
      // The plate: black, faintly textured, with a dull sheen of the bar.
      let fel = fbm(hp.xz * 60.0) * 0.5 + fbm(hp.xz * 9.0) * 0.5;
      let sheen = exp(-(HX - hp.x) * 3.0) * (0.5 + 0.5 * fel);
      col = vec3f(0.006, 0.007, 0.009) * (0.7 + 0.6 * fel) + BAR * sheen * 0.025 * bright;

      // The vapour layer just above it.
      let tl = (LAYER - eye.y) / min(rd.y, -1e-4);
      let lp = eye + rd * tl;
      let tuv = plateUv(lp.x, lp.z);
      // Only vapour inside the tank: past its walls the layer is just air.
      let inTank = step(abs(lp.x), HX) * step(abs(lp.z), HZ);
      let st = textureSampleLevel(state, samp, tuv, 0.0) * inTank;
      // A little glow round the brightest droplets, as light scatters in mist.
      let o = vec2f(2.5) / vec2f(textureDimensions(state));
      let halo = (textureSampleLevel(state, samp, tuv + vec2f(o.x, 0.0), 0.0).r + textureSampleLevel(state, samp, tuv - vec2f(o.x, 0.0), 0.0).r + textureSampleLevel(state, samp, tuv + vec2f(0.0, o.y), 0.0).r + textureSampleLevel(state, samp, tuv - vec2f(0.0, o.y), 0.0).r) * 0.25 * inTank;
      let L = barLight(lp.x, LAYER) * bright;
      let fresh = 1.0 - exp(-st.r * 0.9);
      let mist = 1.0 - exp(-st.g * 0.6);
      let trackCol = mix(vec3f(0.66, 0.77, 0.94), vec3f(1.0, 0.98, 0.95), fresh);
      col += trackCol * (fresh * 2.2 + mist * 0.5 + (1.0 - exp(-halo)) * 0.35) * L;

      // Haze in the beam, slowly turning, and a fine rain of droplets.
      let haze = fbm(lp.xz * 3.0 + vec2f(t * 0.02, -t * 0.015)) * fbm(lp.xz * 1.3 - vec2f(t * 0.012, 0.0));
      col += vec3f(0.04, 0.05, 0.07) * haze * view.shift.w * L;
      // Offset so no cell row or column sits on the hash's zero line.
      let q = lp.xz * 90.0 + vec2f(173.3, 291.7);
      let c = floor(q);
      let h = hash21(c + floor(t * 3.0 + hash21(c) * 3.0));
      if (h > 0.985) {
        let d = length(fract(q) - 0.5);
        col += BAR * exp(-d * d * 40.0) * 0.25 * L;
      }

      // The source in your hand: a needle tip catching the light.
      let sd = length(vec2f(lp.x + HX, HZ - lp.z) - view.source.xy) * view.eye.w * view.res.y / max(tl, 0.3);
      col += vec3f(1.0, 0.86, 0.66) * view.source.z * (exp(-sd * sd * 0.05) * 1.2 + exp(-sd * 0.05) * 0.05);

      // The magnet under the plate, when it is turned up, glows faintly blue
      // through the gap round the plate's edge.
      let edge = min(HX - abs(hp.x), HZ - abs(hp.z));
      col += vec3f(0.02, 0.05, 0.14) * view.look.w * exp(-edge * 60.0);
    } else {
      // The table round the tank, dark wood barely lit by the bar.
      let grain = fbm(vec2f(hp.x * 3.0, hp.z * 40.0));
      let spill = exp(-max(length(vec2f(max(abs(hp.x) - HX, 0.0), max(abs(hp.z) - HZ, 0.0))), 0.0) * 4.0);
      col = vec3f(0.018, 0.012, 0.008) * (0.6 + 0.6 * grain) * (0.2 + 2.2 * spill * exp(-(HX - hp.x) * 0.9)) * bright;
    }
  }
  col = col * through + glass;

  // Vignette, a soft tone curve and dither.
  let e = uv * (1.0 - uv);
  col *= pow(clamp(e.x * e.y * 20.0, 0.0, 1.0), 0.25);
  col = col / (1.0 + col * 0.4);
  col += (hash21(uv * view.res + fract(t) * 7.0) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

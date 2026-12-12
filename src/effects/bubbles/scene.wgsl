// Soap bubbles drifting across a garden, photographed with a long lens so
// the garden behind is a soft wash of leaves, sky and bokeh. Each bubble is
// a thin sphere of soap film: almost clear in the middle, where you look
// straight through it at a slightly bent garden, and coloured toward the
// rim, where the film is seen edge on. Its colour is thin-film
// interference, and the film is thinner at the top where it drains and
// swirls slowly, so the bands move. Two windows of sky sit in each bubble
// as reflections. A bubble that pops throws a ring of droplets.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cfg: vec4f,                  // count, film strength, wand x, wand y
  wand: vec4f,                 // wand presence, wand radius, unused, unused
  b: array<vec4f, 18>,         // centre x, y, radius, age
  c: array<vec4f, 18>,         // wobble phase, seed, pop 0..1 (0 alive), unused
}
@group(0) @binding(0) var<uniform> view: View;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// The garden, far out of focus: sky above, a band of foliage below, and
/// soft discs of light where the sun comes through the leaves.
fn garden(x: vec2f) -> vec3f {
  let y = x.y;
  var c = mix(vec3f(0.33, 0.52, 0.36), vec3f(0.62, 0.79, 0.93), smoothstep(0.25, 0.85, y + 0.12 * (vnoise(vec2f(x.x * 1.6, 3.0)) - 0.5)));
  c = mix(c, vec3f(0.84, 0.91, 0.97), smoothstep(0.8, 1.15, y));
  // Dark masses of leaves.
  let leaf = vnoise(x * 2.2 + 7.0) * 0.6 + vnoise(x * 5.0) * 0.4;
  c = mix(c, vec3f(0.14, 0.28, 0.2), smoothstep(0.55, 0.8, leaf) * smoothstep(0.85, 0.3, y) * 0.75);
  // Bokeh: a few soft discs of sun through the leaves, sparse and uneven.
  for (var j = 0; j < 2; j++) {
    let cell = select(0.24, 0.13, j == 1);
    let g = x / cell + f32(j) * 0.37;
    let id = floor(g);
    let h = hash21(id + f32(j) * 17.0);
    let o = vec2f(hash21(id + 3.1), hash21(id + 8.7)) - 0.5;
    let d = length(fract(g) - 0.5 - o * 0.45) * cell;
    let r = cell * (0.12 + 0.12 * hash21(id + 5.5));
    let disc = smoothstep(r, r * 0.82, d) * step(0.7, h) * smoothstep(0.15, 0.4, y) * smoothstep(0.85, 0.55, y);
    c += mix(vec3f(0.7, 0.85, 0.55), vec3f(0.95, 1.0, 0.9), h) * disc * (0.16 + 0.1 * f32(j));
  }
  return c;
}

/// Thin-film interference colour for soap film of thickness t.
fn film(t: f32) -> vec3f {
  let ph = t * vec3f(1.0, 1.2, 1.45) * 6.2831853;
  return 0.5 + 0.5 * cos(ph + vec3f(0.0, 1.1, 2.2));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let strength = view.cfg.y;
  let n = i32(view.cfg.x);

  // First, how the bubbles bend the garden behind them.
  var bend = vec2f(0.0);
  for (var i = 0; i < 18; i++) {
    if (i >= n) { break; }
    let B = view.b[i];
    let C = view.c[i];
    if (C.z > 0.0) { continue; }
    let q = (x - B.xy) / B.z;
    let d2 = dot(q, q);
    if (d2 < 1.0) { bend -= q * B.z * 0.06 * (1.0 - sqrt(1.0 - d2)); }
  }
  var col = garden(x + bend);

  for (var i = 0; i < 18; i++) {
    if (i >= n) { break; }
    let B = view.b[i];
    let C = view.c[i];
    let r = B.z * (1.0 + 0.015 * sin(view.time * 5.0 + C.x));
    let q = (x - B.xy) / r;
    let d2 = dot(q, q);
    if (C.z > 0.0) {
      // Popping: a ring of droplets flung outward, fading.
      let p = C.z;
      let a = atan2(q.y, q.x);
      let k = floor(a / 6.2831853 * 18.0);
      let ak = (k + 0.5) / 18.0 * 6.2831853 + (hash21(vec2f(k, C.y)) - 0.5) * 0.25;
      let rr = 1.0 + p * (0.6 + 0.5 * hash21(vec2f(C.y, k)));
      let dp = length(q - vec2f(cos(ak), sin(ak)) * rr) * r;
      let drop = 1.0 - smoothstep(0.5 * px, 1.6 * px + 0.0015, dp);
      col = mix(col, vec3f(0.95, 0.98, 1.0), drop * (1.0 - p) * 0.8);
      continue;
    }
    let edge = 1.0 - smoothstep(1.0 - 1.5 * px / r, 1.0, sqrt(d2));
    if (edge <= 0.0) { continue; }
    let z = sqrt(max(1.0 - d2, 0.0));
    let nrm = vec3f(q, z);
    // Film thickness: thinner on top where it drains, swirling slowly.
    let sw = vnoise(q * 2.5 + vec2f(view.time * 0.15, -view.time * 0.1) + C.y * 20.0);
    let sw2 = vnoise(q * 6.0 - vec2f(0.0, view.time * 0.25) + C.y * 9.0);
    let t = 0.55 + 0.45 * (1.0 - q.y) * 0.5 + 0.5 * sw + 0.15 * sw2 + B.w * 0.01;
    let fres = 0.03 + 0.97 * pow(1.0 - z, 3.0);
    var c = col;
    let fc = film(t);
    c = mix(c, c * 0.85 + fc * 0.75, min(1.0, fres * 1.4) * strength);
    // A faint sheen of colour across the whole face.
    c += (fc - 0.5) * 0.06 * strength;
    // Reflections: the bright sky as a soft crescent along the upper left,
    // the garden as a dim one low on the right, and a crisp highlight.
    let up = dot(nrm, normalize(vec3f(-0.5, 0.65, 0.55)));
    c += vec3f(0.95, 0.98, 1.0) * smoothstep(0.55, 0.9, up) * fres * 0.9;
    let low = dot(nrm, normalize(vec3f(0.55, -0.6, 0.55)));
    c += vec3f(0.6, 0.8, 0.6) * smoothstep(0.7, 0.95, low) * fres * 0.25;
    c += vec3f(1.0) * smoothstep(0.08, 0.0, length(q - vec2f(-0.42, 0.48))) * 0.7;
    c += vec3f(1.0) * smoothstep(0.035, 0.0, length(q - vec2f(0.4, -0.45))) * 0.25;
    // The thin dark outline a bubble shows against bright ground.
    c *= 1.0 - 0.18 * smoothstep(0.93, 1.0, sqrt(d2));
    col = mix(col, c, edge);
  }

  // The wand: a plastic ring where the hand is, wet with film.
  let wp = view.wand.x;
  if (wp > 0.01) {
    let wr = view.wand.y;
    let dw = abs(length(x - view.cfg.zw) - wr) - 0.0035;
    let ring = 1.0 - smoothstep(-px, px, dw);
    let shade = 0.75 + 0.25 * clamp((x.y - view.cfg.w) / max(wr, 1e-3), -1.0, 1.0);
    col = mix(col, vec3f(0.92, 0.36, 0.55) * shade, ring * wp);
  }

  let e = uv * (1.0 - uv);
  col *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 1.3) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

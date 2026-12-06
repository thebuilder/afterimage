// The plate, shown: deep night, the long exposure of every comet's path
// tone mapped so crossings bloom toward white, the masses as small hot
// cores with halos, each comet's head, and while you aim, the band you are
// pulling and a dotted line of where the throw will go.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  aim: vec4f,                  // anchor xy, pointer xy (board units)
  aimOn: vec4f,                // aiming 0..1, exposure, _, _
  mass: array<vec4f, 3>,       // xy, strength, core radius
  head: array<vec4f, 12>,      // xy, brightness, palette index
  path: array<vec4f, 20>,      // predicted path, two points per entry
}
@group(0) @binding(0) var plate: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

fn palette(i: f32) -> vec3f {
  let k = i32(i) % 5;
  if (k == 0) { return vec3f(0.35, 0.8, 1.0); }
  if (k == 1) { return vec3f(1.0, 0.42, 0.7); }
  if (k == 2) { return vec3f(1.0, 0.74, 0.35); }
  if (k == 3) { return vec3f(0.6, 1.0, 0.7); }
  return vec3f(0.72, 0.55, 1.0);
}

fn segD(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / max(dot(ba, ba), 1e-12), 0.0, 1.0);
  return length(p - a - ba * h);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;

  // Night, a little bluer toward the masses.
  var col = vec3f(0.012, 0.014, 0.028);
  for (var i = 0; i < 3; i++) {
    let m = view.mass[i];
    let d = length(x - m.xy);
    col += vec3f(0.03, 0.035, 0.07) * m.z * exp(-d * d / 0.06);
  }

  // The exposure.
  let L = textureSampleLevel(plate, samp, uv, 0.0).rgb * view.aimOn.y;
  let lum = max(max(L.r, L.g), L.b);
  let toned = (vec3f(1.0) - exp(-L)) ;
  // Dense crossings drift toward white, as film does.
  col += mix(toned, vec3f(1.0 - exp(-lum)), smoothstep(1.5, 5.0, lum) * 0.6);

  // The masses: a hot core, a thin bright ring and a soft halo.
  for (var i = 0; i < 3; i++) {
    let m = view.mass[i];
    let d = length(x - m.xy);
    let core = 1.0 - smoothstep(m.w - px, m.w + px, d);
    let ring = exp(-pow((d - m.w * 1.9) / (px * 1.3), 2.0)) * 0.25;
    col = mix(col, vec3f(1.0, 0.96, 0.88), core);
    col += vec3f(1.0, 0.85, 0.65) * (ring + 0.5 * exp(-d * d / (m.w * m.w * 12.0))) * m.z;
  }

  // Comet heads.
  for (var i = 0; i < 12; i++) {
    let h = view.head[i];
    if (h.z <= 0.0) { continue; }
    let d = length(x - h.xy);
    let pc = palette(h.w);
    col += (vec3f(1.0) * exp(-d * d / (px * px * 4.0)) + pc * 0.6 * exp(-d * d / (px * px * 60.0))) * h.z;
  }

  // Aiming: the band from where you pressed to the pointer, and the
  // predicted path as dots that fade with time.
  let aimK = view.aimOn.x;
  if (aimK > 0.0) {
    let band = segD(x, view.aim.xy, view.aim.zw);
    col += vec3f(0.8, 0.85, 1.0) * (1.0 - smoothstep(0.4 * px, 1.6 * px, band)) * 0.55 * aimK;
    let ad = length(x - view.aim.xy);
    col += vec3f(1.0) * (1.0 - smoothstep(3.0 * px, 4.5 * px, ad)) * aimK;
    for (var i = 0; i < 20; i++) {
      let e = view.path[i];
      let k = f32(i) / 20.0;
      let d0 = length(x - e.xy);
      let d1 = length(x - e.zw);
      let r = px * mix(2.2, 1.2, k);
      let dots = (1.0 - smoothstep(r - px * 0.7, r + px * 0.7, d0)) + (1.0 - smoothstep(r - px * 0.7, r + px * 0.7, d1));
      col += vec3f(0.85, 0.9, 1.0) * dots * (1.0 - k) * 0.8 * aimK;
    }
  }

  let ev = uv * (1.0 - uv);
  col *= mix(0.7, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// Draw the sheet: liquid crystal film over a black backing, laid on a table and
// not quite flat. Cool, it is black gloss; as it warms it runs through the
// spectrum, and where a palm lay hottest it runs through it a second time.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { filmic, hash21 } from "../../shaders/common.wgsl";

struct View {
  texel: vec2f,
  res: vec2f,
  time: f32,
  aspect: f32,
  _p0: f32,
  _p1: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

const TURN: mat2x2f = mat2x2f(0.80, 0.60, -0.60, 0.80);

/// The film's colour at heat t: the play of colour of a real thermochromic sheet.
fn crystal(t: f32) -> vec3f {
  let k = array<vec3f, 13>(
    vec3f(0.004, 0.004, 0.006),
    vec3f(0.20, 0.018, 0.010), // rust
    vec3f(0.85, 0.12, 0.012), // copper
    vec3f(1.05, 0.56, 0.030), // gold
    vec3f(0.30, 0.80, 0.060), // green
    vec3f(0.015, 0.66, 0.38), // jade
    vec3f(0.010, 0.44, 0.86), // sky
    vec3f(0.035, 0.09, 0.90), // blue
    vec3f(0.22, 0.030, 0.62), // violet
    vec3f(0.66, 0.035, 0.42), // magenta, and round again
    vec3f(1.05, 0.18, 0.075), // coral
    vec3f(1.10, 0.70, 0.12), // gold
    vec3f(0.75, 1.0, 0.45), // pale green
  );
  let x = clamp((t - 0.05) / 1.45, 0.0, 0.9999) * 12.0;
  let i = u32(floor(x));
  let f = smoothstep(0.0, 1.0, x - f32(i));
  return mix(k[i], k[i + 1u], f);
}

/// Crumpled foil is flat everywhere but at its creases: a patchwork of little
/// planes, each tipped its own way. xy is the tilt at p, z how close the
/// nearest crease is.
fn facets(p: vec2f, seed: f32) -> vec3f {
  let c = floor(p);
  var d1 = 9.0;
  var d2 = 9.0;
  var a = vec2f(0.0);
  var b = vec2f(0.0);
  var pa = vec2f(0.0);
  var pb = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = c + vec2f(f32(i), f32(j));
      let h = vec2f(hash21(id + seed), hash21(id * 1.37 + seed + 5.1));
      let at = id + 0.08 + 0.84 * h;
      let d = dot(p - at, p - at);
      if (d < d1) { d2 = d1; pb = pa; b = a; d1 = d; a = id; pa = at; } else if (d < d2) { d2 = d; b = id; pb = at; }
    }
  }
  let edge = (d2 - d1) / (2.0 * max(length(pb - pa), 1e-4));
  let ta = vec2f(hash21(a + seed + 21.0), hash21(a * 1.21 + seed + 33.0)) * 2.0 - 1.0;
  let tb = vec2f(hash21(b + seed + 21.0), hash21(b * 1.21 + seed + 33.0)) * 2.0 - 1.0;
  let k = 0.5 * smoothstep(0.035, 0.0, edge);
  // No plane is quite flat: each is dished a little, so a reflection runs
  // across it instead of filling it.
  let ca = (p - pa) * (0.9 + 1.3 * hash21(a + seed + 51.0));
  let cb = (p - pb) * (0.9 + 1.3 * hash21(b + seed + 51.0));
  return vec3f(mix(ta + ca, tb + cb, k), edge);
}

/// The room in the metal: tall windows with hard edges over a dark ceiling,
/// and one warm lamp, so every facet is either bright or black.
fn room(r: vec2f) -> vec3f {
  let q = vec2f(r.x * 0.94 + r.y * 0.34, r.y * 0.94 - r.x * 0.34);
  let x = abs(abs(q.x + 0.10) - 0.30);
  let pane = smoothstep(0.300, 0.040, x) * smoothstep(1.05, 0.55, abs(q.y - 0.10)) * mix(0.5, 1.2, smoothstep(-0.7, 0.7, q.y));
  let l = (q - vec2f(1.05, -0.30)) * vec2f(1.0, 1.5);
  let lamp = smoothstep(1.30, 0.0, length(l));
  let floor_ = smoothstep(-0.2, -1.2, q.y);
  return vec3f(0.84, 0.95, 1.12) * pane * 1.9 + vec3f(1.05, 0.86, 0.66) * lamp * 0.8 + vec3f(0.30, 0.34, 0.42) * (0.75 + 0.6 * q.y) + vec3f(0.12, 0.075, 0.05) * floor_;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y);
  // Big planes from being folded, smaller ones from being crushed, and fine
  // wrinkles that come thick in some places and hardly at all in others.
  let warp = vec2f(simplex2d(p * 1.6 + 3.0), simplex2d(p * 1.6 - 8.0)) * 0.035;
  let much = smoothstep(-0.45, 0.55, simplex2d(p * 1.05 + 31.0));
  let f1 = facets(TURN * (p + warp) * vec2f(3.3, 2.5), 3.0);
  let f2 = facets((p + warp * 0.7) * vec2f(4.4, 5.8) + f1.xy * 0.10, 17.0);
  let f3 = facets(TURN * p * vec2f(15.0, 11.0) + f2.xy * 0.18, 41.0);
  let roll = vec2f(simplex2d(p * 2.4 + 12.0), simplex2d(p * 2.4 - 5.0));
  let g = f1.xy * 0.20 + f2.xy * (0.09 + 0.10 * much) + f3.xy * (0.015 + 0.055 * much) + roll * 0.10;

  // Where a crease stands up it lifts off the warmth beneath it.
  let px1 = 2.2 * 1.5 / view.res.y;
  let ridge = 0.55 * smoothstep(0.030 + px1, 0.0, f1.z) + 0.40 * smoothstep(0.045 + px1 * 2.0, 0.0, f2.z) * (0.4 + 0.6 * much);
  let raised = clamp(ridge, 0.0, 1.0);
  let drift = simplex2d(p * 5.0);
  var t = textureSampleLevel(state, samp, uv + g * 0.012, 0.0).r;
  // The room is never one temperature: slow warm air crosses the table.
  let air = simplex2d(p * 1.15 + vec2f(view.time * 0.045, -view.time * 0.030)) * 0.6 + simplex2d(p * 2.6 - vec2f(view.time * 0.05, 9.0)) * 0.4;
  let quiet = smoothstep(-0.25, 0.45, p.x / max(view.aspect, 0.8) * 1.6 + p.y * 0.9 + 0.12);
  t += 0.110 * smoothstep(-0.25, 0.85, air) * quiet;
  t *= (1.0 - 0.30 * raised) * (0.985 + 0.045 * drift);

  // The coating is a stain in the varnish over bright metal, so its colour is
  // as light or dark as whatever the facet under it mirrors.
  let grain = simplex2d(p * vec2f(60.0, 900.0)) * 0.5 + simplex2d(p * 330.0) * 0.5;
  let r = g * 2.3 + vec2f(p.x * 0.55 - 0.20, p.y * 0.60 + 0.05) + grain * 0.006;
  let seen = room(r);
  let lit = dot(seen, vec3f(0.30, 0.45, 0.25));
  let ink = crystal(t);
  let warm = smoothstep(0.08, 0.30, t);
  let lean = dot(g, vec2f(-0.60, 0.80));
  let steel = seen * vec3f(0.066, 0.070, 0.082) + vec3f(0.007, 0.008, 0.011);
  var col = mix(steel, ink * (0.52 + 0.60 * min(lit, 1.6)) * clamp(1.0 + lean * 0.9, 0.55, 1.5), warm);
  col += seen * seen * 0.030 * warm;
  // Creases: the coating has cracked along them and the bare metal glints.
  let glint = smoothstep(0.007 + px1, 0.0, f1.z) * (0.55 * smoothstep(-0.2, 0.6, simplex2d(p * 7.0 + 2.0))) + 0.55 * smoothstep(0.012 + px1 * 2.0, 0.0, f2.z) * much * smoothstep(0.0, 0.6, simplex2d(p * 9.0 - 4.0));
  col += vec3f(0.80, 0.88, 1.0) * glint * (0.02 + 0.50 * smoothstep(-0.2, 0.7, lean + 0.4 * lit));

  col *= 1.0 - 0.45 * smoothstep(0.45, 1.05, length((uv - vec2f(0.55, 0.48)) * vec2f(1.1, 1.0)));
  col = pow(filmic(col * 1.12), vec3f(1.0 / 1.55));
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

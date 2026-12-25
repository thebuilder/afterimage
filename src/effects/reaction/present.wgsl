// A brain coral seen from just above, lit through moving water. The chemical is
// its height: ridges of flesh with grooves between, over the swell of the head
// they grow on. Everything here is worked out from that one height.
import { filmic, dither } from "../../shaders/common.wgsl";
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";

struct Present {
  /// One cell of the simulation, in uv.
  texel: vec2f,
  relief: f32,
  time: f32,
  hand: vec2f,
  /// How far the flesh has drawn back under the hand.
  shy: f32,
  aspect: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> present: Present;

/// Smooth cubic reading of the field in four taps: a plain linear one shows the
/// simulation's grid as facets once it is lit.
fn chem(uv: vec2f) -> f32 {
  let p = uv / present.texel - 0.5;
  let i = floor(p);
  let f = p - i;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (4.0 + f * f * (3.0 * f - 6.0)) / 6.0;
  let w2 = (1.0 + 3.0 * f + 3.0 * f * f - 3.0 * f * f * f) / 6.0;
  let w3 = f * f * f / 6.0;
  let a = w0 + w1;
  let b = w2 + w3;
  let pa = (i - 0.5 + w1 / a) * present.texel;
  let pb = (i + 1.5 + w3 / b) * present.texel;
  return a.y * (a.x * textureSampleLevel(state, samp, pa, 0.0).g + b.x * textureSampleLevel(state, samp, vec2f(pb.x, pa.y), 0.0).g) +
    b.y * (a.x * textureSampleLevel(state, samp, vec2f(pa.x, pb.y), 0.0).g + b.x * textureSampleLevel(state, samp, pb, 0.0).g);
}

/// Ridge profile 0..1, rounded over the top.
fn ridge(b: f32) -> f32 {
  let x = clamp((b - 0.03) / 0.30, 0.0, 1.0);
  return sqrt(1.0 - (1.0 - x) * (1.0 - x));
}
fn quick(uv: vec2f) -> f32 { return ridge(textureSampleLevel(state, samp, uv, 0.0).g); }

/// The head the ridges grow on: broad lobes, in screen half-heights.
fn swell(p: vec2f) -> f32 {
  let q = p + 0.25 * vec2f(simplex2d(p * 0.7 + 9.0), simplex2d(p * 0.7 - 5.0));
  return simplex2d(q * 0.75 + vec2f(3.0, 1.0)) * 0.5 + 0.16 * simplex2d(q * 1.9 + 11.0);
}

/// Light folded by the surface of the water above.
fn water(p: vec2f, t: f32) -> f32 {
  var q = p * 2.1;
  var c = 0.0;
  for (var i = 0; i < 4; i++) {
    let k = t * (0.55 - 0.09 * f32(i));
    q += vec2f(cos(k - q.x * 1.1) + sin(k * 0.8 + q.y), sin(k - q.y * 1.1) + cos(k * 0.9 + q.x)) * 0.55;
    c += 1.0 / (0.13 + abs(sin(q.x + k) * cos(q.y * 0.9 - k)) * 5.0 + 0.5 * abs(sin(q.x * 0.5 - q.y * 0.5)));
  }
  return clamp(c * 0.150, 0.0, 2.2);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let asp = vec2f(present.aspect, 1.0);
  let p = (uv - 0.5) * asp * 2.0;
  let from1 = (uv - present.hand) * asp * 2.0;
  let near = exp(-dot(from1, from1) * 9.0) * present.shy;

  // Lengths below are in units of a ridge's own scale, not of the grid.
  let t = present.texel * 1.42;
  let e = 0.75;
  let hc = ridge(chem(uv));
  let hx = ridge(chem(uv + vec2f(t.x * e, 0.0))) - ridge(chem(uv - vec2f(t.x * e, 0.0)));
  let hy = ridge(chem(uv + vec2f(0.0, t.y * e))) - ridge(chem(uv - vec2f(0.0, t.y * e)));
  let deep = present.relief * (1.0 - 0.62 * near);

  let o = 0.02;
  let sw = swell(p);
  let lobe = vec2f(swell(p + vec2f(o, 0.0)) - sw, swell(p + vec2f(0.0, o)) - sw) / o;

  // Fine flesh: a pebbled skin, and on the slopes the thin ribs that run from
  // the ridge down into the groove.
  let g = vec2f(hx, hy);
  let steep = clamp(length(g) * 1.6, 0.0, 1.0);
  // Open floor: where no ridge stands anywhere near.
  var around = 0.0;
  for (var i = 0; i < 14; i++) {
    let a = f32(i) * 2.399963 + 0.2;
    around += quick(uv + vec2f(cos(a), sin(a)) * t * (3.0 + 6.5 * sqrt((f32(i) + 0.5) / 14.0)));
  }
  let bare = (1.0 - smoothstep(0.24, 0.54, around / 14.0)) * (1.0 - smoothstep(0.05, 0.40, hc));
  let px = uv / t;
  let grain = vec2f(simplex2d(px * 0.62), simplex2d(px * 0.62 + 31.0));

  // y runs down the screen, so the light from the upper left has negative y.
  let n = normalize(vec3f(-g * 1.35 * deep - lobe * 0.62 - grain * 0.11, 1.0));
  let key = normalize(vec3f(-0.52, -0.60, 0.62));
  let view = normalize(vec3f(-p * 0.16, 1.0));

  // Shadow: walk toward the light and see whether a ridge stands in the way.
  var shade = 1.0;
  for (var i = 1; i <= 8; i++) {
    let s = f32(i) * 0.85;
    let h = quick(uv + key.xy / length(key.xy) * t * s);
    shade = min(shade, 1.0 - smoothstep(0.0, 0.42, (h - hc) * deep - s * 0.070));
  }
  // Grooves are closed in by their walls.
  var pit = 0.0;
  for (var i = 0; i < 8; i++) {
    let a = f32(i) * 0.7853981634 + 0.4;
    pit += max(quick(uv + vec2f(cos(a), sin(a)) * t * 4.2) - hc, 0.0);
  }
  let open = 1.0 - clamp(pit / 8.0 * 1.90 * deep, 0.0, 0.93);

  let caust = water(p + lobe * 0.3, present.time);
  let dif = max(dot(n, key), 0.0);
  // Flesh lets light through, so the turn into shade is soft and red.
  let wrap = max((dot(n, key) + 0.45) / 1.45, 0.0);

  // Colour goes by region, as it does across a real head: rust and rose ridges
  // over grooves that glow green, some lobes gone to violet and gold.
  let zone = simplex2d(p * 0.55 + vec2f(1.5, -2.0)) * 0.5 + 0.5 + (uv.x - 0.5) * 0.35;
  var top = mix(vec3f(0.62, 0.085, 0.115), vec3f(0.80, 0.27, 0.085), smoothstep(0.25, 0.60, zone));
  top = mix(top, vec3f(0.74, 0.44, 0.20), smoothstep(0.72, 1.0, zone));
  var cup = mix(vec3f(0.010, 0.25, 0.27), vec3f(0.020, 0.42, 0.32), smoothstep(0.2, 0.6, zone));
  cup = mix(cup, vec3f(0.030, 0.30, 0.46), smoothstep(0.66, 1.0, zone));
  let crest = smoothstep(0.30, 0.86, hc);
  var skin = mix(cup, top, crest);
  // Ridge tops are thin and paler, with a dusting of polyps.
  skin = mix(skin, skin * 1.25 + vec3f(0.16, 0.10, 0.08), smoothstep(0.90, 1.0, hc) * 0.6);
  skin *= 0.86 + 0.22 * grain.x * steep + 0.14 * simplex2d(px * 0.09);
  // The floor is pale sand over old skeleton: grains, pores and a few shells.
  let grit = simplex2d(px * 1.35) * 0.5 + simplex2d(px * 0.42 + 7.0) * 0.5;
  let pore = smoothstep(0.62, 0.86, simplex2d(px * 0.40 + 60.0)) * 0.30;
  // Swell has combed it into small ripples.
  let comb = sin((p.x * 0.55 + p.y) * 46.0 + simplex2d(p * 2.6) * 2.6 + simplex2d(p * 7.0) * 0.6);
  let sand = vec3f(0.50, 0.50, 0.40) * (0.92 + 0.16 * grit + 0.17 * comb) * (1.0 - pore) + vec3f(0.30, 0.22, 0.14) * smoothstep(0.62, 0.80, simplex2d(px * 0.55 + 90.0)) * 0.6;
  skin = mix(skin, sand, bare);
  // Touched flesh blanches as it draws in.
  skin = mix(skin, vec3f(0.80, 0.62, 0.50), near * 0.45 * crest);

  let sun = vec3f(1.0, 0.93, 0.78) * (0.55 + 0.95 * caust);
  let blue = vec3f(0.10, 0.26, 0.36);
  var col = skin * (sun * dif * shade * 1.55 + blue * (0.55 + 0.45 * n.z) * open);
  col += skin * vec3f(1.0, 0.34, 0.22) * (wrap - dif) * 0.65 * open * crest;
  // Grooves fluoresce: they give light back that never fell on them as green.
  col += cup * (1.0 - crest) * (1.0 - bare) * (0.34 + 0.30 * caust) * (0.15 + 0.85 * open);
  // Pools hold clear water, blue-green with depth.
  col = mix(col, col * vec3f(0.50, 0.98, 0.98) + vec3f(0.0, 0.020, 0.026), bare * 0.70);

  // Wet skin: one tight highlight, broken up by the pebbling.
  let hv = normalize(key + view);
  let spec = pow(max(dot(n, hv), 0.0), 60.0) * 0.75 + pow(max(dot(n, hv), 0.0), 14.0) * 0.16;
  col += vec3f(1.0, 0.97, 0.90) * spec * shade * (0.35 + 0.8 * caust);
  let fres = pow(1.0 - max(dot(n, view), 0.0), 4.0);
  col += vec3f(0.16, 0.42, 0.52) * fres * 0.35 * open;

  // The head falls away into blue water at the hollows and the frame's edge.
  let depth = smoothstep(0.05, -0.70, sw) * 0.26 + smoothstep(0.75, 1.75, length(p * vec2f(1.0 / max(present.aspect, 0.8), 0.85))) * 0.45;
  col = mix(col, vec3f(0.006, 0.045, 0.070), clamp(depth, 0.0, 0.88));
  // Calmer and deeper toward the lower left, where the name sits.
  col *= 1.0 - 0.45 * smoothstep(0.95, 0.20, length((uv - vec2f(0.0, 1.0)) / vec2f(0.62, 0.62)));
  col = filmic(col * 1.55);
  return vec4f(col + dither(uv, 1.0 / present.texel) , 1.0);
}

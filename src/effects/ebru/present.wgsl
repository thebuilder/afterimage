// The tray as seen: the marbled surface with a faint sheen of light on the
// size, darker toward its edges, the stylus hovering over it, and the strip
// of paper that skims the tray clean between patterns.
import { ground, thash, tnoise } from "./tray.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  hint: vec4f,   // stylus: x, y, radius, how visible
  wipe: vec4f,   // skim: front x, active, 0, 0
}
@group(0) @binding(0) var tray: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = view.aspect;
  let p = vec2f(uv.x * a, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  var col = textureSampleLevel(tray, samp, uv, 0.0).rgb;

  // Skimming: behind the strip the tray is clean, the strip itself is a band
  // of grey paper that has taken up some paint, and paint gathers ahead of it.
  if (view.wipe.y > 0.5) {
    let f = view.wipe.x;
    let x = p.x - f;
    let ahead = smoothstep(0.05, 0.0, x) * step(0.0, x);
    col *= 1.0 - 0.35 * ahead;
    let strip = smoothstep(-0.03 - px, -0.03, x) * smoothstep(px, 0.0, x);
    let paper = vec3f(0.62, 0.6, 0.56) * (0.9 + 0.1 * thash(floor(p * 300.0)));
    col = select(col, ground(p), x < -0.03);
    col = mix(col, paper * (0.75 + 0.25 * smoothstep(-0.03, 0.0, x)), strip);
  }

  // Wet paint is a skin on water: each colour stands a hair proud of its
  // neighbour, so light catches along the borders, and the whole surface
  // breathes under the window it mirrors.
  let e = 1.6 / vec2f(textureDimensions(tray));
  let lum = vec3f(0.35, 0.5, 0.15);
  let gx = dot(textureSampleLevel(tray, samp, uv + vec2f(e.x, 0.0), 0.0).rgb - textureSampleLevel(tray, samp, uv - vec2f(e.x, 0.0), 0.0).rgb, lum);
  let gy = dot(textureSampleLevel(tray, samp, uv - vec2f(0.0, e.y), 0.0).rgb - textureSampleLevel(tray, samp, uv + vec2f(0.0, e.y), 0.0).rgb, lum);
  let q = p * 2.3;
  let t = view.time * 0.22;
  let swell = vec2f(tnoise(q + vec2f(t, 3.0)) - tnoise(q + vec2f(t + 0.35, 3.0)), tnoise(q + vec2f(7.0, -t)) - tnoise(q + vec2f(7.0, 0.35 - t)));
  var n = swell * 0.55 - vec2f(gx, gy) * 0.42;
  // The stylus dimples the surface where it stands.
  let hd = p - view.hint.xy;
  let hl = max(length(hd), 1e-4);
  n += hd / hl * view.hint.w * (0.45 * exp(-hl * hl / 0.0011) + 0.10 * sin(hl * 150.0 - view.time * 9.0) * exp(-hl / 0.05));
  let light = normalize(vec2f(0.55, 0.83));
  col *= 1.0 + 0.55 * clamp(dot(n, light), -0.4, 0.6);
  // Fine grit of pigment and gall in the skin.
  col *= 0.965 + 0.07 * tnoise(p * 420.0);
  // The window: tall panes, broken where the skin tilts.
  let m = p - vec2f(a * 0.80, 0.84) + n * 0.55;
  let pane = vec2f(m.x * 0.94 - m.y * 0.34, m.x * 0.34 + m.y * 0.94);
  let inside = smoothstep(0.200, 0.165, abs(pane.x)) * smoothstep(0.270, 0.225, abs(pane.y));
  let bars = smoothstep(0.004, 0.014, abs(pane.x)) * smoothstep(0.004, 0.014, abs(pane.y));
  col += vec3f(0.80, 0.90, 1.0) * inside * bars * (0.085 + 0.05 * pane.y / 0.27);
  col += vec3f(0.075, 0.080, 0.085) * exp(-dot(m, m) * 5.0);
  // Sparks where a border faces the sun square on.
  col += vec3f(1.0, 0.95, 0.85) * pow(clamp(dot(n, light) * 3.2, 0.0, 1.0), 3.0) * 0.30;

  // The tray darkens toward its rim, and the lower left stays quiet.
  col *= 1.0 - 0.38 * smoothstep(0.35, 0.95, length(uv - 0.5) * 1.25);
  col *= 1.0 - 0.18 * exp(-dot(p * vec2f(1.1, 1.6), p * vec2f(1.1, 1.6)) * 2.0);

  // The stylus: a steel needle in a turned beech handle, leaning in from the
  // lower right, with its shadow on the paint and its image in it.
  let h = view.hint;
  if (h.w > 0.001) {
    let lift = 0.030 * (1.0 - smoothstep(0.75, 0.45, h.w));
    let tip = h.xy + vec2f(0.30, 0.6) * lift;
    let ax = normalize(vec2f(0.62, -0.78));
    let nr = vec2f(-ax.y, ax.x);
    let sq = p - h.xy - vec2f(0.012, -0.004);
    let sx = normalize(vec2f(0.80, -0.60));
    let su = dot(sq, sx);
    let sv = abs(dot(sq, vec2f(-sx.y, sx.x)));
    let sr = mix(0.0016, 0.0125, smoothstep(0.10, 0.16, su));
    col *= 1.0 - 0.42 * h.w * smoothstep(sr + 0.003 + 0.05 * max(su, 0.0), sr * 0.3, sv) * smoothstep(-0.004, 0.004, su) * smoothstep(0.55, 0.0, su);
    let d = p - tip;
    let u = dot(d, ax);
    let v = dot(d, nr);
    let steel = 0.0011 + 0.0021 * smoothstep(0.0, 0.10, u);
    let wood = 0.0100 + 0.0030 * sin(clamp((u - 0.115) / 0.10, 0.0, 1.0) * 3.14159) + 0.004 * smoothstep(0.2, 0.7, u);
    let handle = smoothstep(0.114, 0.118, u);
    let ferrule = smoothstep(0.100, 0.102, u) * (1.0 - handle);
    let rad = mix(mix(steel, 0.0072, ferrule), wood, handle);
    let on = smoothstep(rad + px, rad - px * 0.6, abs(v)) * smoothstep(-px, px, u) * smoothstep(0.0, 0.25, h.w);
    if (on > 0.0) {
      let k = clamp(v / rad, -1.0, 1.0);
      let up = sqrt(1.0 - k * k);
      let glint = exp(-pow((k - 0.38) / 0.16, 2.0));
      var tool = mix(vec3f(0.23, 0.235, 0.245) * (0.35 + 0.8 * up) + 0.75 * glint, vec3f(0.62, 0.46, 0.22) * (0.30 + 0.8 * up) + 0.55 * glint, ferrule);
      let grain = tnoise(vec2f(u * 22.0, v * 900.0)) * 0.6 + tnoise(vec2f(u * 60.0, v * 2100.0)) * 0.4;
      let turned = 1.0 - 0.45 * (smoothstep(0.0022, 0.0, abs(u - 0.150)) + smoothstep(0.0022, 0.0, abs(u - 0.156)));
      let beech = mix(vec3f(0.42, 0.235, 0.115), vec3f(0.66, 0.42, 0.235), grain) * (0.28 + 0.80 * up + 0.25 * k) * turned + 0.13 * glint;
      tool = mix(tool, beech, handle);
      col = mix(col, tool, on);
    }
  }

  // A static dither keeps the dark gradients from banding.
  col += (thash(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// The cloud deck: thick cloud in red, thin high ice cloud in green, wind
// speed in blue. Cover is heavy round a low and clear under a high. Round
// each low the noise the clouds are cut from is wound up by an angle that
// grows toward the centre, and two spiral arms are laid over it, so every
// low draws its own hook of cloud. The deeper the low, the tighter the wind
// up, and a deep one opens an eye.
import { EYE, RADIUS, fbm, globe, noise, pressure, rayAt, toChart } from "./chart.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  sys: array<vec4f, 6>,        // centre x, y (chart), depth hPa (negative low), radius
}
@group(0) @binding(0) var<uniform> view: View;

fn turn(d: vec2f, a: f32) -> vec2f {
  let c = cos(a);
  let s = sin(a);
  return vec2f(c * d.x - s * d.y, s * d.x + c * d.y);
}

/// The noise as the wind has carried it: wound round every low, and spun on
/// by a little more as the cycle runs.
fn wound(p: vec2f, run: f32) -> vec2f {
  var q = p;
  for (var i = 0; i < 6; i++) {
    let s = view.sys[i];
    let d = p - s.xy;
    let r2 = dot(d, d) / (s.w * s.w);
    let force = -s.z / 21.0;
    let core = 1.0 / (0.16 + r2);
    q += turn(d, -force * exp(-r2 * 0.55) * (0.42 + 0.30 * run) * core * 0.62) - d;
  }
  return q;
}

fn deck(p: vec2f, cover: f32, run: f32, shift: f32) -> vec2f {
  let q = wound(p, run) + vec2f(view.time * -0.004 + shift * 3.7, shift * 1.9);
  let bend = vec2f(fbm(q * 3.0 + 5.0, 3), fbm(q * 3.0 + 31.0, 3)) - 0.5;
  let big = fbm(q * vec2f(3.0, 3.8) + bend * 1.3, 8);
  // Small cumulus in streets where the cover is broken.
  let small = fbm(q * 17.0 + bend * 3.0, 4);
  let lump = big + 0.16 * (small - 0.5);
  let puff = smoothstep(0.60, 0.80, small + 0.35 * (big - 0.5)) * smoothstep(0.38, 0.62, fbm(q * 2.1 + 90.0, 3)) * 0.42;
  let thick = max(smoothstep(0.80 - cover, 1.24 - cover, lump), puff * smoothstep(0.05, 0.22, cover));
  let ice = smoothstep(0.50, 0.92, fbm(vec2f(q.x * 2.0 + q.y * 1.3, q.y * 7.0 - q.x * 3.0) + bend * 2.6 + 50.0, 5) + 0.30 * (cover - 0.35))
    // Combed out by the jet: streaky, with soft ragged ends and no straight edge.
    * smoothstep(0.28, 0.66, fbm(q * vec2f(5.0, 8.0) + bend * 4.0 + 17.0, 5));
  return vec2f(thick, ice);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let rd = rayAt(uv, view.aspect);
  let hit = globe(rd);
  if (hit.x < 0.0) { return vec4f(0.0); }
  let p = toChart(EYE + rd * hit.x, view.aspect);

  // Fronts and fair weather, before the systems have their say.
  var cover = 0.27 + 0.18 * (fbm(p * 1.3 + 71.0, 3) - 0.5) + 0.05 * smoothstep(0.7, 1.4, p.y);
  var eye = 0.0;
  for (var i = 0; i < 6; i++) {
    let s = view.sys[i];
    let d = p - s.xy;
    let r = length(d) / s.w;
    if (s.z < 0.0) {
      let force = min(-s.z / 21.0, 2.0);
      let arm = 0.5 + 0.5 * cos(2.0 * atan2(d.y, d.x) + 4.6 * log(r + 0.06) - view.time * 0.05);
      let open = smoothstep(0.35, 1.5, r);
      cover += min(force, 1.5) * exp(-r * r * 0.50) * mix(0.34, 0.50 * arm * arm - 0.13, open);
      eye = max(eye, smoothstep(0.65, 1.5, force) * (1.0 - smoothstep(0.10, 0.21, r + 0.03 * noise(p * 60.0))));
    } else {
      cover -= s.z / 15.0 * exp(-r * r) * 0.17;
    }
  }
  cover = clamp(cover, 0.0, 0.74);

  // Two cycles half out of step, each fading as it starts over.
  let ph = view.time / 26.0;
  let a = fract(ph);
  let b = fract(ph + 0.5);
  let w = 1.0 - abs(a * 2.0 - 1.0);
  let one = deck(p, cover, a, floor(ph));
  let two = deck(p, cover, b, floor(ph + 0.5) + 0.5);
  var c = mix(two, one, w);
  // Blending two decks softens them; pull the edge back.
  c.x = smoothstep(0.03, 0.92, c.x);
  c *= 1.0 - 0.92 * eye;

  let g = pressure(p, view.sys).yz;
  return vec4f(c, length(g) * 0.01, 1.0);
}

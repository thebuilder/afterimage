// Cut paper. A slowly changing landscape of noise is sliced into ten levels,
// and each level is a sheet of coloured paper cut along its contour and
// stacked on the one below, deep blue at the bottom through teal, sand and
// coral to cream at the peaks. Every sheet sits a little higher than the
// last, so it shifts with the viewpoint and casts a soft shadow down and to
// the right onto the sheets beneath, and its cut edge catches the light on
// the side that faces it.
//
// Each pixel walks the sheets from the top down: sheet k is seen where the
// landscape, looked up at the pixel shifted by k times the tilt, rises above
// level k. The first sheet found is the one on top.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  tilt: vec4f,     // parallax per sheet x, y (board units), light x, y
  hand: vec4f,     // pointer x, y (board units), rise, radius
  cfg: vec4f,      // sheets, colour 0..1, grain 0..1, _
}
@group(0) @binding(0) var<uniform> view: View;

/// How far a sheet stands over the next, as the shift of its shadow.
const GAP = 0.021;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  // Quintic: the slope runs on smoothly from cell to cell, or the contours
  // would show a kink wherever they cross the lattice.
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let o = vec2f(31.0, 57.0);
  return mix(mix(hash21(i + o), hash21(i + o + vec2f(1.0, 0.0)), u.x), mix(hash21(i + o + vec2f(0.0, 1.0)), hash21(i + o + vec2f(1.0, 1.0)), u.x), u.y);
}

/// The landscape, 0..1, at board point p.
fn land(p: vec2f) -> f32 {
  let t = view.time;
  // A tall screen sees the landscape a little finer, so it keeps several hills.
  let wideL = smoothstep(0.9, 1.4, view.aspect);
  var q = p * 1.7 * (1.45 - 0.45 * wideL);
  // A slow warp, so the contours drift and reshape over minutes.
  q += 0.35 * vec2f(vnoise(q * 0.6 + vec2f(t * 0.018, 3.0)), vnoise(q * 0.6 + vec2f(7.0, -t * 0.015)));
  var s = 0.0;
  var a = 0.55;
  for (var i = 0; i < 3; i++) {
    s += a * vnoise(q);
    q = mat2x2f(1.7, 1.1, -1.1, 1.7) * q + vec2f(2.3, 4.1);
    a *= 0.45;
  }
  var h = s / 0.9;
  // A calm hollow lower left for the headline, a rise toward the right.
  let wide = smoothstep(0.9, 1.4, view.aspect);
  let calm = (p - vec2f(0.0, 0.0)) / vec2f(mix(1.4, view.aspect * 0.55, wide), mix(0.4, 0.55, wide));
  h -= 0.42 * (1.0 - smoothstep(0.35, 1.05, length(calm)));
  h += 0.12 * smoothstep(0.2, 1.0, p.x / view.aspect) * wide;
  // The hand raises a hill.
  let d = p - view.hand.xy;
  h += view.hand.z * exp(-dot(d, d) / (view.hand.w * view.hand.w));
  return h;
}

fn level(k: f32) -> f32 {
  return 0.18 + k * 0.72 / view.cfg.x;
}

/// Paper colours from the bottom sheet to the top, as one ramp.
fn paper(u: f32) -> vec3f {
  let c0 = vec3f(0.07, 0.12, 0.24);
  let c1 = vec3f(0.08, 0.27, 0.38);
  let c2 = vec3f(0.17, 0.46, 0.48);
  let c3 = vec3f(0.5, 0.64, 0.52);
  let c4 = vec3f(0.84, 0.77, 0.58);
  let c5 = vec3f(0.93, 0.6, 0.42);
  let c6 = vec3f(0.84, 0.38, 0.33);
  let c7 = vec3f(0.97, 0.91, 0.82);
  var c = mix(c0, c1, smoothstep(0.0, 0.16, u));
  c = mix(c, c2, smoothstep(0.14, 0.32, u));
  c = mix(c, c3, smoothstep(0.3, 0.46, u));
  c = mix(c, c4, smoothstep(0.44, 0.6, u));
  c = mix(c, c5, smoothstep(0.58, 0.72, u));
  c = mix(c, c6, smoothstep(0.7, 0.86, u));
  c = mix(c, c7, smoothstep(0.86, 1.0, u));
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let n = view.cfg.x;
  let tilt = view.tilt.xy;
  let light = view.tilt.zw;

  // The landscape and its slope here. Every sheet's shift and shadow is
  // small, so the landscape a little way off is read from these three
  // samples as h + g · offset instead of sampled again.
  let e = 0.003;
  let h0 = land(x);
  let g = vec2f(land(x + vec2f(e, 0.0)) - h0, land(x + vec2f(0.0, e)) - h0) / e;
  let gl = max(length(g), 1e-3);

  // The top sheet over this pixel: sheet k shows where the landscape under
  // the pixel shifted by k times the tilt rises above level k.
  var k = 0.0;
  var margin = 0.0;
  for (var i = 12; i >= 1; i--) {
    let fi = f32(i);
    if (fi > n) { continue; }
    let m = h0 + dot(g, tilt * fi) - level(fi);
    if (m > 0.0) {
      k = fi;
      margin = m;
      break;
    }
  }

  // The sheet's colour, with a faint per-sheet shift as if each were cut
  // from a different batch.
  let u = k / n;
  var col = mix(vec3f(dot(paper(u), vec3f(0.3, 0.55, 0.15))) * vec3f(0.9, 0.93, 1.0), paper(u), view.cfg.y);
  col *= 0.97 + 0.06 * hash21(vec2f(k * 7.1 + 3.0, 19.0));

  // Shade from the sheets above. A sheet j levels up throws its edge j gaps
  // away from the light, and softer the higher it stands, so a cliff of many
  // sheets lays a deep, stepped shadow and a single step a crisp one.
  var open = 1.0;
  for (var j = 1; j <= 5; j++) {
    let fj = f32(j);
    let kj = k + fj;
    if (kj > n) { break; }
    let hj = land(x + tilt * kj + light * GAP * fj);
    let blur = gl * (0.0016 + 0.0068 * fj);
    open *= 1.0 - smoothstep(-blur, blur, hj - level(kj)) * (0.60 - 0.055 * fj);
  }
  // Close under an edge hardly any of the room reaches the paper.
  let gapTo = max(level(k + 1.0) - h0 - dot(g, tilt * (k + 1.0)), 0.0) / gl;
  // Near the top of a hill the slope promises an edge that is not there; a
  // look a little uphill tells whether the next sheet really begins.
  let uphill = land(x + g / gl * min(gapTo * 1.5 + 0.004, 0.03) + tilt * (k + 1.0)) - level(k + 1.0);
  let tuck = select(0.0, exp(-gapTo * 80.0) * smoothstep(-0.0025, 0.0025, uphill), k < n);
  let sunlit = mix(vec3f(0.40, 0.42, 0.50), vec3f(1.0), open) * (1.0 - 0.36 * tuck);

  // Each sheet has sagged a little between its supports, and curls up toward
  // its cut edge: the side that leans to the light is paler.
  let dist = margin / gl;
  let out = -g / gl;
  let facing = dot(out, light) / max(length(light), 1e-4);
  let sag = vnoise(x * 2.6 + k * 9.0) - vnoise(x * 2.6 + light * 0.10 + k * 9.0);
  var lit = 1.0 + 0.55 * sag;
  if (k > 0.0) {
    lit += 0.16 * facing * exp(-dist * 38.0);
  }
  // Cold pressed card: a tooth that the raking light finds, and long fibres.
  // Each sheet was cut out of the roll at its own angle.
  let lie = k * 1.9 + 0.6;
  let q = mat2x2f(cos(lie), sin(lie), -sin(lie), cos(lie)) * x + k * vec2f(3.1, 1.7);
  let fine = clamp(1.6 - px * 620.0, 0.25, 1.0) * view.cfg.z;
  let r = mat2x2f(0.921, -0.390, 0.390, 0.921) * q;
  let tooth = vnoise(q * 390.0) - vnoise(q * 390.0 + vec2f(-0.45, 0.55)) + vnoise(r * 250.0) - vnoise(r * 250.0 + vec2f(-0.3, 0.6));
  let fib = vnoise(q * vec2f(210.0, 60.0)) * 0.5 + vnoise(q * vec2f(36.0, 150.0)) * 0.5;
  lit += (0.060 * tooth + 0.055 * (fib - 0.5)) * fine;
  col = col * sunlit * lit * vec3f(1.10, 1.07, 1.0);

  // The cut itself: white card through and through, bright on the lit side
  // and a dark line on the other.
  if (k > 0.0) {
    let thick = max(0.0024, 1.6 * px) * (0.75 + 0.5 * vnoise(x * 14.0 + k * 5.0));
    let rim = 1.0 - smoothstep(thick - 0.5 * px, thick + 0.5 * px, dist);
    let core = mix(col * 0.72, mix(col, vec3f(1.0, 0.97, 0.91), 0.72) * mix(0.72, 1.0, open), smoothstep(-0.35, 0.55, facing));
    col = mix(col, core, rim * 0.85);
  }

  // Lamp light falls off toward the far corner.
  col *= mix(1.10, 0.74, smoothstep(0.1, 1.8, length(x - vec2f(0.15 * view.aspect, 1.1))));
  let ev = uv * (1.0 - uv);
  col *= mix(0.88, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

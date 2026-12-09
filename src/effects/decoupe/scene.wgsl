// Cut paper on a sheet of cream paper. Each piece is a shape cut from paper
// painted with gouache: a polar outline r(θ) of k lobes, rounded or pointed,
// stretched and turned, with a slightly ragged scissor edge. The pieces are
// drawn in their stacking order; each first casts a soft shadow on what lies
// beneath it, longer and softer the higher it is lifted, then lays its
// colour, brushed unevenly as gouache is, over the paper's grain.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cfg: vec4f,                  // count, shadow strength, grain, unused
  a: array<vec4f, 16>,         // centre x, y (board), size, turn
  b: array<vec4f, 16>,         // lobes, depth, stretch, colour index
  c: array<vec4f, 16>,         // lift 0..1, seed, scale 0..1, sharpness
}
@group(0) @binding(0) var<uniform> view: View;

fn pigment(i: i32) -> vec3f {
  var p = array<vec3f, 8>(
    vec3f(0.12, 0.25, 0.64),   // cobalt
    vec3f(0.88, 0.26, 0.15),   // vermilion
    vec3f(0.97, 0.78, 0.17),   // lemon
    vec3f(0.92, 0.47, 0.6),    // rose
    vec3f(0.16, 0.5, 0.3),     // leaf
    vec3f(0.09, 0.09, 0.1),    // black
    vec3f(0.95, 0.55, 0.16),   // orange
    vec3f(0.07, 0.56, 0.6),    // turquoise
  );
  return p[clamp(i, 0, 7)];
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2f(1.0, 0.0));
  let c = hash21(i + vec2f(0.0, 1.0));
  let d = hash21(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

/// Signed distance (board units, approximate) to piece i at point x, with
/// the piece moved by off.
fn piece(x: vec2f, i: i32, off: vec2f) -> f32 {
  let A = view.a[i];
  let B = view.b[i];
  let C = view.c[i];
  let size = A.z * C.z * (1.0 + 0.06 * C.x);
  let d = x - A.xy - off;
  let cs = cos(A.w);
  let sn = sin(A.w);
  var q = vec2f(cs * d.x + sn * d.y, -sn * d.x + cs * d.y) / max(size, 1e-4);
  q.y /= B.z;
  let len = length(q);
  let th = atan2(q.y, q.x);
  let lobe = pow(abs(cos(B.x * th * 0.5)), C.w);
  // Cut by hand: lobes of uneven length, read from noise round a circle so
  // the outline closes without a seam.
  let wob = vnoise(vec2f(cos(th), sin(th)) * 1.7 + C.y * 40.0) - 0.5;
  let r = 0.62 + B.y * (lobe - 0.5) * (1.0 + 0.7 * wob) + 0.06 * wob;
  // A scissor edge is never quite smooth.
  let rag = (vnoise(vec2f(th * 9.0, C.y * 17.0)) - 0.5) * 0.025 + (vnoise(vec2f(th * 40.0, C.y)) - 0.5) * 0.008;
  return (len - r - rag) * size * min(1.0, B.z) * 0.7;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let grain = view.cfg.z;

  // The sheet: warm cream, faint fibres and a fine tooth.
  let fib = vnoise(x * vec2f(30.0, 220.0)) * 0.6 + vnoise(x * vec2f(260.0, 40.0)) * 0.4;
  let tooth = hash21(floor(x * view.res.y * 0.75));
  var col = vec3f(0.955, 0.925, 0.86);
  col *= 1.0 - grain * (0.035 * fib + 0.02 * tooth);
  // A soft fall of light across the sheet from the upper left.
  col *= 0.94 + 0.08 * smoothstep(1.6, 0.0, length(x - vec2f(0.1, 1.1)));

  let n = i32(view.cfg.x);
  let sh = view.cfg.y;
  for (var i = 0; i < 16; i++) {
    if (i >= n) { break; }
    let C = view.c[i];
    if (C.z < 0.01) { continue; }
    let lift = C.x;
    // Skip pieces, and their shadows, that cannot reach this pixel.
    let reach = view.a[i].z * C.z * 1.15 * max(1.0, view.b[i].z) * (0.62 + 0.5 * view.b[i].y) + 0.06;
    if (length(x - view.a[i].xy) > reach) { continue; }
    // Its shadow, cast down and to the right, softer the higher it is.
    let off = vec2f(0.5, -1.0) * (0.0045 + 0.022 * lift);
    let blur = 0.0025 + 0.028 * lift;
    let ds = piece(x, i, off);
    let shadow = (1.0 - smoothstep(-blur, blur, ds)) * (0.36 - 0.14 * lift) * sh;
    col *= 1.0 - shadow * vec3f(0.62, 0.66, 0.72);

    // The paper itself.
    let d = piece(x, i, vec2f(0.0));
    let cover = 1.0 - smoothstep(-0.7 * px, 0.7 * px, d);
    if (cover > 0.0) {
      let B = view.b[i];
      let A = view.a[i];
      var p = pigment(i32(B.w));
      // Gouache lies unevenly: brush strokes in one direction per sheet.
      let ang = C.y * 6.283;
      let bd = vec2f(cos(ang), sin(ang));
      let lx = x - A.xy;
      let stroke = vnoise(vec2f(dot(lx, bd) * 9.0, dot(lx, vec2f(-bd.y, bd.x)) * 70.0) + C.y * 31.0);
      let mottle = vnoise(lx * 14.0 + C.y * 13.0);
      p *= 0.93 + 0.09 * stroke + 0.05 * mottle;
      p *= 1.0 - grain * 0.03 * tooth;
      // A hair of shade at the cut edge, and a lifted piece catches more light.
      p *= 1.0 - 0.12 * (1.0 - smoothstep(0.0, 2.5 * px, -d));
      p *= 1.0 + 0.05 * lift;
      col = mix(col, p, cover);
    }
  }

  let e = uv * (1.0 - uv);
  col *= mix(0.86, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 5.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

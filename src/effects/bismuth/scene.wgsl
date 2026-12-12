// Bismuth crystals growing on a slate, seen from above. Each crystal is a
// square hopper: its edges grow faster than its middle, so it rises in
// stepped terraces toward the rim around a hollow centre, twisting a little
// as it climbs. A terrace that formed earlier has had longer to oxidise, and
// the oxide is a thin film whose thickness sets its colour by interference:
// silver, then gold, rose, violet, blue and green, in rings from the middle
// out. The height field gives normals and a marched shadow; the metal
// reflects a dark room with a few hard-edged light cards.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cfg: vec4f,                  // global time T, terraces, tarnish rate, count
  a: array<vec4f, 12>,         // centre x, y, birth time, turn
  b: array<vec4f, 12>,         // full size, growth time constant, twist, height
}
@group(0) @binding(0) var<uniform> view: View;

const LIGHT = vec3f(-0.55, 0.45, 0.7);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Height (board units) and oxide age at p, over every crystal.
fn field(p: vec2f) -> vec2f {
  let T = view.cfg.x;
  let n = view.cfg.y;
  let count = i32(view.cfg.w);
  var best = vec2f(0.0, -1.0);
  for (var i = 0; i < 12; i++) {
    if (i >= count) { break; }
    let A = view.a[i];
    let B = view.b[i];
    let grown = T - A.z;
    if (grown <= 0.0) { continue; }
    let s = B.x * (1.0 - exp(-grown / B.y));
    let d0 = p - A.xy;
    if (dot(d0, d0) > s * s * 2.1) { continue; }
    // Turn, then twist a little more the further out, as a hopper spirals.
    let r0 = length(d0);
    let ang = A.w + B.z * r0 / max(s, 1e-4);
    let c = cos(ang);
    let sn = sin(ang);
    let q = vec2f(c * d0.x + sn * d0.y, -sn * d0.x + c * d0.y);
    let d = max(abs(q.x), abs(q.y));
    if (d >= s) { continue; }
    let u = d / s;
    // Terraces rising toward the rim, each with a narrow bevel.
    let k = u * n;
    let step = floor(k) + smoothstep(0.82, 1.0, fract(k));
    var h = B.w * s * (0.18 + 0.82 * min(step, n) / n);
    // No terrace is quite level: each leans its own way, so the faces catch
    // the light one by one instead of all at once.
    let ki = min(floor(k), n);
    let hh = hash21(vec2f(f32(i) * 7.13 + ki, ki * 1.7 + 3.0));
    let lean = vec2f(cos(hh * 6.283), sin(hh * 6.283)) * (0.12 + 0.18 * fract(hh * 13.0));
    h += dot(q, lean) * 0.5;
    h *= smoothstep(1.0, 0.975, u);
    if (h > best.x) {
      // When this terrace formed: when the crystal's size reached d.
      let born = A.z - B.y * log(max(1.0 - d / B.x, 1e-4));
      best = vec2f(h, T - born);
    }
  }
  return best;
}

/// Thin-film interference colour for an oxide of thickness t (arbitrary
/// units): the bismuth sequence of silver, gold, rose, violet, blue, green.
fn film(t: f32) -> vec3f {
  let ph = t * vec3f(1.0, 1.22, 1.48) * 6.2831853;
  let c = 0.5 + 0.5 * cos(ph + vec3f(0.0, 0.9, 1.9));
  // Oxide colours are strong: push them toward full saturation.
  let sat = mix(vec3f(dot(c, vec3f(0.33))), c, 1.5);
  return mix(vec3f(0.8, 0.8, 0.82), clamp(sat, vec3f(0.03), vec3f(1.0)), smoothstep(0.0, 0.12, t));
}

/// A dark room with a few hard-edged cards, as metal needs to read real.
fn room(r: vec3f) -> vec3f {
  var c = vec3f(0.06, 0.065, 0.08) + vec3f(0.12, 0.13, 0.16) * smoothstep(-0.1, 0.4, r.z) + vec3f(0.25, 0.27, 0.32) * smoothstep(0.75, 1.0, r.z);
  // A window card up and to the right, with a mullion and a transom.
  let w = vec2f(r.x - 0.18, r.y - 0.22);
  let inWin = step(abs(w.x), 0.22) * step(abs(w.y), 0.16) * step(0.01, abs(w.x)) * step(0.008, abs(w.y - 0.04)) * step(0.0, r.z);
  c += vec3f(3.8, 3.7, 3.5) * inWin;
  // A cool card to the left and a warm one low behind.
  c += vec3f(0.6, 0.7, 0.85) * step(r.x, -0.32) * step(r.x, -0.32) * step(abs(r.y - 0.1), 0.3) * step(0.0, r.z);
  c += vec3f(1.3, 1.05, 0.8) * step(r.y, -0.38) * step(abs(r.x - 0.1), 0.3) * step(0.0, r.z);
  return c;
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let l = normalize(LIGHT);

  let f0 = field(x);
  let e = 1.5 * px;
  let hx = field(x + vec2f(e, 0.0)).x;
  let hy = field(x + vec2f(0.0, e)).x;
  let n = normalize(vec3f(-(hx - f0.x) / e, -(hy - f0.x) / e, 1.0));

  // A shadow marched across the height field toward the light.
  var lit = 1.0;
  let slope = l.z / length(l.xy);
  let dir = normalize(l.xy);
  var t = 0.004;
  for (var i = 0; i < 7; i++) {
    let hh = field(x + dir * t).x;
    let rise = hh - f0.x - t * slope;
    lit = min(lit, clamp(1.0 - rise / (0.004 + t * 0.15), 0.0, 1.0));
    t *= 1.8;
  }

  var col: vec3f;
  if (f0.y < 0.0) {
    // The slate: cool grey, a faint cleft grain, darker close to crystals.
    let g = vnoise(x * vec2f(16.0, 90.0)) * 0.5 + vnoise(x * 240.0) * 0.5;
    var base = vec3f(0.05, 0.056, 0.068) * (0.8 + 0.4 * g);
    let ndl = max(dot(vec3f(0.0, 0.0, 1.0), l), 0.0);
    col = base * (0.35 + 0.9 * ndl * mix(0.25, 1.0, lit));
    // A satin sheen of the window across the stone, from the upper right.
    col += vec3f(0.03, 0.033, 0.04) * exp(-dot(x - vec2f(view.aspect * 0.8, 0.85), x - vec2f(view.aspect * 0.8, 0.85)) * 2.0) * (0.6 + 0.4 * g) * lit;
  } else {
    // Metal: no diffuse, only what it reflects, tinted by the oxide film.
    let tarnish = f0.y * view.cfg.z;
    // Fingerprint smears and micro scratches vary the gloss.
    let smear = vnoise(x * 30.0 + 3.0);
    let scratch = vnoise(vec2f(x.x * 900.0 + x.y * 300.0, x.y * 20.0));
    let F0 = film(tarnish) * (0.9 + 0.1 * smear);
    // A camera at a finite height, so flat faces see different parts of the room.
    let cam = vec3f(view.aspect * 0.5, 0.45, 1.3);
    let v = normalize(vec3f(x, f0.x) - cam);
    let r = reflect(v, n);
    let fres = F0 + (1.0 - F0) * pow(1.0 - max(dot(n, -v), 0.0), 5.0);
    col = fres * room(r) * mix(0.55, 1.0, lit);
    let hv = normalize(l - v);
    let rough = mix(90.0, 260.0, smear) * (0.85 + 0.15 * scratch);
    col += F0 * 4.0 * pow(max(dot(n, hv), 0.0), rough) * lit;
    // Light the oxide a touch from the key, so dark faces keep their colour.
    col += F0 * 0.08 * max(dot(n, l), 0.0) * lit;
  }

  // Tone map once, encode, vignette, dither.
  col = aces(col * 1.1);
  col = pow(col, vec3f(1.0 / 2.2));
  let ev = uv * (1.0 - uv);
  col *= mix(0.82, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + 0.37) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

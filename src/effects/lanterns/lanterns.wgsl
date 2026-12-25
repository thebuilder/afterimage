// Lantern Night: paper sky lanterns rising from a mountain lake in the last
// light. The near lanterns are moved on the CPU (they rise, sway, and ride
// the air the pointer stirs); a field of far ones streams up from the shore;
// the lake below mirrors all of it, drawn out into streaks by slow ripples.
import { dither, filmic, hash21 } from "../../shaders/common.wgsl";

const MAXL = 44;

struct Params {
  res: vec2f,
  aspect: f32,
  time: f32,
  horizon: f32,
  count: f32,
  glow: f32,
  n: f32,                  // how many near lanterns are in use
  lan: array<vec4f, 44>,   // x, y, size, brightness
  aux: array<vec4f, 44>,   // water level under it, flicker phase, lean, hue
}
@group(0) @binding(0) var<uniform> params: Params;

var<private> PX: f32;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn fbm(p: vec2f, n: i32) -> f32 {
  var q = p;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < n; i++) {
    s += a * vnoise(q);
    a *= 0.5;
    q = mat2x2f(1.6, 1.2, -1.2, 1.6) * q + 5.7;
  }
  return s;
}

const WARM = vec3f(1.0, 0.40, 0.10);

/// One lantern seen at q (relative to its centre, in units of its size):
/// rgb is its light, a is how much it hides what is behind it.
fn lantern(q0: vec2f, s: f32, bright: f32, aux: vec4f, soft: f32) -> vec4f {
  let cs = cos(aux.z);
  let sn = sin(aux.z);
  let q = vec2f(cs * q0.x + sn * q0.y, -sn * q0.x + cs * q0.y);
  let aa = max(PX / s, soft);
  // Rice paper over a hoop: swelling toward a domed top, open at the bottom.
  let y = clamp((q.y + 0.52) / 1.12, 0.0, 1.0);
  let w = mix(0.27, 0.43, smoothstep(0.0, 0.85, y)) * sqrt(max(1.0 - pow(max(y - 0.62, 0.0) / 0.385, 2.6), 0.0));
  let belly = 0.055 * (1.0 - pow(clamp(q.x / 0.28, -1.0, 1.0), 2.0));
  let d = max(abs(q.x) - w, max(q.y - 0.60, -0.52 - belly - q.y));
  let cov = 1.0 - smoothstep(-aa, aa, d);
  let flick = 0.90 + 0.10 * sin(params.time * 7.0 + aux.y) * sin(params.time * 4.3 + aux.y * 2.0);
  let power = bright * flick;

  // The flame hangs in the mouth, and the paper glows by how near it is:
  // straw by the fire, amber up the sides, ember red in the crown.
  let fire = vec2f(0.0, -0.40);
  let dv = (q - fire) * vec2f(1.25, 1.0);
  let near = 1.0 / (1.0 + 4.4 * dot(dv, dv));
  let u = clamp(q.x / max(w, 0.05), -1.0, 1.0);
  let bulge = sqrt(1.0 - u * u * 0.94);
  let hue = aux.w;
  let deep = mix(vec3f(0.95, 0.20, 0.035), vec3f(0.95, 0.13, 0.09), hue);
  let mid = mix(vec3f(1.0, 0.46, 0.10), vec3f(1.0, 0.38, 0.17), hue);
  let hot = vec3f(1.0, 0.83, 0.46);
  var paper = mix(deep, mid, smoothstep(0.17, 0.50, near));
  paper = mix(paper, hot, smoothstep(0.48, 0.96, near));
  // Four sheets glued edge to edge, creased by hand, with fibres in them.
  let th = asin(u) + 0.7 * hue;
  let seam = exp(-pow((fract(th / 1.2) - 0.5) * 1.2 * bulge / 0.035, 2.0));
  let crease = fbm(vec2f(th * 3.4, q.y * 2.4) + aux.y, 3) - 0.42;
  let detail = clamp(0.05 / aa - 0.6, 0.0, 1.0);
  let tone = (0.42 + 0.80 * near) * (0.55 + 0.45 * bulge) * (1.0 - 0.20 * seam * detail) * (1.0 + 0.55 * crease * detail);
  var inside = paper * tone * 1.55 * power;
  // The bamboo hoop, dark, with the fire behind it, and the far lip lit.
  let hoop = exp(-pow((q.y + 0.50 + belly) / 0.020, 2.0));
  inside *= 1.0 - 0.62 * hoop * detail;
  let lip = smoothstep(0.02, 0.0, abs(q.y + 0.50 - belly * 0.7)) * step(abs(q.x), 0.27);
  inside += hot * lip * 0.35 * power * detail;
  // Last blue of the sky along the crown.
  inside += vec3f(0.045, 0.06, 0.12) * smoothstep(0.55, 1.0, y) * (1.0 - bulge * 0.6);

  let fl = exp(-dot(q - fire, q - fire) * 95.0) * 2.4 * power;
  let r = length(q - vec2f(0.0, -0.12));
  let halo = (0.055 / (0.10 + r * r) * exp(-r * 0.75)) * power;
  return vec4f(inside * cov + hot * fl + WARM * halo * 0.62 * params.glow * (1.0 - 0.75 * cov), cov);
}

/// Far lanterns: three layers of hashed cells streaming up from the shore,
/// gathered into drifts so they read as crowds letting go together.
fn farField(p: vec2f, H: f32) -> vec3f {
  var c = vec3f(0.0);
  let alt = p.y - H;
  for (var k = 0; k < 3; k++) {
    let fk = f32(k);
    let sc = 88.0 - fk * 27.0;
    let speed = 0.007 + fk * 0.006;
    let lean = 0.10 * alt + 0.012 * sin(alt * 9.0 + params.time * 0.12 + fk * 2.0);
    // Every column climbs at its own pace and from its own start, or the
    // cells would show as rows.
    // They drift on the air as they climb, each layer on its own slant.
    let slant = 0.16 + 0.11 * fk;
    let qx = (p.x - lean - slant * alt) * sc + fk * 13.1;
    let lane = hash21(vec2f(floor(qx), fk * 9.0 + 2.0));
    let q = vec2f(qx, alt * sc - params.time * speed * sc * (0.75 + 0.5 * lane) + lane * 17.0);
    let cell = floor(q);
    let f = fract(q) - 0.5;
    let h = hash21(cell + fk * 7.3);
    let crowd = smoothstep(0.34, 0.74, vnoise(cell / sc * vec2f(3.6, 2.6) + fk * 5.0));
    let keep = step(1.0 - params.count * 0.40 * crowd * smoothstep(0.62, 0.0, alt), h);
    if (keep > 0.0) {
      let jit = vec2f(hash21(cell + 3.1), hash21(cell + 5.7)) - 0.5;
      let z = (f - jit * 0.52) / sc;
      let size = (0.0011 + 0.0013 * fk) * (0.62 + 0.85 * pow(hash21(cell + 9.0), 2.0));
      let tw = 0.8 + 0.2 * sin(params.time * (1.5 + 2.0 * h) + h * 40.0);
      // Shaped like the near ones: a wide shoulder, a narrower open mouth.
      let up = z.y / size;
      let wide = size * mix(0.62, 1.02, smoothstep(-1.1, 0.5, up)) * sqrt(max(1.0 - pow(max(up - 0.35, 0.0) / 0.95, 2.0), 0.0));
      let body = smoothstep(PX, -PX, max(abs(z.x) - wide, abs(z.y) - size * 1.22));
      let fire = smoothstep(-size, size, -z.y);
      let inCell = smoothstep(0.24, 0.0, length(z) * sc);
      let fade = smoothstep(0.0, 0.05, alt) * smoothstep(0.66, 0.30, alt) * (0.55 + 0.45 * fk * 0.5);
      c += (mix(vec3f(0.95, 0.24, 0.05), vec3f(1.0, 0.66, 0.28), fire) * body * 1.5 + WARM * exp(-length(z) / (size * 2.2)) * 0.22 * inCell) * tw * fade;
    }
  }
  return c;
}

/// A ridge line: broad shoulders with crags on them.
fn ridge(x: f32, k: f32) -> f32 {
  let q = x * (1.1 + 0.5 * k) + k * 7.7;
  let peak = 1.0 - abs(vnoise(vec2f(q * 1.25, k)) * 2.0 - 1.0);
  return peak * 0.55 + fbm(vec2f(q * 3.1, 3.0 + k), 5) * 0.62 - 0.16;
}

/// Everything above the water, by height over the shore.
fn sky(p: vec2f, H: f32) -> vec3f {
  let alt = clamp((p.y - H) / (1.0 - H), 0.0, 1.0);
  // Afterglow: ember at the shore, rose, violet, then deep blue.
  let west = exp(-pow((p.x / params.aspect - 0.70) / 0.50, 2.0));
  var c = mix(vec3f(0.44, 0.135, 0.060), vec3f(0.215, 0.062, 0.090), smoothstep(0.0, 0.24, alt));
  c = mix(c, vec3f(0.066, 0.040, 0.112), smoothstep(0.16, 0.50, alt));
  c = mix(c, vec3f(0.013, 0.020, 0.062), smoothstep(0.42, 1.0, alt));
  c *= mix(0.55, 1.18, west);
  // Long bars of cloud, lit from under the horizon.
  let bars = fbm(vec2f(p.x * 1.5 + params.time * 0.004, p.y * 7.5 + 0.35 * p.x) + 4.0, 5);
  let bank = smoothstep(0.46, 0.72, bars) * smoothstep(0.02, 0.14, alt) * smoothstep(0.95, 0.35, alt);
  let under = fbm(vec2f(p.x * 1.5 + params.time * 0.004, (p.y - 0.022) * 7.5 + 0.35 * p.x) + 4.0, 5);
  c = mix(c, c * 0.62 + vec3f(0.36, 0.085, 0.060) * clamp((bars - under) * 4.0 + 0.10, 0.0, 1.0) * mix(0.4, 1.2, west), bank * 0.85);
  let sq = p * 210.0;
  let sh = hash21(floor(sq));
  let star = step(0.9955, sh) * smoothstep(0.34, 0.0, length(fract(sq) - 0.5)) * smoothstep(0.40, 0.85, alt) * (1.0 - bank);
  c += vec3f(0.75, 0.84, 1.0) * star * (0.45 + 0.25 * sin(params.time * 1.6 + sh * 90.0));

  // Mountains, each range bluer and darker than the one behind, mist between.
  for (var k = 0; k < 3; k++) {
    let fk = f32(k);
    let top = H + (0.200 - 0.062 * fk) * ridge(p.x + 0.3, fk) + 0.030 - 0.007 * fk;
    let rock = 1.0 - smoothstep(-PX, PX, p.y - top);
    let below = clamp((top - p.y) / 0.13, 0.0, 1.0);
    let far = mix(vec3f(0.135, 0.050, 0.072), vec3f(0.013, 0.013, 0.027), fk * 0.5);
    let mist = mix(vec3f(0.34, 0.115, 0.075), vec3f(0.115, 0.052, 0.055), fk * 0.5) * mix(0.6, 1.1, west);
    let low = exp(-(p.y - H) * (34.0 + 16.0 * fk)) * (0.55 + 0.65 * fbm(vec2f(p.x * 3.0 - params.time * 0.008, p.y * 16.0 + fk * 4.0), 3));
    let face = 0.86 + 0.42 * (fbm(vec2f(p.x * 15.0, p.y * 21.0) + fk * 3.0, 4) - 0.45) * below;
    c = mix(c, mix(far * face, mist, clamp(low * 0.80, 0.0, 1.0)), rock);
  }
  // Villages along the shore, and the glow of the crowd that has gathered.
  let vq = vec2f(p.x * 150.0, (p.y - H) * 190.0);
  let vh = hash21(floor(vq));
  let homes = step(0.90, vh) * smoothstep(0.30, 0.05, length(fract(vq) - 0.5)) * smoothstep(0.45, 0.7, vnoise(vec2f(p.x * 5.0, 8.0))) * step(p.y, H + 0.016);
  c += vec3f(1.0, 0.56, 0.22) * homes * (0.5 + 0.9 * fract(vh * 77.0));
  c += WARM * 0.075 * exp(-max(p.y - H, 0.0) * 20.0) * params.glow;
  return c + farField(p, H);
}

fn nearLanterns(p: vec2f, mirror: bool, rip: vec2f, soft: f32) -> vec4f {
  var col = vec3f(0.0);
  var hide = 0.0;
  let n = i32(params.n);
  for (var i = 0; i < MAXL; i++) {
    if (i >= n) { break; }
    let L = params.lan[i];
    let A = params.aux[i];
    let s = L.z;
    var q = p - L.xy;
    if (mirror) {
      // Mirrored about the water under the lantern, shaken by the ripples.
      if (p.y > A.x) { continue; }
      let fall = min((A.x - p.y) * 5.0, 1.0);
      q = vec2f(p.x + rip.x * fall - L.x, 2.0 * A.x - p.y + rip.y * fall - L.y);
    }
    if (abs(q.x) > s * 4.2 || abs(q.y) > s * 4.2) { continue; }
    let edge = smoothstep(4.2, 3.0, max(abs(q.x), abs(q.y)) / s);
    let l = lantern(q / s, s, L.w, A, soft / s);
    col = col * (1.0 - l.a) + l.rgb * mix(edge, 1.0, l.a);
    hide = 1.0 - (1.0 - hide) * (1.0 - l.a);
  }
  return vec4f(col, hide);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = params.aspect;
  let p = vec2f(uv.x * a, 1.0 - uv.y);
  PX = 1.0 / max(params.res.y, 1.0);
  let H = params.horizon;
  var col: vec3f;

  if (p.y >= H) {
    col = sky(p, H);
  } else {
    // The lake. Ripples are wide and flat, closer together toward the far
    // shore; their slopes slide the mirror image up and down far more than
    // sideways, which draws every light out into a broken column.
    let depth = (H - p.y) / H;
    let z = 1.0 / (depth + 0.045);
    let wp = vec2f(p.x * (0.6 + z * 0.55), z * 5.2);
    let t = params.time;
    let w1 = vnoise(wp * vec2f(5.5, 3.4) + vec2f(t * 0.16, t * 0.62)) - 0.5;
    let w2 = vnoise(wp * vec2f(13.0, 8.0) + vec2f(-t * 0.3, t * 0.95) + 7.0) - 0.5;
    let calm = smoothstep(0.30, 0.65, vnoise(vec2f(p.x * 1.3 + 2.0, z * 0.42 - t * 0.02)));
    let slope = (w1 * 0.75 + w2 * 0.30) * mix(0.45, 1.15, calm);
    let up = slope * (0.035 + 0.17 * depth);
    let side = (w2 * 0.6 - w1 * 0.4) * (0.002 + 0.016 * depth);
    let m = vec2f(p.x + side, H + (H - p.y) * 1.25 + up);
    let spread = 0.006 + 0.030 * depth;
    col = (sky(vec2f(m.x, max(m.y, H + 0.001)), H) + sky(vec2f(m.x + side * 0.5, max(m.y + spread, H + 0.001)), H)) * 0.5;
    // Looking down into it near our feet, we see the dark water itself.
    col *= mix(0.80, 0.30, smoothstep(0.0, 0.95, depth));
    col += vec3f(0.004, 0.010, 0.020) * depth;
    // Far down the lake the glitter is finer than the eye can hold apart.
    let refl = nearLanterns(p, true, vec2f(side * 1.6, up * 0.85), 0.0025 + 0.004 * depth);
    let keep = mix(0.86, 0.52, depth);
    col = col * (1.0 - refl.a * 0.7) + refl.rgb * keep;
    // The crests catch a thread of the afterglow.
    col += vec3f(0.30, 0.10, 0.07) * smoothstep(0.24, 0.42, slope) * 0.16 * (1.0 - depth);
    // Mist lying on the far water.
    col = mix(col, vec3f(0.20, 0.078, 0.066), exp(-depth * 26.0) * 0.45);
  }
  let near = nearLanterns(p, false, vec2f(0.0), 0.0);
  col = col * (1.0 - near.a) + near.rgb;

  let vg = length(uv - vec2f(0.58, 0.45));
  col *= 1.0 - 0.45 * smoothstep(0.35, 0.95, vg);
  col = pow(filmic(col * 1.05), vec3f(1.0 / 2.2));
  return vec4f(col + dither(uv, params.res), 1.0);
}

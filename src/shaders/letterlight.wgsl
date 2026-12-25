// Letterlight: a marble head drawn only in letters. Every cell asks the scene
// one question, how much light lands here, and answers with a letter whose ink
// matches. Silhouettes switch to strokes that follow the edge, and the wall
// behind carries the lamp's pool and the head's typed shadow.
import { filmic, hash21, rot2, smin } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  size: f32,
  lamp: f32,
  spin: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

// A 5x7 font, rows top to bottom, five bits per row with the leftmost pixel
// highest. x holds rows 0..3, y rows 4..6. The first fourteen are a ramp sorted
// by how much ink each letter lays down, capitals wherever there is light so the
// lines close up; the last four are edge strokes.
const FONT = array<vec2u, 18>(
  vec2u(0u, 12672u), // .
  vec2u(12672u, 396u), // :
  vec2u(143364u, 14468u), // i
  vec2u(135308u, 14468u), // l
  vec2u(135327u, 4228u), // T
  vec2u(541230u, 14896u), // C
  vec2u(999967u, 16912u), // F
  vec2u(475663u, 30753u), // S
  vec2u(1033774u, 17969u), // A
  vec2u(999967u, 32272u), // E
  vec2u(1001022u, 18004u), // R
  vec2u(784177u, 17971u), // N
  vec2u(710513u, 17973u), // M
  vec2u(712238u, 15895u), // @
  vec2u(135300u, 4228u),   // |
  vec2u(133153u, 16904u),  // /
  vec2u(1015808u, 0u),     // -
  vec2u(139792u, 1058u),   // backslash
);
const RAMP: f32 = 14.0;
const PAPER = vec3f(0.018, 0.018, 0.022);
const TYPE = vec3f(0.94, 0.90, 0.82);
const EMBER = vec3f(1.25, 0.50, 0.17);
const COLD = vec3f(0.30, 0.50, 0.86);

fn bit(id: u32, x: i32, y: i32) -> f32 {
  if (x < 0 || x > 4 || y < 0 || y > 6) { return 0.0; }
  let g = FONT[id];
  let row = u32(y);
  let word = select(g.y, g.x, row < 4u);
  let shift = (row % 4u) * 5u + u32(4 - x);
  return f32((word >> shift) & 1u);
}

/// Ink of one glyph at a cell-local position. The bitmap is read bilinearly and
/// thresholded, which rounds the pixel font into soft, inked letterforms.
fn glyph(id: u32, local: vec2f, aa: f32) -> f32 {
  let g = (local - vec2f(0.14, 0.10)) / vec2f(0.72, 0.80) * vec2f(5.0, 7.0) - 0.5;
  let i = vec2i(floor(g));
  let f = smoothstep(vec2f(0.0), vec2f(1.0), fract(g));
  let a = bit(id, i.x, i.y);
  let b = bit(id, i.x + 1, i.y);
  let c = bit(id, i.x, i.y + 1);
  let d = bit(id, i.x + 1, i.y + 1);
  let v = mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  return smoothstep(0.42 - aa, 0.42 + aa, v);
}

fn ball(p: vec3f, c: vec3f, r: f32) -> f32 { return length(p - c) - r; }

fn egg(p: vec3f, c: vec3f, r: vec3f) -> f32 {
  let q = (p - c) / r;
  let k = length(q);
  return k * (k - 1.0) / max(length(q / r), 1e-3);
}

/// A rod from a to b whose thickness runs from ra to rb.
fn rod(p: vec3f, a: vec3f, b: vec3f, ra: f32, rb: f32) -> f32 {
  let ba = b - a;
  let h = clamp(dot(p - a, ba) / dot(ba, ba), 0.0, 1.0);
  return length(p - a - ba * h) - mix(ra, rb, h);
}

/// Carve b out of a with a soft edge.
fn carve(a: f32, b: f32, k: f32) -> f32 { return -smin(-a, b, k); }

/// The sculpture: a marble head in the antique manner, looking a little down
/// and aside, on a cut bust. Mirrored left to right, so half of it is modelled.
fn sdf(p0: vec3f, t: f32) -> f32 {
  var p = p0;
  let xz = rot2(t) * p.xz;
  p = vec3f(xz.x, p.y - 0.10, xz.y);
  // The neck turns the head against the shoulders.
  let above = smoothstep(-0.62, -0.28, p.y);
  var h = p;
  let nod = rot2(0.17 * above) * h.xy;
  h = vec3f(nod.x, nod.y, h.z);
  let dip = rot2(-0.13 * above) * h.yz;
  h = vec3f(h.x, dip.x, dip.y);
  let q = vec3f(abs(h.x), h.yz);

  var d = egg(h, vec3f(0.0, 0.16, -0.06), vec3f(0.315, 0.345, 0.385));
  d = smin(d, egg(h, vec3f(0.0, -0.07, 0.07), vec3f(0.245, 0.345, 0.285)), 0.08);
  // Jaw, chin and cheekbones.
  d = smin(d, rod(q, vec3f(0.185, -0.15, -0.01), vec3f(0.045, -0.335, 0.215), 0.070, 0.062), 0.09);
  d = smin(d, ball(h, vec3f(0.0, -0.335, 0.245), 0.062), 0.05);
  d = smin(d, egg(q, vec3f(0.150, -0.035, 0.235), vec3f(0.075, 0.055, 0.075)), 0.07);
  // Brow over deep-set eyes with full lids.
  d = smin(d, rod(q, vec3f(0.030, 0.112, 0.335), vec3f(0.180, 0.100, 0.270), 0.032, 0.028), 0.045);
  d = carve(d, egg(q, vec3f(0.108, 0.036, 0.372), vec3f(0.078, 0.048, 0.080)), 0.040);
  let eye = ball(q, vec3f(0.104, 0.030, 0.262), 0.070);
  d = smin(d, eye, 0.006);
  d = smin(d, max(ball(q, vec3f(0.104, 0.030, 0.262), 0.081), -(q.y - 0.045 + q.x * 0.03)), 0.008);
  d = smin(d, max(ball(q, vec3f(0.104, 0.030, 0.262), 0.079), q.y - 0.006), 0.008);
  // The straight Greek nose, one line down from the forehead.
  d = smin(d, rod(h, vec3f(0.0, 0.110, 0.340), vec3f(0.0, -0.088, 0.432), 0.032, 0.036), 0.030);
  d = smin(d, ball(q, vec3f(0.034, -0.100, 0.388), 0.031), 0.020);
  d = carve(d, ball(q, vec3f(0.022, -0.128, 0.408), 0.013), 0.008);
  // Mouth: a bow over a full lip, with the shade between them.
  d = smin(d, egg(h, vec3f(0.0, -0.195, 0.315), vec3f(0.105, 0.060, 0.070)), 0.040);
  d = smin(d, rod(q, vec3f(0.016, -0.176, 0.380), vec3f(0.076, -0.196, 0.332), 0.019, 0.008), 0.012);
  d = smin(d, rod(q, vec3f(0.0, -0.224, 0.374), vec3f(0.058, -0.208, 0.336), 0.024, 0.009), 0.012);
  d = carve(d, rod(q, vec3f(0.0, -0.199, 0.402), vec3f(0.088, -0.202, 0.342), 0.0075, 0.005), 0.008);
  d = carve(d, egg(h, vec3f(0.0, -0.268, 0.372), vec3f(0.050, 0.016, 0.030)), 0.022);
  // Ears.
  let ear = egg(q, vec3f(0.298, 0.010, -0.030), vec3f(0.030, 0.088, 0.058));
  d = smin(d, carve(ear, egg(q, vec3f(0.330, 0.018, -0.020), vec3f(0.022, 0.050, 0.030)), 0.015), 0.018);

  // Neck, collarbones and the cut bust.
  let neck = rod(p, vec3f(0.0, -0.22, -0.07), vec3f(0.0, -0.72, -0.12), 0.165, 0.185);
  d = smin(d, neck, 0.055);
  let w = vec3f(abs(p.x), p.yz);
  d = smin(d, rod(w, vec3f(0.03, -0.70, 0.045), vec3f(0.19, -0.26, -0.10), 0.030, 0.040), 0.050);
  var chest = egg(p, vec3f(0.0, -1.02, -0.12), vec3f(0.60, 0.36, 0.30));
  chest = smin(chest, rod(w, vec3f(0.05, -0.735, 0.060), vec3f(0.33, -0.790, 0.02), 0.030, 0.020), 0.070);
  chest = max(chest, -(p.y + 1.02));
  d = smin(d, chest, 0.100);

  // Hair: a cap of short locks combed from the crown.
  let cap = egg(h, vec3f(0.0, 0.195, -0.085), vec3f(0.345, 0.355, 0.420));
  if (cap < 0.22) {
    let a = atan2(h.x, h.z + 0.08);
    let up = h.y - 0.10;
    let lock = sin(a * 11.0 + sin(up * 17.0 + a * 2.0) * 1.25) * sin(up * 27.0 + sin(a * 7.0) * 1.7);
    let strand = sin(a * 44.0 + up * 60.0 + lock * 3.0);
    // The hairline: over the forehead, round the ears, down to the nape.
    let line = max(0.205 - h.y + 0.020 * sin(a * 9.0), h.z - 0.02 + (0.05 - h.y) * 0.9);
    let edge = min(line, 0.205 - h.y);
    let locks = max(cap - 0.040 * lock - 0.0035 * strand, min(edge, max(h.z + 0.02 - 0.35 * h.y, -0.34 - h.y)));
    d = smin(d, locks, 0.012);
  }
  return d * 0.62;
}

fn normalAt(p: vec3f, t: f32) -> vec3f {
  let e = vec2f(0.002, -0.002);
  return normalize(
    e.xyy * sdf(p + e.xyy, t) + e.yyx * sdf(p + e.yyx, t) +
    e.yxy * sdf(p + e.yxy, t) + e.xxx * sdf(p + e.xxx, t)
  );
}

/// Where a ray enters and leaves the sphere that bounds the sculpture, or a
/// negative exit when it misses. Rays that miss never march at all.
const BOUND: f32 = 1.12;
fn bound(ro: vec3f, rd: vec3f) -> vec2f {
  let b = dot(ro, rd);
  let h = b * b - dot(ro, ro) + BOUND * BOUND;
  if (h < 0.0) { return vec2f(-1.0); }
  let r = sqrt(h);
  return vec2f(-b - r, -b + r);
}

/// Soft shadow from a wall point toward the lamp.
fn shadow(ro: vec3f, rd: vec3f, maxT: f32, t: f32) -> f32 {
  // A soft shadow still darkens just outside the form, so pad the bound.
  let b = dot(ro, rd);
  if (b * b - dot(ro, ro) + 1.35 * 1.35 < 0.0) { return 1.0; }
  var s = 1.0;
  var d = 0.05;
  for (var i = 0; i < 26; i++) {
    let h = sdf(ro + rd * d, t);
    s = min(s, 7.0 * h / d);
    d += clamp(h * 1.5, 0.03, 0.25);
    if (s < 0.01 || d > maxT) { break; }
  }
  return clamp(s, 0.0, 1.0);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  let p = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y);
  let m = vec2f((params.mouse.x - 0.5) * aspect, 0.5 - params.mouse.y);
  let t = params.time;

  // The type grid. Cells are taller than wide, like a monospaced face.
  // A phone shows fewer columns, so its letters are set smaller.
  let rows = max(params.size, 8.0) * mix(1.30, 1.0, smoothstep(0.5, 1.0, aspect));
  let cs = vec2f(0.6, 1.0) / rows;
  let cell = floor(p / cs);
  let pc = (cell + 0.5) * cs;
  var local = fract(p / cs);
  local.y = 1.0 - local.y;

  // The head sits right of centre on wide screens, clear of the title. On a
  // tall phone the lens widens so it keeps its margins, and it rises to leave
  // the lower third to the title.
  let off = vec2f(clamp((aspect - 1.0) * 0.36, 0.0, 0.32), mix(0.135, -0.015, smoothstep(0.45, 1.1, aspect)));
  let focal = 1.86 * clamp(aspect * 1.80, 0.60, 1.0);

  // The lamp drifts round the head on its own, and goes where the hand goes. A
  // press turns it up.
  let wander = vec2f(-1.15 + cos(t * 0.21) * 0.85, 0.75 + sin(t * 0.33) * 0.45);
  // The wall sits 4.3 units down the ray, so this puts the lamp's pool under the pointer.
  // Held right in front of the face it is kept up and to one side, since light
  // from straight ahead flattens any head.
  let held = (m - off) * (4.3 / focal);
  let aside = vec2f(-0.95, 0.62) * exp(-dot(held, held) * 0.55);
  let lampXY = mix(wander, held + aside, params.hand.x);
  let L = vec3f(lampXY, 1.55);
  let lampK = params.lamp * (1.22 + 0.45 * params.hand.y);

  // One ray per cell, from the cell centre.
  let ro = vec3f(0.0, 0.0, 3.2);
  let rd = normalize(vec3f(pc - off, -focal));
  // It looks from side to side, three quarters on, and never shows its back.
  let turn = -0.52 + 0.42 * sin(t * 0.16 * params.spin) + (m.x - off.x) * 0.22 * params.hand.x;

  let span = bound(ro, rd);
  var d = max(span.x, 0.0);
  var hit = false;
  if (span.y > 0.0) {
    for (var i = 0; i < 72; i++) {
      let h = sdf(ro + rd * d, turn);
      if (h < 0.0012) { hit = true; break; }
      d += h;
      if (d > span.y) { break; }
    }
  }

  // Each cell re-rolls its rounding now and then, so the type keeps resetting
  // itself like a page being composed. A press sends a ring of that outward.
  let h0 = hash21(cell);
  let tp = vec2f((params.tap.x - 0.5) * aspect, 0.5 - params.tap.y);
  let ring = exp(-pow((length(pc - tp) - params.tap.z * 0.85) * 13.0, 2.0)) * exp(-params.tap.z * 1.5);
  let beat = floor(t * mix(0.9, 14.0, smoothstep(0.1, 0.5, ring)) + h0 * 11.0);
  let churn = (hash21(cell + beat * 7.31) - 0.5) * (0.8 + 9.0 * ring);

  var id = 99u;
  var bright = 0.0;
  var ink = TYPE;
  var haze = vec3f(0.0);
  if (hit) {
    let pos = ro + rd * d;
    let n = normalAt(pos, turn);
    let toL = L - pos;
    let ld = normalize(toL);
    let fall = 1.0 / (1.0 + 0.07 * dot(toL, toL));
    let sh = shadow(pos + n * 0.02, ld, 2.2, turn);
    let diff = max(dot(n, ld) * 0.92 + 0.08, 0.0) * sh;
    let spec = pow(max(dot(reflect(-ld, n), -rd), 0.0), 22.0) * sh;
    // Cold light from a high window behind fills the shadow side.
    let cold = max(dot(n, normalize(vec3f(0.85, 0.45, -0.38))), 0.0);
    let sky = 0.5 + 0.5 * n.y;
    // Hollows see less of the room.
    let hollow = pow(clamp(sdf(pos + n * 0.07, turn) / (0.07 * 0.62), 0.0, 1.0), 1.5) * 0.85 + 0.15;
    let warm = (diff * 1.18 * fall + spec * 0.38) * lampK;
    let cool = (cold * 0.62 + sky * 0.055 + 0.020) * hollow;
    // Rolled off at the top, so the brightest side still has form in it.
    let raw = warm * mix(1.0, hollow, 0.85) + cool;
    let v = 1.32 * pow(1.0 - exp(-raw * 1.20), 1.75);
    let rim = 1.0 - abs(dot(n, rd));
    // Even the deepest hollow holds a faint letter, or it would read as a gap.
    let ebb0 = smoothstep(-0.95, -0.60, pos.y);
    // The ramp is laid out so equal steps of light look like equal steps of ink.
    let lvl = max(floor(pow(v, 0.80) * RAMP * 0.94 + churn), select(-1.0, 1.0, ebb0 > 0.2));
    let share = warm / max(warm + cool, 1e-3);
    ink = mix(COLD, TYPE, smoothstep(0.10, 0.75, share));
    if (rim > 0.80 && v > 0.10) {
      // Silhouette: a stroke along the contour, picked from the screen normal.
      let a = atan2(n.y, n.x);
      let k = u32(floor(fract(a / 3.14159265 + 0.125) * 4.0));
      id = 14u + k;
      bright = 0.40 + 0.75 * v;
    } else if (lvl >= 0.0) {
      id = u32(min(lvl, RAMP - 1.0));
      bright = 0.21 + 1.14 * smoothstep(0.0, 1.15, v);
    }
    haze = ink * v * v * 0.125;
    // The bust thins out into loose type instead of ending.
    let ebb = select(smoothstep(-0.95, -0.60, pos.y + (h0 - 0.5) * 0.10), smoothstep(-1.02, -0.40, pos.y + (h0 - 0.5) * 0.10), aspect < 0.9);
    bright *= 0.25 + 0.75 * ebb;
    haze *= ebb * ebb * ebb;
    if (ebb < h0) { id = 99u; }
  } else {
    // The wall behind: lit only where the lamp reaches it and the head does not block it.
    let tw = (-1.1 - ro.z) / rd.z;
    let w = ro + rd * tw;
    let toL = L - w;
    let dist = length(toL);
    let lat = length(toL.xy);
    let pool = lampK * 0.72 * exp(-lat * lat * 0.80);
    let sh = shadow(w, toL / dist, dist, turn);
    let v = pool * mix(0.05, 1.0, sh);
    let lvl = floor(v * 5.6 + (h0 - 0.5) * 1.5 + churn * 0.6 - 0.55 + 2.5 * ring);
    ink = mix(vec3f(0.80, 0.47, 0.27), TYPE, smoothstep(0.2, 1.0, v));
    if (lvl >= 0.0) {
      id = u32(min(lvl, 6.0));
      bright = 0.09 + 0.20 * v + 0.35 * ring;
    }
    haze = vec3f(0.90, 0.46, 0.22) * v * 0.050;
  }

  var col = PAPER + haze;
  if (id != 99u) {
    // One font pixel spans this many screen pixels; soften the edge over one of them.
    let px = params.res.y / rows * 0.8 / 7.0;
    let mark = glyph(id, local, 0.6 / max(px, 1.0));
    col = mix(col, ink * bright * 1.6, mark);
  }
  col = pow(filmic(col), vec3f(0.95));
  return vec4f(col, 1.0);
}

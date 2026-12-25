// The stained glass itself: three pointed windows, their medallions, borders,
// leading and painted lines. The scene looks at it, and it is also drawn once
// into a texture for the sunlight that comes through it.
import { hash21 } from "../../shaders/common.wgsl";

export const STEP = 1.72;     // from one lancet to the next
export const SILL = 1.3;
export const LEAD = 0.0065;   // half width of a lead came
export const BLUE = vec3f(0.018, 0.085, 0.60);
export const AZURE = vec3f(0.05, 0.30, 0.72);
export const RUBY = vec3f(0.66, 0.018, 0.028);
export const GOLD = vec3f(0.92, 0.50, 0.05);
export const GREEN = vec3f(0.04, 0.36, 0.13);
export const PEARL = vec3f(0.74, 0.76, 0.62);
export const PI = 3.14159265;

export fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Which of the three lancets a point of the wall is nearest, -1, 0 or 1.
export fn which(x: f32) -> f32 { return clamp(round(x / STEP), -1.0, 1.0); }
/// Half width, and the height where the pointed arch begins.
export fn shape(k: f32) -> vec2f { return select(vec2f(0.50, 4.05), vec2f(0.62, 4.55), abs(k) < 0.5); }

/// Signed distance into a pointed arch window (positive inside).
export fn arch(q: vec2f, w: f32, spring: f32, foot: f32) -> f32 {
  var d = min(w - abs(q.x), q.y - foot);
  if (q.y > spring) { d = min(d, 2.0 * w - length(vec2f(abs(q.x) + w, q.y - spring))); }
  return d;
}
/// The glass at a point of the window: what it lets through (rgb) and how
/// much is blocked by lead and iron (a), with edges blurred by `blur`.
export fn glass(p: vec2f, blur: f32) -> vec4f {
  let k = which(p.x);
  let sh = shape(k);
  let w = sh.x;
  let q = vec2f(p.x - k * STEP, p.y);
  let inside = arch(q, w, sh.y, SILL);
  if (inside < -blur) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let bw = max(blur, 0.0015);
  let edge = 0.115 * w / 0.55;
  var col = vec3f(0.0);
  var lead = abs(inside - edge);
  var paint = 1.0;       // the glass painter's black line work
  var id = 0.0;

  // Medallions up the middle, spaced to fit the window.
  let every = w * 1.62;
  let my = (q.y - SILL - w * 1.02) / every;
  let mk = clamp(round(my), 0.0, 3.0);
  let mc = vec2f(q.x, (my - mk) * every);
  let R = w * 0.68;
  let rr = length(mc) / R;
  let odd = fract((mk + abs(k)) * 0.5) > 0.25;
  // No two medallions alike: petals, their number and their colours change.
  let kind = i32(hash21(vec2f(mk * 3.7 + 2.0, k * 5.3 + 9.0)) * 3.0) + select(0, 3, odd);
  var petals = array<f32, 6>(8.0, 5.0, 12.0, 6.0, 8.0, 4.0);
  var fullness = array<f32, 6>(1.0, 1.55, 0.78, 1.25, 1.05, 1.75);
  var petalC = array<vec3f, 6>(RUBY, GOLD * 0.9, RUBY, AZURE, PEARL * 0.85, AZURE);
  var fieldC = array<vec3f, 6>(BLUE, BLUE, GREEN, RUBY, RUBY, BLUE);

  if (inside < edge) {
    // The border: beads of pearl between long blue and ruby pieces.
    let u = (q.y + abs(q.x) * 0.8) / 0.19;
    let c = floor(u);
    let f = fract(u);
    id = c + k * 31.0;
    let bead = abs(f - 0.12) < 0.12;
    col = select(select(RUBY, BLUE, fract(c * 0.5) > 0.25), PEARL, bead);
    lead = min(lead, min(min(f, 1.0 - f), abs(f - 0.24)) * 0.15);
    let m = (inside / edge - 0.5) * 2.0;
    paint = select(smoothstep(0.10, 0.28, abs(m)), smoothstep(0.32, 0.5, length(vec2f((f - 0.12) / 0.12, m) * 0.9 - 0.0)) * 0.0 + 1.0, bead);
  } else if (rr < 1.0) {
    let a = atan2(mc.y, mc.x);
    let n = petals[kind];
    let s = (a / (2.0 * PI) + 0.5) * n + 0.5 * select(0.0, 1.0, odd);
    let f = abs(fract(s) - 0.5);           // 0 on a petal's spine
    let petal = floor(s);
    lead = min(lead, abs(rr - 1.0) * R);
    if (rr > 0.86) {
      // A ring of small pearls and gold.
      let b = fract(s * 3.0);
      id = 400.0 + floor(s * 3.0);
      col = select(PEARL, GOLD, fract(floor(s * 3.0) * 0.5) > 0.25);
      lead = min(lead, abs(rr - 0.86) * R);
      lead = min(lead, min(b, 1.0 - b) * R * 2.0 * PI / (n * 3.0));
    } else {
      let arcw = f * rr * 2.0 * PI / n;    // sideways from the spine
      let half = 0.30 * sin(clamp((rr - 0.20) / 0.62, 0.0, 1.0) * PI) * fullness[kind] * 7.0 / (n + 0.5) + 0.02;
      lead = min(lead, abs(rr - 0.86) * R);
      if (rr < 0.24) {
        col = select(GOLD, PEARL, odd);
        id = 300.0 + mk;
        lead = min(lead, abs(rr - 0.24) * R);
        paint = smoothstep(0.02, 0.05, abs(rr - 0.12));
      } else {
        lead = min(lead, abs(arcw - half) * R);
        lead = min(lead, abs(rr - 0.24) * R);
        id = 200.0 + petal + mk * 11.0;
        if (arcw < half) {
          col = petalC[kind];
          // Veins drawn on the petal.
          paint = smoothstep(0.006, 0.022, arcw) * mix(1.0, 0.55, smoothstep(0.55, 0.75, fract(rr * 9.0 + arcw * 7.0)));
        } else {
          col = fieldC[kind];
          id += 50.0;
          lead = min(lead, (0.5 - f) * rr * 2.0 * PI / n * R + smoothstep(0.7, 0.5, rr));
        }
      }
    }
  } else {
    // Between them a lattice of small diamonds, blue with a ruby or green
    // stud here and there, and a flower painted on each.
    let g = vec2f(q.x / w, q.y / (w * 1.35)) * 3.2;
    let d = vec2f(g.x + g.y, g.x - g.y);
    let c = floor(d);
    let f = fract(d) - 0.5;
    id = c.x * 13.1 + c.y * 7.7 + k * 3.0;
    let h = hash21(c + k * 5.0);
    col = select(select(select(BLUE, AZURE, h > 0.55), RUBY, h > 0.74), select(GREEN, GOLD, h > 0.94), h > 0.88);
    lead = min(lead, (0.5 - max(abs(f.x), abs(f.y))) * w * 0.28);
    lead = min(lead, abs(rr - 1.0) * R);
    let r2 = length(f);
    paint = 1.0 - 0.8 * smoothstep(0.05, 0.0, abs(r2 - 0.17 - 0.07 * cos(atan2(f.y, f.x) * 4.0)));
  }
  // Iron saddle bars across the lancet, holding the panels flat.
  let bar = abs(fract((q.y - SILL) / 0.62 + 0.5) - 0.5) * 0.62;
  let iron = smoothstep(0.012 + bw, 0.012 - bw, bar);
  // Hand-made glass: thicker and darker in places, with streaks and seeds.
  let streak = vnoise(vec2f(q.x * 9.0 + id, q.y * 34.0)) * 0.55 + vnoise(q * 21.0 + id) * 0.45;
  col *= 0.70 + 0.62 * streak;
  col *= 0.62 + 0.62 * hash21(vec2f(id, k));
  let seed = smoothstep(0.92, 0.97, vnoise(q * 150.0 + id));
  col += col * 0.6 * seed;
  col *= mix(1.0, paint, 0.80 * smoothstep(0.05, 0.01, bw));
  // The painter's wash, thickest against the lead.
  col *= 0.42 + 0.58 * smoothstep(LEAD, LEAD + 0.035, lead);
  var block = smoothstep(LEAD + bw, LEAD - bw, lead);
  block = max(block, iron);
  block = max(block, smoothstep(bw, -bw, inside));
  return vec4f(col, block);
}

/// The square of the window wall held in the light textures: its lower left
/// corner and its size, in metres.
export const PANE = vec3f(-2.6, 0.9, 5.2);

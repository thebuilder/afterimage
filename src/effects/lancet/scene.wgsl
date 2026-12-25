// Three stained glass lancets in the end wall of a stone chapel, with the sun
// behind them. The glass glows; the sunlight that comes through it falls over
// the chequered marble as a long coloured picture of the windows, climbs the
// pillar, and lights up the dust in the air. Clouds pass over the sun, so
// the whole room brightens and dims.
//
// Everything about the light is the same question asked of the windows: from
// this point, looking toward the sun, which piece of glass is in the way?
import { hash21, dither } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,    // camera position, focal length
  shift: vec4f,  // lens shift x, y, haze, yaw
  sun: vec4f,    // direction toward the sun, brightness after clouds
  pillar: vec4f, // pillar x, z, radius, _
}
@group(0) @binding(0) var<uniform> view: View;

const ZG = -0.45;      // the glass, set back in the wall
const SPLAY = 0.15;    // how much wider the opening is at the room side
const STEP = 1.72;     // from one lancet to the next
const SILL = 1.3;
const LEAD = 0.0065;   // half width of a lead came
const SKY = vec3f(0.55, 0.68, 0.95);
const SUNC = vec3f(1.0, 0.88, 0.70);
const BLUE = vec3f(0.018, 0.085, 0.60);
const AZURE = vec3f(0.05, 0.30, 0.72);
const RUBY = vec3f(0.66, 0.018, 0.028);
const GOLD = vec3f(0.92, 0.50, 0.05);
const GREEN = vec3f(0.04, 0.36, 0.13);
const PEARL = vec3f(0.74, 0.76, 0.62);
const STONE = vec3f(0.60, 0.515, 0.405);
const PI = 3.14159265;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// Which of the three lancets a point of the wall is nearest, -1, 0 or 1.
fn which(x: f32) -> f32 { return clamp(round(x / STEP), -1.0, 1.0); }
/// Half width, and the height where the pointed arch begins.
fn shape(k: f32) -> vec2f { return select(vec2f(0.50, 4.05), vec2f(0.62, 4.55), abs(k) < 0.5); }

/// Signed distance into a pointed arch window (positive inside).
fn arch(q: vec2f, w: f32, spring: f32, foot: f32) -> f32 {
  var d = min(w - abs(q.x), q.y - foot);
  if (q.y > spring) { d = min(d, 2.0 * w - length(vec2f(abs(q.x) + w, q.y - spring))); }
  return d;
}
fn openingSd(p: vec2f, grow: f32) -> f32 {
  let k = which(p.x);
  let s = shape(k);
  return arch(vec2f(p.x - k * STEP, p.y), s.x + grow, s.y, SILL - grow);
}

/// The glass at a point of the window: what it lets through (rgb) and how
/// much is blocked by lead and iron (a), with edges blurred by `blur`.
fn glass(p: vec2f, blur: f32) -> vec4f {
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

/// The same glass from so far off that only its large colours are left.
fn glow(p: vec2f) -> vec3f {
  let k = which(p.x);
  let sh = shape(k);
  let q = vec2f(p.x - k * STEP, p.y);
  let inside = arch(q, sh.x, sh.y, SILL);
  let every = sh.x * 1.62;
  let my = (q.y - SILL - sh.x * 1.02) / every;
  let mk = clamp(round(my), 0.0, 3.0);
  let r = length(vec2f(q.x, (my - mk) * every)) / (sh.x * 0.68);
  let odd = fract((mk + abs(k)) * 0.5) > 0.25;
  let med = mix(select(vec3f(0.50, 0.16, 0.12), vec3f(0.36, 0.20, 0.30), odd), vec3f(0.50, 0.38, 0.20), smoothstep(0.6, 0.95, r));
  let col = mix(med, vec3f(0.10, 0.13, 0.46), smoothstep(0.85, 1.15, r));
  return col * smoothstep(0.0, 0.08, inside) * 0.62;
}

/// How much of the sun the pillar lets past.
fn pastPillar(p: vec3f, L: vec3f, soft: f32) -> f32 {
  let c = view.pillar.xy - p.xz;
  let l = length(L.xz);
  let dir = L.xz / l;
  let along = dot(c, dir);
  if (along < 0.0) { return 1.0; }
  let off = abs(c.x * dir.y - c.y * dir.x);
  let s = 0.01 + soft * along;
  return smoothstep(view.pillar.z - s, view.pillar.z + s, off);
}

/// Sunlight reaching a point of the room, coloured by the glass on the way.
fn sunThrough(p: vec3f) -> vec3f {
  let L = view.sun.xyz;
  let r = p + L * ((0.0 - p.z) / L.z);
  // The room side of the opening must let it in too.
  if (openingSd(r.xy, SPLAY) < 0.0) { return vec3f(0.0); }
  let t = (ZG - p.z) / L.z;
  let q = p + L * t;
  // The sun is half a degree wide and old glass scatters, so the picture
  // blurs with distance: five looks across the blur disc.
  let b = 0.004 + t * 0.0042;
  var acc = vec3f(0.0);
  for (var i = 0; i < 5; i++) {
    let a = f32(i) * 1.2566 + 0.4;
    let g = glass(q.xy + vec2f(cos(a), sin(a)) * b * 1.7, b);
    acc += g.rgb * (1.0 - g.a);
  }
  return acc * 0.2 * SUNC * view.sun.w;
}

/// The bump of dressed stone: a tone and a normal tilt.
fn stone(p: vec2f, course: vec2f, foot: f32) -> vec4f {
  let row = floor(p.y / course.y);
  let x = p.x / course.x + row * 0.47;
  let cell = vec2f(floor(x), row);
  let f = vec2f(fract(x) * course.x, fract(p.y / course.y) * course.y);
  let e = min(f, course - f);
  let m = min(e.x, e.y);
  let joint = smoothstep(0.004, 0.012 + foot, m);
  let fade = 1.0 - smoothstep(0.006, 0.03, foot);
  let n = vnoise(p * 9.0) * 0.55 + vnoise(p * 31.0 + 7.0) * 0.30 + vnoise(p * 90.0) * 0.15 * fade;
  let g = vec2f(vnoise(p * 26.0 + vec2f(0.4, 0.0)) - vnoise(p * 26.0 - vec2f(0.4, 0.0)), vnoise(p * 26.0 + vec2f(0.0, 0.4)) - vnoise(p * 26.0 - vec2f(0.0, 0.4)));
  let arris = select(vec2f(0.0, sign(f.y - course.y * 0.5)), vec2f(sign(f.x - course.x * 0.5), 0.0), e.x < e.y) * smoothstep(0.022, 0.006, m);
  // Blocks come from different beds of the quarry, and the damp has crept.
  let bed = hash21(cell);
  let damp = 0.80 + 0.40 * vnoise(p * vec2f(0.8, 0.5) + 5.0);
  let close = 1.0 + 0.30 * (vnoise(p * 230.0) - 0.5) * (1.0 - smoothstep(0.0012, 0.0035, foot));
  let tone = (0.64 + 0.56 * bed * bed + 0.10 * hash21(cell + 7.0)) * damp * close * (0.70 + 0.55 * n) * mix(0.42, 1.0, joint);
  return vec4f(tone, -g * 0.30 * fade + arris * 0.55, joint);
}

/// The room's light on a surface: dim day from behind the eye, and what the
/// coloured picture on the floor throws back up.
fn room(p: vec3f, n: vec3f) -> vec3f {
  let L = view.sun.xyz;
  let c = vec3f(0.0, 3.3, ZG);
  let s = c.y / L.y;
  let b = c - L * s;                       // the middle of the picture
  let d = b - p;
  let l2 = dot(d, d);
  let up = max(dot(n, d) / sqrt(l2), 0.0) * 0.85 + 0.15;
  let bounce = vec3f(1.0, 0.56, 0.36) * view.sun.w * 0.34 * up / (1.0 + 0.26 * l2);
  // The windows themselves, as three soft lamps.
  let w = vec3f(clamp(p.x, -2.1, 2.1), clamp(p.y, SILL, 4.8), ZG + 0.1) - p;
  let w2 = dot(w, w);
  let near = vec3f(0.30, 0.33, 0.74) * (0.30 + 0.20 * view.sun.w) * (max(dot(n, w) / sqrt(w2 + 1e-4), 0.0) * 0.7 + 0.3) / (1.0 + 1.3 * w2);
  let fill = vec3f(0.030, 0.034, 0.050) * (0.65 + 0.35 * n.x) + vec3f(0.050, 0.036, 0.026) * max(-n.y, 0.0);
  return bounce + near + fill;
}

/// A window seen from inside: the sky and the sun's haze behind the glass.
fn windowSeen(q: vec3f, rd: vec3f, blur: f32) -> vec3f {
  let g = glass(q.xy, blur);
  let s = max(dot(rd, view.sun.xyz), 0.0);
  let back = SKY * 0.42 + SUNC * view.sun.w * (1.3 * exp((s - 1.0) * 22.0) + 0.20) * (0.8 + 0.4 * vnoise(q.xy * 0.9 + view.time * 0.02));
  return mix(g.rgb * back, vec3f(0.006, 0.006, 0.007), g.a);
}

/// How far round an opening a point lies, so the stones of its frame are cut
/// square to the arch: up the jamb, then along the curve to the crown.
fn round_(p: vec2f) -> f32 {
  let k = which(p.x);
  let s = shape(k);
  let q = vec2f(abs(p.x - k * STEP), p.y);
  if (q.y < s.y) { return q.y; }
  return s.y + atan2(q.y - s.y, q.x + s.x) * 2.0 * s.x;
}

/// The end wall with its openings, for a ray that meets it.
fn wall(ro: vec3f, rd: vec3f, foot: f32, blur: f32) -> vec3f {
  let p = ro + rd * ((0.0 - ro.z) / rd.z);
  let open = openingSd(p.xy, SPLAY);
  if (open > 0.0) {
    let g = ro + rd * ((ZG - ro.z) / rd.z);
    let in2 = openingSd(g.xy, 0.0);
    if (in2 > 0.0) { return windowSeen(g, rd, foot * 0.8 + blur); }
    // The splayed reveal: stone right beside the glass.
    let k = clamp(-in2 / SPLAY, 0.0, 1.0);
    let at = mix(g, p, k);
    let e = 0.01;
    let grad = normalize(vec2f(openingSd(g.xy + vec2f(e, 0.0), 0.0) - in2, openingSd(g.xy + vec2f(0.0, e), 0.0) - in2) + 1e-5);
    let n = normalize(vec3f(grad * 0.95, 0.32));
    let st = stone(vec2f(0.9 + 0.2 * k, round_(at.xy)), vec2f(2.4, 0.46), foot);
    let sun = glow((at + view.sun.xyz * ((ZG - at.z) / view.sun.z)).xy + grad * 0.12) * SUNC * view.sun.w * max(dot(n, view.sun.xyz), 0.0) * smoothstep(0.0, 0.25, k);
    let lick = glow(g.xy + grad * (0.16 + 0.1 * k)) * (SKY * 0.5 + SUNC * view.sun.w * 0.42) * (1.0 - 0.55 * k);
    return STONE * st.x * (room(vec3f(at.xy, 0.0), n) * 0.55 + sun * 1.1 + lick);
  }

  // Mouldings round each opening: a fillet, a hollow and a round roll; then
  // slim shafts that stand between the lancets and beside them.
  var n = vec3f(0.0, 0.0, 1.0);
  var ao = 1.0;
  var course = vec2f(0.86, 0.44);
  var face = p.xy + vec2f(0.0, 0.02);
  let d = -open;
  let e = 0.01;
  let out2 = -normalize(vec2f(openingSd(p.xy + vec2f(e, 0.0), SPLAY) - open, openingSd(p.xy + vec2f(0.0, e), SPLAY) - open) + 1e-5);
  if (d < 0.17) {
    if (d < 0.03) { n = vec3f(0.0, 0.0, 1.0); }
    else if (d < 0.075) {
      let x = (d - 0.0525) / 0.0225;
      n = normalize(vec3f(-out2 * x * 0.9, 0.7));
      ao = 0.45 + 0.4 * x * x;
    } else {
      let x = (d - 0.1225) / 0.0475;
      n = vec3f(out2 * x, sqrt(max(1.0 - x * x, 0.02)));
      ao = mix(1.0, 0.45, smoothstep(0.7, 1.0, abs(x)));
    }
    course = vec2f(2.4, 0.46);
    face = vec2f(1.2 + d, round_(p.xy));
  }
  let shaft = min(abs(abs(p.x) - 0.955), abs(abs(p.x) - 2.62));
  let big = abs(p.x) > 2.0;
  let sr = select(0.075, 0.13, big);
  let head = select(4.30, 4.75, big);
  // Capital, a bell of leaves under a slab, and a ringed foot.
  let up = p.y - head;
  let low = p.y - (SILL - 0.42);
  var rad = sr;
  if (up > 0.0) { rad = sr * (1.18 + 0.75 * smoothstep(0.0, 0.34, up)); }
  if (up > 0.36) { rad = sr * 2.15; }
  let ring = max(smoothstep(0.045, 0.035, abs(up + 0.02)), 0.0);
  if (ring > 0.5) { rad = sr * 1.35; }
  if (!big && low < 0.16) { rad = sr * (1.25 + 0.7 * smoothstep(0.16, 0.0, low)); }
  if (big && p.y < 0.5) { rad = sr * (1.2 + 0.6 * smoothstep(0.5, 0.05, p.y)); }
  let top = select(up < 0.46 && low > 0.0, up < 0.50, big);
  if (top && shaft < rad) {
    let sg = sign(p.x) * sign(abs(p.x) - select(0.955, 2.62, big));
    let x = sg * shaft / rad;
    n = vec3f(x, 0.0, sqrt(max(1.0 - x * x, 0.02)));
    ao = mix(1.0, 0.4, smoothstep(0.75, 1.0, abs(x)));
    if (up > 0.0 && up < 0.36) {
      // Two rows of stiff leaves.
      let lf = abs(fract(asin(clamp(x, -1.0, 1.0)) * 1.9 + step(0.17, up) * 0.5) - 0.5);
      let leaf = fract(up / 0.18);
      ao *= mix(0.45, 1.15, smoothstep(0.42, 0.25, lf + leaf * 0.12)) * mix(0.7, 1.0, leaf);
      n = normalize(n + vec3f(0.0, 0.5 - leaf, 0.0));
    } else if (up >= 0.36) {
      n = vec3f(0.0, 0.0, 1.0);
      ao = select(1.0, 0.55, up < 0.385);
    }
    if (ring > 0.5) { n = normalize(n + vec3f(0.0, (up + 0.02) * 24.0, 0.0)); }
    course = vec2f(3.0, 1.3);
    face = p.xy + vec2f(0.0, 0.02);
  } else {
    // The shade a shaft leaves on the wall behind it.
    if (top) { ao *= 1.0 - 0.55 * smoothstep(rad + sr * 1.3, rad, shaft); }
    // A string course under the sills.
    let y = p.y - (SILL - 0.52);
    if (abs(y) < 0.07) {
      n = normalize(vec3f(0.0, y * 13.0, 0.75));
      course = vec2f(1.5, 5.0);
    }
    ao *= 1.0 - 0.6 * smoothstep(-0.28, -0.07, y) * step(y, -0.07);
    // Plinth against the floor.
    ao *= mix(0.55, 1.0, smoothstep(0.0, 0.35, p.y));
  }
  let st = stone(face, course, foot);
  n = normalize(n + vec3f(st.yz, 0.0));
  return STONE * st.x * ao * room(vec3f(p.xy, 0.0), n);
}

/// The round pillar at the right. Returns its distance, or a negative.
fn pillarHit(ro: vec3f, rd: vec3f, r: f32) -> f32 {
  let o = ro.xz - view.pillar.xy;
  let a = dot(rd.xz, rd.xz);
  let b = dot(o, rd.xz);
  let c = dot(o, o) - r * r;
  let h = b * b - a * c;
  if (h < 0.0) { return -1.0; }
  return (-b - sqrt(h)) / a;
}

fn pillar(ro: vec3f, rd: vec3f, t: f32, foot: f32, cheap: bool) -> vec3f {
  let p = ro + rd * t;
  let r = view.pillar.z;
  var n = vec3f((p.xz - view.pillar.xy) / r, 0.0).xzy;
  let a = atan2(n.x, n.z);
  let st = stone(vec2f(a * r, p.y), vec2f(PI * r, 0.72), foot);
  // The base: two rings and a hollow between them.
  var ao = mix(0.35, 1.0, smoothstep(0.0, 0.3, p.y));
  let y = p.y;
  if (y < 0.44) {
    let b = select(select((y - 0.36) / 0.07, 0.0, y < 0.29), (y - 0.13) / 0.13, y < 0.26);
    n = normalize(n + vec3f(0.0, b * 1.1, 0.0));
    ao *= select(1.0, 0.5, y > 0.24 && y < 0.30);
  }
  let tx = normalize(vec3f(n.z, 0.0, -n.x));
  n = normalize(n + tx * st.y + vec3f(0.0, st.z, 0.0));
  var light = room(p, n);
  let ndl = dot(n, view.sun.xyz);
  if (ndl > 0.0) {
    if (cheap) { light += glowAt(p) * ndl; } else { light += sunThrough(p) * ndl * 1.15; }
  }
  return STONE * st.x * ao * light;
}
fn glowAt(p: vec3f) -> vec3f {
  let L = view.sun.xyz;
  let q = p + L * ((ZG - p.z) / L.z);
  return glow(q.xy) * SUNC * view.sun.w;
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let ro = view.eye.xyz;
  let f = view.eye.w;
  let s = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y) + view.shift.xy;
  let cy = cos(view.shift.w);
  let sy = sin(view.shift.w);
  let r0 = vec3f(s, -f);
  let rd = normalize(vec3f(r0.x * cy + r0.z * sy, r0.y, -r0.x * sy + r0.z * cy));
  let px = 1.0 / (view.res.y * f);

  var col = vec3f(0.0);
  var tHit = 60.0;
  let tw = (0.0 - ro.z) / rd.z;
  let tf = select(1e9, -ro.y / rd.y, rd.y < 0.0);
  // The base of the pillar is wider than its shaft.
  var tp = pillarHit(ro, rd, view.pillar.z);
  if (tp < 0.0 || ro.y + rd.y * tp < 0.0) { tp = 1e9; }
  if (tp < min(tw, tf)) {
    tHit = tp;
    col = pillar(ro, rd, tp, tp * px, false);
  } else if (tf < tw) {
    // The floor: cream and black marble laid on the diagonal, polished.
    tHit = tf;
    let p = ro + rd * tf;
    let foot = tf * px / max(-rd.y, 0.05);
    let g = vec2f(p.x + p.z, p.x - p.z) / 0.92;
    let c = floor(g);
    let fr = fract(g);
    let e = min(min(fr.x, 1.0 - fr.x), min(fr.y, 1.0 - fr.y)) * 0.92;
    let h = hash21(c + 40.0);
    let vein = abs(vnoise(p.xz * vec2f(2.3, 3.1) + h * 40.0 + 1.6 * vnoise(p.xz * 5.0 + h * 9.0)) - 0.5);
    let vn = smoothstep(0.05, 0.0, vein) * 0.6 + smoothstep(0.2, 0.0, vein) * 0.25;
    // The chequer, averaged over the pixel where the slabs run small.
    let half2 = clamp((abs(fract(g * 0.5) - 0.5) - 0.25) * 2.0 * 0.92 / (foot * 0.7 + 0.001), vec2f(-1.0), vec2f(1.0));
    let dark = 0.5 + 0.5 * half2.x * half2.y;
    var alb = mix(vec3f(0.74, 0.68, 0.57) * (1.0 - 0.45 * vn), vec3f(0.150, 0.105, 0.085) + 0.22 * vn, dark);
    alb *= 0.80 + 0.32 * h;
    alb *= mix(0.45, 1.0, smoothstep(0.002, 0.008 + foot * 0.5, e));
    let L = view.sun.xyz;
    let open = pastPillar(p, L, 0.012);
    let sun = sunThrough(p) * open;
    let ao = mix(0.5, 1.0, smoothstep(0.0, 0.5, p.z)) * mix(0.4, 1.0, smoothstep(0.0, 0.5, length(p.xz - view.pillar.xy) - view.pillar.z));
    col = alb * (room(p + vec3f(0.0, 0.02, 0.0), vec3f(0.0, 1.0, 0.0)) * 0.75 * ao + sun * L.y * 1.55);
    // Each slab leans a hair its own way, and wear dulls the polish.
    let lean = (vec2f(hash21(c + 3.1), hash21(c + 8.7)) - 0.5) * 0.012 + (vec2f(vnoise(p.xz * 2.1), vnoise(p.xz * 2.1 + 9.0)) - 0.5) * 0.010;
    let n = normalize(vec3f(lean.x, 1.0, lean.y));
    let rr = reflect(rd, n);
    let fres = 0.045 + 0.62 * pow(1.0 - max(-dot(rd, n), 0.0), 5.0);
    if (rr.z < -0.01) {
      let tr = pillarHit(p, rr, view.pillar.z);
      var seen: vec3f;
      if (tr > 0.0) { seen = pillar(p, rr, tr, 0.02, true); }
      else { seen = wall(p, rr, foot + 0.01, 0.010 + 0.004 * p.z); }
      col += seen * fres * (0.75 + 0.25 * vnoise(p.xz * 3.0)) * mix(0.3, 1.0, smoothstep(0.002, 0.008, e));
    }
  } else {
    tHit = tw;
    col = wall(ro, rd, tw * px, 0.0);
  }

  // Dust in the air lights up wherever the coloured sun crosses it.
  let N = 26;
  // Against the bright panes themselves the dust hardly shows.
  let gp = (ro + rd * ((ZG - ro.z) / rd.z)).xy;
  let veil = select(1.0, mix(1.0, 0.45, smoothstep(-0.02, 0.06, openingSd(gp, 0.0))), tHit == tw);
  let haze = view.shift.z * veil;
  let fc = uv * view.res;
  let jit = hash21(fc + 0.5);
  let tEnd = min(tHit, 24.0);
  let L = view.sun.xyz;
  var scat = vec3f(0.0);
  // Only the last part of the way, near the windows, can hold a beam.
  let t0 = max(tEnd - 11.0, 0.0);
  let dt = (tEnd - t0) / f32(N);
  for (var k = 0; k < N; k++) {
    let x = ro + rd * (t0 + dt * (f32(k) + jit));
    if (x.z <= 0.0 || x.y <= 0.0) { continue; }
    let dens = 0.55 + 0.75 * vnoise(vec2f(x.x * 0.8 + x.z * 0.5 + view.time * 0.06, x.y * 0.9 - view.time * 0.03));
    scat += glowAt(x) * dens * pastPillar(x, L, 0.02);
  }
  let phase = 0.42 + 0.75 * pow(max(dot(rd, L), 0.0), 4.0);
  col += (scat * vec3f(1.0, 0.92, 0.82) + dot(scat, vec3f(0.3)) * vec3f(0.35, 0.30, 0.22)) * dt * 0.20 * haze * phase;

  // Motes that drift through the beams, two sheets of them.
  for (var i = 0; i < 2; i++) {
    let depth = 5.0 + 2.2 * f32(i);
    if (depth > tHit) { continue; }
    let x = ro + rd * depth;
    let g = (x.xy + vec2f(view.time * 0.035, view.time * 0.02 * (f32(i) - 0.4))) * 3.4;
    let c = floor(g);
    let h = vec2f(hash21(c + f32(i) * 17.0), hash21(c + 31.0));
    let o = c + 0.2 + 0.6 * h + 0.12 * sin(view.time * (0.3 + h) + h.yx * 6.0);
    let r = length(g - o) / 3.4;
    let size = 0.006 + 0.006 * h.x;
    let w = depth * px;
    col += glowAt(x) * (0.25 + 0.75 * smoothstep(0.6, 1.0, h.y)) * smoothstep(size + w, size * 0.3, r) * 1.4 * haze;
  }

  col = aces(col * 1.12);
  col = pow(col, vec3f(1.0 / 2.2));
  let vg = (uv - 0.5) * vec2f(1.0, 1.05);
  col *= 1.0 - 0.38 * smoothstep(0.38, 0.85, length(vg));
  col += dither(uv, view.res);
  return vec4f(col, 1.0);
}

// Two stained glass lancets in the wall of a dim stone nave, with the sun
// behind them. The glass glows; the sunlight that comes through it falls on
// the flagstone floor as a long coloured picture of the windows, leading and
// all, and lights up the dust in the air as coloured beams. Clouds pass over
// the sun, so the whole room brightens and dims.
//
// One pass. Everything about the light is the same question asked of the
// window: from this point, looking toward the sun, which piece of glass is in
// the way? The floor asks it once per pixel, with the sun's width as blur;
// the air asks it at a dozen points along each view ray.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  eye: vec4f,    // camera position, focal length
  look: vec4f,   // camera target, unused
  shift: vec4f,  // lens shift x, y, haze, cloud cover
  sun: vec4f,    // direction toward the sun, brightness after clouds
}
@group(0) @binding(0) var<uniform> view: View;

const ZG = -0.4;       // the glass, set back in the wall
const SPLAY = 0.22;    // how much wider the opening is at the room side
const LX = 0.72;       // the two lancets' centres at x = +-LX
const LW = 0.5;        // half width of a lancet
const SILL = 1.55;
const SPRING = 4.0;    // where the pointed arch begins
const LEAD = 0.0048;   // half width of a lead came
const SKY = vec3f(0.55, 0.68, 0.95);
const SUNC = vec3f(1.0, 0.9, 0.75);

fn sq(x: f32) -> f32 { return x * x; }

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn hash22(p: vec2f) -> vec2f {
  return vec2f(hash21(p), hash21(p + vec2f(17.3, 41.7)));
}

/// Signed distance into one lancet (positive inside), in its own coordinates:
/// straight jambs up to the springing, then an equilateral pointed arch.
fn lancetSd(q: vec2f, grow: f32) -> f32 {
  let w = LW + grow;
  var d = min(w - abs(q.x), q.y - (SILL - grow));
  if (q.y > SPRING) {
    let r = 2.0 * w;
    let a = r - length(q - vec2f(w, SPRING)) ;
    let b = r - length(q - vec2f(-w, SPRING));
    d = min(d, min(a, b));
  }
  return d;
}

/// Which lancet a point on the wall belongs to, and its coordinates in it.
fn local(p: vec2f) -> vec2f {
  return vec2f(p.x - sign(p.x) * LX, p.y);
}

fn openingSd(p: vec2f, grow: f32) -> f32 {
  return lancetSd(local(p), grow);
}

/// Antique glass colours, as light through them: mostly deep blue, then
/// ruby, a little gold, green, purple and a pale greenish white.
fn palette(h: f32) -> vec3f {
  if (h < 0.42) { return vec3f(0.03, 0.08, 0.5) * (0.8 + 0.4 * fract(h * 37.0)); }
  if (h < 0.66) { return vec3f(0.58, 0.025, 0.035); }
  if (h < 0.76) { return vec3f(0.8, 0.45, 0.05); }
  if (h < 0.85) { return vec3f(0.08, 0.32, 0.1); }
  if (h < 0.93) { return vec3f(0.26, 0.05, 0.33); }
  return vec3f(0.55, 0.58, 0.45);
}

/// The glass at a point of the window: what it lets through (rgb) and how
/// much is blocked by lead and iron (a), with edges blurred by `blur`.
fn glass(p: vec2f, blur: f32) -> vec4f {
  let q = local(p);
  let side = sign(p.x);
  let inside = lancetSd(q, 0.0);
  if (inside < -blur) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let bw = max(blur, 0.0015);
  var col = vec3f(0.0);
  var lead = 1e3;
  var id = 0.0;
  // A border of alternating pieces around the edge.
  if (inside < 0.085) {
    let k = floor(q.y / 0.15 + abs(q.x) * 1.5);
    id = k + side * 31.0;
    col = select(vec3f(0.62, 0.03, 0.04), vec3f(0.035, 0.09, 0.52), fract(k * 0.5) > 0.25);
    if (fract(k * 0.37) > 0.8) { col = vec3f(0.7, 0.72, 0.58); }
    let u = q.y / 0.15 + abs(q.x) * 1.5;
    lead = min(abs(inside - 0.085), (0.5 - abs(fract(u) - 0.5)) * 0.15);
  } else {
    // A roundel in each lancet: petals of ruby and gold round a blue centre.
    let rc = q - vec2f(0.0, 3.05);
    let rr = length(rc);
    if (rr < 0.34) {
      let a = atan2(rc.y, rc.x);
      let petal = floor((a + 3.14159) / 6.28318 * 8.0);
      id = 200.0 + petal + side * 13.0;
      col = select(vec3f(0.58, 0.025, 0.035), vec3f(0.62, 0.33, 0.04), fract(petal * 0.5) > 0.25);
      let sec = abs(fract((a + 3.14159) / 6.28318 * 8.0) - 0.5);
      lead = min(abs(rr - 0.34), abs(rr - 0.12));
      if (rr > 0.12) { lead = min(lead, (0.5 - sec) * rr * 0.785); }
      else { col = vec3f(0.035, 0.09, 0.52); id = 300.0 + side; }
    } else {
      // Irregular pieces: the nearest of a jittered grid of points.
      let g = q * vec2f(11.0, 8.5) + vec2f(side * 3.1, 0.0);
      let gi = floor(g);
      var d1 = 9.0;
      var d2 = 9.0;
      var best = vec2f(0.0);
      for (var j = -1; j <= 1; j++) {
        for (var i = -1; i <= 1; i++) {
          let c = gi + vec2f(f32(i), f32(j));
          let o = c + 0.15 + 0.7 * hash22(c);
          let d = length((g - o) / vec2f(11.0, 8.5));
          if (d < d1) { d2 = d1; d1 = d; best = c; }
          else if (d < d2) { d2 = d; }
        }
      }
      id = best.x * 13.1 + best.y * 7.7;
      col = palette(hash21(best + side * 5.0));
      lead = (d2 - d1) * 0.5;
      lead = min(lead, abs(rr - 0.34));
      lead = min(lead, abs(inside - 0.085));
    }
  }
  // Iron saddle bars across the lancet, holding the panels flat.
  let bar = abs(fract((q.y - SILL) / 0.52 + 0.5) - 0.5) * 0.52;
  let iron = smoothstep(0.011 + bw, 0.011 - bw, bar);
  // Hand-made glass: thicker and darker in places, with streaks and seeds.
  let streak = vnoise(vec2f(q.x * 9.0 + id, q.y * 40.0)) * 0.5 + vnoise(q * 23.0 + id) * 0.5;
  col *= 0.75 + 0.5 * streak;
  col *= 0.6 + 0.55 * hash21(vec2f(id, side));
  let seed = smoothstep(0.92, 0.97, vnoise(q * 160.0 + id));
  col = mix(col, col * 1.6 + 0.02, seed * 0.5);
  // Matting: the glass painter's wash, thickest against the lead, and here
  // and there a painted trace line across a piece.
  col *= 0.35 + 0.65 * smoothstep(LEAD, LEAD + 0.045, lead);
  let tdir = vec2f(cos(id * 2.3), sin(id * 2.3));
  let trace = abs(vnoise(vec2f(dot(q, tdir) * 26.0, id)) - 0.5);
  col *= 1.0 - 0.75 * smoothstep(0.035 + bw * 8.0, 0.0, trace) * step(0.55, fract(id * 0.618));
  var block = smoothstep(LEAD + bw, LEAD - bw, lead);
  block = max(block, iron);
  block = max(block, smoothstep(bw, -bw, inside));
  return vec4f(col, block);
}

/// Sunlight reaching a point in the room through the windows, coloured by
/// the glass on the way.
fn sunThrough(p: vec3f, blur0: f32) -> vec3f {
  let L = view.sun.xyz;
  if (L.z >= -0.01) { return vec3f(0.0); }
  // The room-side face of the wall: the splayed opening must let it in.
  let r = p + L * ((0.0 - p.z) / L.z);
  if (openingSd(r.xy, SPLAY) < 0.0) { return vec3f(0.0); }
  let t = (ZG - p.z) / L.z;
  let q = p + L * t;
  // The sun is half a degree wide and old glass scatters, so the picture
  // blurs with distance: on the floor, four looks across the blur disc.
  let b = blur0 + 0.006 + t * 0.006;
  if (blur0 > 0.0) {
    let g = glass(q.xy, b);
    return g.rgb * (1.0 - g.a) * SUNC * view.sun.w;
  }
  var acc = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let a = f32(i) * 1.5708 + 0.4;
    let g = glass(q.xy + vec2f(cos(a), sin(a)) * b * 1.6, b);
    acc += g.rgb * (1.0 - g.a);
  }
  return acc * 0.25 * SUNC * view.sun.w;
}

fn ashlar(p: vec2f) -> vec3f {
  let row = floor(p.y / 0.42);
  let x = p.x / 0.78 + row * 0.47;
  let cell = vec2f(floor(x), row);
  let f = vec2f(fract(x) * 0.78, fract(p.y / 0.42) * 0.42);
  let m = min(min(f.x, 0.78 - f.x), min(f.y, 0.42 - f.y));
  let mortar = smoothstep(0.003, 0.012, m) * 0.35 + 0.65;
  let tone = 0.88 + 0.2 * hash21(cell);
  let n = vnoise(p * 14.0) * 0.6 + vnoise(p * 70.0) * 0.4;
  let stone = vec3f(0.56, 0.5, 0.42) * tone * (0.85 + 0.3 * n);
  return stone * mortar;
}

fn flags(p: vec2f) -> vec4f {
  let row = floor(p.y / 0.75);
  let x = p.x / 0.9 + row * 0.5;
  let cell = vec2f(floor(x), row);
  let f = vec2f(fract(x) * 0.9, fract(p.y / 0.75) * 0.75);
  let m = min(min(f.x, 0.9 - f.x), min(f.y, 0.75 - f.y));
  let joint = smoothstep(0.004, 0.012, m);
  let tone = 0.8 + 0.35 * hash21(cell + 3.0);
  let n = vnoise(p * 6.0 + cell) * 0.6 + vnoise(p * 45.0) * 0.4;
  // Worn smooth where people walk, down the middle.
  let wear = exp(-sq(p.x - 0.0) * 0.35);
  let alb = vec3f(0.5, 0.46, 0.4) * tone * (0.82 + 0.3 * n);
  return vec4f(mix(vec3f(0.18, 0.16, 0.14), alb, joint), joint * (0.25 + 0.5 * wear));
}

/// The glass seen from inside: the sky and the sun's glow through it.
fn windowSeen(q: vec3f, rd: vec3f, blur: f32) -> vec3f {
  let g = glass(q.xy, blur);
  let toSun = max(dot(rd, view.sun.xyz), 0.0);
  // Antique glass scatters a little, so the sun shows as a bright haze.
  let glow = SKY * 0.55 + SUNC * view.sun.w * (0.6 * exp((toSun - 1.0) * 14.0) + 0.25);
  let lit = g.rgb * glow * 0.5;
  // Lead and iron are black against the light, with a dull sheen.
  return mix(lit, vec3f(0.012, 0.011, 0.01), g.a);
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let ro = view.eye.xyz;
  let ww = normalize(view.look.xyz - ro);
  let uu = normalize(cross(ww, vec3f(0.0, 1.0, 0.0)));
  let vv = cross(uu, ww);
  let f = view.eye.w;
  let s = vec2f((uv.x - 0.5) * view.aspect, 0.5 - uv.y) + view.shift.xy;
  let rd = normalize(s.x * uu + s.y * vv + f * ww);
  let pxa = 1.0 / (view.res.y * f);

  // The room's own dim light: the sky through the windows, bounced round.
  let ambient = vec3f(0.016, 0.017, 0.02) * (0.6 + 0.15 * view.sun.w);
  var col = vec3f(0.0);
  var tHit = 60.0;

  let tw = (0.0 - ro.z) / rd.z;
  let tf = select(1e9, (0.0 - ro.y) / rd.y, rd.y < 0.0);
  if (tf < tw && tf > 0.0) {
    // The floor.
    tHit = tf;
    let p = ro + rd * tf;
    let fl = flags(p.xz);
    let sun = sunThrough(p, 0.0);
    // Nearer the windows the floor is a little brighter with sky light.
    let near = exp(-p.z * 0.35) * smoothstep(3.5, 0.0, abs(p.x));
    col = fl.rgb * (ambient * (1.0 + 2.0 * near) + sun * max(view.sun.y, 0.0));
    // Worn, slightly polished stone mirrors the windows, softly.
    let rr = reflect(rd, vec3f(0.0, 1.0, 0.0));
    if (rr.z < 0.0) {
      let tg = (ZG - p.z) / rr.z;
      let g = p + rr * tg;
      if (openingSd(g.xy, 0.0) > -0.02 && openingSd((p + rr * (-p.z / rr.z)).xy, SPLAY) > 0.0) {
        let fres = 0.03 + 0.25 * pow(1.0 - max(rr.y, 0.0), 5.0);
        col += windowSeen(g, rr, 0.05) * fres * fl.a * 0.8;
      }
    }
  } else {
    tHit = tw;
    let p = ro + rd * tw;
    if (openingSd(p.xy, SPLAY) > 0.0) {
      // Into the window opening.
      let tg = (ZG - ro.z) / rd.z;
      let g = ro + rd * tg;
      tHit = tg;
      if (openingSd(g.xy, 0.0) > 0.0) {
        col = windowSeen(g, rd, tg * pxa * 0.8);
      } else {
        // The splayed reveal: stone lit by the sky right beside the glass.
        let k = clamp(-openingSd(g.xy, 0.0) / SPLAY, 0.0, 1.0);
        col = ashlar(g.xy * 1.7 + 3.0) * (ambient * 3.0 + SKY * 0.12 * (1.0 - k) * (0.5 + 0.5 * view.sun.w));
      }
    } else {
      // The wall: dressed stone, lit only by the room, and darker high up.
      let near = smoothstep(1.2, 0.0, max(openingSd(p.xy, SPLAY) * -1.0, 0.0));
      col = ashlar(p.xy) * (ambient * (0.8 + 2.5 * near) * (1.0 - 0.06 * max(p.y - 4.0, 0.0)));
    }
  }

  // Dust in the air lights up wherever the coloured sun crosses it.
  let N = 18;
  let haze = view.shift.z;
  let fc = uv * view.res;
  let jit = fract(52.9829189 * fract(dot(fc, vec2f(0.06711056, 0.00583715))));
  let tEnd = min(tHit, 30.0);
  var scat = vec3f(0.0);
  for (var k = 0; k < N; k++) {
    let x = ro + rd * (tEnd * (f32(k) + jit) / f32(N));
    if (x.z <= 0.0 || x.y <= 0.0) { continue; }
    // Dust is thicker in still air low down, and drifts.
    let dens = 0.7 + 0.3 * vnoise(x.xy * 0.9 + vec2f(view.time * 0.05, 0.0));
    scat += sunThrough(x, 0.05) * dens;
  }
  // Forward scattering: beams are brightest looking toward the sun.
  let phase = 0.35 + 0.65 * pow(max(dot(rd, view.sun.xyz), 0.0), 3.0);
  col += scat * (tEnd / f32(N)) * 0.14 * haze * phase;

  col = aces(col * 1.1);
  col = pow(col, vec3f(1.0 / 2.2));
  col *= 1.0 - 0.3 * smoothstep(0.4, 1.0, length((uv - 0.5) * vec2f(1.0, 1.1)) * 1.25);
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

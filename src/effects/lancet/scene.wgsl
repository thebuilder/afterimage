// Three stained glass lancets in the end wall of a stone chapel, with the sun
// behind them. The glass glows; the sunlight that comes through it falls over
// the chequered marble as a long coloured picture of the windows, climbs the
// pillar, and lights up the dust in the air. Clouds pass over the sun, so
// the whole room brightens and dims.
//
// Everything about the light is the same question asked of the windows: from
// this point, looking toward the sun, which piece of glass is in the way?
import { hash21, dither } from "../../shaders/common.wgsl";
import { STEP, SILL, PI, PANE, vnoise, which, shape, arch, glass } from "./glass.wgsl";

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
// The light the glass lets through, from sharp to very soft.
@group(0) @binding(1) var pane0: texture_2d<f32>;
@group(0) @binding(2) var pane1: texture_2d<f32>;
@group(0) @binding(3) var pane2: texture_2d<f32>;
@group(0) @binding(4) var pane3: texture_2d<f32>;
@group(0) @binding(5) var samp: sampler;

const ZG = -0.45;      // the glass, set back in the wall
const SPLAY = 0.15;    // how much wider the opening is at the room side

const SKY = vec3f(0.55, 0.68, 0.95);
const SUNC = vec3f(1.0, 0.88, 0.70);
const STONE = vec3f(0.60, 0.515, 0.405);
fn openingSd(p: vec2f, grow: f32) -> f32 {
  let k = which(p.x);
  let s = shape(k);
  return arch(vec2f(p.x - k * STEP, p.y), s.x + grow, s.y, SILL - grow);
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
  let lip = 0.003 + 0.005 * length(r - p);
  let past = smoothstep(-lip, lip, openingSd(r.xy, SPLAY));
  if (past <= 0.0) { return vec3f(0.0); }
  let t = (ZG - p.z) / L.z;
  let q = p + L * t;
  // The sun is half a degree wide and old glass scatters, so the picture
  // blurs with distance. The blurs are made once, and mixed here.
  let lod = clamp(log2((0.003 + 0.0042 * t) / 0.006) / 1.1, 0.0, 3.0);
  let uv = vec2f(q.x - PANE.x, PANE.y + PANE.z - q.y) / PANE.z;
  var c: vec3f;
  if (lod < 1.0) {
    c = mix(textureSampleLevel(pane0, samp, uv, 0.0).rgb, textureSampleLevel(pane1, samp, uv, 0.0).rgb, lod);
  } else if (lod < 2.0) {
    c = mix(textureSampleLevel(pane1, samp, uv, 0.0).rgb, textureSampleLevel(pane2, samp, uv, 0.0).rgb, lod - 1.0);
  } else {
    c = mix(textureSampleLevel(pane2, samp, uv, 0.0).rgb, textureSampleLevel(pane3, samp, uv, 0.0).rgb, lod - 2.0);
  }
  return c * past * SUNC * view.sun.w;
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
fn wall(ro: vec3f, rd: vec3f, foot: f32) -> vec3f {
  let p = ro + rd * ((0.0 - ro.z) / rd.z);
  let open = openingSd(p.xy, SPLAY);
  if (open > 0.0) {
    let g = ro + rd * ((ZG - ro.z) / rd.z);
    let in2 = openingSd(g.xy, 0.0);
    if (in2 > 0.0) { return windowSeen(g, rd, foot * 0.8); }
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

fn pillar(ro: vec3f, rd: vec3f, t: f32, foot: f32) -> vec3f {
  let p = ro + rd * t;
  let r = view.pillar.z;
  var n = vec3f((p.xz - view.pillar.xy) / r, 0.0).xzy;
  let a = atan2(n.x, n.z);
  let st = stone(vec2f(a * r, p.y), vec2f(PI * r, 0.72), foot);
  // The base: two rings and a hollow between them.
  var ao = mix(0.35, 1.0, smoothstep(0.0, 0.3, p.y));
  let y = p.y;
  if (y < 0.5) {
    let w = 0.004 + foot * 1.2;
    let below = 1.0 - smoothstep(0.26 - w, 0.26 + w, y);
    let above = smoothstep(0.29 - w, 0.29 + w, y) * (1.0 - smoothstep(0.44 - w, 0.44 + w, y));
    let b = (y - 0.13) / 0.13 * below + (y - 0.36) / 0.07 * above;
    n = normalize(n + vec3f(0.0, b * 1.1, 0.0));
    ao *= 1.0 - 0.5 * smoothstep(0.24 - w, 0.24 + w, y) * (1.0 - smoothstep(0.30 - w, 0.30 + w, y));
  }
  let tx = normalize(vec3f(n.z, 0.0, -n.x));
  // Light that only grazes the shaft fades out before its bumps can catch it
  // as scattered specks.
  let graze = smoothstep(0.0, 0.22, dot(n, view.sun.xyz));
  n = normalize(n + tx * st.y + vec3f(0.0, st.z, 0.0));
  var light = room(p, n);
  let ndl = dot(n, view.sun.xyz);
  if (ndl > 0.0) { light += sunThrough(p) * ndl * graze * 1.15; }
  return STONE * st.x * ao * light;
}
fn glowAt(p: vec3f) -> vec3f {
  let L = view.sun.xyz;
  let q = p + L * ((ZG - p.z) / L.z);
  return glow(q.xy) * SUNC * view.sun.w;
}

/// What the worn marble gives back of the room: a satin sheen, never a
/// picture. The sun's coloured windows on the floor are the only ones there;
/// a mirror image beside them reads as a second set.
fn sheen(p: vec3f, rr: vec3f) -> vec3f {
  let t = -p.z / rr.z;
  let q = p + rr * t;
  let s = 0.16 + 0.085 * t;
  var c = STONE * 0.55 * room(vec3f(q.xy, 0.0), vec3f(0.0, 0.0, 1.0));
  for (var i = -1; i <= 1; i++) {
    let k = f32(i);
    let sh = shape(k);
    let x = abs(q.x - k * STEP);
    let y = smoothstep(SILL - s * 2.2, SILL + s * 2.2, q.y) * (1.0 - smoothstep(sh.y - s * 2.2, sh.y + sh.x + s * 2.6, q.y));
    let hue = select(vec3f(0.30, 0.17, 0.40), vec3f(0.24, 0.22, 0.46), i != 0);
    c += hue * (SKY * 0.42 + SUNC * view.sun.w * 0.24) * (1.0 - smoothstep(sh.x - s, sh.x + s, x)) * y;
  }
  // The pillar stands in the sheen as a soft upright shade.
  let o = view.pillar.xy - p.xz;
  let d = rr.xz / length(rr.xz);
  let along = dot(o, d);
  let w = 0.03 + 0.10 * max(along, 0.0);
  let cov = (1.0 - smoothstep(view.pillar.z - w, view.pillar.z + w, abs(o.x * d.y - o.y * d.x))) * smoothstep(0.0, 0.3, along);
  let at = vec3f(view.pillar.x, p.y + rr.y / length(rr.xz) * max(along, 0.0), view.pillar.y);
  return mix(c, STONE * 0.5 * room(at, vec3f(-d.x, 0.0, -d.y)), cov);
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
    col = pillar(ro, rd, tp, tp * px);
  } else if (tf < tw) {
    // The floor: cream and black marble laid on the diagonal, worn to a satin.
    tHit = tf;
    let p = ro + rd * tf;
    let foot = tf * px / max(-rd.y, 0.05);
    let g = vec2f(p.x + p.z, p.x - p.z) / 0.92;
    let c = floor(g);
    let fr = fract(g);
    let e = min(min(fr.x, 1.0 - fr.x), min(fr.y, 1.0 - fr.y)) * 0.92;
    let h = hash21(c + 40.0);
    // Each slab is cut from its own piece of the bed: the veins turn with it
    // and stop at its edge, broad and cloudy.
    let turn = h * 6.2832;
    let vp = vec2f(p.x * cos(turn) - p.z * sin(turn), p.x * sin(turn) + p.z * cos(turn)) + hash21(c + 11.0) * 37.0;
    let warp = vec2f(vnoise(vp * 1.7 + 3.0), vnoise(vp * 1.7 + 19.0)) + 0.35 * vec2f(vnoise(vp * 6.1), vnoise(vp * 6.1 + 8.0));
    let v1 = abs(vnoise(vp * vec2f(0.7, 1.9) + warp * 1.5) - 0.5);
    let wide = 0.06 + 0.12 * vnoise(vp * 1.3 + 27.0);
    let vn = 0.42 * smoothstep(wide, 0.0, v1) + 0.30 * (vnoise(vp * 2.6 + warp) - 0.5);
    // One pixel on the floor is long away from the eye and narrow across, so
    // joints and chequer are averaged along each of their own directions.
    let away = normalize(rd.xz);
    let fw = (abs(vec2f(away.x + away.y, away.x - away.y)) * foot + abs(vec2f(away.y - away.x, away.y + away.x)) * tf * px) / 0.92;
    let half2 = clamp((abs(fract(g * 0.5 + 0.25) - 0.5) - 0.25) * 2.0 / (fw * 0.55 + 0.001), vec2f(-1.0), vec2f(1.0));
    let dark = 0.5 + 0.5 * half2.x * half2.y;
    var alb = mix(vec3f(0.74, 0.68, 0.57) * (1.0 - 0.55 * vn), vec3f(0.150, 0.105, 0.085) + 0.13 * vn, dark);
    alb *= 0.80 + 0.32 * h;
    let jw = 0.0045;
    let joint = (1.0 - smoothstep(vec2f(0.0), jw + fw, min(fr, 1.0 - fr))) * jw * 1.6 / (jw * 1.6 + fw * 0.8);
    alb *= 1.0 - 0.6 * max(joint.x, joint.y);
    let L = view.sun.xyz;
    let open = pastPillar(p, L, 0.012);
    let sun = sunThrough(p) * open;
    let ao = mix(0.5, 1.0, smoothstep(0.0, 0.5, p.z)) * mix(0.4, 1.0, smoothstep(0.0, 0.5, length(p.xz - view.pillar.xy) - view.pillar.z));
    col = alb * (room(p + vec3f(0.0, 0.02, 0.0), vec3f(0.0, 1.0, 0.0)) * 0.75 * ao + sun * L.y * 1.55);
    // Each slab leans a hair its own way, and wear dulls the polish.
    let lean = (vec2f(hash21(c + 3.1), hash21(c + 8.7)) - 0.5) * 0.012 + (vec2f(vnoise(p.xz * 2.1), vnoise(p.xz * 2.1 + 9.0)) - 0.5) * 0.010;
    let n = normalize(vec3f(lean.x, 1.0, lean.y));
    let rr = reflect(rd, n);
    let fres = 0.045 + 0.50 * pow(1.0 - max(-dot(rd, n), 0.0), 5.0);
    if (rr.z < -0.01) {
      col += sheen(p, rr) * fres * (0.75 + 0.25 * vnoise(p.xz * 3.0)) * mix(0.3, 1.0, smoothstep(0.002, 0.008, e));
    }
  } else {
    tHit = tw;
    col = wall(ro, rd, tw * px);
  }

  // Wall and floor meet in a thin line of shade, a pixel wide at least.
  if (tHit < tp) {
    let gap = select((ro.z + rd.z * tf) / max(tf * px / max(-rd.y, 0.05), 1e-4), (ro.y + rd.y * tw) / (tw * px), tHit == tw);
    let at = ro + rd * tHit;
    col *= mix(0.34, 1.0, smoothstep(0.0, 1.0, min(max(at.y, at.z) / 0.03, 1.0) * 0.35 + 0.65 * min(gap / 2.2, 1.0)));
  }

  // Dust in the air lights up wherever the coloured sun crosses it.
  // Against the bright panes themselves the dust hardly shows.
  let gp = (ro + rd * ((ZG - ro.z) / rd.z)).xy;
  let veil = select(1.0, mix(1.0, 0.45, smoothstep(-0.02, 0.06, openingSd(gp, 0.0))), tHit == tw);
  let haze = view.shift.z * veil;
  let tEnd = min(tHit, 24.0);
  let L = view.sun.xyz;
  var scat = vec3f(0.0);
  // Slid along the sun onto the glass, the line of sight is a straight line
  // over the windows. Where it enters and leaves each lancet is known
  // exactly, so the looks are all spent inside a beam and none miss it.
  let q0 = ro + L * ((ZG - ro.z) / L.z);
  let dq = rd - L * (rd.z / L.z);
  for (var k = -1; k <= 1; k++) {
    let sh = shape(f32(k));
    let lo = vec2f(f32(k) * STEP - sh.x, SILL);
    let hi = vec2f(f32(k) * STEP + sh.x, sh.y + sh.x * 1.733);
    let ta = (lo - q0.xy) / dq.xy;
    let tb = (hi - q0.xy) / dq.xy;
    let near = max(max(min(ta.x, tb.x), min(ta.y, tb.y)), 0.0);
    let far = min(min(max(ta.x, tb.x), max(ta.y, tb.y)), tEnd);
    if (far <= near) { continue; }
    let dt = (far - near) / 12.0;
    for (var i = 0; i < 12; i++) {
      let x = ro + rd * (near + dt * (f32(i) + 0.5));
      let dens = 0.55 + 0.75 * vnoise(vec2f(x.x * 0.8 + x.z * 0.5 + view.time * 0.06, x.y * 0.9 - view.time * 0.03));
      scat += glowAt(x) * dens * pastPillar(x, L, 0.02) * dt;
    }
  }
  let phase = 0.42 + 0.75 * pow(max(dot(rd, L), 0.0), 4.0);
  col += (scat * vec3f(1.0, 0.92, 0.82) + dot(scat, vec3f(0.3)) * vec3f(0.35, 0.30, 0.22)) * 0.20 * haze * phase;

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

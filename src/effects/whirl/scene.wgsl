// A kinetic sculpture in a photo studio: thirty-two lacquered spheres on steel
// arms, wound in a spiral round a mast strung with brass beads. Every pixel casts one ray, tested against each
// sphere analytically. The lacquer and the brass are true mirrors under
// their colour: a second ray leaves the surface and finds the neighbours,
// the plinth, the coral sweep and the lamps standing round the set.
import { dither, filmic, hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cam: vec4f,                  // column screen x, y (board), zoom, gloss
  ground: vec4f,               // backdrop colour, lean of the mast
  ball: array<vec4f, 48>,      // centre xyz, radius
  tint: array<vec4f, 48>,      // colour rgb, 1 for brass
}
@group(0) @binding(0) var<uniform> view: View;

const N = 48;
const FLOOR = -1.0;
const PLINTH_R = 0.36;
const PLINTH_TOP = -0.925;
const KEY_C = vec3f(-1.55, 2.9, 1.25);
const KEY_H = vec2f(1.05, 0.85);
const MISS = -1;
const PLINTH = 100;

struct Hit {
  t: f32,
  id: i32,
  n: vec3f,
}

/// A lamp with a soft skirt round a bright panel.
fn panel(q: vec2f, h: vec2f, edge: f32) -> f32 {
  let d = abs(q) - h;
  return smoothstep(edge, -edge, max(d.x, d.y));
}

/// The studio seen along d from p: the coral sweep, a big softbox on a boom
/// overhead, a tall strip on the right, a second low on the left behind the
/// camera, and the dark of the room above them.
fn studio(p: vec3f, d: vec3f) -> vec3f {
  let g = view.ground.rgb;
  var c = mix(g * 0.30, g * 0.62, smoothstep(-0.9, 0.15, d.y));
  c = mix(c, vec3f(0.085, 0.040, 0.034), smoothstep(0.10, 0.75, d.y) * mix(0.75, 1.0, smoothstep(-0.2, 0.6, d.z)));
  c = mix(c, vec3f(0.075, 0.036, 0.032), smoothstep(0.25, 0.8, d.z) * 0.8);
  if (d.y > 0.02) {
    let q = (p + d * ((KEY_C.y - p.y) / d.y)).xz - KEY_C.xz;
    let k = panel(q, KEY_H, 0.10);
    c = mix(c, vec3f(8.4, 8.0, 7.5) * (1.0 - 0.45 * dot(q, q)), k);
  }
  if (d.x > 0.02) {
    let q = (p + d * ((2.4 - p.x) / d.x)).yz - vec2f(0.55, 0.55);
    c = mix(c, vec3f(4.6, 4.9, 5.5), panel(q, vec2f(1.35, 0.20), 0.05));
  }
  if (d.x < -0.02) {
    let q = (p + d * ((-2.6 - p.x) / d.x)).yz - vec2f(-0.05, 1.9);
    c = mix(c, vec3f(2.6, 2.3, 2.1), panel(q, vec2f(0.8, 0.34), 0.10));
  }
  return c;
}

/// Nearest sphere or plinth along a ray.
fn trace(ro: vec3f, rd: vec3f, skip: i32) -> Hit {
  var h = Hit(1e9, MISS, vec3f(0.0));
  for (var i = 0; i < N; i++) {
    if (i == skip) { continue; }
    let b = view.ball[i];
    let oc = ro - b.xyz;
    let bb = dot(oc, rd);
    let k = bb * bb - dot(oc, oc) + b.w * b.w;
    if (k > 0.0) {
      let t = -bb - sqrt(k);
      if (t > 1e-3 && t < h.t) { h.t = t; h.id = i; }
    }
  }
  if (h.id >= 0) { h.n = normalize(ro + rd * h.t - view.ball[h.id].xyz); }
  // The plinth: a turned disc, its top and its side.
  if (rd.y < 0.0) {
    let t = (PLINTH_TOP - ro.y) / rd.y;
    if (t > 1e-3 && t < h.t && length(ro.xz + rd.xz * t) < PLINTH_R) { h = Hit(t, PLINTH, vec3f(0.0, 1.0, 0.0)); }
  }
  let a = dot(rd.xz, rd.xz);
  let b = dot(ro.xz, rd.xz);
  let k = b * b - a * (dot(ro.xz, ro.xz) - PLINTH_R * PLINTH_R);
  if (k > 0.0) {
    let t = (-b - sqrt(k)) / a;
    let y = ro.y + rd.y * t;
    if (t > 1e-3 && t < h.t && y < PLINTH_TOP && y > FLOOR) { h = Hit(t, PLINTH, vec3f((ro.xz + rd.xz * t) / PLINTH_R, 0.0).xzy); }
  }
  return h;
}

/// How much of the key reaches p past every sphere, its edge as soft as the
/// softbox is wide from there.
fn shade(p: vec3f, skip: i32) -> f32 {
  let l = normalize(KEY_C - p);
  var s = 1.0;
  for (var i = 0; i < N; i++) {
    if (i == skip) { continue; }
    let b = view.ball[i];
    let oc = b.xyz - p;
    let t = dot(oc, l);
    if (t <= 0.0) { continue; }
    let d = length(oc - l * t);
    let pen = 0.006 + t * 0.17;
    // A lamp wider than the ball never goes quite dark behind it.
    let deep = min(1.0, b.w / pen);
    s *= 1.0 - deep * (1.0 - smoothstep(b.w - pen, b.w + pen, d));
  }
  return s;
}

/// How open the space round p is, as far as the spheres go.
fn open(p: vec3f, n: vec3f, skip: i32) -> f32 {
  var o = 1.0;
  for (var i = 0; i < N; i++) {
    if (i == skip) { continue; }
    let v = view.ball[i].xyz - p;
    let d2 = dot(v, v);
    let r2 = view.ball[i].w * view.ball[i].w;
    o *= 1.0 - clamp(r2 / d2 * max(dot(n, v) / sqrt(d2) + 0.15, 0.0), 0.0, 0.85);
  }
  return o;
}

fn keyOn(p: vec3f, n: vec3f) -> f32 {
  let v = KEY_C - p;
  let l = normalize(v);
  let nl = dot(n, l);
  // A lamp that size wraps a little round the terminator.
  return max((nl + 0.18) / 1.18, 0.0) * 9.6 / dot(v, v);
}

fn plinthTone(p: vec3f, n: vec3f) -> vec3f {
  return select(vec3f(0.80, 0.76, 0.70), vec3f(0.72, 0.68, 0.62), n.y > 0.5);
}

/// A surface as a mirror sees it: lit, but without tracing any further.
fn plain(p: vec3f, h: Hit, d: vec3f) -> vec3f {
  let ambient = view.ground.rgb * 0.34 * (0.7 - 0.3 * h.n.y) + vec3f(0.10);
  if (h.id == PLINTH) {
    // Seen in a bead the plinth melts into the paper round it, with no hard rim.
    let r = length(p.xz);
    let own = plinthTone(p, h.n) * (keyOn(p, h.n) * 0.75 + ambient * 0.8) * mix(0.18, 0.95, smoothstep(0.03, 0.30, r));
    return mix(own, view.ground.rgb * 0.42, smoothstep(0.16, PLINTH_R, r) * 0.85);
  }
  let c = view.tint[h.id];
  if (c.w > 0.5) { return c.rgb * min(studio(p, reflect(d, h.n)), vec3f(1.1)) * 0.9; }
  let f = 0.05 + 0.95 * pow(1.0 - max(-dot(d, h.n), 0.0), 5.0);
  return c.rgb * (keyOn(p, h.n) * 0.85 + ambient) + min(studio(p, reflect(d, h.n)), vec3f(1.4)) * f;
}

/// Everything along a mirror ray from a surface.
fn mirror(p: vec3f, d: vec3f, skip: i32) -> vec3f {
  let h = trace(p, d, skip);
  if (h.id == MISS) {
    let c = studio(p, d);
    if (d.y < -0.02) {
      // The floor, darker close in where the sculpture stands over it.
      let f = p + d * ((FLOOR - p.y) / d.y);
      return c * mix(1.0, mix(0.45, 1.15, smoothstep(0.2, 1.1, length(f.xz))), smoothstep(0.02, 0.30, -d.y));
    }
    return c;
  }
  return plain(p + d * h.t, h, d);
}

/// The arms and the mast: polished steel too thin to trace, so each is
/// measured against the ray and laid over the picture by how much of the
/// pixel it covers.
fn steel(ro: vec3f, rd: vec3f, tMax: f32, col: vec3f, px: f32) -> vec3f {
  var c = col;
  let axis = vec3f(-sin(view.ground.w), cos(view.ground.w), 0.0);
  let root = vec3f(0.0, FLOOR, 0.0);
  for (var i = 0; i <= N; i++) {
    var a = root;
    var b = root + axis * 1.86;
    var rad = 0.0125;
    if (i < N) {
      b = view.ball[i].xyz;
      a = root + axis * dot(b - root, axis);
      rad = 0.0066;
      if (view.tint[i].w > 0.5) { continue; }
    }
    let ba = b - a;
    let oa = ro - a;
    let bb = dot(ba, ba);
    let rb = dot(rd, ba);
    let s = clamp((dot(oa, ba) - rb * dot(rd, oa)) / max(bb - rb * rb, 1e-6), 0.0, 1.0);
    let q = a + ba * s;
    let t = dot(q - ro, rd);
    if (t <= 0.0 || t > tMax) { continue; }
    let off = ro + rd * t - q;
    let d = length(off);
    let w = t * px;
    let cover = clamp((rad - d) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * rad / w);
    if (cover <= 0.0) { continue; }
    let side = normalize(cross(ba, rd));
    let k = clamp(dot(off, side) / rad, -1.0, 1.0);
    let n = normalize(side * k - rd * sqrt(1.0 - k * k));
    // What a polished rod mirrors is only a few pixels across: the softbox
    // along its top, the strip lamps down its sides, the paper from below and
    // dark between, each band no sharper than the pixel can hold.
    let aw = clamp(0.5 * w / rad, 0.06, 0.6);
    let key = smoothstep(0.42 - aw, 0.70 + aw, n.y);
    let strip = smoothstep(0.50 - aw, 0.72 + aw, n.x) * (1.0 - 0.7 * smoothstep(0.80, 1.0, n.x));
    let low = smoothstep(0.45 - aw, 0.75 + aw, -n.x) * 0.45;
    let under = smoothstep(-0.10 + aw, -0.75 - aw, n.y);
    let bars = max(max(key * 1.5, strip * 1.35), low);
    let metal = mix(vec3f(0.075, 0.066, 0.068), view.ground.rgb * 0.55, under) + vec3f(1.0, 0.97, 0.93) * bars;
    c = mix(c, metal * mix(0.45, 1.0, smoothstep(0.0, 0.10, length(q - b))), cover);
  }
  return c;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let g = view.ground.rgb;
  let gloss = view.cam.w;

  // A camera a little above the base, looking slightly down at the column.
  let o = (x - view.cam.xy) / view.cam.z;
  let ro = vec3f(0.0, 0.42, 4.2);
  let fwd = normalize(vec3f(0.0, -0.115, -1.0));
  let right = vec3f(1.0, 0.0, 0.0);
  let up = cross(right, fwd);
  let rd = normalize(fwd * 1.9 + right * o.x + up * o.y);
  let px = 1.0 / (view.res.y * view.cam.z * 1.9);

  // Rays that pass wide of the column meet only the sweep.
  let beside = abs(o.x) > 0.70 || o.y > 0.62;
  var h = Hit(1e9, MISS, vec3f(0.0));
  if (!beside) { h = trace(ro, rd, -1); }

  // The sweep, floor and wall one sheet of coral paper: the key pools on the
  // floor and climbs the wall, and falls away into the room.
  let tf = select(1e9, (FLOOR - ro.y) / rd.y, rd.y < 0.0);
  let pf = ro + rd * tf;
  let turnUp = smoothstep(-0.4, -8.0, pf.z);
  let onWall = select(turnUp, 1.0, tf > 1e8);
  let wallP = vec2f(o.x + 0.10, o.y + 0.02);
  let wallLight = 0.32 + 0.90 * exp(-dot(wallP * vec2f(0.95, 1.15), wallP * vec2f(0.95, 1.15)) * 1.5);
  let fq = pf.xz - vec2f(-0.35, 0.35);
  let floorLight = 0.42 + 0.80 * exp(-dot(fq, fq) * 0.030);
  let fibre = 1.0 + 0.012 * (hash21(floor(uv * view.res * 0.7)) - 0.5);
  var col = g * mix(floorLight, wallLight, onWall) * fibre;

  if (h.id == MISS && tf < 1e8 && length(pf.xz - vec2f(0.45, -0.35)) < 2.4) {
    let near = smoothstep(2.4, 1.5, length(pf.xz - vec2f(0.45, -0.35)));
    let sh = shade(pf, -1);
    let ao = open(pf + vec3f(0.0, 0.01, 0.0), vec3f(0.0, 1.0, 0.0), -1);
    // The plinth's own shade: tight against its foot, longer away from the key.
    let foot = length(pf.xz) - PLINTH_R;
    let shift = length(pf.xz - vec2f(0.035, -0.028)) - PLINTH_R;
    let stand = (1.0 - 0.62 * exp(-max(foot, 0.0) * 26.0)) * (1.0 - 0.45 * smoothstep(0.05, -0.03, shift));
    let lit = mix(vec3f(0.30, 0.235, 0.26), vec3f(1.0), sh) * mix(0.55, 1.0, ao) * stand;
    col *= mix(vec3f(1.0), lit, near);
    // The paper is coated: close by it gives back a dim picture of the column.
    if (!beside) {
      let rr = vec3f(rd.x, -rd.y, rd.z);
      let m = trace(pf, rr, -1);
      if (m.id != MISS) {
        let f = 0.035 + 0.6 * pow(1.0 - max(-rd.y, 0.0), 6.0);
        col = mix(col, min(plain(pf + rr * m.t, m, rr), vec3f(0.9)), min(f, 0.35) * exp(-m.t * 1.7) * near * min(gloss, 1.5));
      }
    }
  }

  if (h.id != MISS) {
    let p = ro + rd * h.t;
    let n = h.n;
    let skip = select(h.id, -1, h.id == PLINTH);
    let sh = shade(p + n * 0.002, skip);
    let ao = open(p, n, skip);
    // The lit paper throws its colour back up under everything near it.
    let bounce = g * (0.70 * smoothstep(0.35, -1.0, n.y) * exp(-(p.y - FLOOR) * 0.7) + 0.16);
    let light = vec3f(1.0, 0.97, 0.93) * keyOn(p, n) * mix(0.24, 1.0, sh)
      // The strip on the right and the low lamp on the left keep the balls round where the key is hidden.
      + (vec3f(0.92, 0.97, 1.05) * pow(max(dot(n, vec3f(0.93, 0.26, 0.26)), 0.0), 1.5) * 0.34
      + vec3f(1.0, 0.90, 0.82) * pow(max(dot(n, vec3f(-0.76, 0.05, 0.65)), 0.0), 1.5) * 0.24) * mix(0.5, 1.0, ao)
      + (bounce + vec3f(0.075, 0.068, 0.072)) * mix(0.35, 1.0, ao) * mix(0.45, 1.0, smoothstep(-1.0, 0.25, n.y));
    let c = max(-dot(rd, n), 0.0);
    if (h.id == PLINTH) {
      var tone = plinthTone(p, n);
      // An eased top edge and a brass band let in under it.
      let r = length(p.xz);
      if (n.y < 0.5) {
        let band = smoothstep(0.0035, 0.0020, abs(p.y - (PLINTH_TOP - 0.022)) - 0.0035);
        tone *= 1.0 - 0.45 * smoothstep(FLOOR + 0.03, FLOOR, p.y);
        col = mix(tone * light, vec3f(0.95, 0.62, 0.26) * studio(p, reflect(rd, n)) * 0.8, band);
        col += vec3f(0.9) * smoothstep(0.006, 0.0, PLINTH_TOP - p.y) * keyOn(p, normalize(n + vec3f(0.0, 1.0, 0.0))) * 0.25;
      } else {
        let hub = smoothstep(0.050, 0.047, r);
        col = tone * light * (1.0 + 0.25 * smoothstep(0.012, 0.0, PLINTH_R - r));
        col = mix(col, vec3f(0.55) * mirror(p, reflect(rd, normalize(n + vec3f(p.x, 0.0, p.z) * 6.0)), -1), hub);
        col += min(mirror(p + n * 0.002, reflect(rd, n), -1), vec3f(1.2)) * (0.06 + 0.5 * pow(1.0 - c, 5.0)) * gloss;
      }
    } else {
      let tint = view.tint[h.id];
      let d = reflect(rd, n);
      var seen = mirror(p + n * 0.001, d, h.id);
      if (tint.w > 0.5) {
        // Brushed, not chromed: what it mirrors is drawn out a little up and down.
        seen = seen * 0.4 + (mirror(p + n * 0.001, reflect(rd, normalize(n + vec3f(0.0, 0.055, 0.0))), h.id)
          + mirror(p + n * 0.001, reflect(rd, normalize(n - vec3f(0.0, 0.055, 0.0))), h.id)) * 0.3;
      }
      if (tint.w > 0.5) {
        col = mix(tint.rgb, vec3f(1.0), pow(1.0 - c, 5.0)) * seen * mix(0.55, 1.0, ao);
      } else {
        // Many coats of lacquer: the colour lies deep, richer where the eye
        // looks along it, under a hard clear skin.
        let f = 0.045 + 0.55 * pow(1.0 - c, 5.0);
        let deep = mix(tint.rgb * tint.rgb * 1.1 + tint.rgb * 0.18, tint.rgb, smoothstep(0.05, 0.75, c));
        col = deep * light * (1.0 - f) + seen * f * gloss * mix(0.6, 1.0, ao);
      }
    }
  }
  if (!beside) { col = steel(ro, rd, h.t, col, px); }

  // Lens and film.
  let e = uv * (1.0 - uv);
  col *= mix(0.62, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.30));
  col = pow(filmic(col * 0.86), vec3f(1.0 / 2.2));
  return vec4f(col + dither(uv, view.res), 1.0);
}

// The plate in the studio: a square of heat-blued steel on one brass screw over
// an apricot paper sweep. Its polish mirrors the room, so the standing wave
// shows twice: once in the sand, once in the light that ripples on the metal.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { plateMode } from "./mode.wgsl";

struct View {
  mode: vec4f,     // n, m, sign, how close to resonance
  eye: vec4f,      // the camera, and its focal length in screen heights
  at: vec4f,       // where the plate's middle lands on the screen; its turn
  strike: vec4f,   // the last blow: where on the plate, its age, its strength
  res: vec2f,
  time: f32,
  sand: f32,
  bow: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var<uniform> view: View;

/// The plate is 2 across and floats this high over the paper.
const FLOAT: f32 = 0.42;
const THICK: f32 = 0.050;
/// To the window, behind the plate and to its left.
const KEY: vec3f = vec3f(-0.500, 0.640, -0.583);
const SUN: vec3f = vec3f(1.0, 0.93, 0.82);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), w.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), w.x), w.y);
}

fn box(q: vec2f, b: f32, rc: f32) -> f32 {
  let d = abs(q) - vec2f(b - rc);
  return length(max(d, vec2f(0.0))) + min(max(d.x, d.y), 0.0) - rc;
}

/// The room to the plate's own axes and back.
fn turn(v: vec2f) -> vec2f {
  let c = cos(view.at.z);
  let s = sin(view.at.z);
  return vec2f(c * v.x + s * v.y, -s * v.x + c * v.y);
}
fn unturn(v: vec2f) -> vec2f {
  let c = cos(view.at.z);
  let s = sin(view.at.z);
  return vec2f(c * v.x - s * v.y, s * v.x + c * v.y);
}

/// Sand at u, filtered by hand: full floats cannot go through a sampler.
fn sandAt(u: vec2f) -> f32 {
  let n = vec2i(textureDimensions(state));
  let x = u * vec2f(n) - 0.5;
  let i = vec2i(floor(x));
  let f = x - floor(x);
  let a = textureLoad(state, clamp(i, vec2i(0), n - 1), 0).r;
  let b = textureLoad(state, clamp(i + vec2i(1, 0), vec2i(0), n - 1), 0).r;
  let c = textureLoad(state, clamp(i + vec2i(0, 1), vec2i(0), n - 1), 0).r;
  let d = textureLoad(state, clamp(i + vec2i(1, 1), vec2i(0), n - 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y) * view.sand;
}
/// How high it stands there, in plate units.
fn heap(q: vec2f) -> f32 {
  let r = sandAt(q * 0.5 + 0.5);
  return 0.0072 * log(1.0 + max(r - 1.2, 0.0) * 0.42);
}

/// The studio in the steel: one long softbox overhead that fades toward the
/// front, the paper sweep glowing behind, dark flags at the sides.
fn room(r: vec3f, rough: f32) -> vec3f {
  let q = r.xz / max(r.y, 0.12);
  let e = 0.10 + rough;
  let lamp = smoothstep(0.62 + e, 0.62 - e, abs(q.x + 0.42)) * smoothstep(-1.75 - e, -1.75 + e, q.y) * smoothstep(0.10 + e, 0.10 - e, q.y);
  let ribs = 0.90 + 0.10 * cos(q.x * 14.0);
  var c = vec3f(0.17, 0.17, 0.19) + vec3f(0.95, 0.52, 0.34) * 0.42 * smoothstep(0.55, 0.05, r.y);
  c += vec3f(0.34, 0.36, 0.40) * exp(-length(q - vec2f(-0.4, -0.8)) * 0.9);
  return mix(c, vec3f(2.5, 2.45, 2.35) * ribs * mix(0.55, 1.15, smoothstep(0.1, -1.7, q.y)), lamp);
}

/// Colours steel takes as it is heated: straw, bronze, purple, cornflower, pale.
fn temper(t: f32) -> vec3f {
  var c = mix(vec3f(0.86, 0.66, 0.34), vec3f(0.62, 0.27, 0.16), smoothstep(0.02, 0.17, t));
  c = mix(c, vec3f(0.34, 0.085, 0.36), smoothstep(0.15, 0.30, t));
  c = mix(c, vec3f(0.050, 0.090, 0.62), smoothstep(0.28, 0.46, t));
  c = mix(c, vec3f(0.045, 0.250, 0.74), smoothstep(0.50, 0.78, t));
  return mix(c, vec3f(0.22, 0.52, 0.76), smoothstep(0.82, 1.05, t));
}

/// One layer of grains at g, in grain cells: coverage, a shade, and which side
/// of the grain faces the window.
fn grains(g: vec2f, cov: f32, shake: f32, soft: f32, seed: f32) -> vec3f {
  let gc = floor(g) + seed * 31.0;
  let hop = select(0.0, floor(view.time * 22.0 + hash21(gc) * 9.0), shake > 0.10);
  let gh = hash21(gc + hop * 1.37);
  let size = 0.20 + 0.20 * hash21(gc + 1.9);
  let off = (vec2f(hash21(gc + 3.1), hash21(gc + 8.7)) - 0.5) * (1.0 - 2.0 * size);
  let v = fract(g) - 0.5 - off;
  let on = smoothstep(size + soft, size - soft, length(v)) * step(gh, cov * 0.9);
  return vec3f(on, 0.70 + 0.42 * hash21(gc + 5.5), dot(v, normalize(turn(KEY.xz))) / size);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.res.x / max(view.res.y, 1.0);
  let ro = view.eye.xyz;
  let fwd = normalize(-ro);
  let up = normalize(vec3f(0.0, 1.0, 0.0) - fwd * fwd.y);
  let right = cross(fwd, up);
  let rd = normalize(fwd * view.eye.w + right * (uv.x - view.at.x) * aspect + up * (view.at.y - uv.y));

  // Where the look crosses the plate's top, its underside, and the paper.
  let tTop = -ro.y / rd.y;
  let pTop = ro + rd * tTop;
  let px = tTop / (view.res.y * view.eye.w) / sqrt(-rd.y);
  let slant = rd.xz / -rd.y;
  let q = turn(pTop.xz);
  let lean = turn(slant);
  let paper = pTop.xz + slant * (FLOAT + THICK);

  // The sweep: matt paper with a tooth, brighter toward the window.
  let fall = 0.42 + 0.80 * exp(-length((paper - vec2f(-1.9, -2.6)) * vec2f(0.32, 0.36)) * 0.85);
  var pap = vec3f(0.80, 0.300, 0.135) * (0.965 + 0.07 * vnoise(paper * 60.0) * vnoise(paper * vec2f(170.0, 150.0)) * 2.0);
  // The plate hangs in the window's light and throws a square of shade, soft
  // because the window is wide, blue where the steel shines down into it.
  let toward = turn(paper + KEY.xz / KEY.y * FLOAT);
  let shade = smoothstep(-0.17, 0.17, box(toward, 1.0, 0.16));
  let cover = smoothstep(-0.55, 0.60, box(turn(paper), 1.0, 0.3));
  var col = pap * (SUN * 1.35 * fall * mix(0.05, 1.0, shade) + vec3f(0.24, 0.25, 0.31) * fall * mix(0.35, 1.0, cover));
  // Caustic glow off the steel's far edge onto the paper behind.
  col += pap * vec3f(0.10, 0.16, 0.55) * 0.35 * exp(-abs(box(turn(paper), 1.0, 0.1)) * 6.0) * smoothstep(0.3, -0.9, paper.y);

  // The rolled edge, seen under the top along the sides that face us.
  var d = box(q, 1.0, 0.035);
  var side = d;
  var low = 0.0;
  for (var k = 1; k <= 4; k++) {
    let h = THICK * f32(k) / 4.0;
    let e = box(q + lean * h, 1.0, 0.035);
    if (e < side) { side = e; low = f32(k) / 4.0; }
  }
  let edge = smoothstep(px, -px, side);
  if (edge > 0.0) {
    let across = turn(vec2f(0.0, 1.0));
    let face = select(vec2f(0.0, sign(q.y)), vec2f(sign(q.x), 0.0), abs(q.x) > abs(q.y));
    let n = unturn(face);
    let facing = max(dot(normalize(vec3f(n.x, 0.0, n.y)), normalize(vec3f(-0.75, 0.2, 0.6))), 0.0);
    let run = dot(q, vec2f(-face.y, face.x));
    var rim = temper(0.10 + 0.10 * vnoise(vec2f(run * 3.0, 2.0))) * (0.10 + 1.0 * facing * facing + 0.35 * smoothstep(0.5, 0.0, low));
    rim *= 0.85 + 0.25 * vnoise(vec2f(run * 260.0, low * 2.0));
    rim += vec3f(0.80, 0.30, 0.14) * 0.22 * low;
    col = mix(col, rim, edge);
  }

  let inside = smoothstep(px, -px, d);
  if (inside > 0.0) {
    let u = q * 0.5 + 0.5;
    let wave = plateMode(u, view.mode.xyz);
    let ring = clamp(view.bow * view.mode.w, 0.0, 1.5);
    let blow = view.strike.w * exp(-view.strike.z * 3.0);
    let front = length(q - view.strike.xy) - view.strike.z * 2.6;
    let shake = ring * abs(wave.x) * 0.5 + blow * exp(-front * front * 9.0) * 1.6;

    // The steel really bends: slowed down as if by a strobe, its slope swings
    // the room to and fro in the polish.
    let k = length(view.mode.xy) * 3.14159;
    let swing = sin(view.time * 5.2) * 0.032 * ring;
    var slope = wave.yz / k * swing + normalize(q - view.strike.xy + 1e-4) * blow * 0.10 * sin(front * 16.0) * exp(-front * front * 6.0);
    slope += (vec2f(vnoise(q * 2.2), vnoise(q * 2.2 + 9.0)) - 0.5) * 0.030;
    // Fine lapping marks, all one way.
    let lap = vnoise(vec2f(q.x * 420.0, q.y * 7.0)) - 0.5;
    slope.x += lap * 0.030;
    let bevel = smoothstep(-0.018, -0.004, d);
    let outward = normalize(max(abs(q) - 0.93, vec2f(0.0)) + 1e-4) * sign(q);
    slope += outward * bevel * 0.55;
    let sw = unturn(slope);
    let n = normalize(vec3f(sw.x, 1.0, sw.y));
    let heat = clamp(0.80 - 0.62 * smoothstep(-0.50, 0.02, d) + 0.42 * (vnoise(q * 1.5 + 4.0) - 0.5) + 0.14 * (vnoise(q * 4.6) - 0.5), 0.0, 1.05);
    let r = reflect(rd, n);
    let tint = temper(heat);
    var steel = tint * room(r, 0.10) * 1.05;
    steel += tint * SUN * pow(max(dot(n, normalize(KEY - rd)), 0.0), 60.0) * 0.8;
    // Scratches from years of sand, only seen where the lamp grazes them.
    let sc = q * 9.0;
    let line = vnoise(vec2f(dot(sc, vec2f(0.82, 0.57)) * 26.0, dot(sc, vec2f(-0.57, 0.82)) * 0.8));
    steel *= 1.0 + 0.30 * smoothstep(0.80, 0.95, line);

    // Heaps throw shade away from the window.
    let l2 = turn(KEY.xz) / KEY.y;
    let h0 = heap(q);
    var dark = 0.0;
    for (var i = 1; i <= 4; i++) {
      let s = f32(i) * 0.0075;
      dark = max(dark, smoothstep(0.0, 0.004, heap(q + l2 * s) - h0 - s * 1.0));
    }
    let rho = sandAt(u);

    // Grains in three scattered layers on tilted grids. On the still lines they
    // lie put and close up into heaps; on the moving parts they flicker.
    let count = clamp(0.62 / px, 170.0, 330.0);
    let soft = clamp(count * 0.5 * px * 0.8, 0.10, 0.5);
    let cov = 1.0 - exp(-rho * 0.24);
    let a1 = vec2f(q.x * 0.896 - q.y * 0.444, q.x * 0.444 + q.y * 0.896) * count * 0.5;
    let a2 = vec2f(q.x * 0.758 + q.y * 0.652, -q.x * 0.652 + q.y * 0.758) * count * 0.57;
    let a3 = vec2f(q.x * 0.990 + q.y * 0.139, -q.x * 0.139 + q.y * 0.990) * count * 0.66;
    let g1 = grains(a1, cov, shake, soft, 0.0);
    let g2 = grains(a2, cov, shake, soft, 7.0);
    let g3 = grains(a3, cov * cov, shake, soft, 13.0);
    var g = g1;
    if (g2.x > g.x) { g = g2; }
    if (g3.x > g.x) { g = g3; }
    // Each loose grain darkens the steel beside it.
    let under = max(grains(a1 + l2 * 0.36, cov, shake, soft, 0.0).x, grains(a2 + l2 * 0.36, cov, shake, soft, 7.0).x);
    steel *= (1.0 - 0.55 * under) * (1.0 - 0.72 * dark);
    let solid = smoothstep(3.0, 9.0, rho * (0.55 + 0.9 * hash21(floor(a2) + 2.3)));
    let e = 0.0032;
    let hx = heap(q + vec2f(e, 0.0)) - heap(q - vec2f(e, 0.0));
    let hy = heap(q + vec2f(0.0, e)) - heap(q - vec2f(0.0, e));
    let grit = (vec2f(hash21(floor(a1) + 0.7), hash21(floor(a1) + 4.1)) - 0.5) * 0.65;
    let ns = unturn(-vec2f(hx, hy) / (2.0 * e) * 1.5 + grit);
    let nh = normalize(vec3f(ns.x, 1.0, ns.y));
    let lit = max(dot(nh, KEY), 0.0) * mix(1.0, 1.0 - 0.6 * dark, solid) * mix(0.80 + 0.35 * g.z, 1.0, solid);
    let quartz = mix(vec3f(0.80, 0.735, 0.63), vec3f(0.90, 0.84, 0.76), hash21(floor(a2) + 9.1)) * mix(g.y, 0.86 + 0.24 * hash21(floor(a3)), solid);
    var sand = quartz * (SUN * lit * 1.75 + vec3f(0.24, 0.25, 0.32));
    // Now and then a facet catches the window.
    sand += SUN * step(0.985, hash21(floor(a1) + floor(view.time * 1.4 + hash21(floor(a1)) * 5.0))) * 0.8 * max(g.x, solid) * (1.0 - dark);
    steel = mix(steel, sand, max(g.x, solid));

    // The screw that holds it: a knurled brass head.
    var bolt = 1.0;
    let R = 0.062;
    let tall = 0.055;
    var bd = 9.0;
    var bk = 0.0;
    for (var i = 0; i <= 5; i++) {
      let h = tall * f32(i) / 5.0;
      let c = length(q - lean * h) - R;
      if (c < bd + 1e-5) { bd = c; bk = f32(i); }
    }
    bolt = smoothstep(px, -px, bd);
    let bs = q + l2 * 0.0;
    var thrown = 9.0;
    for (var i = 0; i <= 4; i++) { thrown = min(thrown, length(bs + l2 * tall * f32(i) / 4.0) - R); }
    steel *= 1.0 - 0.75 * smoothstep(0.012, -0.010, thrown);
    if (bolt > 0.0) {
      let tq = q - lean * tall;
      let top = smoothstep(px, -px, length(tq) - R * 0.93);
      let way = unturn(q - lean * tall * bk / 5.0);
      let ang = atan2(way.y, way.x);
      let wn = normalize(vec3f(way.x, 0.0, way.y));
      let knurl = 0.62 + 0.38 * sin(ang * 34.0);
      let brass = vec3f(0.93, 0.66, 0.30);
      let wall = brass * (0.10 + 1.6 * pow(max(dot(wn, normalize(vec3f(-0.85, 0.0, 0.52))), 0.0), 3.0) + 0.30 * max(dot(wn, vec3f(0.8, 0.0, 0.6)), 0.0)) * knurl;
      // Turning marks fan the light in two directions; one slot for the driver.
      let ta = atan2(tq.y, tq.x) - 0.7;
      let fan = pow(abs(cos(ta)), 14.0);
      let rings = 0.90 + 0.20 * vnoise(vec2f(length(tq) * 900.0, 1.0));
      var face = brass * (0.34 + 1.5 * fan) * rings;
      let slot = smoothstep(0.0075 + px, 0.0075 - px, abs(dot(tq, vec2f(0.36, 0.93))));
      face = mix(face, brass * 0.05, slot);
      face += brass * 1.1 * smoothstep(R * 0.84, R * 0.92, length(tq)) * max(dot(normalize(unturn(tq)), normalize(KEY.xz)), 0.0);
      steel = mix(steel, mix(wall, face, top), bolt);
    }
    col = mix(col, steel, inside);

    // Grains in the air over whatever is moving, each on its own little arc.
    var fly = 0.0;
    let cell = 0.030;
    for (var i = 0; i < 4; i++) {
      let high = 0.030 * f32(i);
      let c0 = floor((q - lean * high) / cell);
      for (var j = 0; j < 4; j++) {
        let c = c0 + vec2f(f32(j & 1), f32(j >> 1)) - vec2f(0.5, 0.5) + 0.5;
        let hs = hash21(c + 17.0);
        let life = view.time * (2.4 + 1.6 * hs) + hs * 40.0;
        let no = floor(life);
        let f = fract(life);
        let foot = (c + vec2f(hash21(c + no * 1.3), hash21(c + no * 2.1 + 5.0))) * cell;
        if (max(abs(foot.x), abs(foot.y)) > 0.97) { continue; }
        let w2 = plateMode(foot * 0.5 + 0.5, view.mode.xyz).x;
        let ff = length(foot - view.strike.xy) - view.strike.z * 2.6;
        let drive = ring * abs(w2) * 0.5 + blow * exp(-ff * ff * 9.0) * 3.0;
        let there = sandAt(foot * 0.5 + 0.5);
        if (hash21(c + no * 3.7) > drive * (0.10 + 0.55 * min(there, 1.5)) ) { continue; }
        let h = 0.085 * min(drive, 1.8) * (0.5 + hs) * 4.0 * f * (1.0 - f);
        let pos = foot + lean * h;
        let s = 0.0032 + 0.0014 * hs;
        fly = max(fly, smoothstep(s + px * 0.7, s - px * 0.7, length((q - pos) * vec2f(1.0, 1.0))));
      }
    }
    col = mix(col, vec3f(0.98, 0.90, 0.78) * 1.25, fly);
  }

  // Quieter toward the lower left, where the title sits.
  col *= 1.0 - 0.34 * smoothstep(0.95, 0.2, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 0.95), vec3f(1.0 / 1.5));
  col *= 1.0 - 0.28 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

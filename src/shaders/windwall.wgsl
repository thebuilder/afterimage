// Windwall: the side of a tall building hung with thousands of polished flaps,
// each hinged along its top edge, seen from the street at dusk. Flat, they
// mirror the last light over the city; lifted, they turn up to the blue and
// show the lamps that burn behind them. Wind and your hand decide which.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21, filmic, dither } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  wind: f32,
  fins: f32,
  glow: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

const TAU: f32 = 6.2831853;
/// Half a flap's width and its length, in cells of the facade.
const HALF: f32 = 0.468;
const LONG: f32 = 0.940;
/// The camera: how far it is turned toward the far end of the wall, how far it
/// looks up, and its focal length in screen heights.
const YAW: f32 = -0.70;
const PITCH: f32 = 0.24;
const FOCAL: f32 = 1.25;
/// The sun has just touched the roofs, down the street to the left.
const SUN: vec3f = vec3f(-0.600, 0.105, 0.793);

fn ray(s: vec2f) -> vec3f {
  let f = vec3f(sin(YAW) * cos(PITCH), sin(PITCH), -cos(YAW) * cos(PITCH));
  let r = vec3f(cos(YAW), 0.0, sin(YAW));
  return normalize(f * FOCAL + r * s.x + cross(r, f) * s.y);
}

/// How far the flap in cell c has swung out, in radians.
fn swing(c: vec2f, m: vec2f, tp: vec2f, size: f32, seed: f32) -> f32 {
  let t = params.time;
  let p = c / size;
  // Gusts come down the street and climb the wall, in long torn streaks with a
  // sharp leading edge and a slow fall behind it.
  let warp = simplex2d(p * 0.9 + vec2f(t * 0.05, 3.0));
  let along = p.x * 0.80 + p.y * 0.34 + warp * 0.34;
  let front = fract(along * 0.62 - t * 0.115);
  let torn = 0.5 + 0.5 * simplex2d(vec2f(along * 1.3 - t * 0.22, (p.y * 0.94 - p.x * 0.34) * 3.0 + warp));
  let g = smoothstep(1.0, 0.93, front) * smoothstep(0.30, 0.98, front) * smoothstep(0.10, 0.75, torn);
  let breeze = 0.5 + 0.5 * simplex2d(p * vec2f(1.6, 2.4) - vec2f(t * 0.30, t * 0.10));
  var a = 0.045 + params.wind * (0.11 * breeze * breeze + 0.62 * g);
  a += params.wind * (0.030 + 0.13 * g) * sin(along * 34.0 - t * 5.2 + seed * 1.3);
  a += params.wind * (0.012 + 0.050 * g) * sin(t * (6.0 + 4.0 * seed) + seed * TAU);
  // The hand blows on the wall: a dome of lifted flaps, dragged out behind it
  // when it moves, and a ring that runs off where it presses.
  let off = p - m - params.hand.zw * vec2f(-0.05, 0.05);
  let d = length(off);
  let reach = 0.030 + 0.030 * params.hand.y;
  a += params.hand.x * (0.95 + 0.35 * params.hand.y) * exp(-d * d / reach) * (0.90 + 0.10 * sin(t * 9.0 + seed * TAU));
  let away = length(p - tp) - params.tap.z * 0.95;
  a += 1.15 * exp(-away * away * 90.0) * exp(-params.tap.z * 1.15);
  return clamp(a, 0.0, 1.38);
}

/// What stands around the building at dusk, for a direction with y up: the
/// burning edge of the sky, the roofs in front of it, and the street below.
fn dusk(r: vec3f) -> vec3f {
  let y = r.y;
  let toward = max(dot(normalize(vec3f(r.x, 0.0, r.z)), normalize(vec3f(SUN.x, 0.0, SUN.z))), 0.0);
  var c = mix(vec3f(1.55, 0.52, 0.14), vec3f(0.86, 0.26, 0.24), smoothstep(0.02, 0.26, y));
  c = mix(c, vec3f(0.30, 0.17, 0.38), smoothstep(0.20, 0.50, y));
  c = mix(c, vec3f(0.055, 0.105, 0.300), smoothstep(0.42, 0.80, y));
  c = mix(c, vec3f(0.018, 0.040, 0.140), smoothstep(0.75, 1.0, y));
  c *= mix(0.55, 1.25, toward * toward);
  let cloud = simplex2d(vec2f(atan2(r.x, r.z) * 2.2, y * 11.0)) * 0.6 + simplex2d(vec2f(atan2(r.x, r.z) * 5.0, y * 23.0)) * 0.4;
  c *= 1.0 + 0.32 * cloud * smoothstep(0.02, 0.15, y) * smoothstep(0.75, 0.3, y);
  let k = max(dot(r, normalize(SUN)), 0.0);
  c += vec3f(1.0, 0.52, 0.18) * (pow(k, 900.0) * 26.0 + pow(k, 60.0) * 1.3);
  // Two rows of roofs, the far one gone hazy, the near one with lit windows. The
  // flaps magnify them, so they are drawn large and soft.
  let az = atan2(r.x, r.z);
  let farId = floor(az * 11.0);
  let farTop = 0.075 + 0.085 * hash21(vec2f(farId, 3.0));
  c = mix(c, vec3f(0.34, 0.12, 0.13) * mix(0.5, 1.2, toward), smoothstep(farTop + 0.012, farTop - 0.012, y) * 0.42);
  let id = floor(az * 6.5);
  let part = fract(az * 6.5);
  // Set back once near the top, some with a mast.
  let own = hash21(vec2f(id, 8.0));
  let top = 0.030 + 0.100 * own - 0.018 * smoothstep(0.24, 0.20, min(part, 1.0 - part));
  let mast = smoothstep(0.035, 0.015, abs(part - 0.35 - 0.3 * own)) * step(0.55, own) * smoothstep(top + 0.045, top + 0.035, y);
  let g = vec2f(part * 4.0, y * 46.0);
  let gf = abs(fract(g) - 0.5);
  let lit = step(0.52, hash21(floor(g) + id * 13.0)) * (0.4 + 0.6 * hash21(floor(g) + id * 7.0 + 3.0));
  let win = lit * smoothstep(0.36, 0.20, gf.x) * smoothstep(0.38, 0.22, gf.y);
  let block = mix(vec3f(0.050, 0.026, 0.042), vec3f(0.115, 0.048, 0.055), smoothstep(0.10, 0.0, y) * toward) + vec3f(1.0, 0.56, 0.22) * win * 0.42;
  c = mix(c, block, max(smoothstep(top + 0.006, top - 0.006, y), mast));
  // Wet asphalt with the sky lying in it, and the lamps of the traffic.
  let lane = simplex2d(vec2f(az * 5.0, y * 24.0));
  let road = mix(vec3f(0.024, 0.020, 0.032), vec3f(0.26, 0.085, 0.055), exp(y * 5.0) * toward) * (0.75 + 0.45 * lane) + vec3f(1.0, 0.40, 0.14) * 0.35 * smoothstep(0.45, 0.95, lane) * exp(y * 9.0);
  return mix(c, road, smoothstep(0.004, -0.030, y));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  let zoom = mix(1.35, 1.0, smoothstep(0.5, 1.2, aspect));
  let s = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y) * zoom;
  let rd = ray(s);
  // The wall is the plane z = 0; a cell is one unit; the camera stands far
  // enough off that about half of Fins rows cross the middle of the screen.
  let size = params.fins * 0.58;
  let high = size * FOCAL * cos(YAW) * cos(PITCH);
  let ro = vec3f(0.0, 0.0, high);
  let lookAt = ray(vec2f(params.mouse.x - 0.5, 0.0) * vec2f(aspect, 0.0) * zoom + vec2f(0.0, (0.5 - params.mouse.y) * zoom));
  let tapAt = ray(vec2f((params.tap.x - 0.5) * aspect, 0.5 - params.tap.y) * zoom);
  let m = lookAt.xy * (high / -lookAt.z) / size;
  let tp = tapAt.xy * (high / -tapAt.z) / size;

  let slope = rd.xy / -rd.z;
  let start = slope * (high - LONG);
  let far = high / -rd.z;
  let px = far * zoom / (params.res.y * FOCAL);

  // Walk the few cells this look passes over between the reach of a flap and
  // the wall, nearest first, and lay each flap it meets under the last.
  var cell = floor(start + vec2f(0.0));
  let way = sign(slope);
  let step1 = 1.0 / max(abs(slope), vec2f(1e-4));
  var next = (select(cell, cell + 1.0, slope > vec2f(0.0)) - start) / select(vec2f(-1e-4), slope, abs(slope) > vec2f(1e-4));
  var sum = vec3f(0.0);
  var left = 1.0;
  for (var i = 0; i < 9; i++) {
    // A flap hangs from the top of its cell and swings out and up, so it can
    // also be met from the cell above or below; the one above is enough.
    let seed = hash21(cell + 17.0);
    let a = swing(cell + 0.5, m, tp, size, seed);
    let hinge = vec3f(cell.x + 0.5, cell.y + 0.985, 0.035);
    let down = vec3f(0.0, -cos(a), sin(a));
    let n0 = vec3f(0.0, sin(a), cos(a));
    let den = dot(rd, n0);
    let t = dot(hinge - ro, n0) / select(den, 1e-4, abs(den) < 1e-4);
    let hit = ro + rd * t - hinge;
    let v = dot(hit, down);
    let foot = max(px, px / max(abs(den), 0.08) * 0.8);
    let edge = min(min(HALF - abs(hit.x), v), LONG - v);
    let cover = clamp(0.5 + edge / foot, 0.0, 1.0) * step(0.0, t) * smoothstep(0.020, 0.085, abs(den));  // edge on, a flap is thinner than a pixel
    if (cover > 0.0) {
      var c = vec3f(0.0);
      let u = hit.x / HALF;
      let w = v / LONG;
      // How much the flap above and its neighbours close it in.
      let nook = mix(0.45, 1.0, smoothstep(0.0, 0.30, w));
      if (den < 0.0) {
        // Outside: polished metal, pressed with a slight belly, no two hung quite true.
        let lean = vec2f((seed - 0.5) * 0.045 + 0.012 * sin(params.time * 2.0 + seed * 50.0) * params.wind, (hash21(cell + 5.0) - 0.5) * 0.035);
        let brush = simplex2d(vec2f(hit.x * 90.0, v * 2.0) + seed * 40.0) * 0.0025 * smoothstep(0.05, 0.012, px);
        let n = normalize(n0 + vec3f(u * 0.055 + lean.x + brush, 0.0, 0.0) + down * ((w - 0.5) * 0.090 + lean.y));
        let r = reflect(rd, n);
        let fres = 0.80 + 0.20 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
        // A lifted flap's mirror can find the wall itself; it is dark up there.
        c = dusk(r) * mix(1.0, 0.35, smoothstep(0.05, -0.25, r.z)) * vec3f(0.96, 0.94, 0.93) * fres * nook;
        // Dust and rain marks gather toward the lower edge.
        c *= 1.0 - 0.16 * smoothstep(0.55, 1.0, w) * (0.5 + 0.5 * simplex2d(vec2f(hit.x * 13.0, v * 3.0) + seed * 9.0));
        // A folded hem catches a thin line of sky along the free edge.
        let hem = smoothstep(0.045 + foot, 0.045, LONG - v);
        c = mix(c, dusk(normalize(vec3f(rd.x, 0.45, 0.6))) * 1.1 + 0.02, hem * 0.65);
        let nip = smoothstep(0.035 + foot, 0.035, HALF - abs(hit.x));
        c *= 1.0 - 0.45 * nip;
        // Two rivets at the hinge.
        let rv = length(vec2f(abs(hit.x) - 0.34, v - 0.10));
        c *= 1.0 - 0.5 * smoothstep(0.034 + foot, 0.034 - foot, rv) * smoothstep(0.03, 0.01, px);
      } else {
        // Underneath: satin metal lit by the tube behind it.
        let lamp = params.glow * (0.55 + 0.45 * hash21(vec2f(floor(cell.x / 5.0), floor(cell.y / 3.0))));
        let near = exp(-w * 1.5);
        c = vec3f(1.0, 0.50, 0.17) * lamp * (0.45 + 2.1 * near) * (0.80 + 0.20 * cos(u * 1.4)) * smoothstep(0.02, 0.5, a);
        c += vec3f(0.06, 0.05, 0.08);
      }
      sum += c * cover * left;
      left *= 1.0 - cover;
      if (left < 0.01) { break; }
    }
    // Next cell along the look, as long as it is still in front of the wall.
    if (min(next.x, next.y) > LONG) { break; }
    if (next.x < next.y) { cell.x += way.x; next.x += step1.x; } else { cell.y += way.y; next.y += step1.y; }
  }

  // What the gaps show: rails, and a warm tube along the top of every bay.
  if (left > 0.01) {
    let b = slope * high;
    let q = fract(b);
    let c = floor(b);
    let lamp = params.glow * (0.55 + 0.45 * hash21(vec2f(floor(c.x / 5.0), floor(c.y / 3.0))));
    let a = swing(c + 0.5, m, tp, size, hash21(c + 17.0));
    let tube = exp(-pow((q.y - 0.80) / 0.050, 2.0)) * 5.0 + exp(-abs(q.y - 0.80) * 4.5) * 0.75;
    var back = vec3f(1.0, 0.46, 0.14) * tube * lamp * smoothstep(0.0, 0.40, a) + vec3f(0.012, 0.010, 0.014);
    let rail = smoothstep(0.055, 0.035, min(q.x, 1.0 - q.x)) + smoothstep(0.05, 0.03, 1.0 - q.y);
    back *= 1.0 - 0.85 * clamp(rail, 0.0, 1.0);
    sum += back * left;
  }
  var col = sum;

  // The air down the street holds some of the glow.
  let air = 1.0 - exp(-max(far / size - 1.7, 0.0) * 0.34);
  col = mix(col, vec3f(0.62, 0.25, 0.20) * 0.62, air * 0.75);

  // Quieter toward the lower left, where the title sits.
  col *= 1.0 - 0.45 * smoothstep(0.95, 0.20, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 0.95), vec3f(1.0 / 1.4));
  col *= 1.0 - 0.32 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

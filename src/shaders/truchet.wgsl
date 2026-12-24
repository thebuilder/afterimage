// Truchet: quarter-turn tiles of bent glass tube that join into one maze, lying
// over a dark lacquered board, with current running through the gas.
import { centered, filmic, dither, hash21 } from "./common.wgsl";

struct Params {
  res: vec2f,
  mouse: vec2f,
  time: f32,
  hand: vec4f,
  tap: vec4f,
  scale: f32,
  flow: f32,
  glow: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

/// Tube radius and how high its middle floats over the board, in tiles.
const TUBE: f32 = 0.072;
const LIFT: f32 = 0.150;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

struct Wire {
  /// Distance across the board to the nearest tube.
  d: f32,
  /// Position along it, 0..1 across the tile, always running the same way
  /// through a joint.
  along: f32,
  /// Unit vector from the tube's middle to the point.
  dir: vec2f,
}

/// The nearest tube. Each tile holds two quarter circles round opposite corners
/// and a coin toss picks which pair, so every tile meets its neighbours.
fn wire(q: vec2f) -> Wire {
  let cell = floor(q);
  let flip = select(1.0, -1.0, hash21(cell + 0.5) > 0.5);
  // Tiles alternate direction like a chessboard. That is what lets a pulse
  // leave one tile and enter the next without turning back.
  let odd = select(1.0, -1.0, fract((cell.x + cell.y) * 0.5) > 0.25);
  var g = q - cell - 0.5;
  g.x *= flip;
  let s = select(-1.0, 1.0, g.x + g.y > 0.0);
  let c = vec2f(0.5 * s);
  let v = g - c;
  let r = max(length(v), 1e-4);
  var dir = v / r * select(1.0, -1.0, r < 0.5);
  let a = atan2(-s * v.y, -s * v.x) / 1.5707963;
  dir.x *= flip;
  return Wire(abs(r - 0.5), select(1.0 - a, a, odd * flip * s > 0.0), dir);
}

fn map(p: vec3f) -> f32 {
  return length(vec2f(wire(p.xz).d, p.y - LIFT)) - TUBE;
}

struct Gas { col: vec3f, level: f32 }

/// How brightly the gas burns at a point of the maze, and in which colour.
/// `lively` 0 gives the average over the pulses, for light that has spread out.
fn gas(q: vec2f, along: f32, t: f32, hand: vec2f, tap: vec2f, lively: f32) -> Gas {
  // Districts of the board glow and rest in turn.
  let area = vnoise(q * 0.21 + vec2f(-t * 0.05, t * 0.03));
  let power = smoothstep(0.32, 0.62, area);
  // Pulses: two per tile step, all carried by the same clock.
  let run = fract(along * 0.5 + 0.5 * floor(hash21(floor(q)) * 2.0) - t * params.flow * 0.42);
  let pulse = mix(0.16, pow(run, 7.0), lively);
  // The hand's own charge, and the ring a press sends out through the glass.
  let near = q - hand;
  let touch = params.hand.x * exp(-dot(near, near) * 0.20) * (1.0 + 0.6 * params.hand.y);
  let r = length(q - tap);
  let ring = exp(-pow((r - params.tap.z * 6.5) * 0.9, 2.0)) * exp(-params.tap.z * 0.7) * 1.7;
  let hue = vnoise(q * 0.13 + 7.0 + t * 0.02);
  // Argon blue, neon red-orange, and the pink of the two mixed.
  var c = mix(vec3f(0.06, 0.85, 0.80), vec3f(0.16, 0.30, 1.0), smoothstep(0.30, 0.52, hue));
  c = mix(c, vec3f(1.0, 0.16, 0.36), smoothstep(0.50, 0.66, hue));
  c = mix(c, vec3f(1.0, 0.30, 0.05), clamp(touch * 0.9 + ring, 0.0, 1.0));
  let level = 0.13 + 0.30 * pulse + power * (0.48 + 1.5 * pulse) + touch * (0.75 + 0.9 * pulse) + ring;
  return Gas(c, level * params.glow);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = centered(uv, params.res);
  let t = params.time;
  let m = (params.mouse - 0.5) * params.hand.x;

  // A camera low over the board, drifting across it.
  let zoom = params.scale / 5.0;
  let yaw = 0.42 + sin(t * 0.05) * 0.10 + m.x * 0.12;
  let pitch = 0.98 - m.y * 0.10;
  let fwd = vec3f(sin(yaw) * cos(pitch), -sin(pitch), cos(yaw) * cos(pitch));
  let right = vec3f(cos(yaw), 0.0, -sin(yaw));
  let up = cross(fwd, right);
  let go = vec2f(t * 0.10, t * 0.13);
  let ro = vec3f(go.x, 0.0, go.y) - fwd * 5.6 * zoom * mix(1.35, 1.0, smoothstep(0.5, 1.3, params.res.x / params.res.y));
  let rd = normalize(fwd * 1.45 + right * p.x + up * p.y);

  let mp = centered(params.mouse, params.res);
  let mr = normalize(fwd * 1.45 + right * mp.x + up * mp.y);
  let hand = (ro + mr * ((LIFT - ro.y) / mr.y)).xz;
  let tp = centered(params.tap.xy, params.res);
  let tr = normalize(fwd * 1.45 + right * tp.x + up * tp.y);
  let tap = (ro + tr * ((LIFT - ro.y) / tr.y)).xz;

  // Only the slab that holds the tubes needs marching.
  var d = (LIFT + TUBE + 0.005 - ro.y) / rd.y;
  let base = -ro.y / rd.y;
  var hit = false;
  var closest = 1.0;
  for (var i = 0; i < 26; i++) {
    let h = map(ro + rd * d);
    closest = min(closest, h);
    if (h < 0.0015) { hit = true; break; }
    d += h * 0.92;
    if (d > base) { break; }
  }

  var col: vec3f;
  let px = d / (1.45 * params.res.y);

  // The board. Its lacquer shows each tube a second time, upside down.
  let floorPos = ro + rd * base;
  let fw = wire(floorPos.xz);
  let fg = gas(floorPos.xz, fw.along, t, hand, tap, 0.0);
  let n0 = vnoise(floorPos.xz * 9.0) * 0.5 + vnoise(floorPos.xz * 23.0) * 0.5;
  let reach = fw.d * fw.d + LIFT * LIFT;
  var board = vec3f(0.0055, 0.0065, 0.0105);
  // Light falling straight from the nearest tube.
  board += fg.col * fg.level * (LIFT * LIFT / reach) * 0.115 * (0.75 + 0.5 * n0);
  // And its mirror image: the reflected ray passes the tube at this distance.
  let slide = LIFT / -rd.y;
  let mirrorPos = floorPos.xz + rd.xz * slide;
  let mw = wire(mirrorPos);
  let mg = gas(mirrorPos, mw.along, t, hand, tap, 1.0);
  let blur = 0.020 + 0.030 * n0;
  board += mg.col * mg.level * smoothstep(TUBE + blur, TUBE * 0.45 - blur * 0.2, mw.d) * 0.17;
  // Screw at every corner of every tile, countersunk.
  let corner = floorPos.xz - round(floorPos.xz);
  let cr = length(corner);
  let slot = abs(corner.x * 0.8 + corner.y * 0.6);
  let head = smoothstep(0.062, 0.054, cr);
  let sheen = 0.35 + 0.65 * smoothstep(0.06, 0.0, abs(cr - 0.045));
  board = mix(board, (vec3f(0.018, 0.017, 0.020) + fg.col * fg.level * 0.050) * sheen * (1.0 - 0.8 * smoothstep(0.012, 0.007, slot)), head);
  board *= 1.0 - 0.7 * smoothstep(0.013, 0.0, abs(cr - 0.066));
  col = board;

  if (hit) {
    let pos = ro + rd * d;
    let w = wire(pos.xz);
    let g = gas(pos.xz, w.along, t, hand, tap, 1.0);
    let n = normalize(vec3f(w.dir.x * w.d, pos.y - LIFT, w.dir.y * w.d));
    let facing = max(dot(-rd, n), 0.0);
    let r = reflect(rd, n);
    // Glass: clear at the rim, with the discharge as a bright thread inside.
    let thread = smoothstep(0.45, 1.0, facing);
    let fres = 0.04 + 0.96 * pow(1.0 - facing, 5.0);
    col = mix(board, g.col * 0.03, 0.55);
    col += g.col * g.level * (0.30 + 1.25 * thread);
    col += mix(g.col, vec3f(1.0), 0.75) * pow(thread, 5.0) * g.level * g.level * 0.62;
    // A long window overhead and a faint one behind, so dark tubes still read.
    let slant = r.x * 0.7 + r.z * 0.7;
    let window = smoothstep(0.84, 0.90, r.y) * (1.0 - smoothstep(0.24, 0.30, abs(slant - 0.02)));
    let bars = smoothstep(0.02, 0.05, abs(slant - 0.02));
    col += vec3f(0.42, 0.52, 0.72) * window * bars * 0.42;
    col += vec3f(0.16, 0.20, 0.34) * fres * 0.55;
    // Joints: a dark rubber collar where two bends of glass meet.
    let seam = min(w.along, 1.0 - w.along);
    let sw = max(px * 1.5, 0.004);
    let collar = smoothstep(0.034 + sw, 0.034 - sw, seam);
    let rubber = vec3f(0.010) + vec3f(0.055, 0.060, 0.075) * window + g.col * g.level * 0.035 * (1.0 - facing);
    col = mix(col, rubber, collar);
  }
  // Glow in the air round the nearest tube.
  let halo = exp(-max(fw.d - TUBE, 0.0) * 6.0);
  col += fg.col * fg.level * halo * 0.055;

  // The board runs out into the dark.
  col *= exp(-max(base - 6.8 * zoom, 0.0) * 0.16 / zoom);
  col = filmic(col * 1.35);
  col = pow(col, vec3f(1.0 / 1.15));
  col *= 1.0 - 0.45 * smoothstep(0.42, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

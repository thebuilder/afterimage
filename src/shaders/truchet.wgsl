// Truchet: quarter-turn tiles of bent glass tube that join into one maze, lying
// over plates of blackened steel, with current running through the gas.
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
  /// Position along it, 0..1 across the tile.
  along: f32,
  /// The same, but counted over two tiles and never jumping at a joint.
  phase: f32,
  /// Unit vector from the tube's middle to the point.
  dir: vec2f,
}

/// The nearest tube. Each tile holds two quarter circles round opposite corners
/// and a coin toss picks which pair, so every tile meets its neighbours.
fn wire(q: vec2f) -> Wire {
  let cell = floor(q);
  let flip = select(1.0, -1.0, hash21(cell + 0.5) > 0.5);
  // Every quarter circle joins a side edge to a top or bottom one. Even tiles
  // run from side to top, odd ones from top to side, so whatever the coins say
  // a pulse that leaves one tile enters the next at the same beat.
  let odd = fract((cell.x + cell.y) * 0.5) > 0.25;
  var g = q - cell - 0.5;
  g.x *= flip;
  let s = select(-1.0, 1.0, g.x + g.y > 0.0);
  let c = vec2f(0.5 * s);
  let v = g - c;
  let r = max(length(v), 1e-4);
  var dir = v / r * select(1.0, -1.0, r < 0.5);
  let a = atan2(-s * v.y, -s * v.x) / 1.5707963;
  dir.x *= flip;
  return Wire(abs(r - 0.5), a, select(0.5 - 0.5 * a, 0.5 + 0.5 * a, odd), dir);
}

/// Light a whole run of tube throws on a point `lift` away from its plane.
/// Each quarter circle counts for the share of the line it covers, so two that
/// meet at a joint add up to one unbroken tube and no tile edge shows.
fn shine(q: vec2f, lift: f32) -> f32 {
  var sum = 0.0;
  let base = round(q) - 1.0;
  for (var i = 0; i < 4; i++) {
    let cell = base + vec2f(f32(i & 1), f32(i >> 1u));
    let flip = select(1.0, -1.0, hash21(cell + 0.5) > 0.5);
    var g = q - cell - 0.5;
    g.x *= flip;
    for (var k = 0; k < 2; k++) {
      let s = f32(k) * 2.0 - 1.0;
      let v = (vec2f(0.5 * s) - g) * s;
      let rho2 = (length(v) - 0.5) * (length(v) - 0.5) + lift * lift;
      // Angle from the middle of the arc, then arc length to either end.
      let mid = atan2(v.y - v.x, v.x + v.y) * 0.5;
      let t1 = 0.3927 + mid;
      let t2 = 0.3927 - mid;
      let cover = 0.5 * (t1 / sqrt(t1 * t1 + rho2) + t2 / sqrt(t2 * t2 + rho2));
      sum += max(cover, 0.0) * lift * lift / rho2;
    }
  }
  return sum;
}

fn map(p: vec3f) -> f32 {
  return length(vec2f(wire(p.xz).d, p.y - LIFT)) - TUBE;
}

struct Gas { col: vec3f, level: f32 }

/// How brightly the gas burns at a point of the maze, and in which colour.
/// `lively` 0 gives the average over the pulses, for light that has spread out.
fn gas(q: vec2f, phase: f32, t: f32, hand: vec2f, tap: vec2f, lively: f32) -> Gas {
  // Districts of the board glow and rest in turn.
  let area = vnoise(q * 0.21 + vec2f(-t * 0.05, t * 0.03));
  let power = smoothstep(0.32, 0.62, area);
  // Pulses: one every two tiles, all carried by the same clock, each with a
  // quick head and a long tail.
  let run = fract(phase - t * params.flow * 0.42);
  let pulse = mix(0.16, pow(run, 6.0) * smoothstep(1.0, 0.93, run), lively);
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
  let level = 0.17 + 0.34 * pulse + power * (0.48 + 1.5 * pulse) + touch * (0.75 + 0.9 * pulse) + ring;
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
  for (var i = 0; i < 26; i++) {
    let h = map(ro + rd * d);
    if (h < 0.0015) { hit = true; break; }
    d += h * 0.92;
    if (d > base) { break; }
  }

  var col: vec3f;
  let px = d / (1.45 * params.res.y);

  // The board: blackened steel plates, brushed, with each tube's glow lying in
  // the grain and its reflection drawn out along the brushing.
  let floorPos = ro + rd * base;
  let fq = floorPos.xz;
  let fpx = px * 1.6;
  let fg = gas(fq, 0.0, t, hand, tap, 0.0);
  let plate = floor(fq * 0.5);
  let turned = fract((plate.x + plate.y) * 0.5) > 0.25;
  let grainUv = select(fq, fq.yx, turned);
  let fineness = 1.0 - smoothstep(0.004, 0.012, fpx);
  let brush = (vnoise(grainUv * vec2f(6.0, 150.0)) - 0.5) * fineness + (vnoise(grainUv * vec2f(2.5, 47.0)) - 0.5) * 0.7;
  let wear = vnoise(fq * 1.7 + 3.0) * 0.6 + vnoise(fq * 5.3) * 0.4;
  let pool = shine(fq, LIFT);
  var board = vec3f(0.010, 0.012, 0.018) * (0.7 + 0.6 * wear) * (1.0 + brush * 0.5);
  board += fg.col * fg.level * pool * 0.17 * (0.62 + 0.55 * wear + brush * 0.75);
  // The mirror image: the reflected ray passes the tube at this distance.
  let slide = LIFT / -rd.y;
  let smear = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), turned) * brush * 0.05;
  let mirrorPos = fq + rd.xz * slide + smear;
  let mw = wire(mirrorPos);
  let mg = gas(mirrorPos, mw.phase, t, hand, tap, 1.0);
  let blur = 0.030 + 0.040 * wear;
  board += mg.col * mg.level * smoothstep(TUBE + blur, TUBE * 0.30 - blur * 0.3, mw.d) * (0.20 + 0.16 * brush + 0.10 * wear);
  // Seams between plates, with one lit lip.
  let edge = abs(fq * 0.5 - round(fq * 0.5)) * 2.0;
  let gap = min(edge.x, edge.y);
  board *= 1.0 - 0.85 * smoothstep(0.012 + fpx, 0.012 - fpx, gap);
  board += fg.col * fg.level * pool * 0.10 * smoothstep(0.008 + fpx, 0.0, abs(gap - 0.022));
  // A countersunk screw where the clips hold the tiles.
  let corner = fq - round(fq);
  let cr = length(corner);
  let slot = abs(corner.x * 0.8 + corner.y * 0.6);
  let head = smoothstep(0.058 + fpx, 0.058 - fpx, cr);
  let rimLight = 0.35 + 0.9 * smoothstep(0.018, 0.0, abs(cr - 0.045)) * (0.6 + 0.4 * corner.y / max(cr, 1e-3));
  board = mix(board, (vec3f(0.018, 0.018, 0.022) + fg.col * fg.level * pool * 0.22) * rimLight * (1.0 - 0.85 * smoothstep(0.010 + fpx, 0.010 - fpx, slot)), head);
  board *= 1.0 - 0.75 * smoothstep(0.010 + fpx, 0.0, abs(cr - 0.066));
  col = board;

  if (hit) {
    let pos = ro + rd * d;
    let w = wire(pos.xz);
    let g = gas(pos.xz, w.phase, t, hand, tap, 1.0);
    let n = normalize(vec3f(w.dir.x * w.d, pos.y - LIFT, w.dir.y * w.d));
    let facing = clamp(dot(-rd, n), 0.0, 1.0);
    let r = reflect(rd, n);
    // How far from the tube's middle the eye looks through, 0 axis, 1 rim, and
    // how much of that one pixel covers.
    let off = sqrt(1.0 - facing * facing);
    let soft = clamp(px / TUBE * 1.5, 0.02, 0.4);
    let fres = min(0.04 + 0.96 * pow(1.0 - facing, 5.0), 0.30);
    // Clear glass: the board shows through, darkened where the wall is seen
    // edge-on, with a bright line along its inner face.
    let wall = smoothstep(0.70 - soft, 0.92, off);
    col = board * mix(0.72, 0.16, wall);
    // Gas fills the bore as a mist, and burns in a thread down the middle.
    let mist = exp(-off * off * 5.0);
    let core = exp(-off * off * mix(46.0, 14.0, clamp(soft * 3.0, 0.0, 1.0)));
    col += g.col * g.level * (0.05 + 0.30 * mist + 1.5 * core);
    col += mix(g.col, vec3f(1.0), 0.78) * core * g.level * (0.75 + 1.0 * g.level);
    col += g.col * g.level * smoothstep(0.13 + soft, 0.0, abs(off - 0.80)) * 0.30;
    // A long window overhead and a faint sky behind, so dark tubes still read.
    let slant = r.x * 0.7 + r.z * 0.7;
    let window = smoothstep(0.80 - soft * 0.3, 0.90 + soft * 0.3, r.y) * (1.0 - smoothstep(0.20, 0.32, abs(slant - 0.02)));
    col += vec3f(0.42, 0.52, 0.72) * window * 0.26;
    col += vec3f(0.14, 0.18, 0.30) * fres * 0.6;
    // Joints: a dark rubber collar where two bends of glass meet.
    let seam = min(w.along, 1.0 - w.along);
    let sw = max(px * 1.5, 0.004);
    let collar = smoothstep(0.034 + sw, 0.034 - sw, seam);
    let lips = 0.6 + 0.4 * smoothstep(0.008 + sw, 0.0, abs(seam - 0.022));
    let rubber = (vec3f(0.012) + vec3f(0.055, 0.060, 0.075) * (window + fres) + g.col * g.level * 0.05 * (1.0 - facing)) * lips;
    col = mix(col, rubber, collar);
  }
  // The glow that hangs in the air round the tubes, over glass and board alike.
  let level = (ro + rd * ((LIFT - ro.y) / rd.y)).xz;
  let ag = gas(level, 0.0, t, hand, tap, 0.0);
  col += ag.col * ag.level * (shine(level, 0.16) * 0.085 + shine(level, 0.42) * 0.032);

  // The board runs out into the dark.
  col *= exp(-max(base - 6.8 * zoom, 0.0) * 0.16 / zoom);
  col = filmic(col * 1.35);
  col = pow(col, vec3f(1.0 / 1.15));
  col *= 1.0 - 0.45 * smoothstep(0.42, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

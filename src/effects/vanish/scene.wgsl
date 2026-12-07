// An endless corridor of thin frames of light. Each frame is a regular
// polygon outline hanging in the dark at its own depth; the corridor bends
// along a slow path, so the frames ahead swing off to one side and the
// vanishing point wanders. The shape changes as you go, circle to hexagon to
// square to triangle and back, a little at a time from frame to frame, and
// so does the colour, so flying through it is a passage of rooms.
//
// Every pixel visits each frame once: unproject the pixel to that frame's
// depth, take the outline's distance there, and project the distance back
// to the screen, so a far frame is a hairline and a near one a soft band.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cam: vec4f,                 // vanishing point x, y (board units), travel, speed
  look: vec4f,                // camera offset x, y, roll, glow
  frames: array<vec4f, 28>,   // centre x, y at that frame's depth, depth, index
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;
const PI = 3.14159265;

/// Distance to a regular n-gon outline of circumradius 1; n of 12 or more
/// is drawn as a circle.
fn ngon(p: vec2f, n: f32, spin: f32) -> f32 {
  let r = length(p);
  if (n > 11.0) { return abs(r - 1.0); }
  let a = atan2(p.y, p.x) + spin;
  let seg = TAU / n;
  let k = cos(PI / n) / cos(a - seg * floor(a / seg + 0.5));
  return abs(r - k);
}

/// The shapes of the rooms: 24 frames each, the last 8 morphing into the
/// next room's shape. Returns the two shapes and how far between them.
fn shapeAt(i: f32) -> vec3f {
  let room = floor(i / 24.0);
  let f = smoothstep(16.0, 24.0, i - room * 24.0);
  let seq = array<f32, 4>(12.0, 6.0, 4.0, 3.0);
  return vec3f(seq[i32(room) % 4], seq[(i32(room) + 1) % 4], f);
}

fn hue(i: f32) -> vec3f {
  let k = i * 0.021;
  return 0.55 + 0.45 * cos(TAU * (vec3f(0.0, 0.33, 0.67) + k + vec3f(0.62, 0.55, 0.5)));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let speed = view.cam.w;
  let roll = view.look.z;
  let cr = cos(roll);
  let sr = sin(roll);

  var col = vec3f(0.006, 0.007, 0.014);
  // A faint glow down the corridor's throat.
  let vp = view.cam.xy;
  col += vec3f(0.05, 0.06, 0.1) * exp(-dot(x - vp, x - vp) / 0.02) * (0.6 + 0.6 * speed);

  // Dust rushing past: one mote per sliver of angle round the vanishing
  // point, each at its own depth, drawn as a radial streak that lengthens
  // with speed.
  let dv = (x - vp);
  let ang = atan2(dv.y, dv.x);
  let rad = length(dv);
  for (var L = 0; L < 2; L++) {
    let bins = 140.0 + 90.0 * f32(L);
    let b = floor((ang / TAU + 0.5) * bins);
    let h1 = hash21(vec2f(b, 17.0 + f32(L) * 31.0));
    let h2 = hash21(vec2f(b * 1.3, 5.0 + f32(L) * 13.0));
    let ph = fract(h1 + view.cam.z * (0.05 + 0.03 * h2));
    let zz = mix(6.0, 0.25, ph);
    let rm = (0.25 + 0.5 * h2) / zz;
    let len = 0.004 + (0.02 + 0.3 * speed) / (zz * zz) * 0.06;
    let ac = (b + 0.5) / bins * TAU - PI;
    let dA = abs(ang - ac) * rad;
    let dR = max(abs(rad - rm) - len * 0.5, 0.0);
    let dust = exp(-(dA * dA + dR * dR) / pow(px * 0.9 + 0.0006 / zz, 2.0));
    col += vec3f(0.7, 0.8, 1.0) * dust * smoothstep(0.0, 0.2, ph) * (0.35 + 0.5 * speed);
  }

  for (var i = 0; i < 28; i++) {
    let fr = view.frames[i];
    let z = fr.z;
    if (z <= 0.02) { continue; }
    // To this frame's plane: offset from its centre, scaled by depth.
    var q = (x - fr.xy) * z;
    q = vec2f(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
    let idx = fr.w;
    let sh = shapeAt(idx);
    let d = mix(ngon(q / 0.55, sh.x, idx * 0.035), ngon(q / 0.55, sh.y, idx * 0.035), sh.z) * 0.55;
    let sides = select(sh.x, sh.y, sh.z > 0.5);
    // Back to screen units.
    let ds = d / z;
    let width = 0.0016 / z + px * 0.6;
    let blur = px + 0.004 * speed / z;
    let line = 1.0 - smoothstep(width, width + blur, ds);
    // Far frames fade into the dark, near ones as they pass by.
    let fade = exp(-z * 0.3) * smoothstep(0.2, 1.1, z);
    let c = hue(idx);
    // A bead of light at every corner (or every twelfth of a circle).
    let nv = select(sides, 12.0, sides > 9.0);
    let seg = TAU / nv;
    let a = atan2(q.y, q.x) + idx * 0.035;
    let va = seg * floor(a / seg + 0.5) - idx * 0.035;
    let vpnt = 0.55 * vec2f(cos(va), sin(va));
    let db = length(q - vpnt) / z;
    let bead = exp(-db * db / pow(0.004 / z + px, 2.0));
    col += mix(c, vec3f(1.0), 0.6) * bead * fade * 0.9;
    let glow = exp(-ds * ds / (0.0004 + 0.002 * speed)) * 0.12 * view.look.w;
    col += c * (line * 1.1 + glow) * fade;
  }

  // Grain and a soft vignette.
  let e = uv * (1.0 - uv);
  col *= mix(0.6, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.35));
  col = col / (1.0 + max(col - vec3f(0.9), vec3f(0.0)));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

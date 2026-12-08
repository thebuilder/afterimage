// A vessel of light, turned on a lathe. Its profile is 32 radii up its
// height; the surface is that profile spun round a vertical axis, seen from a
// little above with an orthographic camera, so its silhouette on screen is
// exactly the profile that was drawn. The shell is see-through: each ray
// marches through it and gathers light at up to four crossings, front and
// back, where rings of latitude and turning meridians are etched, with a
// rim glow where the wall turns away. Where the tool cuts, a hot band and
// sparks.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  frame: vec4f,             // axis x, centre y (board), scale (board per unit), tilt
  look: vec4f,              // spin angle, glow, tool presence, cutting 0..1
  tool: vec4f,              // tool x, y (board), tool height in vessel units, reach 0..1
  prof: array<vec4f, 8>,    // 32 radii, bottom to top
}
@group(0) @binding(0) var<uniform> view: View;

const N = 31.0;
const RINGS = 22.0;
const MER = 28.0;
const TAU = 6.2831853;

fn P(i: i32) -> f32 {
  let k = clamp(i, 0, 31);
  return view.prof[k / 4][k % 4];
}

/// Radius and slope at height y in 0..1.
fn profile(y: f32) -> vec2f {
  let f = clamp(y, 0.0, 1.0) * N;
  let i = i32(min(floor(f), N - 1.0));
  let a = P(i);
  let b = P(i + 1);
  let t = f - f32(i);
  // Smoothstep between samples keeps the wall free of creases.
  let s = t * t * (3.0 - 2.0 * t);
  return vec2f(mix(a, b, s), (b - a) * N * 6.0 * t * (1.0 - t));
}

/// Distance to the open shell.
fn shell(p: vec3f) -> f32 {
  let q = length(p.xz);
  let yc = clamp(p.y, 0.0, 1.0);
  let pr = profile(yc);
  let dr = q - pr.x;
  if (p.y == yc) { return abs(dr) / sqrt(1.0 + pr.y * pr.y); }
  return length(vec2f(dr, p.y - yc));
}

fn tint(y: f32) -> vec3f {
  let a = vec3f(0.12, 0.55, 1.0);
  let b = vec3f(0.62, 0.36, 1.0);
  let c = vec3f(1.0, 0.45, 0.55);
  let d = vec3f(1.0, 0.78, 0.4);
  var col = mix(a, b, smoothstep(0.0, 0.4, y));
  col = mix(col, c, smoothstep(0.35, 0.7, y));
  return mix(col, d, smoothstep(0.7, 1.0, y));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let s = view.frame.z;
  let th = view.frame.w;
  let glow = view.look.y;

  // Background: deep blue-black, lifted a little round the vessel.
  let vc = vec2f(view.frame.x, view.frame.y);
  let rb = length((x - vc) * vec2f(1.0, 0.8)) / s;
  var col = mix(vec3f(0.018, 0.022, 0.04), vec3f(0.045, 0.05, 0.085), exp(-rb * rb * 0.9));
  // A faint drafting grid of dots.
  let g = fract(x / 0.04) - 0.5;
  col += vec3f(0.05, 0.06, 0.09) * (1.0 - smoothstep(0.6 * px, 1.6 * px, length(g) * 0.04)) * 0.6;

  // The spindle: a faint dashed axis.
  let ax = abs(x.x - vc.x);
  let dash = step(0.5, fract(x.y * 60.0));
  col += vec3f(0.25, 0.3, 0.45) * (1.0 - smoothstep(0.4 * px, 1.4 * px, ax)) * dash * 0.25;

  // A soft pool of light under the base.
  let base = vec2f(vc.x, vc.y - 0.5 * s * cos(th));
  let r0 = P(0) * s;
  let e = (x - base) / vec2f(r0 * 1.8 + 0.02, (r0 * 1.8 + 0.02) * sin(th) + 0.01);
  col += tint(0.0) * 0.05 * exp(-dot(e, e)) * glow;

  // The orthographic camera, tilted to look a little down.
  let rd = vec3f(0.0, -sin(th), -cos(th));
  let up = vec3f(0.0, cos(th), -sin(th));
  let sx = (x.x - vc.x) / s;
  let sy = (x.y - vc.y) / s;
  let ro = vec3f(0.0, 0.5, 0.0) + vec3f(sx, 0.0, 0.0) + up * sy - rd * 2.0;

  // Clip the ray to the vessel's bounding box.
  let bmin = vec3f(-0.5, -0.02, -0.5);
  let bmax = vec3f(0.5, 1.02, 0.5);
  let inv = 1.0 / vec3f(1e-6, rd.y, rd.z);
  let t0 = (bmin - ro) * inv;
  let t1 = (bmax - ro) * inv;
  let tn = max(max(min(t0.y, t1.y), min(t0.z, t1.z)), 0.0);
  let tf = min(max(t0.y, t1.y), max(t0.z, t1.z));
  let inside = abs(sx) < 0.5;

  var light = vec3f(0.0);
  if (inside && tf > tn) {
    let lw = px / s;
    let spin = view.look.x;
    var t = tn;
    var hits = 0;
    var w = 1.0;
    for (var i = 0; i < 72; i++) {
      let p = ro + rd * t;
      let d = shell(p);
      if (d < 0.0015) {
        let y = clamp(p.y, 0.0, 1.0);
        let pr = profile(y);
        let rr = max(length(p.xz), 1e-4);
        let n = normalize(vec3f(p.x / rr, -pr.y, p.z / rr));
        let facing = abs(dot(n, rd));
        let rim = pow(1.0 - facing, 3.0);
        let a = atan2(p.z, p.x) + spin;
        let dy = abs(fract(y * RINGS + 0.5) - 0.5) / RINGS;
        let ring = 1.0 - smoothstep(0.5 * lw, 1.7 * lw, dy * max(facing, 0.35));
        let dm = abs(fract(a / TAU * MER + 0.5) - 0.5) * (TAU / MER) * rr;
        let mer = 1.0 - smoothstep(0.5 * lw, 1.7 * lw, dm * max(facing, 0.2));
        let lip = 1.0 - smoothstep(lw, 4.0 * lw, min(y, 1.0 - y));
        // The freshly cut band, hot while the tool is on it.
        let cut = exp(-pow((y - view.tool.z) / 0.035, 2.0)) * view.look.w;
        let c = tint(y);
        light += w * (c * (ring * 0.85 + mer * 0.45 + lip * 0.9 + rim * 0.5 + 0.035) + vec3f(1.0, 0.85, 0.6) * cut * (0.25 + ring));
        hits++;
        if (hits >= 4) { break; }
        w *= 0.5;
        t += 0.012;
      } else {
        t += max(d * 0.8, 0.002);
      }
      if (t > tf) { break; }
    }
  }
  col += light * glow * 0.9;

  // The tool: a ring where the pointer rests, a guide back to the axis, and
  // a spark while it cuts.
  let tp = view.tool.xy;
  let pres = view.look.z;
  let dt = length(x - tp);
  col += vec3f(0.7, 0.8, 1.0) * (1.0 - smoothstep(0.6 * px, 1.8 * px, abs(dt - 0.012))) * pres * 0.6 * (1.0 - view.look.w);
  let guide = (1.0 - smoothstep(0.4 * px, 1.4 * px, abs(x.y - tp.y))) * step(min(vc.x, tp.x), x.x) * step(x.x, max(vc.x, tp.x));
  col += vec3f(0.5, 0.6, 0.9) * guide * step(0.5, fract(x.x * 90.0)) * pres * view.tool.w * 0.22;
  let cutting = view.look.w;
  col += vec3f(1.0, 0.8, 0.55) * (exp(-dt * dt / (0.00004)) * 1.4 + exp(-dt / 0.03) * 0.25) * cutting;
  // Sparks thrown off the cut, flying tangent to the spin.
  if (cutting > 0.01) {
    let side = sign(tp.x - vc.x + 1e-5);
    for (var k = 0; k < 10; k++) {
      let fk = f32(k);
      let life = fract(view.time * 2.3 + hash21(vec2f(fk, 3.1)));
      let seed = floor(view.time * 2.3 + hash21(vec2f(fk, 3.1)));
      let ang = (hash21(vec2f(fk, seed)) - 0.5) * 1.6 + select(3.14159, 0.0, side > 0.0) + 0.5 * side;
      let sp = 0.08 + 0.12 * hash21(vec2f(seed, fk + 7.0));
      let head = tp + vec2f(cos(ang), sin(ang)) * sp * life - vec2f(0.0, 0.25 * life * life);
      let tail = head - vec2f(cos(ang), sin(ang) - 0.5 * life) * 0.018;
      let ab = tail - head;
      let h = clamp(dot(x - head, ab) / dot(ab, ab), 0.0, 1.0);
      let dd = length(x - head - ab * h);
      col += vec3f(1.0, 0.7, 0.35) * (1.0 - smoothstep(0.4 * px, 1.4 * px, dd)) * (1.0 - h) * (1.0 - life) * cutting;
    }
  }

  // A gentle shoulder so crossings bloom to white, vignette, dither.
  col = col / (1.0 + max(col.r, max(col.g, col.b)) * 0.35);
  let ev = uv * (1.0 - uv);
  col *= mix(0.72, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.35));
  col += (hash21(uv * view.res + 1.7) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

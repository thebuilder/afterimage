// A vessel of reticello glass, turned in a torch flame. Its profile is 32
// radii up its height; the surface is that profile spun round a vertical axis,
// seen from a little above with an orthographic camera, so its silhouette on
// screen is exactly the profile that was drawn. Each ray marches through the
// thin wall and meets it up to four times. Every crossing tints what lies
// behind it, carries threads of white and gold cane, and mirrors a studio of
// hard-edged lamps. Where the flame has been, the glass still glows.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  frame: vec4f,             // axis x, centre y (board), scale (board per unit), tilt
  look: vec4f,              // spin angle, light, torch presence, burning 0..1
  tool: vec4f,              // torch tip x, y (board), side it comes from, hue of this vessel
  prof: array<vec4f, 8>,    // 32 radii, bottom to top
  heat: array<vec4f, 8>,    // how hot each of them is
}
@group(0) @binding(0) var<uniform> view: View;

const N = 31.0;
const TAU = 6.2831853;
const PLATE = 0.055;        // height of the brass chuck under the foot

fn P(i: i32) -> f32 {
  let k = clamp(i, 0, 31);
  return view.prof[k / 4][k % 4];
}
fn H(i: i32) -> f32 {
  let k = clamp(i, 0, 31);
  return view.heat[k / 4][k % 4];
}

/// Radius and slope at height y in 0..1, a cubic B-spline through the samples
/// so the wall's curvature never jumps and highlights run clean along it.
fn profile(y: f32) -> vec2f {
  let f = clamp(y, 0.0, 1.0) * N;
  let i = i32(min(floor(f), N - 1.0));
  let t = f - f32(i);
  let a = P(i - 1);
  let b = P(i);
  let c = P(i + 1);
  let d = P(i + 2);
  let u = 1.0 - t;
  let r = (a * u * u * u + b * (3.0 * t * t * t - 6.0 * t * t + 4.0) + c * (3.0 * u * u * u - 6.0 * u * u + 4.0) + d * t * t * t) / 6.0;
  let s = (-a * u * u + b * (3.0 * t * t - 4.0 * t) + c * (-3.0 * u * u + 4.0 * u) + d * t * t) * 0.5;
  return vec2f(r, s * N);
}

fn heatAt(y: f32) -> f32 {
  let f = clamp(y, 0.0, 1.0) * N;
  let i = i32(min(floor(f), N - 1.0));
  return mix(H(i), H(i + 1), smoothstep(0.0, 1.0, f - f32(i)));
}

/// How far outside the wall p is (less than 0 inside), and about how far off.
fn shell(p: vec3f) -> vec2f {
  let pr = profile(p.y);
  let dr = length(p.xz) - pr.x;
  return vec2f(dr, abs(dr) / sqrt(1.0 + pr.y * pr.y));
}

/// The lip is rolled over on itself: a rod of glass round the mouth.
const LIP = 0.0095;
fn rim(p: vec3f) -> f32 {
  return length(vec2f(length(p.xz) - profile(1.0).x, p.y - 1.0)) - LIP;
}

/// How much of each colour one thickness of the glass lets through: a deep
/// foot, a clear shoulder, a flushed lip, moved round the wheel per vessel.
fn dye(y: f32, hue: f32) -> vec3f {
  let warm = mix(vec3f(0.96, 0.30, 0.16), vec3f(0.95, 0.24, 0.48), hue);
  let cool = mix(vec3f(0.10, 0.34, 0.86), vec3f(0.04, 0.56, 0.62), hue);
  let pale = mix(vec3f(0.99, 0.80, 0.52), vec3f(0.90, 0.80, 0.98), hue);
  var c = mix(cool, warm, smoothstep(0.05, 0.62, y));
  return mix(c, pale, smoothstep(0.55, 0.98, y));
}

/// The studio the glass mirrors: a big window lamp on the left, a tall strip
/// on the right, a card overhead, and dark flags between them for contrast.
fn studio(d: vec3f) -> vec3f {
  var c = mix(vec3f(0.05, 0.07, 0.08), vec3f(0.30, 0.40, 0.42), smoothstep(-0.4, 0.9, d.y));
  let a = atan2(d.x, d.z);
  let el = d.y;
  let win = smoothstep(-1.34, -1.20, a) * smoothstep(-0.48, -0.62, a) * smoothstep(-0.34, -0.18, el) * smoothstep(0.70, 0.56, el);
  let bars = (0.25 + 0.75 * smoothstep(0.005, 0.045, abs(a + 0.91)) * smoothstep(0.005, 0.045, abs(el - 0.20)));
  // Sky at the top of the panes, the building opposite lower down.
  let pane = mix(0.42, 1.0, smoothstep(-0.12, 0.52, el)) * mix(0.72, 1.0, smoothstep(-1.28, -0.70, a));
  c += mix(vec3f(9.4, 8.2, 6.8), vec3f(9.6, 10.4, 11.0), smoothstep(0.0, 0.5, el)) * win * bars * pane;
  let strip = smoothstep(0.98, 1.10, a) * smoothstep(1.30, 1.18, a) * smoothstep(-0.65, -0.3, el) * smoothstep(0.90, 0.6, el);
  c += vec3f(5.2, 5.9, 6.6) * strip;
  c += vec3f(1.3, 1.25, 1.15) * smoothstep(0.50, 0.98, el);
  return c;
}

/// The paper sweep behind and below: p is a place on the sheet in vessel units.
fn sweep(q: vec2f) -> vec3f {
  let d = length((q - vec2f(0.02, 0.62)) * vec2f(0.62, 0.72));
  var c = mix(vec3f(0.42, 0.66, 0.63), vec3f(0.020, 0.105, 0.130), smoothstep(0.0, 1.05, d));
  c = mix(c, vec3f(0.86, 0.92, 0.82), 0.72 * exp(-d * d * 8.0));
  return c;
}

/// Light that came down through the glass onto the floor at p, tinted by it,
/// and the shade of the threads and walls.
fn thrown(p: vec3f) -> vec3f {
  let L = normalize(vec3f(-0.62, 0.72, -0.52));
  var thick = 0.0;
  var stain = vec3f(0.0);
  var bright = 0.0;
  for (var i = 0; i < 30; i++) {
    let y = (f32(i) + 0.5) / 30.0;
    let q = p.xz + L.xz * ((y + PLATE) / L.y);
    let r = profile(y).x;
    let d = length(q);
    let soft = 0.040 + 0.045 * y;
    let within = smoothstep(r + soft, r - soft, d);
    thick += within;
    stain += dye(y, view.tool.w) * within;
    // Focused rays gather on the far side of each belly.
    let side = dot(q / max(d, 1e-3), -normalize(L.xz));
    bright += within * smoothstep(r * 0.35, r * 0.95, d) * smoothstep(0.1, 1.0, side);
  }
  let k = 1.0 - exp(-thick * 0.9);
  let c = stain / max(thick, 1e-3);
  return mix(vec3f(1.0), c * (0.62 + 0.42 * bright), k * 0.80);
}

fn brass(n: vec3f, rd: vec3f, grain: f32) -> vec3f {
  // Turned grooves smear every lamp up and down, so only the angle counts.
  let a = atan2(reflect(rd, n).x, reflect(rd, n).z);
  let lamp = smoothstep(0.50, 0.12, abs(a + 0.91)) * 2.2 + smoothstep(0.26, 0.05, abs(a - 1.14)) * 1.5;
  return vec3f(0.92, 0.66, 0.30) * (0.13 + 0.05 * grain + lamp * (0.85 + 0.15 * grain));
}

/// The floor and the chuck, along a ray leaving the vessel.
fn ground(ro: vec3f, rd: vec3f, bend: vec2f) -> vec3f {
  let tf = (-PLATE - ro.y) / rd.y;
  let p = ro + rd * tf;
  let sy = (ro.y - 0.5) / cos(view.frame.w);
  let R = max(profile(0.0).x + 0.035, 0.12);

  var c = sweep(vec2f(ro.x, sy + 0.5) + bend);
  // Tooth of the paper.
  c *= 1.0 + 0.018 * simplex2d(vec2f(ro.x, sy) * 210.0);
  let near = length(p.xz - vec2f(0.45, 0.45));
  if (near < 1.9) { c *= thrown(p); }
  // Contact shade round the chuck.
  let d = length(p.xz) - R;
  let sd = length(p.xz - vec2f(0.05, 0.045)) - R;
  c *= 1.0 - 0.62 * exp(-max(d, 0.0) * 38.0) - 0.26 * smoothstep(0.05, -0.02, sd);

  // The chuck: a low turned cylinder.
  let b = ro.x * ro.x + ro.z * ro.z;
  let k = ro.z * rd.z;
  let a = rd.z * rd.z;
  let disc = k * k - a * (b - R * R);
  if (disc > 0.0) {
    let ts = (-k - sqrt(disc)) / a;
    let q = ro + rd * ts;
    let tt = -ro.y / rd.y;
    let top = ro + rd * tt;
    let e = view.look.x;
    if (length(top.xz) < R) {
      let rr = length(top.xz);
      let rings = 0.5 * simplex2d(vec2f(rr * 90.0, 1.0));
      let ang = atan2(top.z, top.x);
      // Turned metal: the lamps smear into a bow tie across it.
      let sweepL = pow(abs(cos(ang + 2.45)), 18.0) + 0.6 * pow(abs(cos(ang - 0.7)), 26.0);
      c = vec3f(0.92, 0.70, 0.36) * (0.16 + 0.10 * rings + 1.15 * sweepL * (0.8 + 0.3 * rings));
      let fr = profile(0.0).x;
      // Under the glass, a disc of white ceramic, so the foot's colour stays clean.
      let tile = vec3f(0.80, 0.84, 0.82) * (0.78 + 0.22 * smoothstep(-0.1, 0.1, top.x - top.z));
      c = mix(tile, c, smoothstep(fr - 0.004, fr + 0.004, rr));
      c *= 1.0 - 0.45 * exp(-abs(rr - fr) * 70.0);
      c += vec3f(1.0, 0.85, 0.6) * smoothstep(0.006, 0.0, abs(rr - R + 0.005)) * 0.7;
      let mark = abs(fract((ang + e) / TAU * 3.0) - 0.5) / 3.0 * TAU * rr;
      c *= 1.0 - 0.8 * smoothstep(0.011, 0.008, length(vec2f(mark, rr - (R + fr) * 0.5)));
    } else if (q.y > -PLATE && q.y < 0.0) {
      let n = vec3f(q.x, 0.0, q.z) / R;
      let groove = smoothstep(0.003, 0.006, abs(q.y + PLATE * 0.45));
      let knurl = 0.8 + 0.2 * sin((atan2(q.z, q.x) + e) * 90.0) * smoothstep(0.1, 0.6, n.z) * step(q.y, -PLATE * 0.5);
      c = brass(n, rd, 0.4 * simplex2d(vec2f(q.y * 260.0, 3.0))) * mix(0.3, 1.0, groove) * knurl;
      c *= 0.55 + 0.45 * smoothstep(-PLATE, -PLATE * 0.6, q.y);
    }
  }
  return c;
}

fn ember(h: f32) -> vec3f {
  return vec3f(3.3, 0.62 * (0.35 + 0.85 * h), 0.05 + 0.16 * h * h) * h * h;
}

fn filmic(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let s = view.frame.z;
  let th = view.frame.w;
  let vc = view.frame.xy;
  let hue = view.tool.w;

  // The orthographic camera, tilted to look a little down.
  let rd = vec3f(0.0, -sin(th), -cos(th));
  let up = vec3f(0.0, cos(th), -sin(th));
  let sx = (x.x - vc.x) / s;
  let sy = (x.y - vc.y) / s;
  let ro = vec3f(0.0, 0.5, 0.0) + vec3f(sx, 0.0, 0.0) + up * sy - rd * 2.0;

  // Clip the ray to the vessel's bounding box.
  let inv = 1.0 / rd.yz;
  let t0 = (vec2f(0.0, -0.5) - ro.yz) * inv;
  let t1 = (vec2f(1.0 + LIP, 0.5) - ro.yz) * inv;
  let tn = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), 0.0);
  let tf = min(max(t0.x, t1.x), max(t0.y, t1.y));

  var light = vec3f(0.0);
  var pass_ = vec3f(1.0);
  var bend = vec2f(0.0);
  if (abs(sx) < 0.5 && tf > tn) {
    let lw = px / s;
    let spin = view.look.x;
    var t = tn;
    var hits = 0;
    var last = 0.0;         // which side of the wall it was on, and how far
    var tl = tn;
    var lips = 0;
    for (var i = 0; i < 130; i++) {
      var p = ro + rd * t;
      let lip = rim(p);
      if (lip < 0.0006 && lips < 2) {
        // Solid glass, seen like any rod: dark at its edges, a hard light along it.
        lips++;
        let q = max(length(p.xz), 1e-4);
        let n = normalize(vec3f(p.xz / q * (q - profile(1.0).x), p.y - 1.0).xzy);
        let f = max(-dot(n, rd), 0.05);
        let c = dye(1.0, hue);
        let f0 = 0.08 + 0.92 * pow(1.0 - f, 5.0);
        light += pass_ * (studio(reflect(rd, n)) * f0 + c * (0.10 + 0.38 * smoothstep(0.5, 1.0, f)) + ember(heatAt(1.0)) * 0.4) * view.look.y;
        pass_ *= c * 0.42;
        t += 0.024;
        last = 0.0;
        continue;
      }
      let sh = select(vec2f(0.0, max(p.y - 1.0, 0.004)), shell(p), p.y <= 1.0);
      if (sh.x * last < 0.0) {
        // It went through the wall on the last step: go back to the very place.
        var ta = tl;
        var tb = t;
        for (var j = 0; j < 7; j++) {
          let tm = 0.5 * (ta + tb);
          if (shell(ro + rd * tm).x * last > 0.0) { ta = tm; } else { tb = tm; }
        }
        p = ro + rd * tb;
        t = max(tb, tl) + 0.0015;
        last = sh.x;
        tl = t;
        let y = clamp(p.y, 0.0, 1.0);
        let pr = profile(y);
        let rr = max(length(p.xz), 1e-4);
        // Glass flows smooth, so its lights follow the run of the wall, not
        // every small dent the flame leaves.
        let run = pr.y * 0.34 + 0.33 * (profile(y - 0.035).y + profile(y + 0.035).y);
        var n = normalize(vec3f(p.x / rr, -run, p.z / rr));
        let wall = dot(normalize(vec3f(p.x / rr, -pr.y, p.z / rr)), rd);
        let outside = wall < 0.0;
        if (!outside) { n = -n; }
        let facing = max(abs(wall), 0.02);

        // Seen edge on the wall is thick, so its colour deepens there.
        // A shoulder seen from above is not an edge, so it stays light.
        let path = min(0.34 / facing, mix(2.1, 0.9, smoothstep(0.55, 0.9, abs(n.y))));
        let body = pow(dye(y, hue), vec3f(path));

        // Reticello: one set of threads leans one way in the outer skin and
        // the other way in the inner, and a bubble sits in every mesh.
        let a = atan2(p.z, p.x) + spin;
        let lean = 0.62 * y;
        let arc = TAU / 26.0 * rr;
        let ua = (a / TAU + lean) * 26.0;
        let ub = (a / TAU - lean) * 26.0;
        let slant = inverseSqrt(1.0 + pow(0.62 * TAU * rr, 2.0) / (1.0 + pr.y * pr.y));
        let da = abs(fract(ua) - 0.5) * arc * slant;
        let db = abs(fract(ub) - 0.5) * arc * slant;
        let wa = 0.0030 + 0.0016 * step(fract(floor(ua) / 4.0), 0.1);
        let seen = max(facing, 0.25);
        let ca = smoothstep(wa + 1.2 * lw, wa - 0.6 * lw, da * mix(1.0, seen, 0.5));
        let cb = smoothstep(wa * 0.8 + 1.2 * lw, wa * 0.8 - 0.6 * lw, db * mix(1.0, seen, 0.5));
        let gold = step(fract(floor(ua) / 4.0), 0.1);
        // The outer skin's cane lies on top, so at a crossing it keeps its colour.
        let cane = mix(vec3f(0.96, 0.95, 0.90), vec3f(1.0, 0.72, 0.26), gold * smoothstep(-0.1, 0.1, ca * 0.86 - cb * 0.4));
        // Threads are lit like little round rods.
        let lit = 0.34 + 0.72 * max(dot(n, normalize(vec3f(-0.62, 0.55, 0.56))), 0.0);
        let thread = mix(cb * 0.55, 0.86, ca);
        let mesh = vec2f(fract(ua + 0.5) - 0.5, fract(ub + 0.5) - 0.5) * arc;
        let bubble = smoothstep(0.0038 + lw, 0.0030, length(mesh)) * step(0.05, y) * step(y, 0.97);

        // Reflections: outer skin strong, inner skin weaker.
        let f0 = 0.075 + 0.925 * pow(1.0 - facing, 5.0);
        let mirror = studio(reflect(rd, n)) * f0 * select(0.55, 1.0, outside) * view.look.y;

        // The rolled lip and the thick foot catch the light on their own.
        let lipd = min(1.0 - y, y * 1.6);
        let roll = smoothstep(0.018, 0.004, lipd) * step(y, 0.5);

        let hot = heatAt(y);
        let glowed = ember(hot) * (0.20 + 0.40 / (facing + 0.35)) * select(0.5, 1.0, outside);

        light += pass_ * (mirror + thread * cane * lit * mix(vec3f(1.0), body, 0.25) * view.look.y + glowed);
        light += pass_ * roll * (0.10 + 0.55 * pow(max(dot(n, normalize(vec3f(-0.75, 0.3, 0.6))), 0.0), 6.0)) * dye(y, hue) * 1.3;
        light += pass_ * bubble * vec3f(0.75, 0.85, 0.85) * 0.35 * lit;
        pass_ *= body * (1.0 - f0) * (1.0 - thread) * (1.0 - 0.35 * roll) * (1.0 - 0.6 * hot);
        bend += n.xy * vec2f(0.10, 0.07) * (1.0 / (facing + 0.25) - 0.6);
        hits++;
        if (hits >= 4) { break; }
      } else {
        last = sh.x;
        tl = t;
        // A shoulder can be nearer above or below than it looks sideways.
        t += clamp(min(sh.y * 0.8, max(lip, 0.004)), 0.0025, 0.022);
      }
      if (t > tf) { break; }
    }
  }

  var col = ground(ro, rd, bend) * mix(0.8, 1.0, view.look.y * 0.5 + 0.5) * pass_ + light;

  // Heat in the glass lights the paper and the chuck about it.
  let burn = view.look.w;
  let tp = view.tool.xy;
  let side = view.tool.z;
  let pres = view.look.z;

  // The torch: a brass nozzle beside the vessel, its flame laid on the wall.
  if (pres > 0.004) {
    // Along the torch, away from the glass; a smaller one on a narrow screen.
    let ts = clamp(view.aspect * 1.15, 0.52, 1.0);
    let q = vec2f((x.x - tp.x) * side, x.y - tp.y) / ts;
    let len = mix(0.070, 0.125, burn);
    let wob = 0.0035 * simplex2d(vec2f(q.x * 26.0 + view.time * 11.0, 2.0)) * smoothstep(len, 0.0, q.x);
    let u = q.x / len;
    // An outer envelope that spreads where it meets the wall, a hard bright inner cone.
    let spread = mix(0.0055, 0.0115 + 0.010 * burn, smoothstep(1.0, 0.25, u)) * smoothstep(-0.28 - 0.10 * burn, 0.12, u);
    let env = smoothstep(spread + 0.0015, spread * 0.25, abs(q.y + wob)) * smoothstep(1.02, 0.96, u) * step(-0.4, u);
    let coneW = 0.0050 * clamp((u - 0.42) / 0.55, 0.0, 1.0);
    let cone = smoothstep(coneW + 0.0010, coneW - 0.0012, abs(q.y)) * step(0.42, u) * step(u, 1.0);
    let flick = 0.88 + 0.12 * simplex2d(vec2f(view.time * 9.0, 5.0));
    col += pres * flick * (env * mix(vec3f(0.16, 0.42, 1.10), vec3f(1.5, 0.85, 0.42), burn * smoothstep(0.35, -0.1, u)) * (0.55 + 0.75 * burn) + cone * vec3f(0.9, 1.7, 2.6));
    col += pres * burn * vec3f(1.0, 0.52, 0.20) * (0.30 * exp(-dot(q, q) / 0.0018) + 0.10 * exp(-dot(q, q) / 0.020));
    // Nozzle and hose.
    let nx = q.x - len;
    let rad = mix(0.0065, 0.0125, smoothstep(0.0, 0.016, nx)) + 0.0035 * smoothstep(0.050, 0.052, nx) * smoothstep(0.074, 0.072, nx);
    let in_ = smoothstep(rad + px / ts, rad - px / ts, abs(q.y)) * smoothstep(-px, px, nx);
    let h = clamp(q.y / rad, -1.0, 1.0);
    let nn = vec3f(0.0, h, sqrt(max(1.0 - h * h, 0.0)));
    var metal = vec3f(0.92, 0.70, 0.36) * (0.10 + 1.5 * smoothstep(0.35, 0.55, nn.y) * smoothstep(0.85, 0.72, nn.y) + 0.35 * smoothstep(-0.75, -0.6, nn.y) * smoothstep(-0.35, -0.5, nn.y) + 0.22 * nn.z);
    metal = mix(metal, vec3f(0.030, 0.032, 0.036) + 0.30 * pow(max(nn.y * 0.7 + nn.z * 0.4, 0.0), 8.0), smoothstep(0.090, 0.092, nx));
    let knurl = 0.75 + 0.25 * sin(nx * 2600.0) * step(0.052, nx) * step(nx, 0.072);
    metal *= knurl;
    metal += vec3f(0.9, 0.45, 0.2) * burn * smoothstep(0.03, 0.0, nx) * 0.5;
    let shade = smoothstep(0.034, 0.0, abs(q.y + 0.012) - 0.006) * smoothstep(-0.01, 0.03, nx) * 0.22;
    col *= 1.0 - shade * pres * (1.0 - in_);
    col = mix(col, metal, in_ * smoothstep(0.0, 0.35, pres));
  }

  let ev = uv * (1.0 - uv);
  col *= mix(0.66, 1.0, pow(clamp(ev.x * ev.y * 16.0, 0.0, 1.0), 0.32));
  col = pow(filmic(col * 0.86), vec3f(1.0 / 2.2));
  col += (hash21(uv * view.res + 1.7) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// A round instrument on a table at dusk. A disc of spun aluminium carries
// sixteen steps around and eight notes from the inside out, each a pad of
// milky silicone with a lamp under it. Lit pads glow through and spill their
// colour over the metal: deep blue for the low notes inside, through violet
// and rose to amber at the rim. The knob in the middle turns once a round,
// its mark is the playhead, and each lit pad it reaches is pushed down and
// flares. A row of tiny lamps in the rim chases along with it.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  round: vec4f,              // centre x, y, inner radius, outer radius
  play: vec4f,               // playhead in steps, hovered cell (-1 none), pointer presence, _
  wash: vec4f,               // colour of what just played, playhead speed in steps a second
  cells: array<vec4f, 32>,   // lit 0/1, cell = ring * 16 + step
  trigs: array<vec4f, 32>,   // time each cell last sounded
}
@group(0) @binding(0) var<uniform> view: View;

const TAU = 6.2831853;
const STEPS = 16.0;
const RINGS = 8.0;
const KEY = vec3f(-0.50, 0.58, 0.643);

fn cellOn(i: i32) -> f32 { return view.cells[i / 4][i % 4]; }
fn cellTrig(i: i32) -> f32 { return view.trigs[i / 4][i % 4]; }

fn noteColour(ring: f32) -> vec3f {
  let k = ring / (RINGS - 1.0);
  let a = vec3f(0.030, 0.20, 1.0);
  let b = vec3f(0.34, 0.10, 1.0);
  let c = vec3f(1.0, 0.075, 0.27);
  let d = vec3f(1.0, 0.44, 0.045);
  var col = mix(a, b, smoothstep(0.0, 0.35, k));
  col = mix(col, c, smoothstep(0.3, 0.7, k));
  return mix(col, d, smoothstep(0.65, 1.0, k));
}

/// A pad in its own frame (x along the ring, y outward): distance, and the
/// way out of it.
fn pad(p: vec2f, half_: vec2f, round_: f32) -> vec3f {
  let q = abs(p) - half_ + round_;
  let s = select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  if (q.x > 0.0 && q.y > 0.0) {
    let l = length(q);
    return vec3f(l - round_, s * q / max(l, 1e-6));
  }
  if (q.x > q.y) { return vec3f(q.x - round_, s.x, 0.0); }
  return vec3f(q.y - round_, 0.0, s.y);
}

/// Spun metal: every lamp smears into a fan along the radius.
fn spun(d: vec2f, r: f32, tone: vec3f, fine: f32) -> vec3f {
  let th = atan2(d.y, d.x);
  let line = simplex2d(vec2f(r * 900.0, 1.0)) * 0.6 + simplex2d(vec2f(r * 2300.0, 9.0)) * 0.4;
  let fan = pow(abs(cos(th - 2.28)), 9.0) * select(0.62, 1.0, cos(th - 2.28) > 0.0) + 0.45 * pow(abs(cos(th - 0.62)), 22.0);
  return tone * (0.40 + 0.80 * fan * (0.90 + 0.10 * line * fine) + 0.022 * line * fine);
}

fn filmic(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}

/// The lead: how far x is from it, and along which way it runs.
fn lead(d: vec2f, R: f32) -> f32 {
  let q = d - vec2f(0.60, 0.78) * R;
  let along = dot(q, normalize(vec2f(0.62, 0.78)));
  let off = dot(q, normalize(vec2f(0.78, -0.62)));
  return off - 0.05 * sin(along * 5.0) * smoothstep(0.0, 0.35, along) + 0.03 * sin(along * 11.0 + 1.0) * smoothstep(0.05, 0.5, along);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let t = view.time;
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let c = view.round.xy;
  let r0 = view.round.z;
  let R = view.round.w;
  let dr = (R - r0) / RINGS;
  let d = x - c;
  let r = length(d);
  let out_ = d / max(r, 1e-5);
  let along = vec2f(out_.y, -out_.x);
  let u = fract(atan2(d.x, d.y) / TAU + 1.0);       // 0..1 clockwise from twelve
  let ph = view.play.x / STEPS;
  let edge = R + dr * 1.05;                         // of the disc
  let fine = smoothstep(500.0, 1000.0, view.res.y);

  // The table: a felted linoleum in the last violet light of the window, up
  // on the left, with the instrument's own colour on it.
  let lamp = exp(-dot(x - vec2f(c.x - 0.75, 1.10), x - vec2f(c.x - 0.75, 1.10)) * 0.85);
  let tooth = simplex2d(x * 260.0) * 0.5 + simplex2d(x * 95.0 + 7.0) * 0.5;
  var col = mix(vec3f(0.020, 0.010, 0.036), vec3f(0.215, 0.085, 0.150), lamp) * (1.0 + 0.045 * tooth);
  col += view.wash.rgb * vec3f(0.10, 0.035, 0.12) * exp(-max(r - edge, 0.0) * 5.0);

  // The lead runs off over the far edge of the table.
  let lw = dr * 0.17;
  let up = smoothstep(edge * 0.9, edge * 1.02, r) * step(0.0, d.y + 0.2 * d.x);
  let ls = lead(d - vec2f(0.010, -0.014), R);
  col *= 1.0 - 0.55 * smoothstep(lw * 2.2, lw * 0.3, abs(ls)) * up;
  let ld = lead(d, R);
  if (abs(ld) < lw + px && up > 0.0) {
    let h = clamp(ld / lw, -1.0, 1.0);
    let n = vec3f(vec2f(0.78, -0.62) * h, sqrt(max(1.0 - h * h, 0.0)));
    let weave = 0.72 + 0.28 * sin(dot(d, vec2f(0.62, 0.78)) * 900.0 + h * 5.0) * sin(dot(d, vec2f(0.62, 0.78)) * 900.0 - h * 5.0);
    let cable = vec3f(0.70, 0.30, 0.13) * weave * (0.10 + 0.95 * max(dot(n, KEY), 0.0));
    col = mix(col, cable, smoothstep(lw + 0.5 * px, lw - 0.5 * px, abs(ld)) * up);
  }
  // It leaves the instrument through a ribbed rubber sleeve in a steel collar.
  let sl = (r - edge) / dr;
  if (up > 0.0 && sl > -0.1 && sl < 1.25 && abs(ld) < lw * 3.0) {
    let collar = step(sl, 0.20);
    let ribs = 0.5 + 0.5 * cos((sl - 0.20) * 48.0);
    let sw = lw * mix(mix(1.95, 1.18, clamp((sl - 0.20) / 0.95, 0.0, 1.0)) - 0.16 * ribs, 2.35, collar);
    let k = clamp(ld / sw, -1.0, 1.0);
    let n = vec3f(vec2f(0.78, -0.62) * k, sqrt(max(1.0 - k * k, 0.0)));
    let l = max(dot(n, KEY), 0.0);
    let rubber = vec3f(0.055, 0.045, 0.060) * (0.25 + 1.1 * l) * mix(0.55, 1.15, 1.0 - ribs) + vec3f(0.10) * pow(l, 18.0);
    let steel = vec3f(0.42, 0.37, 0.38) * (0.12 + 0.75 * l + 0.9 * pow(l, 24.0));
    col = mix(col, mix(rubber, steel, collar), smoothstep(sw + 0.5 * px, sw - 0.5 * px, abs(ld)) * smoothstep(1.15, 1.15 - px / dr * 1.5, sl));
  }

  // The disc's shade: tight where it stands, long and soft down to the right.
  let s1 = length(d - vec2f(0.030, -0.036)) - edge;
  let s2 = length(d - vec2f(0.085, -0.105)) - edge;
  if (r > edge - 2.0 * px) {
    col *= (1.0 - 0.60 * smoothstep(0.050, -0.030, s1)) * (1.0 - 0.45 * smoothstep(0.12, -0.10, s2));
  }

  let on = smoothstep(edge + 0.6 * px, edge - 0.6 * px, r);
  if (on > 0.0) {
    let light = mix(0.62, 1.15, smoothstep(-1.0, 1.0, dot(d / edge, normalize(vec2f(-0.65, 0.76)))));
    var face = spun(d, r, vec3f(0.40, 0.345, 0.345), fine) * light;
    var n = vec3f(0.0, 0.0, 1.0);
    // A turned edge, a step inside it and a dish round the knob.
    let lip = smoothstep(edge - dr * 0.20, edge, r);
    let rimLit = dot(out_, normalize(KEY.xy));
    face *= 1.0 + lip * rimLit * 0.85;
    let step_ = (r - (R + dr * 0.20)) / (dr * 0.06);
    face *= 1.0 - 0.55 * exp(-step_ * step_) + 0.35 * exp(-pow(step_ - 2.4, 2.0)) * max(-rimLit, 0.0);

    // Chaser lamps let into the rim, four to a step.
    let lampR = R + dr * 0.60;
    let lu = u * 64.0;
    let li = floor(lu);
    let lp = vec2f((fract(lu) - 0.5) / 64.0 * TAU * r, r - lampR);
    let age = fract(ph - (li + 0.5) / 64.0 + 1.0);
    let glow = exp(-age * 26.0) * step(age, 0.6);
    let dotR = dr * 0.075;
    let ldist = length(lp);
    let quarter = step(abs(fract((li + 0.5) / 16.0) - 0.0313), 0.02);
    face = mix(face, mix(vec3f(0.045, 0.040, 0.050), vec3f(0.45, 0.20, 0.10), quarter * 0.5), smoothstep(dotR * 1.35 + px, dotR * 1.35 - px, ldist) * 0.9);
    face += vec3f(1.0, 0.72, 0.42) * glow * (3.2 * smoothstep(dotR + px, dotR - px, ldist) + 0.0);

    // Their light on the metal round them, smooth from one to the next.
    let since = fract(ph - u + 1.0);
    let lead_ = smoothstep(0.94, 1.0, since);
    face += face * vec3f(1.0, 0.62, 0.30) * 3.2 * (exp(-since * 22.0) * (1.0 - lead_) + lead_ * lead_) * exp(-pow(lp.y / (dr * 0.42), 2.0));

    // The pads.
    let ringF = (r - r0) / dr;
    let ring = clamp(floor(ringF), 0.0, RINGS - 1.0);
    let stp = floor(u * STEPS);
    let gap = dr * 0.085;
    var spill = vec3f(0.0);
    var here = vec3f(1.0, 0.0, 0.0);
    var hid = 0;
    var cut = 1.0;
    for (var j = -2; j <= 2; j++) {
      for (var i = -1; i <= 1; i++) {
        let rk = ring + f32(j);
        if (rk < 0.0 || rk >= RINGS) { continue; }
        let sk = (stp + f32(i) + STEPS) % STEPS;
        let id = i32(rk) * 16 + i32(sk);
        let rc = r0 + (rk + 0.5) * dr;
        var du = u - (sk + 0.5) / STEPS;
        du -= round(du);
        let q = vec2f(du * TAU * r, r - rc);
        let hw = vec2f(TAU * r / STEPS * 0.5 - gap, dr * 0.5 - gap);
        let g = pad(q, hw, dr * 0.17);
        if (i == 0 && j == 0) { here = g; hid = id; }
        let lit = cellOn(id);
        if (lit > 0.5) {
          let ag = t - cellTrig(id);
          let fl = select(0.0, exp(-ag * 4.0), ag >= 0.0);
          let away = max(g.x, 0.0) / dr;
          spill += noteColour(rk) * (0.55 * exp(-away * 2.8) + fl * 2.8 * exp(-away * 1.5));
        }
      }
    }
    let band = smoothstep(-0.22, 0.05, ringF) * smoothstep(RINGS + 0.9, RINGS, ringF);
    face += face * spill * 2.6 * band + spill * 0.05 * band;

    if (ringF > -0.05 && ringF < RINGS + 0.05) {
      let lit = cellOn(hid);
      let ag = t - cellTrig(hid);
      let flash = select(0.0, exp(-ag * 4.0), ag >= 0.0) * lit;
      let hov = select(0.0, view.play.z, f32(hid) == view.play.y);
      let push = max(flash, hov * 0.45);
      // The slot the pad sits in: shaded on the side the light comes from.
      let nrm = here.y * along + here.z * out_;
      let into = smoothstep(gap * 0.75, gap * 0.35, here.x);
      face *= 1.0 - into * (0.80 - 0.15 * dot(nrm, normalize(KEY.xy)));
      // The pad: a pillow, dished in the middle, lower while it sounds.
      let deep = -here.x;
      let bw = dr * 0.24;
      let turn = 1.0 - smoothstep(0.0, bw, deep);
      let slope = turn * turn * (1.25 - 0.6 * push) - 0.10 * smoothstep(bw, bw * 2.0, deep);
      let nn = normalize(vec3f(nrm * slope, 1.0));
      let diff = max(dot(nn, KEY), 0.0) / KEY.z;
      let hvec = normalize(KEY + vec3f(0.0, 0.0, 1.0));
      let sheen = pow(max(dot(nn, hvec), 0.0), 60.0) * 0.55 + pow(max(dot(nn, normalize(vec3f(0.55, -0.35, 1.0))), 0.0), 90.0) * 0.16;
      let grain = simplex2d(x * 420.0) * 0.02 * fine;
      let ncol = noteColour(floor(f32(hid) / 16.0));
      var body = vec3f(0.60, 0.515, 0.525) * (0.11 + 0.33 * diff + grain) * light;
      // Neighbours shine into the milk.
      body += spill * 0.15 * (1.0 - lit);
      // The hand passes under each column.
      let near = fract(ph - (f32(hid % 16) + 0.5) / STEPS + 0.5) - 0.5;
      body += vec3f(0.60, 0.44, 0.36) * exp(-pow(near * STEPS / 0.75, 2.0)) * 0.34;
      body += ncol * hov * (1.0 - lit) * 0.55;
      if (lit > 0.5) {
        let k = clamp(deep / (dr * 0.42), 0.0, 1.0);
        let core = k * k * (3.0 - 2.0 * k);
        let glowC = ncol * (0.55 + 0.85 * core) + vec3f(1.0, 0.92, 0.86) * core * (0.015 + 0.015 * sin(t * 1.3 + f32(hid)));
        body = body * 0.30 + glowC * 0.95 + (ncol * 2.2 + vec3f(1.0, 0.92, 0.84)) * flash * (0.35 + 0.65 * core);
        body *= 1.0 - 0.18 * hov;
      }
      body += vec3f(1.0, 0.94, 0.92) * sheen * 0.42;
      body *= mix(1.0, 0.72, push * smoothstep(0.35, 0.0, deep / dr) * max(dot(nrm, KEY.xy), 0.0));
      face = mix(face, body, smoothstep(0.6 * px, -0.6 * px, here.x));
    }

    // The knob: a knurled skirt and a spun cap with a mark that points at now.
    let K = r0 * 0.70;
    let ks = length(d - vec2f(0.014, -0.017)) - K;
    if (r < r0 * 1.02) { face *= 1.0 - 0.66 * smoothstep(0.022, -0.012, ks); }
    if (r < K + px) {
      let a = u - ph;
      let teeth = sin(a * TAU * 60.0);
      var knob = spun(d, r, vec3f(0.74, 0.70, 0.71), fine) * light * 1.05;
      let skirt = smoothstep(K * 0.80, K * 0.83, r);
      let sn = normalize(vec3f(out_ * 0.9 + along * teeth * 0.5, 0.55));
      knob = mix(knob, vec3f(0.62, 0.58, 0.60) * (0.10 + 0.95 * pow(max(dot(sn, KEY), 0.0), 2.0)), skirt);
      let bev = (r - K * 0.79) / (K * 0.028);
      knob *= 1.0 + 0.9 * exp(-bev * bev) * dot(out_, normalize(KEY.xy));
      // The mark: an inlaid line of vermilion enamel.
      let ang = (a - round(a)) * TAU;
      let mp = vec2f(sin(ang), cos(ang)) * r;
      let md = length(vec2f(mp.x, mp.y - clamp(mp.y, K * 0.34, K * 0.69))) - K * 0.034;
      let beat = exp(-fract(view.play.x) * 5.0);
      knob = mix(knob, vec3f(0.95, 0.13, 0.035) * (0.85 + 1.4 * beat), smoothstep(px, -px, md) * step(mp.y, K));
      face = mix(face, knob, smoothstep(K + 0.5 * px, K - 0.5 * px, r));
    }
    col = mix(col, face, on);
  }

  let e = uv * (1.0 - uv);
  col *= mix(0.55, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.32));
  col = pow(filmic(col * 1.05), vec3f(1.0 / 2.2));
  col += (hash21(uv * view.res + 3.1) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

// A mended tea bowl on a red lacquer table. The bowl is a real one: a turned
// shell of clay marched from a camera leaning over it, its inside glazed sea
// green that pooled deep in the well and burnt to iron on the lip. Its shards
// no longer lie quite true, and gold stands in the breaks between them.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { fracture, crazing, EDGE } from "./cracks.wgsl";

struct View {
  res: vec2f,
  eye: vec4f,      // the camera, and its focal length in screen heights
  look: vec4f,     // where it looks, and where that lands across the screen
  ax: vec4f,       // the bowl's own axes in the room: it turns, and rocks when touched
  ay: vec4f,
  az: vec4f,
  hand: vec4f,     // the hand's warm light, and how strong it is
  high: f32,       // where the middle lands down the screen
  shine: f32,
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

/// The clay: a cap cut from a hollow ball of radius BALL whose middle hangs at
/// height MID. LIP is the cut, measured from the middle.
const BALL: f32 = 1.4;
const MID: f32 = 1.54;
const LIP: f32 = -0.98;
/// The angle from the bottom of the ball to the rim.
const OPEN: f32 = 0.7954;

/// To the window, over the far left of the table.
const KEY: vec3f = vec3f(-0.545, 0.735, -0.404);

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let w = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), w.x),
             mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), w.x), w.y);
}
fn fbm(p: vec2f) -> f32 {
  return vnoise(p) * 0.50 + vnoise(p * 2.13 + 7.1) * 0.27 + vnoise(p * 4.41 + 3.3) * 0.15 + vnoise(p * 9.2 + 1.7) * 0.08;
}

/// Distance to the bowl, in its own space.
fn clay(p: vec3f) -> f32 {
  let r = max(length(p.xz), 1e-4);
  let d = p.xz / r;
  // Thrown by hand: a touch oval, and the rim dips where the thumb was.
  let two = 2.0 * d.x * d.y;
  let three = d.x * (d.x * d.x - 3.0 * d.y * d.y);
  let q = vec2f(r * (1.0 + 0.010 * two + 0.006 * three), p.y - MID + 0.014 * three * r + 0.008 * two * r);
  let w = 0.99980;
  let up = select(abs(length(q) - BALL), length(q - vec2f(w, LIP)), LIP * q.x < w * q.y);
  let shell = up - mix(0.052, 0.027, smoothstep(0.3, 1.0, r));
  // The foot it stands on.
  let foot = length(max(abs(vec2f(r - 0.40, p.y - 0.060)) - vec2f(0.022, 0.045), vec2f(0.0))) - 0.016;
  let h = max(0.06 - abs(shell - foot), 0.0) / 0.06;
  return min(shell, foot) - h * h * 0.015;
}
fn own(p: vec3f) -> vec3f { return vec3f(dot(p, view.ax.xyz), dot(p, view.ay.xyz), dot(p, view.az.xyz)); }
fn back(v: vec3f) -> vec3f { return view.ax.xyz * v.x + view.ay.xyz * v.y + view.az.xyz * v.z; }

fn normalAt(p: vec3f) -> vec3f {
  let e = vec2f(1.0, -1.0) * 0.0012;
  return normalize(e.xyy * clay(p + e.xyy) + e.yyx * clay(p + e.yyx) + e.yxy * clay(p + e.yxy) + e.xxx * clay(p + e.xxx));
}

/// The room a glossy thing sees: a window of six panes, its light on the wall
/// round it, and a warm lamp a long way off to the right.
fn room(r: vec3f, rough: f32) -> vec3f {
  let u = normalize(cross(vec3f(0.0, 1.0, 0.0), KEY));
  let v = cross(KEY, u);
  let k = dot(r, KEY);
  let q = vec2f(dot(r, u), dot(r, v)) / max(k, 0.05);
  let front = smoothstep(0.0, 0.25, k);
  let e = 0.016 + rough;
  let pane = smoothstep(0.30 + e, 0.30 - e, abs(q.x)) * smoothstep(0.42 + e, 0.42 - e, abs(q.y)) * front;
  let keep = clamp(1.0 - rough * 4.0, 0.0, 1.0);
  let bars = (1.0 - keep * smoothstep(0.014 + e, 0.014, abs(q.x))) * (1.0 - keep * smoothstep(0.012 + e, 0.012, abs(abs(q.y) - 0.14)));
  let sky = mix(vec3f(3.0, 3.3, 3.8), vec3f(6.4, 6.0, 5.4), smoothstep(-0.4, 0.4, q.y + 0.3 * q.x)) * mix(0.75, 1.15, vnoise(q * 5.0 + 3.0));
  var c = mix(vec3f(0.045, 0.036, 0.032), vec3f(0.17, 0.17, 0.18), smoothstep(-0.2, 1.0, r.y));
  c += vec3f(0.50, 0.53, 0.58) * exp(-max(length(q * vec2f(1.0, 0.75)) - 0.32, 0.0) * 3.2) * front;
  c += vec3f(1.5, 0.80, 0.36) * smoothstep(0.75 - rough * 0.5, 0.98, dot(r, normalize(vec3f(0.80, 0.42, 0.42))));
  // The table shines back up at anything that looks down at it.
  c = mix(c, vec3f(0.10, 0.012, 0.008), smoothstep(0.05, -0.15, r.y));
  return mix(c, sky * bars, pane);
}

/// How much gold stands here and how hot it is, averaged along the seam so it
/// never steps from one texel to the next.
fn gold(p: vec2f) -> vec2f {
  let size = vec2f(textureDimensions(state));
  let at = (p / EDGE * 0.5 + 0.5) * size;
  let ip = vec2i(floor(at));
  var sum = vec3f(0.0);
  for (var j = -3; j <= 3; j++) {
    for (var i = -3; i <= 3; i++) {
      let q = ip + vec2i(i, j);
      let c = textureLoad(state, clamp(q, vec2i(0), vec2i(size) - 1), 0);
      let far = vec2f(q) + 0.5 - at;
      let w = max(exp(-dot(far, far) * 0.22) - 0.02, 0.0) * c.g;
      sum += vec3f(c.r, c.b, 1.0) * w;
    }
  }
  return sum.xy / max(sum.z, 0.02);
}

/// The light that reaches a point inside the bowl over the lip. `at` is in the
/// bowl's space, `l` too; `soft` is how wide the window looks from there.
fn over(at: vec3f, l: vec3f, soft: f32) -> f32 {
  if (l.y < 0.02) { return 0.0; }
  let t = max(MID + LIP - at.y, 0.0) / l.y;
  let r = length(at.xz + l.xz * t);
  return smoothstep(1.0 + soft * t, 1.0 - soft * t - 0.01, r);
}

/// One point on the bowl. `p` and `rd` in its own space.
fn pot(p: vec3f, rd: vec3f, px: f32) -> vec3f {
  let r = max(length(p.xz), 1e-4);
  let out = vec3f(p.x / r, 0.0, p.z / r);
  let ball = vec3f(p.x, p.y - MID, p.z);
  let inside = length(ball) < BALL;
  let s = atan2(r, -ball.y) / OPEN;
  let at = out.xz * s;
  let l = own(KEY);
  var n = normalAt(p);
  let base = n;
  // Off the plan and back onto the clay: round the bowl, and up the wall.
  let round = vec3f(-out.z, 0.0, out.x);
  let climb = cross(round, base) * select(1.0, -1.0, dot(cross(round, base), out) < 0.0);

  let br = fracture(at);
  // Each shard was set back a hair off true. Throwing rings and thick glaze
  // ripple whatever is mirrored in it.
  let rings = sin(s * 46.0 + 2.0 * vnoise(at * 2.0)) * 0.012 * smoothstep(0.1, 0.4, s);
  let melt = vec2f(vnoise(at * 4.0) - 0.5, vnoise(at * 4.0 + 9.0) - 0.5) * 0.020 + vec2f(vnoise(at * 14.0) - 0.5, vnoise(at * 14.0 + 4.0) - 0.5) * 0.009;
  n = normalize(n + (vec3f(br.shard.x, 0.0, br.shard.y) * 0.075 + vec3f(melt.x, 0.0, melt.y)) + climb * rings);

  // The glaze ran while it was hot: thin and rusty over the lip, sea green down
  // the wall in soft curtains, and deep where it gathered in the well.
  // The patterns are laid askew and stirred, so none of them lines up with
  // the axes it was drawn on.
  let skew = mat2x2f(0.80, 0.60, -0.60, 0.80);
  let stir = vec2f(vnoise(at * 3.1 + 1.0), vnoise(at * 3.1 + 6.0)) - 0.5;
  let way = skew * out.xz + stir * 0.16;
  let curtain = vnoise(way * 3.4 + vec2f(s * 0.8, 3.3)) * 0.52 + vnoise(way * 7.5 + vec2f(s * 1.6, 8.6)) * 0.28 + vnoise(way * 21.0 + vec2f(s * 2.4, 5.4)) * 0.17 + vnoise(way * 58.0 + vec2f(s * 4.0, 2.7)) * 0.03;
  let cloud = fbm(at * 3.4 + 11.0);
  let deep = smoothstep(0.62, 0.12, s + (cloud - 0.5) * 0.30);
  let thin = smoothstep(0.70, 1.06, s + (curtain - 0.5) * 0.26 + (vnoise(at * 9.0) - 0.5) * 0.05 + (vnoise(at * 62.0) - 0.5) * 0.016 + (vnoise(way * 58.0 + s * 3.0) - 0.5) * 0.018);
  var glaze = mix(vec3f(0.080, 0.250, 0.205), vec3f(0.028, 0.150, 0.160), smoothstep(0.30, 0.68, curtain) * smoothstep(0.2, 0.5, s));
  glaze = mix(glaze, vec3f(0.003, 0.046, 0.085), deep);
  glaze = mix(glaze, vec3f(0.014, 0.105, 0.125), 0.55 * smoothstep(0.46, 0.70, cloud) * (1.0 - deep * 0.6));
  // Honey where the two met, then bare iron.
  glaze = mix(glaze, vec3f(0.330, 0.190, 0.060), smoothstep(0.14, 0.30, thin) * 0.80);
  glaze = mix(glaze, vec3f(0.125, 0.040, 0.015), smoothstep(0.42, 0.74, thin));
  if (!inside) {
    // Outside it is glazed to a hand's breadth above the foot, then raw clay.
    let hem = smoothstep(0.50, 0.53, s + (curtain - 0.5) * 0.22);
    glaze = mix(vec3f(0.150, 0.070, 0.034) * (0.7 + 0.6 * vnoise(at * 60.0)), glaze, hem);
  }
  // Fine crazing, stained with years of tea, coming and going.
  let craze = smoothstep(px * 1.5 + 0.0022, 0.0004, crazing(at)) * smoothstep(0.38, 0.62, vnoise(skew * at * 2.6 + stir * 1.6 + 20.3));
  glaze *= 1.0 - 0.24 * craze * smoothstep(1.0, 0.8, s);
  // Pinholes and iron specks.
  let sc = at * 34.0;
  let h = hash21(floor(sc));
  let speck = smoothstep(0.05 + 0.13 * h, 0.03, length(fract(sc) - 0.5 - (vec2f(hash21(floor(sc) + 3.3), hash21(floor(sc) + 7.1)) - 0.5) * 0.6)) * step(0.93, h);
  glaze = mix(glaze, vec3f(0.050, 0.024, 0.014), speck * 0.7);

  var open = 1.0;
  var lit = 1.0;
  if (inside) {
    lit = over(p, l, 0.20);
    // How much of the ceiling shows from down here.
    open = mix(0.42, 1.0, smoothstep(0.0, 1.0, s));
  } else {
    open = mix(0.18, 1.0, smoothstep(0.05, 0.50, p.y)) * (0.75 + 0.25 * base.y);
  }
  let hand = own(view.hand.xyz) - p;
  let hand2 = dot(hand, hand);
  let warm = vec3f(1.0, 0.62, 0.30) * view.hand.w;
  let dif = max(dot(n, l), 0.0) * lit;
  // Light that has already bounced off the green wall fills the shade.
  let bounce = select(vec3f(0.420, 0.070, 0.040) * smoothstep(0.4, -0.7, base.y), vec3f(0.050, 0.120, 0.110) * (1.0 - s * 0.6), inside);
  var c = glaze * (vec3f(1.0, 0.95, 0.86) * dif * 2.5 + vec3f(0.16, 0.18, 0.22) * open + bounce * 1.6);
  c += glaze * warm * max(dot(n, normalize(hand)), 0.0) * 0.16 / (hand2 + 0.12);

  // Glass over all of it. Inside, a look that does not clear the lip finds the
  // other wall instead of the room.
  let m = reflect(rd, n);
  var clear = 1.0;
  if (inside) { clear = over(p, m, 0.03); }
  let wall = vec3f(0.030, 0.085, 0.085) * (0.4 + dif);
  let dull = select(0.0, 1.0, !inside && s < 0.5);
  let fres = 0.075 + 0.80 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
  let seen = mix(wall, room(back(m), 0.006 + 0.012 * vnoise(at * 7.0)), clear);
  c = mix(c, seen * view.shine, fres * (1.0 - 0.9 * dull));

  // The rounded lip turns some part of itself to the window all the way round.
  let lipped = smoothstep(0.955, 0.995, s) * smoothstep(0.2, 0.7, base.y);
  c += vec3f(1.0, 0.95, 0.86) * (pow(max(dot(n, normalize(l - rd)), 0.0), 34.0) * 0.55 + 0.055 * max(dot(base, l), 0.0)) * lipped * view.shine;

  // The break itself, and what was poured into it.
  let wide = (0.0068 + 0.0075 * pow(vnoise(at * 7.0 + 2.0), 1.6)) * (0.88 + 0.24 * vnoise(at * 60.0));
  if (br.d < 0.055) {
    let g = gold(at);
    let full = smoothstep(0.03, 0.45, g.x);
    let e = max(px, 0.0016);
    let grad = vec2f(fracture(at + vec2f(e, 0.0)).d - fracture(at - vec2f(e, 0.0)).d, fracture(at + vec2f(0.0, e)).d - fracture(at - vec2f(0.0, e)).d);
    let flat2 = grad / max(length(grad), 1e-6);
    let dir = round * dot(flat2, round.xz) + climb * dot(flat2, out.xz);
    // Open: a hairline of shadow with one chipped lip catching the window.
    let gap = smoothstep(0.0022 + px * 0.6, 0.0006, br.d);
    let chip = smoothstep(0.0068, 0.0026, br.d + 0.0030 * vnoise(at * 95.0)) * (1.0 - gap);
    c = mix(c, vec3f(0.30, 0.21, 0.14) * (0.25 + 1.6 * max(dot(dir, l), 0.0) * lit), chip * 0.50 * (1.0 - full));
    c *= 1.0 - 0.92 * gap * (1.0 - full);

    // Filled: lacquer dusted with gold and burnished. A low, flattish ridge with
    // a rounded shoulder, wide where seams meet, never quite the same twice.
    let w = wide * (0.35 + 0.65 * full);
    c *= 1.0 - 0.60 * full * smoothstep(w * 2.6, w * 0.9, br.d + w * 0.9 * dot(dir, l));
    let x = clamp(br.d / w, 0.0, 1.0);
    let shoulder = x * x * x;
    let pat = vec2f(vnoise(at * 34.0) - 0.5, vnoise(at * 34.0 + 5.0) - 0.5) * 0.34 + vec2f(vnoise(at * 110.0) - 0.5, vnoise(at * 110.0 + 5.0) - 0.5) * 0.16;
    let nG = normalize(base + dir * shoulder * 1.15 + round * pat.x + climb * pat.y);
    let mG = reflect(rd, nG);
    let F = vec3f(1.0, 0.72, 0.32);
    var free = 1.0;
    if (inside) { free = mix(0.45, 1.0, over(p, mG, 0.25)); }
    let grain = hash21(floor(at * 520.0));
    var metal = F * (room(back(mG), 0.22) * 0.80 * free * view.shine + vec3f(0.42, 0.27, 0.13) * (0.4 + 0.6 * open));
    metal += F * vec3f(1.0, 0.96, 0.89) * lit * (pow(max(dot(nG, normalize(l - rd)), 0.0), 26.0) * 1.7 + 0.42 * max(dot(nG, l), 0.0));
    metal *= 0.86 + 0.28 * grain;
    metal += F * warm * (pow(max(dot(nG, normalize(normalize(hand) - rd)), 0.0), 30.0) * 1.1 + 0.05) / (hand2 * 1.6 + 0.6);
    metal *= 1.0 - 0.50 * shoulder;
    // Just poured, it glows and lies as smooth as water.
    let hot = smoothstep(0.08, 1.0, g.y);
    let core = 1.0 - x * x;
    metal = mix(metal, mix(vec3f(0.70, 0.055, 0.004), vec3f(3.4, 1.05, 0.12), core * core * hot) * (0.35 + 1.0 * hot), smoothstep(0.0, 0.8, hot) * 0.94);
    let cover = smoothstep(w + px * 0.8, w - px * 0.8, br.d) * smoothstep(0.02, 0.12, full);
    c = mix(c, metal, cover);
    c += (glaze * 3.0 + 0.06) * vec3f(1.0, 0.26, 0.03) * hot * (1.6 * exp(-br.d / 0.011) + 0.7 * exp(-br.d / 0.030)) * smoothstep(0.055, 0.035, br.d) * (1.0 - cover);
  }
  return c;
}

/// Red lacquer over black, rubbed through where years of hands have been.
fn table(p: vec2f) -> vec4f {
  let worn = fbm(p * vec2f(0.9, 1.3) + 4.0) + 0.30 * (fbm(p * vec2f(7.0, 9.0)) - 0.5);
  let brush = vnoise(vec2f(p.x * 1.6 + 0.4 * vnoise(p * 2.0), p.y * 70.0)) * 0.6 + vnoise(vec2f(p.x * 3.1, p.y * 170.0)) * 0.4;
  let through = smoothstep(0.66, 0.76, worn + 0.16 * (brush - 0.5));
  var c = mix(vec3f(0.215, 0.0165, 0.0085), vec3f(0.295, 0.030, 0.013), fbm(p * 2.1 + 9.0)) * (0.88 + 0.24 * brush);
  c = mix(c, vec3f(0.014, 0.008, 0.007), through * 0.28);
  return vec4f(c, brush);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.res.x / max(view.res.y, 1.0);
  let fwd = normalize(view.look.xyz - view.eye.xyz);
  let right = normalize(cross(fwd, vec3f(0.0, 1.0, 0.0)));
  let up = cross(right, fwd);
  let rd = normalize(fwd * view.eye.w + right * (uv.x - view.look.w) * aspect + up * (view.high - uv.y));
  let ro = view.eye.xyz;
  let px = length(ro) / (view.res.y * view.eye.w);

  // The bowl, looked for only between the height of its rim and the table.
  let ground = -ro.y / rd.y;
  let o2 = own(ro);
  let d2 = own(rd);
  var t = (0.75 - ro.y) / rd.y;
  var hit = false;
  for (var i = 0; i < 56; i++) {
    let d = clay(o2 + d2 * t);
    if (d < 0.0006) { hit = true; break; }
    t += d * 0.96;
    if (t > ground) { break; }
  }

  var col = vec3f(0.0);
  if (hit) {
    col = pot(o2 + d2 * t, d2, px);
  } else {
    let p = ro + rd * ground;
    let wood = table(p.xz);
    let r = length(p.xz);
    // The bowl's shadow: a soft-edged ray to the window.
    var shade = 1.0;
    if (r < 2.6) {
      let sp = own(p);
      let sd = own(KEY);
      var st = 0.03;
      for (var i = 0; i < 40; i++) {
        let d = clay(sp + sd * st);
        shade = min(shade, 0.5 + 0.5 * d / (0.13 * st));
        if (shade < 0.01 || st > 1.6) { break; }
        st += clamp(d * 0.7, 0.018, 0.09);
      }
      shade = smoothstep(0.0, 1.0, shade);
    }
    // Little of the room gets in under the curve of the wall.
    let under = mix(0.24, 1.0, smoothstep(0.35, 1.45, r));
    let fall = 0.32 + 0.85 * exp(-length((p.xz - vec2f(-1.0, -1.5)) * vec2f(0.55, 0.60)) * 0.62);
    col = wood.rgb * (vec3f(1.0, 0.95, 0.88) * KEY.y * 2.1 * shade * fall + vec3f(0.16, 0.18, 0.22) * under * fall);
    let hand = view.hand.xyz - p;
    col += wood.rgb * vec3f(1.0, 0.62, 0.30) * view.hand.w * 0.20 / (dot(hand, hand) + 0.25) * under;

    // Polished: the bowl stands on its own reflection.
    let tilt = vec2f(vnoise(p.xz * 3.0) - 0.5, vnoise(p.xz * 3.0 + 7.0) - 0.5) * 0.020 + vec2f(0.0, (wood.a - 0.5) * 0.016);
    let n = normalize(vec3f(tilt.x, 1.0, tilt.y));
    let m = reflect(rd, n);
    var seen = room(m, 0.16) * 0.22;
    if (r < 3.2) {
      let mo = own(p);
      let md = own(m);
      var mt = 0.01;
      for (var i = 0; i < 30; i++) {
        let q = mo + md * mt;
        let d = clay(q);
        if (d < 0.004) {
          let nn = normalAt(q);
          let hem = smoothstep(0.50, 0.56, atan2(length(q.xz), MID - q.y) / OPEN);
          let skin = mix(vec3f(0.150, 0.070, 0.034), vec3f(0.075, 0.235, 0.215), hem);
          let there = skin * (max(dot(nn, own(KEY)), 0.0) * 2.6 + 0.22 + 0.2 * nn.y) + room(back(reflect(md, nn)), 0.05) * 0.05 * hem;
          // Rubbed lacquer only mirrors what stands close to it.
          seen = mix(there, seen, smoothstep(0.05, 0.55, mt));
          break;
        }
        mt += d;
        if (mt > 3.0) { break; }
      }
    }
    let fres = 0.050 + 0.95 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
    col = mix(col, seen, min(fres * 1.6, 1.0) * mix(1.0, 0.7, wood.a));

    // Gold dust that missed: a few flakes, thickest near the bowl.
    for (var k = 0; k < 2; k++) {
      let grid = p.xz * (26.0 + 31.0 * f32(k)) + f32(k) * 7.7;
      let id = floor(grid);
      let h = hash21(id + 5.0);
      let near = exp(-max(r - 0.8, 0.0) * 2.6) * smoothstep(0.35, 0.65, vnoise(p.xz * 2.2 + 31.0));
      if (h < near * 0.34) {
        let o = vec2f(hash21(id + 1.7), hash21(id + 8.1)) - 0.5;
        let turn = hash21(id + 3.9) * 6.283;
        let f = fract(grid) - 0.5 - o * 0.6;
        let q = vec2f(f.x * cos(turn) - f.y * sin(turn), f.x * sin(turn) + f.y * cos(turn));
        let size = 0.05 + 0.14 * hash21(id + 6.6);
        let flake = smoothstep(size * 1.25, size * 0.75, abs(q.x) + abs(q.y) * 1.5);
        let glint = pow(hash21(id + 9.4), 5.0);
        col = mix(col, vec3f(1.0, 0.68, 0.27) * (0.22 + 0.45 * shade + 2.2 * glint * shade), flake * 0.9);
      }
    }
  }

  // Quieter toward the lower left, where the title sits.
  col *= 1.0 - 0.32 * smoothstep(0.9, 0.2, length((uv - vec2f(0.0, 1.0)) / vec2f(0.7, 0.7)));
  col = pow(filmic(col * 1.05), vec3f(1.0 / 1.5));
  col *= 1.0 - 0.30 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

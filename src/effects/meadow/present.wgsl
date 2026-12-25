// The meadow with the sun going down behind it: hazy hills, and five rows of
// grass, barley, wheat, brome and poppies from the far slope to the near bank.
// Every blade is bent by the wind and by the hand's memory in the spring
// texture, and the light comes through it, not off it.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";
import { LAYERS, row, wind } from "./field.wgsl";

struct View {
  res: vec2f,
  sun: vec2f,
  time: f32,
  aspect: f32,
  gust: f32,     // wind strength
  glow: f32,     // how golden the light is
}
@group(0) @binding(0) var state: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x),
    mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn fbm(p: vec2f) -> f32 {
  return vnoise(p) * 0.5 + vnoise(p * 2.1 + 7.3) * 0.27 + vnoise(p * 4.3 + 1.9) * 0.15 + vnoise(p * 9.1 + 4.4) * 0.08;
}

/// How far the hand has pushed row l over at x, smoothed along the row so
/// neighbours never cross or tear apart.
fn pushed(x: f32, l: i32) -> f32 {
  let y = (f32(l) + 0.5) / f32(LAYERS);
  let u = x / view.aspect;
  let w = 0.011;
  let a = textureSampleLevel(state, samp, vec2f(u, y), 0.0).r * 0.4 +
    (textureSampleLevel(state, samp, vec2f(u - w, y), 0.0).r + textureSampleLevel(state, samp, vec2f(u + w, y), 0.0).r) * 0.3;
  return a / (1.0 + 0.45 * abs(a));
}

/// Everything bending the grass in row l at x: the wind and the hand.
fn field(x: f32, t: f32, l: i32) -> f32 {
  return clamp(wind(x, t, f32(l), view.gust) + pushed(x, l), -1.15, 1.15);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = view.aspect;
  let s = vec2f(uv.x * aspect, 1.0 - uv.y);
  let px = 1.0 / max(view.res.y, 1.0);
  let t = view.time;
  let toSun = (s - view.sun) * vec2f(1.0, 1.15);
  let sunD = length(toSun);
  let gold = vec3f(1.0, 0.50, 0.14);

  // Sky: amber at the hills, rose, then a clear dusty blue, with a few long
  // clouds lit from underneath.
  let hgt = clamp((s.y - 0.34) / 0.66, 0.0, 1.0);
  var col = mix(vec3f(0.86, 0.33, 0.085), vec3f(0.70, 0.29, 0.20), smoothstep(0.0, 0.30, hgt));
  col = mix(col, vec3f(0.33, 0.29, 0.44), smoothstep(0.18, 0.62, hgt));
  col = mix(col, vec3f(0.11, 0.19, 0.40), smoothstep(0.50, 1.05, hgt));
  let q = vec2f(s.x - 0.7, 1.0) / (hgt + 0.20);
  let puff = fbm(q * vec2f(0.55, 1.5) + vec2f(t * 0.006, 4.0)) + 0.35 * (fbm(q * vec2f(2.0, 6.0) + vec2f(t * 0.010, 1.0)) - 0.5);
  let cover = smoothstep(0.47, 0.72, puff) * smoothstep(0.02, 0.16, hgt);
  let lit = mix(vec3f(0.34, 0.21, 0.31), vec3f(1.30, 0.46, 0.17), clamp(exp(-sunD * 1.5) * 1.4 + (0.62 - puff) * 1.4, 0.0, 1.0));
  col = mix(col, lit, cover * 0.72);
  col += gold * (0.42 * exp(-sunD * 3.0) + 1.0 * exp(-sunD * 11.0)) * view.glow;
  // The disc has no edge to speak of: it is only where the glare is hottest,
  // redder and squashed where it sits in the haze.
  let round = length(s - view.sun);
  let sink = smoothstep(-0.05, 0.05, s.y - view.sun.y);
  col += mix(vec3f(2.2, 0.62, 0.10), vec3f(4.6, 2.3, 0.62), sink) * smoothstep(0.046, 0.034, round) * (1.0 - 0.35 * smoothstep(0.0, 0.040, round));
  col += vec3f(1.5, 0.66, 0.20) * exp(-max(round - 0.034, 0.0) * 24.0) * 0.8 * view.glow;

  // Four ridges, each a step darker and warmer than the one behind, the near
  // ones carrying hedges and single trees, all sunk in lit haze at the foot.
  for (var i = 0; i < 4; i++) {
    let f = f32(i);
    let roll = fbm(vec2f(s.x * (0.9 + f * 0.55) + f * 7.7, f * 3.1)) - 0.45;
    var top = 0.408 - 0.021 * f + (0.115 - 0.020 * f) * roll;
    if (i > 0) {
      // Woods come in clumps, with crowns of several sizes.
      let wood = smoothstep(0.46, 0.60, vnoise(vec2f(s.x * (2.3 + f) + f * 5.0, 9.0 + f)));
      let crowns = vnoise(vec2f(s.x * (46.0 - 8.0 * f), f)) * 0.6 + vnoise(vec2f(s.x * (118.0 - 18.0 * f), f + 4.0)) * 0.28 + vnoise(vec2f(s.x * 290.0, f + 8.0)) * 0.12;
      top += (0.006 + 0.0065 * f) * wood * (0.35 + 1.1 * crowns);
    }
    let near2 = exp(-abs(toSun.x) * 1.7);
    let air = mix(vec3f(0.46, 0.24, 0.25), vec3f(1.05, 0.40, 0.10), near2);
    let dark = mix(vec3f(0.150, 0.120, 0.170), vec3f(0.120, 0.075, 0.045), f / 3.0);
    let depth = 0.16 + 0.19 * f;
    // Mist pools in the valley below each ridge.
    let fog = smoothstep(0.0, 0.050, top - s.y) * 0.55;
    let hill = mix(air, dark, depth * (1.0 - fog) * (1.0 - 0.30 * near2));
    col = mix(col, hill, smoothstep(top + px, top - px, s.y));
  }

  for (var l = 0; l < LAYERS; l++) {
    let r = row(l);
    let f = f32(l) / 5.0;
    let sp = r.z;
    // Focus lies on the fourth row; the lens is wide open.
    let blur = select(select(0.0, 0.0011, l < 2), 0.0009, l == LAYERS - 1);
    let soft = max(px * 0.75, blur);
    let air = mix(vec3f(0.42, 0.22, 0.11), vec3f(1.05, 0.46, 0.11), exp(-abs(toSun.x) * 1.9));
    let haze = 0.72 * pow(1.0 - f, 1.7);
    // Light through a leaf dies off away from the sun.
    let through = (1.75 * exp(-sunD * mix(3.4, 2.3, f)) + 0.17) * view.glow;

    // The mass of stems and shade under this row, so no sky shows at its feet.
    let tuft = r.x + r.y * (0.22 + 0.16 * vnoise(vec2f(s.x / sp * 0.21, f * 9.0)) + 0.10 * vnoise(vec2f(s.x / sp * 0.9, f * 5.0)) + select(0.0, 0.34, l < 2) * pow(vnoise(vec2f(s.x / sp * 2.6, f * 3.0 + 1.0)), 2.0));
    let up = clamp((s.y - r.x) / (r.y * 0.5), 0.0, 1.0);
    // Under the blades that stand clear lies a thatch of others, leaning every
    // way, drawn as slanted grain in three directions.
    let gone = s.x - field(s.x, t, l) * 0.35 * max(s.y - r.x, 0.0);
    let g1 = vnoise(vec2f((gone - s.y * 0.34) / r.w * 0.42, s.y * 5.0 + f * 11.0));
    let g2 = vnoise(vec2f((gone + s.y * 0.46) / r.w * 0.38, s.y * 6.0 + f * 23.0));
    let g3 = vnoise(vec2f((gone - s.y * 0.05) / r.w * 0.55, s.y * 7.0 + f * 5.0));
    let fibre = 0.20 + 2.2 * max(pow(g1, 3.0), max(pow(g2, 3.0), pow(g3, 3.0) * 0.8));
    var under = mix(vec3f(0.010, 0.012, 0.006), mix(vec3f(0.120, 0.150, 0.030), vec3f(0.330, 0.170, 0.032), g2) * (through + 0.10) * fibre, up * 0.85);
    under = mix(under, air, haze);
    { col = mix(col, under, smoothstep(tuft + soft + r.y * 0.16, tuft - soft - r.y * 0.16, s.y)); }

    // Every blade in a row bends by the same curve of height above its foot,
    // so walk back down that curve to the root this pixel would belong to, and
    // search the slots around there.
    let dy = s.y - r.x;
    if (dy < 0.0 || dy > r.y * 1.62) { continue; }
    let lean = 0.55 * dy * dy / r.y;
    var from1 = s.x;
    for (var k = 0; k < 3; k++) { from1 = s.x - field(from1, t, l) * lean; }
    let cell = floor(from1 / sp);
    let reach = select(5, 3, l < 2);
    // No blade may lean out of the slots its neighbours are looked for in, or
    // it would be cut off in mid air.
    let free = (f32(reach) - 1.4) * sp / (0.62 * r.y);
    for (var j = -reach; j <= reach; j++) {
      let id = cell + f32(j);
      let k = vec2f(id, f32(l) * 13.1);
      let h1 = hash21(k);
      let h2 = hash21(k + 7.3);
      let h3 = hash21(k + 19.7);
      let root = (id + 0.5 + (h1 - 0.5) * 0.95) * sp;
      let stand = 0.72 + 0.42 * vnoise(vec2f(root * 3.1, f * 7.0));
      let headed = h3 > 0.70;
      // Barley on some stems, a loose tuft of brome on others.
      let loose = fract(h3 * 41.0);
      let poppy = h3 > 0.955 && l > 1 && l < 5;
      let height = r.y * stand * select(0.42 + 0.52 * h2, 0.86 + 0.26 * h2, headed);
      let ty = dy / height;
      if (ty > 1.40) { continue; }
      // Each has its own lean and its own droop at the tip.
      // Eased into its limit, or the leaf would show a kink where it is reached.
      let own = free * tanh(((h1 - 0.5) * 0.85 + (h2 - 0.5) * select(3.0, 0.45, headed) * ty * ty * ty) / free) * select(1.0, 0.50, headed);
      let bend = field(root, t, l) + own;
      let off = bend * lean;
      let slope = 1.1 * bend * dy / r.y;
      let dx = (s.x - root - off) / sqrt(1.0 + slope * slope);
      let d = abs(dx);
      if (d > r.w * 12.0 + soft * 2.0) { continue; }

      // A leaf: narrow at the foot, widest a third of the way up, then a point.
      var w = r.w * (0.34 + 0.85 * h2 * h2 + 0.45 * step(0.88, h1)) * pow(clamp(1.0 - ty, 0.0, 1.0), 0.62) * (0.55 + 0.45 * smoothstep(0.0, 0.35, ty));
      if (headed) { w = r.w * 0.34 * step(ty, 1.0); }
      var c = smoothstep(w + soft, w - soft, d) * min(1.0, 0.25 + w / soft) * step(ty, 1.0);

      // The light: green near the foot, straw and gold where the sun is behind
      // it, one half of the leaf always a step brighter than the other.
      let tone = mix(vec3f(0.36, 0.33, 0.070), vec3f(1.15, 0.60, 0.15), clamp(0.22 + 0.75 * h1 * ty + 0.45 * exp(-sunD * 3.0), 0.0, 1.0));
      let toSunSide = select(-1.0, 1.0, s.x < view.sun.x);
      let half = mix(0.26, 1.0, smoothstep(-w * 0.5, w * 0.8, dx * toSunSide)) * select(1.0, 0.62, headed);
      let foot = 0.20 + 0.80 * smoothstep(0.02, 0.60, ty);
      var skin = tone * through * foot * half * (0.65 + 0.7 * h2) + vec3f(0.022, 0.026, 0.034) * ty;

      if (headed && !poppy) {
        // Barley, its ear lost in a fan of long bristles that hold the light,
        // and here and there a stouter head of wheat.
        let wheat = loose > 0.78;
        let long = r.y * (0.100 + 0.075 * h2) * select(1.0, 0.85, wheat);
        let nods = (h1 - 0.5) * 0.9 + slope * 0.35;
        let above = dy - height * 0.90;
        // The ear hangs over to one side under its own weight.
        let ex = dx - nods * above * above / long * 0.32;
        let up2 = above / long;
        if (up2 > -0.3 && up2 < 2.7) {
          let wide = r.w * (0.95 + 0.6 * h1) * select(1.0, 1.35, wheat);
          let fall = clamp(1.0 - up2 * 0.32, 0.0, 1.0);
          // Bristles leave the ear side by side; follow this one back to where
          // it starts.
          let spread = (0.15 + 0.11 * h2) * select(1.0, 1.4, wheat);
          let out1 = max(abs(ex) - wide * 0.30, 0.0);
          var fan = 0.0;
          for (var m = 0; m < 2; m++) {
            let g = spread * select(1.0, 0.42, m == 1);
            let start = (above - out1 / g) / long;
            let n = start * 3.5 + select(0.0, 0.5, ex > 0.0);
            let miss = abs(fract(n) - 0.5) / 3.5 * long * g;
            let len = select(1.75, 0.55, wheat) * (0.75 + 0.45 * hash21(vec2f(floor(n), h1 * 50.0)));
            let run = up2 - start;
            fan = max(fan, smoothstep(max(soft, px) * 1.5, 0.0, miss) * step(0.0, start) * step(start, 1.0) * smoothstep(len, len * 0.35, run) * step(0.02, out1 / wide + 0.02));
          }
          fan *= select(0.62, 0.20, l < 2);
          skin = mix(skin, vec3f(1.55, 0.86, 0.26) * through * (0.7 + 0.5 * fall), fan);
          c = max(c, fan);
          if (up2 < 1.35) {
          for (var m = 0; m < 9; m++) {
            // Two ranks at the sides, then the rank facing us over their seam.
            let rank = m / 3;
            let side = select(select(0.0, 1.0, rank == 1), -1.0, rank == 0);
            let shift = select(0.0, 0.5, rank == 1);
            let idx = floor(up2 * 9.0 - shift) - f32(m % 3);
            if (idx < 0.0 || idx > 8.0) { continue; }
            let part = (idx + shift) / 9.0;
            let any = hash21(vec2f(idx, h1 * 90.0 + side));
            let full = (0.55 + 0.45 * smoothstep(0.0, 0.3, part)) * (1.0 - 0.62 * smoothstep(0.35, 1.0, part)) * (0.70 + 0.55 * any);
            let tilt = 0.30 * side;
            let q = vec2f(ex - side * wide * 0.46 * full, (up2 - part) * long);
            let lie = vec2f(q.x * cos(tilt) - q.y * sin(tilt), q.x * sin(tilt) + q.y * cos(tilt));
            let sl = long * 0.109 * (0.7 + 0.5 * full);
            let sw = wide * 0.58 * full;
            let e = length(vec2f(lie.x / sw * (0.80 + 0.35 * clamp(lie.y / (2.0 * sl), 0.0, 1.0)), (lie.y - sl) / sl));
            let k2 = soft / sw;
            let husk = smoothstep(1.0 + k2, 1.0 - k2, e) * min(1.0, 0.3 + sw / soft);
            // The ear stands against the light: its body is nearly dark, and
            // only the thin rims toward the sun burn.
            let rim = smoothstep(0.35, 1.0, e);
            let lit3 = clamp(0.5 + 0.5 * lie.x / sw * toSunSide + 0.35 * side * toSunSide, 0.0, 1.0);
            let ripe = mix(vec3f(0.150, 0.066, 0.016), vec3f(0.260, 0.112, 0.022), any);
            let gold2 = mix(ripe, vec3f(2.3, 1.08, 0.26), rim * (0.06 + 0.94 * lit3 * lit3));
            skin = mix(skin, gold2 * through + vec3f(0.016, 0.014, 0.018), husk);
            c = max(c, husk);
          }
          }
        }
      }
      if (poppy) {
        // Poppies: four thin petals in a cup, the sun straight through them.
        let size = r.w * (5.6 + 2.8 * h2);
        // Each is turned its own way: some open, some still half shut.
        let turn = fract(h2 * 17.0);
        let open = 0.55 + 0.75 * turn;
        let squat = 1.25 - 0.55 * turn;
        let nod = (fract(h1 * 23.0) - 0.5) * 1.7;
        let flat2 = vec2f(s.x - root - off, dy - height * 0.985) / size;
        let turned = vec2f(flat2.x * cos(nod) - flat2.y * sin(nod), flat2.x * sin(nod) + flat2.y * cos(nod));
        let at = vec2f(turned.x / open, (turned.y + 0.55) / squat - 0.55);
        let tip = vec2f(at.x * cos(slope * 0.6) - at.y * sin(slope * 0.6), at.x * sin(slope * 0.6) + at.y * cos(slope * 0.6));
        let wave = 0.13 * sin(tip.x * 5.0 + h1 * 20.0) + 0.07 * sin(tip.x * 13.0 + h2 * 9.0) + 0.03 * sin(tip.x * 31.0 + h3 * 90.0);
        let bowl = length(vec2f(tip.x * mix(1.0, 0.82, clamp(tip.y + 0.5, 0.0, 1.0)), (tip.y - 0.16) * 1.28)) - 0.92 + wave * smoothstep(0.0, 0.7, tip.y);
        let bs = soft / size;
        let petal = smoothstep(bs, -bs, bowl);
        if (petal > 0.0) {
          let vein = 0.86 + 0.20 * vnoise(vec2f(atan2(tip.x, tip.y + 1.1) * 26.0, h1 * 9.0));
          let folds = 0.70 + 0.45 * smoothstep(-0.25, 0.30, sin(tip.x * 3.6 + h2 * 6.0) * 0.5 + tip.y * 0.6);
          let edge = smoothstep(-0.26, 0.0, bowl);
          var red = mix(vec3f(0.86, 0.050, 0.018), vec3f(1.35, 0.26, 0.05), edge * 0.7 + 0.2) * vein * folds * (0.24 + through * 0.95);
          // Where two petals overlap the light has to come through both.
          let lap = smoothstep(0.02, -0.05, length(tip - vec2f(select(-0.42, 0.42, h1 > 0.5), 0.05)) - 0.62);
          red *= 1.0 - 0.36 * lap;
          red = mix(red, vec3f(0.035, 0.010, 0.016), smoothstep(0.52, 0.12, length((tip - vec2f(0.0, -0.40)) * vec2f(0.85, 1.0))) * 0.88);
          skin = mix(skin, red, petal);
          c = max(c, petal);
        }
      }
      col = mix(col, mix(skin, air, haze), c);
    }
    // The low sun lies in the air between the rows.
    { col += gold * exp(-sunD * 3.4) * 0.040 * (1.0 - f * 0.6) * view.glow; }
  }

  // Seeds and midges drifting in the light, some near enough to blur.
  for (var i = 0; i < 2; i++) {
    let big = f32(i);
    let g = s / mix(0.060, 0.170, big) + vec2f(-t * mix(0.16, 0.10, big) * view.gust, sin(t * 0.3 + big) * 0.2);
    let gi = floor(g);
    let gh = hash21(gi + big * 40.0);
    if (gh < 0.70) { continue; }
    let gp = 0.5 + 0.24 * vec2f(sin(t * 0.7 + gh * 60.0), cos(t * 0.5 + gh * 50.0));
    let far = length(fract(g) - gp) * mix(0.060, 0.170, big);
    let size = mix(0.0017, 0.0075, big);
    let mote = mix(exp(-far * far / (size * size)), smoothstep(size, size * 0.8, far) * 0.16, big);
    col += vec3f(1.0, 0.56, 0.18) * mote * smoothstep(0.10, 0.35, s.y) * smoothstep(0.85, 0.5, s.y) * (0.02 + 1.5 * exp(-sunD * 2.8)) * view.glow;
  }
  // Glare over everything near the sun.
  col += gold * 0.12 * exp(-sunD * 4.2) * view.glow;

  // Quieter in the lower left, where the title sits.
  col *= 1.0 - 0.42 * smoothstep(0.95, 0.20, length((uv - vec2f(0.0, 1.0)) / vec2f(0.62, 0.62)));
  col = pow(filmic(col * 0.98), vec3f(1.0 / 1.18));
  col *= 1.0 - 0.26 * smoothstep(0.5, 1.1, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, view.res), 1.0);
}

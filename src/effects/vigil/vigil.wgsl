// Vigil: a stand of votive candles in a dark chapel. Five tiers of coloured
// glass, every flame on its own spring, and all the light in the frame is theirs.
import { hash21, filmic } from "../../shaders/common.wgsl";

const ROWS: i32 = 5;
const COLS: i32 = 15;

struct Params {
  res: vec2f,
  time: f32,
  warmth: f32,
  /// Per tier: height of the shelf, scale, sideways offset, blur.
  rows: array<vec4f, 5>,
  /// Per candle: lean, brightness, flicker, smoke.
  candles: array<vec4f, 75>,
}
@group(0) @binding(0) var<uniform> params: Params;

const SPACING: f32 = 0.30;
const RADIUS: f32 = 0.105;
const TALL: f32 = 2.05;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn candle(row: i32, col: i32) -> vec4f {
  if (col < 0 || col >= COLS) { return vec4f(0.0); }
  return params.candles[row * COLS + col];
}

/// What one trip through the wall of a glass leaves of white light.
fn glassOf(row: i32, col: i32) -> vec3f {
  let h = hash21(vec2f(f32(col) * 1.7 + 3.1, f32(row) * 2.3 + 8.7));
  if (h < 0.66) { return vec3f(0.88, 0.050, 0.022); }
  if (h < 0.86) { return vec3f(0.96, 0.27, 0.035); }
  return vec3f(0.95, 0.55, 0.20);
}

/// Light the tier throws around itself at `s`, coloured by its glasses.
fn spill(row: i32, s: vec2f, squash: f32) -> vec3f {
  let r = params.rows[row];
  let u = (s.x - r.z) / (SPACING * r.y) + f32(COLS / 2);
  let c0 = i32(round(u));
  var sum = vec3f(0.0);
  for (var k = -2; k <= 2; k++) {
    let c = candle(row, c0 + k);
    if (c.y < 0.01) { continue; }
    let d = vec2f((u - f32(c0 + k)) * SPACING, (s.y - r.x) / r.y * squash);
    sum += c.y * mix(glassOf(row, c0 + k), vec3f(1.0, 0.50, 0.18), 0.35) * exp(-dot(d, d) * 26.0);
  }
  return sum;
}

/// A flame standing on its wick at the origin; `q` in cup radii.
fn flame(q: vec2f, c: vec4f, seed: f32, blur: f32) -> vec3f {
  let H = (1.05 + 0.85 * fract(seed * 7.3)) * (0.35 + 0.65 * min(c.y, 1.0)) * (1.0 + 0.35 * max(c.y - 1.0, 0.0));
  let u = (q.y + 0.24) / H;
  if (u < -0.6 || u > 2.2) { return vec3f(0.0); }
  let uc = clamp(u, 0.0, 1.0);
  let t = params.time + seed * 40.0;
  let turb = (vnoise(vec2f(u * 2.6 - t * 4.6, t * 1.3)) - 0.5) * (0.07 + 0.55 * c.z);
  let x = q.x - c.x * H * pow(clamp(u, 0.0, 1.3), 1.7) * 0.75 - turb * uc;
  let w = (0.150 + 0.060 * fract(seed * 13.7)) * mix(0.7, 1.0, min(c.y, 1.0)) * pow(uc, 0.50) * pow(1.0 - uc, 1.05) * 2.85 + 0.012 + blur * 0.6;
  let k = abs(x) / w;
  let soft = 0.05 + blur * 0.5;
  let ends = smoothstep(-soft, 0.10 + soft, u) * (1.0 - smoothstep(0.62, 1.02 + soft, u));
  let body = exp(-k * k * 1.5) * ends;
  let core = exp(-k * k * 3.4) * smoothstep(0.16, 0.46, u) * (1.0 - smoothstep(0.46, 0.86, u));
  let blue = exp(-k * k * 2.0) * smoothstep(-0.10, 0.02, u) * (1.0 - smoothstep(0.06, 0.26, u)) * (1.0 - min(blur * 3.0, 1.0));
  var col = mix(vec3f(1.0, 0.27, 0.030), vec3f(1.0, 0.46, 0.10), uc) * body * 2.9;
  col += vec3f(1.0, 0.80, 0.46) * core * 4.6;
  // Round the wick the wax has not caught yet: a dim, see-through cone.
  col *= 1.0 - 0.62 * exp(-pow((uc - 0.10) / 0.11, 2.0)) * exp(-k * k * 2.2) * (1.0 - min(blur * 3.0, 1.0));
  col = mix(col, vec3f(0.10, 0.22, 1.0) * 0.9, blue * 0.22);
  return col * smoothstep(0.02, 0.35, c.y);
}

/// Old brass: scratched, tarnished in patches, warm where light finds it.
fn brass(p: vec2f) -> vec3f {
  let patina = vnoise(p * vec2f(9.0, 30.0)) * 0.6 + vnoise(p * 61.0) * 0.4;
  let hair = vnoise(vec2f(p.x * 6.0, p.y * 520.0));
  return mix(vec3f(0.42, 0.23, 0.085), vec3f(0.92, 0.62, 0.27), patina * 0.75 + hair * 0.25);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  let zoom = clamp(aspect * 1.05, 0.62, 1.0);
  let s = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y) / zoom;
  let px = 1.0 / max(params.res.y * zoom, 1.0);
  let t = params.time;

  // How much light the whole stand gives, so the room breathes with it.
  var total = 0.0;
  for (var i = 0; i < 75; i += 3) { total += params.candles[i].y; }
  total = total / 25.0;

  // The chapel behind: coursed stone, far out of focus, and other stands
  // burning down the aisle as soft discs.
  let last = params.rows[ROWS - 1];
  let up = s.y - last.x;
  let course = floor(s.y * 7.0);
  let block = vec2f(s.x * 3.4 + 0.5 * fract(course * 0.5) * 2.0, s.y * 7.0);
  let jb = abs(fract(block) - 0.5);
  let joint = smoothstep(0.38, 0.5, jb.x) * 0.5 + smoothstep(0.34, 0.5, jb.y) * 0.7;
  let tone = 0.70 + 0.45 * hash21(floor(block) + 4.0) + 0.35 * (vnoise(s * 21.0) - 0.5);
  let glow = total * (0.13 * exp(-max(up, 0.0) * 4.6) + 0.018);
  var col = vec3f(1.0, 0.44, 0.17) * glow * tone * (1.0 - 0.55 * joint) + vec3f(0.006, 0.007, 0.012);
  // A window high up, the last daylight behind it: diamond panes, all far
  // out of focus together, and their colours lying on the stone about them.
  let wx = s.x + 0.36 * min(aspect, 1.4);
  let wq = vec2f(abs(wx), s.y - 0.36);
  let arch = max(wq.x - 0.085, select(-1.0, length(vec2f(wq.x + 0.09, wq.y)) - 0.175, wq.y > 0.0));
  var stain = vec3f(0.0);
  var most = 0.0;
  let dg = vec2f(wx * 15.0 + wq.y * 10.0, wx * 15.0 - wq.y * 10.0);
  for (var i = -1; i <= 1; i++) {
    for (var j = -1; j <= 1; j++) {
      let id = floor(dg) + vec2f(f32(i), f32(j));
      let h = hash21(id + 31.0);
      let away = dg - id - 0.5;
      let wt = exp(-dot(away, away) * 3.4);
      var c = mix(vec3f(0.020, 0.085, 0.300), vec3f(0.030, 0.200, 0.230), step(0.42, h));
      c = mix(c, vec3f(0.340, 0.030, 0.050), step(0.66, h));
      c = mix(c, vec3f(0.420, 0.220, 0.045), step(0.84, h));
      stain += c * wt * (0.55 + 0.9 * hash21(id + 7.0));
      most += wt;
    }
  }
  let mullion = 1.0 - 0.75 * exp(-pow(wq.x / 0.012, 2.0)) - 0.35 * exp(-pow((abs(fract(wq.y * 4.0) - 0.5)) / 0.05, 2.0));
  col += stain / most * (0.40 * smoothstep(0.016, -0.016, arch) * mullion + 0.055 * exp(-max(arch, 0.0) * 16.0)) * smoothstep(-0.66, -0.12, wq.y);
  // Two more stands far down the aisle, tier over tier.
  for (var i = 0; i < 30; i++) {
    let f = f32(i);
    let h1 = hash21(vec2f(f, 1.3));
    if (h1 < 0.22) { continue; }
    let h2 = hash21(vec2f(f, 7.9));
    let wing = i >= 20;
    let tier = f32((i % 20) / 5);
    let h3 = hash21(vec2f(f, 4.4));
    let r = select(0.0135, 0.0100, wing) * (0.55 + 1.0 * h3 * h3 + 0.15 * h2);
    let gap = select(0.043, 0.032, wing);
    let at = vec2f(select(0.60, -0.02, wing) + (f32(i % 5) - 2.0 + 0.5 * (tier % 2.0) + 1.5 * (h2 - 0.5)) * gap, last.x + select(0.185, 0.215, wing) + (tier + 1.1 * (h3 - 0.5)) * gap * 0.72);
    let d = length(s - at) / r;
    let disc = smoothstep(1.25, 0.70, d) * (0.80 + 0.20 * smoothstep(0.4, 0.95, d));
    let live = 0.75 + 0.25 * vnoise(vec2f(t * 2.4 + f * 5.0, f));
    let hue = mix(vec3f(1.0, 0.13, 0.04), vec3f(1.0, 0.50, 0.16), step(0.5, fract(h1 * 7.0)));
    col += hue * (disc * live * (0.05 + 0.34 * h1 * h1) + 0.020 * exp(-d * 0.45));
  }

  for (var row = ROWS - 1; row >= 0; row--) {
    let r = params.rows[row];
    let R = RADIUS * r.y;
    let blur = r.w;
    let e = mix(0.36, 0.17, f32(row) / f32(ROWS - 1));
    let soft = px * 0.8 + blur;

    // The shelf: a brass top that mirrors the glass on it, a rolled lip, and
    // the dark riser under it, lit by the tier in front.
    let y = (s.y - r.x) / R;
    let topEdge = e * 1.55;
    let lipAt = -e * 1.75;
    let end = (abs(s.x - r.z) - (f32(COLS / 2) + 0.62) * SPACING * r.y) / R;
    let on = smoothstep(topEdge + soft / R, topEdge - soft / R, y) * smoothstep(soft / R, -soft / R, end);
    if (on > 0.0) {
      let m = brass(vec2f((s.x - r.z) / r.y, (s.y - r.x) / r.y));
      let around = spill(row, s, 2.6);
      var shelf = m * around * 0.82 + m * m * (0.008 + 0.045 * total);
      if (y < lipAt) {
        let l = (lipAt - y) / 0.30;
        // The rolled lip catches a long bright line, broken up by dents.
        let round = exp(-pow((l - 0.30) / 0.16, 2.0)) * (0.65 + 0.6 * vnoise(vec2f(s.x * 23.0 / r.y, 2.0)));
        let lip = m * (spill(row, vec2f(s.x, r.x), 1.0) * (0.10 + 0.95 * round) + 0.004);
        // Below it hangs a pierced frieze, dark, with the next tier's light on it.
        var under = m * 0.05;
        if (row > 0) { under = m * spill(row - 1, s - vec2f(0.0, 1.9 * RADIUS * params.rows[row - 1].y), 0.75) * 0.20; }
        let hq = vec2f(fract((s.x - r.z) / (R * 0.62)) - 0.5, (l - 2.7) * 0.48);
        let hole = length(hq * vec2f(1.0, 0.8)) - 0.26;
        let ringed = smoothstep(0.10, 0.02, abs(hole) ) * smoothstep(-0.3, 0.3, hq.y + 0.1);
        under = under * (1.0 - 0.85 * smoothstep(0.03, -0.03, hole)) * (1.0 + 1.6 * ringed);
        under *= exp(-max(l - 1.0, 0.0) * 0.12) * smoothstep(0.9, 1.5, l);
        shelf = mix(lip, under, smoothstep(0.92 - soft / R, 1.02 + soft / R, l));
      } else {
        shelf *= 0.55 + 0.45 * smoothstep(topEdge, topEdge - 0.2, y);
      }
      col = mix(col, shelf, on);
    }

    // The cup this pixel falls on, if any, and the light of its neighbours.
    let u = (s.x - r.z) / (SPACING * r.y) + f32(COLS / 2);
    let c0 = i32(round(u));
    if (c0 < 0 || c0 >= COLS) { continue; }
    let seed = hash21(vec2f(f32(c0) + 0.5, f32(row) + 11.0));
    let c = candle(row, c0);
    let flick = 0.90 + 0.10 * vnoise(vec2f(t * 7.0 + seed * 60.0, 3.0)) + c.z * 0.3 * (vnoise(vec2f(t * 21.0 + seed * 9.0, 7.0)) - 0.5);
    let L = c.y * flick;
    let q = vec2f((u - f32(c0)) * SPACING * r.y / R, y);
    let bl = blur / R;
    let level = 0.72 + 0.42 * seed;
    let wick = level + 0.22;
    let tint = glassOf(row, c0);

    let wide = mix(0.84, 1.0, smoothstep(0.0, TALL, q.y)) + 0.03 * smoothstep(0.16, 0.0, q.y);
    let xr = q.x / wide;
    let curve = sqrt(max(1.0 - xr * xr, 0.0));
    let foot = -e * 0.86 * curve;
    let front = TALL - e * curve;
    let back = TALL + e * curve;
    let aa = max(px / R, 0.012) + bl;

    // The glass lying upside down in the polished shelf.
    if (q.y < foot + aa && q.y > lipAt) {
      let deep = foot - q.y;
      col += tint * L * 0.55 * exp(-deep * 2.2) * smoothstep(1.05, 0.55, abs(xr)) * on * (0.7 + 0.5 * vnoise(vec2f(q.x * 9.0, deep * 40.0)));
      col *= 1.0 - 0.75 * exp(-deep * 14.0) * smoothstep(1.05, 0.9, abs(xr));
    }

    let inCup = smoothstep(1.0 + aa, 1.0 - aa, abs(xr)) * smoothstep(foot - aa, foot + aa, q.y) * smoothstep(back + aa, back - aa, q.y);
    let other = 0.5 * (candle(row, c0 - 1).y + candle(row, c0 + 1).y);
    if (inCup > 0.0) {
      // Flutes pressed into the glass bend what is behind them.
      let ang = asin(clamp(xr, -0.999, 0.999));
      let flute = sin(ang * (13.0 + 3.0 * floor(seed * 3.0)) + seed * 6.0) * (1.0 - min(bl * 5.0, 1.0)) * smoothstep(TALL - 0.35, TALL - 0.60, q.y) * smoothstep(0.02, 0.25, q.y);
      // Straight ahead the glass is nearly flat, so the flame itself stays whole.
      let bend = vec2f(q.x + 0.085 * flute * curve * smoothstep(0.10, 0.45, abs(q.x)), q.y);
      let path = min(0.75 + 0.55 / max(curve, 0.28), 2.4);
      let stain = pow(tint, vec3f(path));

      // Light scattered in the glass and the wax: hottest beside the flame.
      let d = bend - vec2f(c.x * 0.4, wick + 0.45);
      let near = exp(-dot(d, d) * 1.5);
      let hot = exp(-dot(d, d) * 5.0);
      // A dark glass lets the lights behind it through, stained.
      var body = col * pow(tint, vec3f(0.5)) * (0.07 + 0.11 * curve) * (1.0 - 0.75 * min(L, 1.0));
      body += tint * total * (0.060 + 0.080 * curve + 0.16 * smoothstep(0.6, 0.95, abs(xr))) * (1.0 - min(L, 1.0));
      body += stain * L * (0.045 + 0.62 * near + 0.75 * hot);
      body += tint * other * mix(0.13, 0.050, min(L, 1.0)) * (0.35 + 0.65 * abs(xr));
      // The wax: a pale block in the lower half that takes the glow in and
      // lets it die away toward the foot, with the bright pool on top.
      let pool = level + e * 0.72 * sqrt(max(1.0 - pow(bend.x / 0.9, 2.0), 0.0));
      let poolFront = level - e * 0.72 * sqrt(max(1.0 - pow(bend.x / 0.9, 2.0), 0.0));
      let inWax = smoothstep(poolFront + aa * 2.0, poolFront - aa * 2.0, q.y);
      let sunk = max(poolFront - q.y, 0.0);
      let wax = stain * (L * (1.05 * exp(-sunk * 3.4) + 0.075) * (0.55 + 0.45 * curve) + other * 0.045 + 0.150 * total * (0.35 + 0.65 * curve)) + vec3f(0.030, 0.020, 0.013) * total * curve * (1.0 - min(L, 1.0));
      body = mix(body, wax, inWax * 0.92);
      let onPool = smoothstep(pool + aa * 2.0, pool - aa * 2.0, q.y) * (1.0 - inWax);
      body = mix(body, stain * (L * 2.4 * exp(-abs(bend.x) * 1.8) + 0.060 * total), onPool * 0.8);
      body += stain * L * 1.1 * exp(-pow((q.y - poolFront) / (0.030 + bl), 2.0)) * curve;
      // The wick, black against its own light.
      let bent = bend.x - c.x * 0.05 * smoothstep(level, wick, q.y);
      let onWick = smoothstep(0.030 + aa, 0.030 - aa * 0.5, abs(bent)) * smoothstep(level - 0.04, level, q.y) * smoothstep(wick + 0.02, wick - 0.02, q.y);
      body = mix(body, vec3f(0.010, 0.005, 0.004), onWick * 0.9);

      // The flame, seen through the glass until it clears the rim.
      let fl = flame(vec2f(bend.x, q.y - wick), c, seed, bl);
      let ember = smoothstep(wick - 0.09, wick - 0.01, q.y) * min(L, 1.0);
      body = mix(body, mix(vec3f(0.022, 0.009, 0.005), vec3f(2.4, 0.62, 0.10), ember), onWick * 0.88);

      // Soot licked up the inside, then what the outside of the glass catches:
      // streaks from the flames either side, and hard sparks on the flutes.
      body *= 1.0 - 0.35 * smoothstep(TALL - 0.75, TALL, q.y) * vnoise(vec2f(q.x * 5.0 + seed * 30.0, q.y * 2.0));
      let grip = 1.0 - min(bl * 4.0, 1.0);
      let left = candle(row, c0 - 1).y;
      let right = candle(row, c0 + 1).y;
      let tallband = smoothstep(0.30, 0.9, q.y) * smoothstep(TALL - 0.1, 1.3, q.y);
      let own1 = fract(seed * 5.7);
      let own2 = fract(seed * 9.1);
      let streak = left * (0.25 + 1.0 * own1) * exp(-pow((xr + 0.76 + 0.12 * own2) / (0.020 + 0.030 * own1 + bl), 2.0)) + right * (0.25 + 1.0 * own2) * exp(-pow((xr - 0.76 - 0.12 * own1) / (0.020 + 0.030 * own2 + bl), 2.0));
      body += vec3f(1.0, 0.62, 0.30) * streak * tallband * 0.85;
      body += vec3f(1.0, 0.70, 0.40) * smoothstep(0.86, 1.0, flute) * curve * exp(-pow((q.y - 1.15) / 0.42, 2.0)) * (0.10 * L + 0.05 * other) * grip * 2.0;
      // A thick foot of clear glass gathers the light into a bright crescent.
      body += (stain * 0.6 + tint * 0.4) * L * 1.5 * exp(-pow((q.y - foot - 0.10) / (0.045 + bl), 2.0)) * smoothstep(1.0, 0.3, abs(xr));

      // The mouth: over the front rim you look down onto the far inside wall.
      let mouth = smoothstep(front - aa, front + aa, q.y);
      let inside = col * tint * 0.35 * (1.0 - min(L, 1.0)) + tint * L * (0.14 + 0.80 * exp(-abs(q.x) * 1.9)) * mix(1.0, 0.22, smoothstep(front, back, q.y)) + tint * other * 0.05;
      body = mix(body, inside, mouth);
      let rimF = exp(-pow((q.y - front) / (0.028 + aa * 0.7), 2.0));
      let rimB = exp(-pow((q.y - back + 0.02) / (0.022 + aa * 0.7), 2.0));
      body += mix(tint, vec3f(1.0, 0.72, 0.42), 0.6) * (rimF * 1.15 + rimB * 0.6 * (1.0 - min(fl.x * 0.7, 1.0))) * (0.75 * L * (0.35 + 0.65 * curve) + mix(0.42, 0.10, min(L, 1.0)) * other + 0.20 * total * (1.0 - min(L, 1.0)));
      // Edges of glass go dark, then catch one thin line of light.
      body *= 1.0 - 0.55 * smoothstep(0.80, 0.98, abs(xr)) * (1.0 - mouth);
      col = mix(col, body, inCup);
    }
    // The flame itself is laid over glass and air alike, so the rim never cuts it.
    if (abs(q.x) < 1.2 && c.y > 0.0) { col += flame(vec2f(q.x, q.y - wick), c, seed, bl) * mix(vec3f(1.0), pow(tint, vec3f(0.10)), inCup); }

    // What rises over the rim: the tip of the flame, its halo, and smoke.
    for (var k = -1; k <= 1; k++) {
      let cc = candle(row, c0 + k);
      let at = vec2f(q.x - f32(k) * SPACING * r.y / R, y);
      let sd = hash21(vec2f(f32(c0 + k) + 0.5, f32(row) + 11.0));
      let w2 = 0.72 + 0.42 * sd + 0.22;
      if (k != 0 && (at.y > TALL + e * sqrt(max(1.0 - at.x * at.x, 0.0)) - 0.02 || abs(at.x) > 1.0)) {
        col += flame(vec2f(at.x, at.y - w2), cc, sd, bl);
      }
      let hd = at - vec2f(cc.x * 0.5, w2 + 0.6);
      col += mix(glassOf(row, c0 + k), vec3f(1.0, 0.50, 0.18), 0.55) * cc.y * (0.085 * exp(-length(hd) * 1.35) + 0.02 * exp(-length(hd) * 0.5));
      if (cc.w > 0.01) {
        let climb = max(at.y - w2, 0.0);
        let sway = (vnoise(vec2f(climb * 0.55 - t * 0.9, sd * 40.0)) - 0.5) * climb * 0.55 + cc.x * climb * 0.25;
        let wd = 0.05 + climb * 0.10 + bl;
        let a = (at.x - sway) / wd;
        let curl = 0.55 + 0.9 * vnoise(vec2f(a * 1.4 + 3.0, climb * 1.5 - t * 1.7));
        col += vec3f(0.62, 0.50, 0.45) * exp(-a * a) * curl * smoothstep(0.0, 0.25, at.y - w2) * exp(-climb * 0.34) * cc.w * (0.05 + 0.10 * total) * 1.7;
        // The wick holds an ember for a while.
        col += vec3f(1.0, 0.20, 0.03) * exp(-length(at - vec2f(0.0, w2)) / 0.05) * cc.w * 1.5 * smoothstep(0.3, 0.0, cc.y);
      }
    }
    // Warm air between the tiers.
    col += vec3f(1.0, 0.36, 0.12) * 0.0035 * total;
  }

  let hue = mix(vec3f(1.05, 0.98, 0.90), vec3f(1.12, 0.94, 0.76), params.warmth);
  col = filmic(col * hue * 1.05);
  col = pow(col, vec3f(1.0 / 1.18));
  col *= 1.0 - 0.45 * smoothstep(0.42, 1.10, length((uv - vec2f(0.56, 0.52)) * vec2f(1.15, 1.0)));
  col += (hash21(uv * params.res + fract(t) * 17.0) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

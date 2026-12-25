// The pond from above. Stones and weed on the bottom with the sun's caustics,
// the koi over them, each drawn from its swimming spine as a body with fins,
// eyes, scales and its variety's markings, tinted and softened by how deep it
// swims and bent by the ripples above. Then the surface: the sky and the
// trees overhead reflected faintly, glints of sun on the ripples, and what
// floats on top: lily pads, ginkgo leaves and the food.
import { hash21, rot2 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  nFish: f32,
  nItems: f32,
  light: f32,
  _p0: f32,
  spine: array<vec4f, 50>,  // ten points per fish, two per entry, head first
  fishA: array<vec4f, 10>,  // length, half width, pattern seed, depth 0..1
  fishB: array<vec4f, 10>,  // variety, fin phase, speed, gulp
  itemA: array<vec4f, 12>,  // x, y, rotation, size
  itemB: array<vec4f, 12>,  // kind (0 pad, 1 ginkgo, 2 lily flower), seed, 0, alive
  food: array<vec4f, 8>,    // x, y, fade in, alive
}
@group(0) @binding(0) var water: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> view: View;

const SUN = vec2f(-0.55, 0.65);
const WATER = vec3f(0.035, 0.165, 0.140);

var<private> px: f32;

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

/// One layer of sunlight focused by the surface: the borders of a slowly
/// moving cell pattern, warped so they wander, which is the shape real
/// caustic nets take.
fn causLayer(p: vec2f, t: f32) -> f32 {
  let q = p + 0.35 * vec2f(vnoise(p * 0.9 + t * 0.2), vnoise(p * 0.9 - t * 0.17 + 7.0));
  let ci = floor(q);
  var f1 = 9.0;
  var f2 = 9.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ci + vec2f(f32(i), f32(j));
      let h = vec2f(hash21(c + 31.0), hash21(c + 57.0));
      let o = c + 0.5 + 0.38 * sin(t * (0.6 + 0.5 * h) + 6.2831853 * h) - q;
      let d = dot(o, o);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return exp(-(sqrt(f2) - sqrt(f1)) * 9.0);
}

/// Sunlight on the bottom: two layers of caustics, strongest where they cross.
fn caustics(p: vec2f, t: f32) -> f32 {
  let a = causLayer(p, t);
  let b = causLayer(p * 1.37 + 4.1, t * 1.13);
  return a * 0.7 + b * 0.5 + a * b * 1.6;
}

fn heightAt(uv: vec2f) -> f32 {
  return textureSampleLevel(water, samp, uv, 0.0).r;
}

fn pt(f: i32, k: i32) -> vec2f {
  let v = view.spine[f * 5 + k / 2];
  return select(v.zw, v.xy, k % 2 == 0);
}

/// Nearest point on a fish's spine: along (0 nose, 1 tail root, less is ahead
/// of the nose, more is the tail fin), signed distance across, and the
/// distance itself. The spine is a smooth curve through its points, and a
/// pixel belongs to the stretch whose end normals it lies between, so nothing
/// painted on the fish ever breaks at a joint.
fn spineHit(f: i32, p: vec2f) -> vec3f {
  var best = 1e9;
  var s = 0.0;
  var lat = 0.0;
  var a = pt(f, 0);
  var b = pt(f, 1);
  var ta = normalize(b - a);
  for (var k = 0; k < 9; k++) {
    var tb = b - a;
    var c = b;
    if (k < 8) { c = pt(f, k + 2); tb = c - a; }
    tb = normalize(tb);
    let ab = b - a;
    let l = max(length(ab), 1e-5);
    let f0 = dot(p - a, ta);
    let f1 = dot(p - b, tb);
    var h = 0.0;
    var at = a;
    var dir = ta;
    if (k == 0 && f0 < 0.0) {
      h = f0 / l;
      at = a + ta * f0;
    } else if (k == 8 && f1 > 0.0) {
      h = 1.0 + f1 / l;
      at = b + tb * f1;
      dir = tb;
    } else {
      if (f0 < 0.0 || f1 > 0.0) { a = b; b = c; ta = tb; continue; }
      h = f0 / max(f0 - f1, 1e-6);
      for (var i = 0; i < 2; i++) {
        let u = 1.0 - h;
        // A cubic from a to b that leaves and arrives along the tangents.
        at = a * (u * u * (1.0 + 2.0 * h)) + b * (h * h * (3.0 - 2.0 * h)) + (ta * (h * u * u) - tb * (h * h * u)) * l;
        dir = normalize(mix(ta, tb, h));
        h = clamp(h + dot(p - at, dir) / l, 0.0, 1.0);
      }
    }
    let o = p - at;
    let d = dot(o, o) + select(0.0, pow(max(-h, 0.0) * l, 2.0), k == 0);
    if (d < best) {
      best = d;
      s = (f32(k) + h) / 9.0;
      lat = dir.x * o.y - dir.y * o.x;
    }
    a = b;
    b = c;
    ta = tb;
  }
  return vec3f(s, lat, sqrt(best));
}

/// Seen from above a koi is blunt at the nose, widest behind the gills and
/// tapers all the way to the root of its tail.
fn bodyHalf(s: f32, W: f32) -> f32 {
  return W * pow(clamp(s / 0.30, 0.0, 1.0), 0.46) * (1.0 - 0.80 * smoothstep(0.30, 1.06, s));
}

fn tailHalf(s: f32, W: f32) -> f32 {
  return W * (0.20 + 1.15 * smoothstep(0.90, 1.26, s));
}

fn tailEnd(lat: f32, W: f32) -> f32 {
  // Two lobes with a notch between them.
  return 1.10 + 0.20 * smoothstep(0.05, 0.85, abs(lat) / (W * 1.2)) - 0.05 * smoothstep(0.85, 1.3, abs(lat) / (W * 1.2));
}

/// The colour of a koi's skin at body coordinates, by variety.
fn skin(variety: f32, s: f32, u: f32, seed: f32, L: f32, W: f32) -> vec3f {
  let white = vec3f(0.93, 0.9, 0.84);
  let red = vec3f(0.8, 0.16, 0.06);
  let black = vec3f(0.045, 0.045, 0.05);
  // The field is turned between octaves, so no blot shows the grid it is cut from.
  let o = vec2f(s * 6.5, u * 1.5) + seed;
  let q = o + 0.55 * vec2f(vnoise(o * 1.7 + 31.0), vnoise(o * 1.7 + 47.0));
  let q2 = vec2f(q.x * 0.8 - q.y * 0.6, q.x * 0.6 + q.y * 0.8) * 2.3;
  let n = vnoise(q) * 0.62 + vnoise(q2 + 4.0) * 0.38;
  let edge = clamp(px / W * 1.2, 0.02, 0.2);
  let blot = smoothstep(0.5 - edge, 0.5 + edge, n) * smoothstep(0.03, 0.08, s);
  let spots = smoothstep(0.66 - edge * 0.6, 0.66 + edge * 0.6, vnoise(vec2f(q2.x, q2.y) * 1.05 + seed * 1.7) * 0.75 + 0.25 * vnoise(q2 * 2.6)) * step(0.22, s);
  let v = i32(variety + 0.5);
  switch v {
    case 1: { return mix(mix(white, red, blot), black, spots * (1.0 - blot * 0.4)); }
    case 2: {
      let w2 = smoothstep(0.58, 0.64, vnoise(q * 0.9 + 9.0));
      return mix(mix(black, red, smoothstep(0.42, 0.48, n)), white, w2 * (1.0 - blot));
    }
    case 3: { return vec3f(0.96, 0.68, 0.2); }
    case 4: { return vec3f(0.86, 0.86, 0.82); }
    case 5: { return vec3f(0.52, 0.34, 0.19); }
    case 6: {
      let d = length(vec2f((s - 0.1) * L, u * W) / (W * 0.55));
      return mix(red, white, smoothstep(0.92, 1.02, d));
    }
    case 7: {
      let side = smoothstep(0.55, 0.75, abs(u)) + smoothstep(0.12, 0.05, s);
      return mix(vec3f(0.36, 0.45, 0.56), vec3f(0.78, 0.3, 0.12), clamp(side, 0.0, 1.0));
    }
    default: { return mix(white, red, blot); }
  }
}

/// One koi over what is behind it.
fn drawFish(f: i32, p0: vec2f, slope: vec2f, under: vec3f, sun: f32) -> vec3f {
  let A = view.fishA[f];
  let B = view.fishB[f];
  let L = A.x;
  let W = A.y;
  let depth = A.w;
  // Deeper fish are bent more by the ripples above them.
  let p = p0 + slope * (0.004 + 0.012 * depth);
  if (length(p - pt(f, 5)) > L * 0.95) { return under; }
  let hit = spineHit(f, p);
  let s = hit.x;
  let lat = hit.y;
  let soft = px * (1.0 + 4.0 * depth);
  let metal = select(0.0, 1.0, B.x > 2.5 && B.x < 4.5);

  var col = under;
  // What swims lower lies in this one's shade.
  let sq = p + SUN * W * (0.55 + 0.5 * (1.0 - depth));
  let sh = spineHit(f, sq);
  let sw0 = select(bodyHalf(sh.x, W), tailHalf(sh.x, W) * 0.7, sh.x > 0.96);
  col *= 1.0 - 0.42 * smoothstep(W * 0.35, -W * 0.45, abs(sh.y) - sw0) * smoothstep(-0.05, 0.05, sh.x) * smoothstep(1.2, 1.05, sh.x);
  // Barbels, two short whiskers each side of the mouth.
  let hp = vec2f(s * L, abs(lat));
  let wh = max(abs(hp.y - W * 0.34 - (0.03 * L - hp.x) * 0.55) - px * 0.35, max(-hp.x - 0.022 * L, hp.x - 0.03 * L));
  col = mix(col, vec3f(0.62, 0.45, 0.30), clamp(0.5 - wh / soft, 0.0, 1.0) * 0.8 * (1.0 - depth * 0.6));
  // Pectoral fins: broad translucent paddles swept back from behind the
  // head, sculling slowly.
  let sw = 0.5 + 0.25 * sin(B.y);
  let fa = normalize(vec2f(sw, 1.0));
  let fd = vec2f((s - 0.19) * L, abs(lat) - bodyHalf(0.19, W) * 0.7);
  let fx = dot(fd, fa);
  let fy = fa.x * fd.y - fa.y * fd.x;
  let Lf = L * 0.2;
  if (fx > -L * 0.02 && fx < Lf * 1.1) {
    let tt = clamp(fx / Lf, 0.0, 1.0);
    let hw = L * (0.018 + 0.05 * sqrt(tt)) * sqrt(max(0.0, 1.0 - pow(tt, 6.0)));
    let into = min(hw - abs(fy), fx + L * 0.01);
    let a = clamp(into / soft + 0.5, 0.0, 1.0);
    if (a > 0.0) {
      let rays = 1.0 - 0.12 * smoothstep(0.3, 1.0, sin(atan2(fy, fx + L * 0.03) * 40.0));
      var fc = mix(skin(B.x, 0.2, sign(lat) * 0.9, A.z, L, W), vec3f(0.92, 0.9, 0.86), 0.35 + 0.4 * tt) * rays;
      // Showa and sanke carry black at the fin root.
      fc = mix(fc, vec3f(0.04), select(0.0, 0.8, B.x > 0.5 && B.x < 2.5) * smoothstep(0.35, 0.1, tt));
      fc = mix(fc, WATER, depth * 0.5);
      col = mix(col, fc, a * (0.55 - 0.3 * tt));
    }
  }
  // Tail fin: two long soft lobes that grow out of the body and thin to
  // almost clear at their edge.
  if (s > 0.84) {
    let tw = tailHalf(s, W);
    let into = min(tw - abs(lat), (tailEnd(lat, W) - s) * L);
    let a = clamp(into / (soft * 1.5) + 0.5, 0.0, 1.0);
    if (a > 0.0) {
      let fan = lat / tw;
      let rays = 1.0 - 0.20 * smoothstep(0.2, 1.0, sin(fan * 17.0 + sin(s * 30.0) * 0.4)) * smoothstep(0.95, 1.08, s);
      let tt = smoothstep(0.90, 1.26, s);
      var fc = mix(skin(B.x, 0.95, fan, A.z, L, W), vec3f(0.94, 0.90, 0.84), 0.15 + 0.45 * tt) * rays * (0.75 + 0.35 * tt);
      fc = mix(fc, WATER, depth * 0.5);
      col = mix(col, fc, a * smoothstep(0.84, 0.93, s) * (0.88 - 0.46 * tt));
    }
  }
  // The body.
  let w = bodyHalf(s, W);
  let cov = clamp((w - max(hit.z, abs(lat))) / soft + 0.5, 0.0, 1.0) * smoothstep(1.04, 0.92, s);
  if (cov > 0.0) {
    let u = lat / max(w, 1e-5);
    var c = skin(B.x, s, u, A.z, L, W);
    // Scales: rows of arcs that overlap toward the tail, a net on every koi
    // and heavy on the scaled varieties.
    let g = vec2f(s * L, u * W * 0.92) / (W * 0.20);
    let row = floor(g.x);
    var arcs = 0.0;
    for (var i = 0; i < 2; i++) {
      let rw = row - f32(i);
      let yy = fract(g.y + 0.5 * (rw - 2.0 * floor(rw * 0.5))) - 0.5;
      let rd = length(vec2f(g.x - rw, yy * 1.5));
      arcs = max(arcs, smoothstep(0.22, 0.0, abs(rd - 1.0)) * step(0.0, g.x - rw));
    }
    let scaled = smoothstep(0.20, 0.28, s) * smoothstep(3.0, 7.0, W * 0.2 / px);
    c *= 1.0 - arcs * scaled * select(0.10, 0.30, (B.x > 4.5 && B.x < 5.5) || B.x > 6.5);
    // Rounded back: lit from the sun's side, falling into its own shade.
    let nz = sqrt(max(0.0, 1.0 - u * u));
    let head = pt(f, 0) - pt(f, 3);
    let hd = head / max(length(head), 1e-4);
    let flank = dot(vec2f(hd.y, -hd.x), normalize(SUN)) * u;
    c *= (0.34 + 0.66 * nz) * (1.0 + 0.30 * flank);
    let wet = exp(-pow((u - 0.34 * sign(flank * u + 1e-5)) / 0.20, 2.0)) * smoothstep(0.04, 0.16, s) * smoothstep(1.0, 0.7, s);
    c += vec3f(1.0, 0.97, 0.9) * wet * (0.14 + 0.42 * metal) * (0.55 + 0.45 * min(sun, 1.4));
    // Gill covers, and the brow over each eye.
    let gill = abs(length(vec2f((s - 0.08) * L, lat * 0.9)) - L * 0.135);
    c *= 1.0 - 0.30 * smoothstep(L * 0.010, 0.0, gill) * smoothstep(0.17, 0.20, s) * smoothstep(0.15, 0.5, abs(u));
    // The back fin, folded over to one side with its spines showing.
    let fs = (s - 0.34) / 0.40;
    if (fs > 0.0 && fs < 1.0) {
      let lean = 0.75 + 0.25 * sin(B.y * 0.4 + s * 9.0);
      let high = W * 0.40 * pow(1.0 - fs, 0.55) * smoothstep(0.0, 0.10, fs) * lean;
      let e1 = high - lat;
      let on = clamp(e1 / soft + 0.5, 0.0, 1.0) * smoothstep(-px, px, lat + px * 0.5);
      c *= 1.0 - 0.42 * smoothstep(W * 0.13, 0.0, -e1) * step(0.0, lat) * (1.0 - on);
      let spines = 1.0 - 0.28 * smoothstep(0.35, 1.0, cos((s * L + lat * 0.8) / (W * 0.13) * 6.28)) * smoothstep(3.0, 6.0, W * 0.13 / px);
      c = mix(c, (c * 0.80 + vec3f(0.17, 0.155, 0.135)) * spines, on * 0.62);
    }
    // Eyes sit wide on the sides of the head, half round the edge of it.
    let ep = vec2f((s - 0.085) * L, abs(lat) - bodyHalf(0.085, W) * 0.84);
    let er = W * 0.115;
    let eye = length(ep) - er;
    c *= 1.0 - 0.35 * smoothstep(er * 0.9, 0.0, eye);
    c = mix(c, vec3f(0.015, 0.014, 0.016), clamp(0.5 - eye / soft, 0.0, 1.0));
    c += vec3f(0.9) * smoothstep(er * 0.5, er * 0.1, length(ep - vec2f(er * 0.25, -er * 0.3)));
    // Nostrils.
    c *= 1.0 - 0.5 * smoothstep(W * 0.05, W * 0.02, length(vec2f((s - 0.035) * L, abs(lat) - W * 0.15)));
    // Sun through the ripples dapples the back of a shallow fish.
    c *= 1.02 + 0.34 * min(sun, 1.5) * (1.0 - depth) * view.light;
    // Depth: deeper fish sink into the green.
    c = mix(c, WATER * 1.4, depth * 0.55) * (1.0 - 0.25 * depth);
    col = mix(col, c, cov);
  }
  return col;
}

/// How much a fish's body shades the bottom.
fn fishShadow(f: i32, p: vec2f) -> f32 {
  let A = view.fishA[f];
  let L = A.x;
  let W = A.y;
  let lift = 1.0 - A.w;
  let q = p + SUN * (0.022 + 0.045 * lift);
  if (length(q - pt(f, 5)) > L * 0.85) { return 0.0; }
  let hit = spineHit(f, q);
  let soft = 0.003 + 0.02 * lift;
  let w = select(bodyHalf(hit.x, W), tailHalf(hit.x, W), hit.x > 0.9);
  let lim = tailEnd(hit.y, W);
  return smoothstep(soft, -soft, abs(hit.y) - w) * smoothstep(-0.04, 0.02, hit.x) * smoothstep(lim, lim - 0.04, hit.x) * (0.78 - 0.24 * lift);
}

const PETALS = 9.0;

/// One ring of pointed petals: distance outside the nearest one, how far
/// along it from the heart, how far across it (-1 to 1).
fn petal(q: vec2f, r0: f32, shift: f32) -> vec3f {
  let seg = 6.2831853 / PETALS;
  let a = atan2(q.y, q.x) / seg + shift;
  let th = (fract(a) - 0.5) * seg;
  // No two petals reach quite as far.
  let r = r0 * (0.86 + 0.16 * hash21(vec2f(floor(a) % PETALS, floor(r0 * 900.0) + shift * 7.0)));
  let l = length(q);
  let v = vec2f(cos(th), sin(th)) * l;
  let k = clamp(v.x / r, 0.0, 1.0);
  // Narrow at the root, fullest past the middle, then a point.
  let half_ = r * 0.27 * pow(max(sin(pow(k, 1.05) * 3.14159), 0.0), 0.80) + r * 0.004;
  return vec3f(max(abs(v.y) - half_, v.x - r), k, v.y / half_);
}

/// A floating item's outline: lily pad or ginkgo leaf. Returns signed
/// distance (negative inside) and the local position.
fn itemShape(i: i32, p: vec2f) -> vec3f {
  let A = view.itemA[i];
  let c = cos(A.z);
  let s = sin(A.z);
  let o = p - A.xy;
  let q = vec2f(c * o.x + s * o.y, -s * o.x + c * o.y);
  let r = A.w;
  if (view.itemB[i].x < 0.5) {
    // A lily pad: a disc with a narrow slit to its centre.
    var d = length(q) - r;
    let slit = max(abs(q.y) - (0.02 * r + q.x * 0.12), -q.x);
    d = max(d, -slit);
    return vec3f(d, q);
  }
  if (view.itemB[i].x > 1.5) {
    // A water lily in flower: its outline is the widest ring of petals.
    return vec3f(min(petal(q, r, 0.0).x, petal(q, r * 0.9, 0.5).x), q);
  }
  // A ginkgo leaf: a fan with a notch, on a short stem.
  let a = atan2(q.x, q.y);
  let rr = length(q);
  let rim = r * (0.95 - 0.26 * exp(-a * a * 60.0) + 0.025 * sin(a * 17.0) + 0.014 * sin(a * 41.0 + 1.0));
  var d = max(rr - rim, abs(a) - 0.85);
  let bend = q.x + 0.35 * q.y * q.y / r;
  let stem = max(abs(bend) - r * 0.030, abs(q.y + r * 0.26) - r * 0.30);
  d = min(d, stem);
  return vec3f(d, q);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = view.aspect;
  px = 1.0 / view.res.y;
  let p = vec2f(uv.x * a, 1.0 - uv.y);
  let t = view.time;
  let light = view.light;

  // The surface's slope from the ripple heights.
  let ts = 1.0 / vec2f(textureDimensions(water));
  let hx = heightAt(uv + vec2f(ts.x, 0.0)) - heightAt(uv - vec2f(ts.x, 0.0));
  let hy = heightAt(uv - vec2f(0.0, ts.y)) - heightAt(uv + vec2f(0.0, ts.y));
  let slope = vec2f(hx, hy) * 0.6;

  // The bottom: rounded river stones, weed and caustics, seen through the ripples.
  let pb = p + slope * 0.03;
  // Pebbles of mixed size and stone, each a low dome lit from the sun's side.
  let warp = vec2f(vnoise(pb * 7.0), vnoise(pb * 7.0 + 5.0)) - 0.5;
  let cellP = pb / 0.042 + warp * 0.6;
  let ci = floor(cellP);
  var f1 = 9.0;
  var f2 = 9.0;
  var id = vec2f(0.0);
  var off = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = ci + vec2f(f32(i), f32(j));
      let o = c + 0.5 + 0.8 * (vec2f(hash21(c), hash21(c + 7.0)) - 0.5) - cellP;
      let d = dot(o, o);
      if (d < f1) { f2 = f1; f1 = d; id = c; off = o; } else if (d < f2) { f2 = d; }
    }
  }
  let gap = sqrt(f2) - sqrt(f1);
  let hs = hash21(id + 3.0);
  let hv = hash21(id + 9.0);
  var stone = vec3f(0.36, 0.34, 0.3);
  if (hs < 0.25) { stone = vec3f(0.45, 0.4, 0.31); }
  else if (hs < 0.45) { stone = vec3f(0.26, 0.26, 0.25); }
  else if (hs < 0.6) { stone = vec3f(0.42, 0.32, 0.24); }
  else if (hs < 0.75) { stone = vec3f(0.5, 0.48, 0.43); }
  stone *= 0.8 + 0.35 * hv;
  stone *= 0.88 + 0.24 * vnoise(pb * 90.0 + hs * 20.0);
  // Round pebbles, each a low dome lit from the sun's side, bedded in silt.
  let rad = 0.33 + 0.12 * hash21(id + 5.0);
  let rr = sqrt(f1) / rad;
  let inside = smoothstep(1.0, 0.82, rr) * smoothstep(0.0, 0.08, gap);
  let nrm = -off / rad * 0.9;
  let lit = clamp(0.8 + dot(nrm, normalize(SUN)) * 0.7, 0.3, 1.4);
  let silt = vec3f(0.2, 0.19, 0.14) * (0.8 + 0.3 * vnoise(pb * 40.0));
  var bottom = mix(silt * 0.85, stone * lit, inside);
  // A film of algae and silt, thicker in the hollows.
  let film = smoothstep(0.35, 0.8, vnoise(pb * 4.0 + 2.0) * 0.7 + (1.0 - inside) * 0.3);
  bottom = mix(bottom, vec3f(0.16, 0.2, 0.08), film * 0.6);
  // Seen through half a metre of water: softer, greener, flatter.
  bottom = mix(bottom, vec3f(dot(bottom, vec3f(0.33))) * vec3f(0.78, 1.10, 0.95), 0.25);
  // The pond deepens in places, and the stones fade into green.
  let deep = smoothstep(0.3, 0.75, vnoise(pb * 1.4 + 11.0));
  let caus = caustics(pb / 0.12 + slope * 1.6, t) + length(slope) * 0.8;
  bottom *= (0.78 + caus * 1.75 * (1.0 - 0.45 * deep)) * vec3f(1.0, 1.03, 0.94) * (0.4 + 0.6 * light);
  bottom = mix(bottom, vec3f(0.018, 0.150, 0.135), 0.16 + 0.52 * deep);

  // Bigger stones lie among them here and there, each with its own shade.
  let big = pb / 0.135 + 0.35 * (vec2f(vnoise(pb * 5.0), vnoise(pb * 5.0 + 9.0)) - 0.5);
  let bi = floor(big);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let c = bi + vec2f(f32(i), f32(j));
      let h = hash21(c * 1.7 + 13.0);
      if (h > 0.34) { continue; }
      let o = big - c - 0.5 - 0.42 * (vec2f(hash21(c + 21.0), hash21(c + 43.0)) - 0.5);
      let ro = rot2(h * 40.0) * o * vec2f(1.0, 1.25 + h);
      let rb = 0.25 + 0.45 * h;
      let e = length(ro) / rb + 0.10 * (vnoise(pb * 28.0 + h * 90.0) - 0.5);
      let ss = length(o - normalize(SUN) * -0.10) / rb;
      bottom *= 1.0 - 0.45 * smoothstep(1.25, 0.8, ss) * (1.0 - 0.5 * deep);
      let in_ = smoothstep(1.02, 0.96, e);
      if (in_ <= 0.0) { continue; }
      let n = o / rb * 0.95;
      let up = sqrt(max(1.0 - dot(n, n) * 0.8, 0.05));
      let li = clamp(0.35 + 0.55 * up + 0.55 * dot(n, normalize(SUN)), 0.12, 1.4);
      var bc = mix(vec3f(0.36, 0.33, 0.27), vec3f(0.24, 0.25, 0.25), step(0.17, h));
      bc *= 0.70 + 0.35 * vnoise(pb * 60.0 + h * 50.0) + 0.30 * vnoise(pb * 170.0) ;
      // Moss on the shaded side, a pale vein through some.
      bc = mix(bc, vec3f(0.10, 0.16, 0.05), 0.55 * smoothstep(0.35, 0.8, vnoise(pb * 22.0 + 3.0) + 0.3 * (1.0 - li)));
      bc = mix(bc, vec3f(0.55, 0.52, 0.46), 0.6 * step(h, 0.12) * smoothstep(0.05, 0.02, abs(ro.x + 0.25 * vnoise(pb * 30.0) - 0.12)));
      bc *= li * (0.78 + caus * 1.5 * (1.0 - 0.45 * deep)) * (0.4 + 0.6 * light);
      bottom = mix(bottom, mix(bc, vec3f(0.018, 0.150, 0.135), 0.12 + 0.48 * deep), in_);
    }
  }

  // Shadows on the bottom: the fish, and what floats.
  var shade = 0.0;
  let nf = i32(view.nFish);
  for (var f = 0; f < nf; f++) { shade = max(shade, fishShadow(f, pb)); }
  let ni = i32(view.nItems);
  for (var i = 0; i < ni; i++) {
    let sh = itemShape(i, pb + SUN * 0.07);
    shade = max(shade, smoothstep(0.012, -0.012, sh.x) * 0.6);
  }
  var col = bottom * (1.0 - shade);
  col = mix(col, WATER, 0.2);

  // The koi, deepest first.
  for (var f = 0; f < nf; f++) { col = drawFish(f, p, slope, col, caus); }

  // The surface: sky and trees reflected faintly, and the sun glinting.
  // A breath of wind roughens it, so a glint breaks into sparks.
  let rough = (vec2f(vnoise(p * 60.0 + t * 0.9), vnoise(p * 60.0 - t * 0.8 + 31.0)) - 0.5) * 0.10 + (vec2f(vnoise(p * 150.0 - t * 1.3), vnoise(p * 150.0 + t * 1.1 + 17.0)) - 0.5) * 0.08;
  let n = normalize(vec3f(-slope * 3.0 + rough * (0.25 + min(length(slope) * 6.0, 1.0)), 1.0));
  let canopy = smoothstep(0.4, 0.75, vnoise(p * 2.2 + n.xy * 2.0 + 1.0)) * smoothstep(0.25, 0.95, p.y + 0.2 * sin(p.x * 2.0));
  let sky = mix(vec3f(0.55, 0.62, 0.66), vec3f(0.04, 0.06, 0.04), canopy);
  let fres = 0.03 + 0.5 * pow(1.0 - n.z, 2.0);
  col = mix(col, sky, fres);
  let H = normalize(vec3f(SUN * 0.6, 1.0) + vec3f(0.0, 0.0, 1.0));
  let glint = pow(max(dot(n, H), 0.0), 900.0) * 1.2 + pow(max(dot(n, H), 0.0), 160.0) * 0.05;
  col += vec3f(1.0, 0.96, 0.86) * glint * light * (1.0 - canopy * 0.8);

  // Floating on top: pads and leaves ride the ripples a little.
  let pf = p + slope * 0.004;
  for (var i = 0; i < ni; i++) {
    let sh = itemShape(i, pf);
    let cov = clamp(-sh.x / px + 0.5, 0.0, 1.0);
    // A dark wet line where the water meets the edge.
    col *= 1.0 - 0.25 * smoothstep(0.006, 0.0, sh.x) * (1.0 - cov);
    if (cov <= 0.0) { continue; }
    let q = sh.yz;
    let r = view.itemA[i].w;
    let sd = view.itemB[i].y;
    var c: vec3f;
    if (view.itemB[i].x < 0.5) {
      let ang = atan2(q.y, q.x);
      let rr = length(q) / r;
      let q1 = q / r;
      // Veins run out from the slit and fork; the skin puffs up between them.
      let vein = abs(fract(ang * 13.0 / 6.2831853 + 0.5) - 0.5) / 13.0 * 6.2831853 * rr;
      let fork = abs(fract(ang * 26.0 / 6.2831853) - 0.5) / 26.0 * 6.2831853 * rr;
      let ribs = max(smoothstep(0.022, 0.004, vein) * smoothstep(0.98, 0.7, rr), smoothstep(0.016, 0.003, fork) * smoothstep(0.55, 0.75, rr) * smoothstep(0.99, 0.9, rr) * 0.7);
      let puff = smoothstep(0.0, 0.10, vein) * smoothstep(0.1, 0.4, rr);
      c = mix(vec3f(0.045, 0.135, 0.035), vec3f(0.135, 0.270, 0.060), vnoise(q1 * 2.6 + sd) * 0.7 + 0.3 * vnoise(q1 * 9.0 + sd));
      c = mix(c, vec3f(0.34, 0.20, 0.055), smoothstep(0.62, 0.90, vnoise(q1 * 2.0 + sd * 3.0) * 0.7 + rr * 0.35) * 0.65);
      c *= 0.80 + 0.28 * puff;
      c = mix(c, vec3f(0.27, 0.38, 0.14), ribs * 0.55);
      // Lit from the sun's side, the rim turned up, a wet shine across it.
      let g0 = vec2f(view.itemA[i].z, 0.0);
      let wq = rot2(-g0.x) * q1;
      c *= 0.86 + 0.30 * dot(wq, normalize(SUN));
      let lip = smoothstep(0.90, 0.965, rr);
      c = mix(c, vec3f(0.20, 0.27, 0.09) * (1.0 + 0.9 * dot(wq, normalize(SUN))), lip * 0.8);
      c *= 1.0 - 0.35 * smoothstep(0.84, 0.90, rr) * smoothstep(0.96, 0.90, rr);
      c += vec3f(0.75, 0.82, 0.78) * smoothstep(0.42, 0.0, length((wq - vec2f(-0.26, 0.32)) * vec2f(1.0, 1.7))) * (0.10 + 0.16 * vnoise(wq * 14.0 + sd)) * puff * light;
      // Beads of water left on it.
      let bg = wq * 7.0 + sd;
      let bid = floor(bg);
      let bh = hash21(bid + 3.0);
      if (bh < 0.05 && rr < 0.85) {
        let bo = fract(bg) - 0.5;
        let br = 0.13 + 3.0 * bh;
        let bd = length(bo) / br;
        c *= 1.0 - 0.45 * smoothstep(1.35, 0.9, length(bo + vec2f(-0.05, 0.06)) / br) * step(1.0, bd);
        if (bd < 1.0) {
          c *= 0.75 + 0.8 * smoothstep(0.2, 1.0, bd) * smoothstep(-0.6, 0.8, dot(bo / br, vec2f(0.6, -0.7)));
          c += vec3f(1.0) * smoothstep(0.26, 0.10, length(bo / br - vec2f(-0.35, 0.42)));
        }
      }
    } else if (view.itemB[i].x > 1.5) {
      // Four rings of petals, each standing over the last and catching more sun.
      let rr = length(q) / r;
      c = vec3f(0.62, 0.20, 0.32);
      for (var k = 0; k < 5; k++) {
        let kf = f32(k);
        let size = r * array<f32, 5>(1.0, 0.9, 0.74, 0.58, 0.42)[k];
        let pe = petal(q, size, array<f32, 5>(0.0, 0.5, 0.25, 0.75, 0.1)[k]);
        c *= 1.0 - 0.38 * smoothstep(r * 0.07, 0.0, pe.x);
        let in_ = clamp(0.5 - pe.x / px, 0.0, 1.0);
        var pc = mix(vec3f(0.86, 0.30, 0.46), vec3f(0.98, 0.86, 0.88), smoothstep(0.15, 0.95, pe.y));
        // Cupped: dark down the middle, light along the edges, tip in the sun.
        pc *= 0.66 + 0.26 * pe.z * pe.z + 0.18 * pe.y + 0.06 * kf;
        pc *= 1.0 - 0.10 * smoothstep(0.6, 1.0, cos(pe.z * 14.0)) * (1.0 - pe.y);
        pc *= 0.86 + 0.24 * dot(normalize(q + vec2f(1e-5)), rot2(view.itemA[i].z) * normalize(SUN));
        c = mix(c, pc, in_);
      }
      let st = atan2(q.y, q.x);
      let tuft = 0.17 + 0.05 * sin(st * 13.0) + 0.02 * sin(st * 29.0);
      c = mix(c, mix(vec3f(0.98, 0.72, 0.10), vec3f(0.62, 0.34, 0.03), smoothstep(0.02, tuft, rr) * (0.6 + 0.4 * sin(st * 26.0))), smoothstep(tuft + 0.02, tuft - 0.02, rr));
      c *= 0.55 + 0.45 * light;
    } else {
      let ang = atan2(q.x, q.y);
      let fine = smoothstep(2.0, 5.0, r / px / 26.0);
      let veins = 1.0 - 0.22 * (0.5 + 0.5 * sin(ang * 46.0)) * fine;
      c = mix(vec3f(0.95, 0.72, 0.12), vec3f(0.85, 0.5, 0.08), vnoise(q / r * 3.0 + sd)) * veins;
      // One lobe curls up into the sun, the other away from it.
      c *= 0.80 + 0.20 * smoothstep(0.0, r, length(q)) + 0.24 * sin(ang * 2.2 + sd);
      c = mix(c, vec3f(0.62, 0.62, 0.12), 0.45 * smoothstep(0.7, 0.2, length(q) / r));
    }
    col = mix(col, c, cov);
  }
  // Food pellets.
  for (var i = 0; i < 8; i++) {
    let fd = view.food[i];
    if (fd.w < 0.5) { continue; }
    let d = length(pf - fd.xy) - 0.0042 * fd.z;
    let cov = clamp(-d / px + 0.5, 0.0, 1.0);
    let hl = smoothstep(0.003, 0.0, length(pf - fd.xy + vec2f(0.0012, -0.0012)));
    col = mix(col, vec3f(0.36, 0.22, 0.1) + vec3f(0.3) * hl, cov);
  }

  // A soft vignette, and dither.
  col *= 1.0 - 0.35 * smoothstep(0.3, 0.9, length((uv - 0.5) * vec2f(1.0, 1.1)) * 1.25);
  col = 1.0 - exp(-col * 1.55 - col * col * 0.5);
  col = pow(col, vec3f(0.95));
  col += (hash21(uv * view.res) - 0.5) / 255.0;
  return vec4f(col, 1.0);
}

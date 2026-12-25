// Paper painted with gouache, cut with scissors and laid out on a wall. Under
// everything, big plain sheets make a patchwork of colour. On them lie the
// cut-outs: branching weeds, oak leaves, flowers and suns. Every piece of
// paper is slightly buckled, so its edge stands off what lies below by an
// uneven hair, and light raking in from the upper left finds the brush
// marks, the white core at the cut and the shadow under each edge.
import { dither, hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cfg: vec4f,                  // pieces, shadow strength, grain, sheets
  a: array<vec4f, 20>,         // centre x, y (board), size, turn
  b: array<vec4f, 20>,         // kind, lobes, body, colour
  c: array<vec4f, 20>,         // lift 0..1, seed, scale 0..1, reach of a lobe
  s: array<vec4f, 9>,          // sheets: centre x, y, half size
  k: array<vec4f, 9>,          // turn, colour, seed, unused
}
@group(0) @binding(0) var<uniform> view: View;

fn pigment(i: i32) -> vec3f {
  var p = array<vec3f, 14>(
    vec3f(0.030, 0.085, 0.42),   // 0 ultramarine
    vec3f(0.72, 0.060, 0.030),   // 1 vermilion
    vec3f(0.90, 0.56, 0.035),    // 2 cadmium yellow
    vec3f(0.80, 0.25, 0.36),     // 3 rose
    vec3f(0.035, 0.24, 0.105),   // 4 leaf
    vec3f(0.018, 0.018, 0.022),  // 5 black
    vec3f(0.84, 0.25, 0.030),    // 6 orange
    vec3f(0.90, 0.875, 0.81),    // 7 white
    vec3f(0.29, 0.50, 0.66),     // 8 sky
    vec3f(0.52, 0.36, 0.60),     // 9 lilac
    vec3f(0.40, 0.55, 0.33),     // 10 sage
    vec3f(0.76, 0.50, 0.22),     // 11 ochre
    vec3f(0.86, 0.52, 0.44),     // 12 blush
    vec3f(0.79, 0.735, 0.625),   // 13 cream
  );
  return p[clamp(i, 0, 13)];
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn round2(d1: f32, d2: f32, k: f32) -> f32 {
  let h = max(k - abs(d1 - d2), 0.0) / k;
  return min(d1, d2) - h * h * k * 0.25;
}

fn limb(p: vec2f, a: vec2f, b: vec2f, r0: f32, r1: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(r0, r1, h);
}

/// One finger of a leaf: narrow where it leaves the stem, fullest past the
/// middle and drawn to a point the way scissors leave it.
fn finger(p: vec2f, a: vec2f, b: vec2f, w: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - w * (0.62 + 1.05 * h - 1.42 * h * h * h);
}

/// Paper cut with real scissors runs in short straight snips, so this noise is
/// left with its corners in.
fn snip(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), f.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), f.x), f.y) - 0.5;
}

/// A weed or an oak leaf: a stem with fingers off both sides, longest in the
/// middle, each drawn to a point. Kept in step with the hit test.
fn weed(q: vec2f, n: f32, body: f32, fat: f32, seed: f32) -> f32 {
  let bend = 0.10 * sin(q.y * 2.2 + seed * 20.0);
  let p = vec2f(q.x - bend, q.y);
  var d = min(limb(p, vec2f(0.0, -0.95), vec2f(0.0, 0.62), body * 0.5, body * 0.9), finger(p, vec2f(0.0, 0.40), vec2f(0.0, 1.02), max(body, fat)));
  let sg = select(-1.0, 1.0, p.x > 0.0);
  let gap = 1.45 / n;
  // Fingers rise as they leave the stem, so look lower down for their roots.
  let at = floor((p.y - 0.62 * abs(p.x) + 0.72) / gap);
  for (var j = -2; j <= 2; j++) {
    let i = at + f32(j);
    if (i < 0.0 || i > n - 0.5) { continue; }
    let y = -0.72 + (i + 0.5 + 0.18 * sg) * gap;
    let wave = 0.5 + 0.5 * sin(i * 2.4 + sg * 1.7 + seed * 37.0);
    let long = (0.30 + 0.42 * sin(3.14159 * clamp((y + 0.95) / 1.75, 0.0, 1.0))) * (0.72 + 0.4 * wave);
    let tip = vec2f(sg * long, y + long * (0.50 + 0.25 * wave));
    d = round2(d, finger(p, vec2f(0.0, y), tip, fat * (0.95 + 0.25 * wave)), 0.018);
  }
  return d;
}

/// A flower or a sun: r(angle) with lobes of uneven length.
fn bloom(q: vec2f, n: f32, body: f32, deep: f32, seed: f32) -> f32 {
  let th = atan2(q.y, q.x);
  let lobe = pow(sqrt(pow(cos(n * th * 0.5), 2.0) + 0.012), 0.75);
  let wob = sin(th * 2.0 + seed * 31.0) * 0.5 + sin(th * 3.0 - seed * 17.0) * 0.35;
  let r = body + deep * lobe * (1.0 + 0.22 * wob);
  return (length(q) - r) * 0.62;
}

/// Signed distance to piece i at x, in board units. The scissors never run
/// quite true, so a slow and a quick wobble ride on the outline.
fn piece(x: vec2f, i: i32) -> f32 {
  let A = view.a[i];
  let B = view.b[i];
  let C = view.c[i];
  let size = max(A.z * C.z * (1.0 + 0.085 * C.x), 1e-4);
  let d = x - A.xy;
  let cs = cos(A.w);
  let sn = sin(A.w);
  let q = vec2f(cs * d.x + sn * d.y, -sn * d.x + cs * d.y) / size;
  let rag = (vnoise(q * 5.0 + C.y * 50.0) - 0.5) * 0.026 + snip(q * 8.0 + C.y * 90.0) * 0.030;
  if (B.x < 0.5) { return (weed(q, B.y, B.z, C.w, C.y) - rag) * size; }
  return (bloom(q, B.y, B.z, C.w, C.y) - rag) * size;
}

fn sheet(x: vec2f, i: i32) -> f32 {
  let S = view.s[i];
  let K = view.k[i];
  let d = x - S.xy;
  let cs = cos(K.x);
  let sn = sin(K.x);
  let q = vec2f(cs * d.x + sn * d.y, -sn * d.x + cs * d.y);
  let rag = (vnoise(q * 9.0 + K.z * 60.0) - 0.5) * 0.007 + (vnoise(q * 60.0 + K.z * 9.0) - 0.5) * 0.0012;
  let e = abs(q) - S.zw - rag;
  return length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0);
}

/// Gouache on paper, lit from the upper left: colour that lies unevenly, and
/// ridges left by a broad brush that catch the raking light.
fn painted(x: vec2f, colour: i32, seed: f32, grain: f32) -> vec3f {
  var p = pigment(colour);
  let ang = seed * 6.283 + 0.35 * (vnoise(x * 2.2 + seed * 70.0) - 0.5);
  let bd = vec2f(cos(ang), sin(ang));
  let u = dot(x, bd);
  let v = dot(x, vec2f(-bd.y, bd.x));
  let lane = vnoise(vec2f(u * 1.6, v * 13.0) + seed * 31.0);
  let hair = vnoise(vec2f(u * 5.0, v * 120.0) + seed * 57.0);
  let hair2 = vnoise(vec2f(u * 5.0, (v + 0.0035) * 120.0) + seed * 57.0);
  let pool = vnoise(x * 5.0 + seed * 13.0);
  let bright = dot(p, vec3f(0.3, 0.55, 0.15));
  // Thin paint lets the paper through; thick paint is deeper.
  let thin = grain * (0.22 * (lane - 0.5) + 0.12 * (hair - 0.5) + 0.16 * (pool - 0.5));
  p = select(p * (1.0 - thin), mix(p, vec3f(0.62, 0.60, 0.55), thin * 0.55 + 0.02), thin > 0.0);
  let rake = (hair - hair2) * dot(vec2f(-bd.y, bd.x), vec2f(-0.6, 0.8));
  p *= 1.0 + grain * 0.32 * rake;
  let tooth = vnoise(x * 480.0 + seed) - 0.5;
  p *= 1.0 + grain * 0.12 * tooth;
  // Matt paint still has a breath of sheen.
  return p + 0.012 * grain * max(rake, 0.0) * (1.0 - bright);
}

/// The shade a paper edge throws, for a point sd outside its shifted outline.
fn thrown(sd: f32, blur: f32) -> f32 {
  return 1.0 - smoothstep(-blur, blur, sd);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let grain = view.cfg.z;
  let sh = view.cfg.y;
  let toSun = normalize(vec2f(-0.62, 0.78));
  let umbra = vec3f(0.72, 0.68, 0.58);

  // The wall sheet: cream paper.
  var col = pigment(13);
  let fib = vnoise(x * vec2f(26.0, 210.0)) * 0.5 + vnoise(x * vec2f(230.0, 34.0)) * 0.5;
  col *= 1.0 + grain * (0.075 * (fib - 0.5) + 0.07 * (vnoise(x * 460.0) - 0.5));
  col *= 0.985 + 0.04 * vnoise(x * 2.4 + 5.0);
  // Big sheets.
  let ns = i32(view.cfg.w);
  for (var i = 0; i < 9; i++) {
    if (i >= ns) { break; }
    let K = view.k[i];
    let up = 0.0022 + 0.0055 * vnoise(x * 4.0 + K.z * 33.0);
    let ds = sheet(x + toSun * up * 1.5, i);
    col *= 1.0 - umbra * sh * (0.52 * thrown(ds, up * 0.9) + 0.13 * thrown(ds, 0.022));
    let d = sheet(x, i);
    let cover = 1.0 - smoothstep(-0.7 * px, 0.7 * px, d);
    if (cover > 0.0) {
      var p = painted(x, i32(K.y), K.z, grain);
      let buckle = vnoise(x * 3.1 + K.z * 21.0) - vnoise((x + toSun * 0.035) * 3.1 + K.z * 21.0);
      p *= 1.0 + 0.34 * buckle;
      if (d > -0.016) {
        let e = 0.003;
        let g = normalize(vec2f(sheet(x + vec2f(e, 0.0), i) - d, sheet(x + vec2f(0.0, e), i) - d) + vec2f(1e-6, 0.0));
        let face = dot(g, toSun);
        // The edge curls up a touch: bright where it leans to the light.
        p *= 1.0 - 0.18 * face * smoothstep(-0.016, 0.0, d);
        let core = smoothstep(-max(1.6 * px, 0.0016), -0.2 * px, d);
        p = mix(p, vec3f(0.86, 0.83, 0.77) * (0.62 + 0.42 * face), core * (0.35 + 0.4 * max(face, 0.0)));
      }
      col = mix(col, p, cover);
    }
  }

  // Cut-outs, in the order they were laid.
  let n = i32(view.cfg.x);
  for (var i = 0; i < 20; i++) {
    if (i >= n) { break; }
    let C = view.c[i];
    if (C.z < 0.01) { continue; }
    let A = view.a[i];
    let lift = C.x;
    let off = 0.105 * lift;
    let far = A.z * C.z * 1.22 + 0.03;
    let away = x - A.xy;
    if (length(away) > far + off + 0.03) { continue; }
    let up = 0.0026 + 0.0085 * pow(vnoise(x * 6.5 + C.y * 43.0), 2.0);
    let ds = piece(x + toSun * (up * 1.6 + off), i);
    let near = thrown(ds, up * 0.9 + 0.040 * lift) * (0.60 - 0.20 * lift);
    let wide = thrown(ds + 0.004, 0.024 + 0.04 * lift) * 0.16;
    col *= 1.0 - umbra * min(sh * (near + wide), 1.0);

    let d = piece(x, i);
    let cover = 1.0 - smoothstep(-0.7 * px, 0.7 * px, d);
    if (cover > 0.0) {
      let cs = cos(A.w);
      let sn = sin(A.w);
      let own = vec2f(cs * away.x + sn * away.y, -sn * away.x + cs * away.y);
      var p = painted(own, i32(view.b[i].w), C.y, grain);
      let buckle = vnoise(own * 6.0 + C.y * 21.0) - vnoise((own + vec2f(cs * toSun.x + sn * toSun.y, -sn * toSun.x + cs * toSun.y) * 0.03) * 6.0 + C.y * 21.0);
      p *= 1.0 + 0.18 * buckle;
      if (d > -0.004) {
        let e = 0.0025;
        let g = normalize(vec2f(piece(x + vec2f(e, 0.0), i) - d, piece(x + vec2f(0.0, e), i) - d) + vec2f(1e-6, 0.0));
        let face = dot(g, toSun);
        p *= 1.0 - (0.20 + 0.15 * lift) * face * smoothstep(-0.004, 0.0, d);
        let core = smoothstep(-max(1.3 * px, 0.0011), -0.2 * px, d);
        p = mix(p, vec3f(0.88, 0.85, 0.79) * (0.60 + 0.45 * face), core * (0.35 + 0.45 * max(face, 0.0)));
      }
      p *= 1.0 + 0.10 * lift;
      col = mix(col, p, cover);
    }
  }

  // Daylight from the upper left, falling off across the wall.
  let fall = length(x - vec2f(0.12 * view.aspect, 1.12));
  col *= mix(vec3f(1.16, 1.12, 1.04), vec3f(0.84, 0.85, 0.88), smoothstep(0.1, 1.9, fall));
  col = pow(clamp(col, vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2));
  return vec4f(col + dither(uv, view.res), 1.0);
}

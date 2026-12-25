// Ferro: a pool of black ferrofluid on a sheet of yellow lacquer. Where the
// magnet's field is strong enough the surface breaks into spikes that lean out
// along the field, the way real ferrofluid does; the pool drags after the
// magnet and stretches, and the lacquer carries all of it upside down.
import { hash21, filmic, dither } from "../../shaders/common.wgsl";

struct Params {
  res: vec2f,
  magnet: vec2f,
  pool: vec2f,
  time: f32,
  field: f32,
  spikes: f32,
  pull: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

/// Nothing in the scene stands taller than this.
const TOP: f32 = 0.235;
/// How steeply the camera looks down, in radians.
const PITCH: f32 = 0.66;

fn smin(a: f32, b: f32, k: f32) -> f32 {
  let h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

fn wrap(p: vec2f, r: vec2f) -> vec2f {
  return p - r * floor(p / r);
}

/// Centre of the hexagonal cell holding p, on a lattice of unit spacing.
fn hexCentre(p: vec2f) -> vec2f {
  let r = vec2f(1.0, 1.7320508);
  let h = r * 0.5;
  let a = wrap(p, r) - h;
  let b = wrap(p - h, r) - h;
  return select(p - b, p - a, dot(a, a) < dot(b, b));
}

/// Tapered capsule from a (radius ra) to b (radius rb).
fn taper(p: vec2f, a: vec2f, b: vec2f, ra: f32, rb: f32) -> f32 {
  let pa = p - a;
  let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

/// Signed distance to the edge of the fluid: negative inside.
fn fluid(p: vec2f) -> f32 {
  let m = params.magnet;
  let c = params.pool;
  // A slow breathing wobble, so the edge never looks cut from paper.
  let a = atan2(p.y - c.y, p.x - c.x);
  let wob = 0.012 * sin(a * 3.0 + params.time * 0.5) + 0.007 * sin(a * 5.0 - params.time * 0.4 + 1.0) + 0.004 * sin(a * 9.0 + 2.0);
  let body = length(p - c) - 0.27 - wob;
  // The fluid reaches for the magnet: a tapering arm from the pool to it.
  let arm = taper(p, c, m, 0.16, 0.11);
  return smin(body, arm, 0.09);
}

/// Field strength of the magnet below the plinth.
fn fieldAt(p: vec2f) -> f32 {
  let d = p - params.magnet;
  return params.field * exp(-dot(d, d) / 0.074);
}

/// Height of the fluid surface, 0 on the table.
fn height(p: vec2f) -> f32 {
  let f = fluid(p);
  if (f > 0.0) { return 0.0; }
  // A round, heavy lip at the edge, then a low dome. It only follows the edge
  // closely beside it, so no crease of the outline ever shows further in.
  let x = clamp(-f / 0.075, 0.0, 1.0);
  let dc = p - params.pool;
  let base = 0.030 * sqrt(1.0 - (1.0 - x) * (1.0 - x)) + 0.026 * x * exp(-dot(dc, dc) / 0.06);
  let here = fieldAt(p);
  let heap = 0.050 * here * smoothstep(0.0, -0.09, f);
  // Spikes stand on a hexagonal lattice. Each grows only where the field at
  // its foot passes the critical strength, which is how real ferrofluid
  // decides between a smooth surface and spikes.
  let cells = 15.5 * params.spikes;
  // The lattice is carried by the pool and turns slowly under the magnet.
  let turn = params.time * 0.05;
  let cs = vec2f(cos(turn), sin(turn));
  let rel = p - params.magnet;
  let q = vec2f(cs.x * rel.x + cs.y * rel.y, -cs.y * rel.x + cs.x * rel.y) * cells;
  let c = hexCentre(q + vec2f(0.5, 0.866)) - vec2f(0.5, 0.866);
  let back = c / cells;
  let foot = params.magnet + vec2f(cs.x * back.x - cs.y * back.y, cs.y * back.x + cs.x * back.y);
  let strong = fieldAt(foot) * (0.94 + 0.12 * hash21(round(c * 2.0) + 7.0));
  let up = smoothstep(0.14, 0.74, strong);
  // Below a certain strength a spike is only a swelling, never a pimple.
  let grow = up * mix(0.35, 1.0, up);
  let inside = smoothstep(-0.005, -0.060, fluid(foot));
  // A concave cone: wide skirt that melts into its neighbours, needle tip.
  let d = clamp(length(q - c) * mix(1.70, 1.88, up), 0.0, 1.0);
  // The very tip is a small round bead, as surface tension leaves it.
  let k = 1.0 - min(sqrt(d * d + 0.0020), 1.0);
  let cone = k * k * (0.62 + 0.38 * k * k * k) ;
  let live = 1.0 + 0.05 * sin(params.time * 5.0 + c.x * 3.0 + c.y * 5.0) * grow;
  return base + heap + (0.055 + 0.090 * strong) / sqrt(params.spikes) * grow * inside * cone * live;
}

/// How far a point stands under the fluid. Spikes lean out along the field, so
/// the higher up you look the further out they have moved.
fn under(p: vec3f) -> f32 {
  let rel = p.xy - params.magnet;
  let away = rel * (1.0 - 0.55 * dot(rel, rel) * 8.0);
  return height(p.xy - away * p.z * 1.65 * clamp(params.field, 0.0, 1.5)) - p.z;
}

/// The yellow lacquer under a lamp, without anything on it.
fn table(p: vec2f) -> vec3f {
  let lamp = exp(-dot(p - vec2f(0.05, 0.25), p - vec2f(0.05, 0.25)) * 0.75);
  return mix(vec3f(0.62, 0.225, 0.004), vec3f(1.00, 0.52, 0.018), lamp) * (0.62 + 0.62 * lamp);
}

/// A soft-edged lamp in direction space.
fn panel(w: vec2f, half: vec2f, edge: f32) -> f32 {
  let q = abs(w) - half;
  return smoothstep(edge, -edge, q.x) * smoothstep(edge, -edge, q.y);
}

/// The studio a black mirror sees: a dark room with one large ribbed softbox
/// overhead, a cool strip to the left, a thin one behind, and the table.
fn env(at: vec3f, r: vec3f, rough: f32) -> vec3f {
  // Two tall strips stand on the table itself, so they and their own mirror
  // image run the whole height of every spike.
  let bearing = atan2(r.y, r.x);
  let strips = vec3f(0.70, 0.86, 1.0) * panel(vec2f(abs(bearing) - 2.72, abs(r.z) - 0.35), vec2f(0.17, 0.42), 0.09 + rough) * 1.9 +
    vec3f(1.0, 0.92, 0.80) * panel(vec2f(bearing + 0.62, abs(r.z) - 0.30), vec2f(0.100, 0.42), 0.085 + rough) * 1.5;
  if (r.z < 0.0) {
    let hit = at.xy + r.xy * (at.z / max(-r.z, 0.03));
    return table(hit) * 0.27 * (0.25 + 0.75 * smoothstep(-0.05, 0.12, fluid(hit))) + strips * 0.8;
  }
  var c = mix(vec3f(0.24, 0.105, 0.010), vec3f(0.008, 0.008, 0.012), smoothstep(-0.02, 0.22, r.z));
  let w = r.xy / max(r.z, 0.05);
  let main = w - vec2f(-0.35, 1.05);
  // Its diffuser is brightest over the bulbs and dies away toward the frame.
  let hot = main * vec2f(1.7, 2.6) - vec2f(0.20, 0.42);
  let bulb = 0.02 + 1.30 * exp(-dot(hot, hot) * 2.4);
  let rib = 0.55 + 0.45 * smoothstep(0.02, 0.10 + rough, abs(fract(main.x * 1.92) - 0.5));
  c += vec3f(1.0, 0.97, 0.92) * panel(main, vec2f(0.62, 0.40), 0.40 + rough) * rib * bulb * 3.8;
  // A long tube on the near side, and the grey of the ceiling between, so the
  // low black flanks have something to show.
  c += vec3f(0.80, 0.90, 1.0) * panel(w - vec2f(0.15, -0.62), vec2f(1.15, 0.030), 0.055 + rough) * 1.5 * (0.35 + 0.65 * exp(-(w.x - 0.55) * (w.x - 0.55) * 1.6));
  c += vec3f(0.115, 0.108, 0.100) * exp(-dot(w - vec2f(0.1, 0.1), w - vec2f(0.1, 0.1)) * 1.1);
  return c + strips;
}

/// Follow a ray down to the fluid. Returns the distance, or -1.
fn seek(ro: vec3f, rd: vec3f, near: f32, far: f32, steps: i32) -> f32 {
  var d = near;
  var last = near;
  for (var i = 0; i < steps; i++) {
    let gap = -under(ro + rd * d);
    // Brushing past within a hair is a touch, or thin tips break into dots.
    if (gap < select(0.0, 0.0024, ro.z + rd.z * d > 0.014)) {
      var lo = last;
      var hi = d;
      for (var j = 0; j < 6; j++) {
        let m = 0.5 * (lo + hi);
        if (under(ro + rd * m) > 0.0) { hi = m; } else { lo = m; }
      }
      return hi;
    }
    last = d;
    d += clamp(gap * 0.20, 0.0016, 0.045);
    if (d > far) { break; }
  }
  return -1.0;
}

fn skin(pos: vec3f, rd: vec3f, px: f32) -> vec3f {
  let e = 1.1 * px;
  let n = normalize(-vec3f(
    under(pos + vec3f(e, 0.0, 0.0)) - under(pos - vec3f(e, 0.0, 0.0)),
    under(pos + vec3f(0.0, e, 0.0)) - under(pos - vec3f(0.0, e, 0.0)),
    -2.0 * e));
  let r = reflect(rd, n);
  // Where the surface turns fast a pixel sees a wide patch of the room.
  let wide = normalize(-vec3f(
    under(pos + vec3f(4.0 * e, 0.0, 0.0)) - under(pos - vec3f(4.0 * e, 0.0, 0.0)),
    under(pos + vec3f(0.0, 4.0 * e, 0.0)) - under(pos - vec3f(0.0, 4.0 * e, 0.0)),
    -8.0 * e));
  let rough = clamp((1.0 - dot(n, wide)) * 0.9, 0.0, 0.5);
  let fres = 0.055 + 0.945 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
  // Down between the spikes the neighbours shut out most of the room.
  let tall = height(pos.xy);
  let open = mix(1.0, smoothstep(0.02, 0.13, pos.z + 0.05 * (1.0 - fieldAt(pos.xy))), smoothstep(0.15, 0.5, fieldAt(pos.xy)));
  let see = env(pos, r, rough) * mix(0.30, 1.0, open);
  // Thin oil on the skin lends the glints a breath of blue and rust.
  let oil = mix(vec3f(1.0, 0.93, 0.86), vec3f(0.86, 0.95, 1.0), smoothstep(0.2, 0.8, n.x * 0.5 + 0.5 + 0.2 * sin(tall * 90.0)));
  return vec3f(0.0035, 0.0035, 0.005) + see * oil * (fres * 1.05 + 0.040);
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let aspect = params.res.x / max(params.res.y, 1.0);
  // Narrow screens pull the camera back, so the pool still fits across them.
  let zoom = clamp(aspect / 0.98, 0.68, 1.42);
  let px = 1.0 / (params.res.y * zoom);
  let sa = sin(PITCH);
  let ca = cos(PITCH);
  // A long lens looking down at the table.
  let rd = normalize(vec3f(0.0, ca, -sa));
  let up = vec3f(0.0, sa, ca);

  var sum = vec3f(0.0);
  let s0 = vec2f((uv.x - 0.5) * aspect, 0.5 - uv.y) / zoom;
  let g0 = vec2f(s0.x, s0.y / sa + 0.04);
  // Only the fluid needs more than one look per pixel.
  let busy = min(fluid(g0), min(fluid(g0 - vec2f(0.0, TOP * ca / sa)), fluid(g0 - vec2f(0.0, 0.5 * TOP * ca / sa)))) < 0.10;
  let count = select(1, 2, busy);
  for (var k = 0; k < count; k++) {
    let jit = select(vec2f(0.0), vec2f(f32(k) * 2.0 - 1.0) * vec2f(0.25, 0.27), busy);
    let s = s0 + jit * px;
    let ground = vec3f(s.x, s.y / sa + 0.04, 0.0);
    let ro = ground - rd * (TOP / sa);
    var hit = -1.0;
    if (busy) { hit = seek(ro, rd, 0.0, TOP / sa, 96); }
    if (hit >= 0.0 && ro.z + rd.z * hit > 0.0008) {
      // Averaged as the eye will see it, so one bright look cannot win the pixel.
      let c = skin(ro + rd * hit, rd, px);
      sum += c / (1.0 + max(c.r, max(c.g, c.b)));
      continue;
    }
    // The lacquer: lit pigment under a clear coat.
    var col = table(ground.xy);
    let f = fluid(ground.xy);
    // Shade: tight where the pool touches down, wide and warm away from the lamp.
    let lee = fluid(ground.xy + vec2f(-0.045, 0.060));
    col *= mix(vec3f(1.0), vec3f(0.30, 0.24, 0.20), 0.80 * smoothstep(0.085, -0.10, lee));
    col *= mix(vec3f(1.0), vec3f(0.05, 0.04, 0.04), smoothstep(0.011, -0.001, f));
    // The clear coat mirrors the pool standing on it, then the room.
    let orange = (vnoise(ground.xy * 70.0) - 0.5) * 0.010;
    let mr = normalize(vec3f(orange, ca, sa + orange));
    let fres = 0.045 + 0.955 * pow(1.0 - sa, 3.4);
    var seen = vec3f(0.020, 0.018, 0.018) + vec3f(1.0, 0.95, 0.88) * panel(ground.xy - vec2f(-0.62, 0.62), vec2f(0.40, 0.10), 0.34) * 1.0;
    let behind = smoothstep(0.10, 0.0, fluid(ground.xy + mr.xy * 0.09));
    seen = mix(seen, vec3f(0.012), behind);
    col *= 1.0 - 0.26 * behind;
    col = mix(col, seen, fres);
    sum += col / (1.0 + max(col.r, max(col.g, col.b)));
  }
  var col = sum / f32(count);
  col /= max(1.0 - max(col.r, max(col.g, col.b)), 0.05);
  col = filmic(col * 1.05);
  col = pow(col, vec3f(1.0 / 1.5));
  col *= 1.0 - 0.34 * smoothstep(0.45, 1.05, length((uv - 0.5) * vec2f(1.1, 1.0)));
  return vec4f(col + dither(uv, params.res), 1.0);
}

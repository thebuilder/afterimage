// One silk thread as a ribbon that is shaded round, like a fine cord. Depth
// decides which thread lies on top; the present pass adds the shadows.
import { simplex2d } from "@vgpu/wgsl-std/noise/simplex";
import { hash11 } from "../../shaders/common.wgsl";

struct View {
  aspect: f32,
  time: f32,
  points: u32,
  width: f32,
  hand: vec2f,
  pulse: f32,
  sheen: f32,
}

@group(0) @binding(0) var<storage, read> points: array<vec4f>;
@group(0) @binding(1) var<uniform> view: View;

struct Out {
  @builtin(position) position: vec4f,
  /// Across the thread -1..1, along it 0..1, how high it lies, its own number.
  @location(0) at: vec4f,
  @location(1) dye: vec3f,
  @location(2) dir: vec2f,
}

/// Dye lots. Neighbouring threads take neighbouring colours, so the cloth has
/// rivers of colour, with strays of the others run through them.
fn dyeAt(x: f32) -> vec3f {
  let c = array<vec3f, 7>(
    vec3f(0.018, 0.050, 0.140),
    vec3f(0.010, 0.170, 0.230),
    vec3f(0.035, 0.360, 0.330),
    vec3f(0.900, 0.740, 0.500),
    vec3f(0.930, 0.420, 0.060),
    vec3f(0.780, 0.075, 0.030),
    vec3f(0.250, 0.012, 0.070),
  );
  let f = clamp(x, 0.0, 0.9999) * 6.0;
  let i = i32(f);
  return mix(c[i], c[i + 1], smoothstep(0.25, 0.75, fract(f)));
}

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let fi = f32(i);
  let k = min(v / 2u, view.points - 1u);
  let side = f32(v % 2u) * 2.0 - 1.0;
  let node = points[i * view.points + k];
  let first = points[i * view.points].xy;
  let r1 = hash11(fi * 0.0131 + 1.0);
  let r2 = hash11(fi * 0.0271 + 4.0);
  let along = f32(k) / f32(view.points - 1u);

  // Thread ends taper and sink under their neighbours.
  let end = smoothstep(0.0, 0.10, along) * smoothstep(1.0, 0.86, along);
  let thick = view.width * mix(0.45, 1.35, r1 * r1) * sqrt(end);
  let normal = vec2f(-node.w, node.z);
  let p = node.xy + normal * side * thick;

  let river = simplex2d(first * 0.55 + vec2f(2.0, 9.0)) * 0.5 + 0.5;
  let high = clamp(0.25 + 0.42 * river + 0.36 * (r2 - 0.5) - 0.30 * (1.0 - end), 0.02, 0.98);

  var out: Out;
  out.position = vec4f(p.x / view.aspect, p.y, 1.0 - high, 1.0);
  out.at = vec4f(side, along, high, r1);
  let lot = simplex2d(first * 0.42 + vec2f(-4.0, 1.0)) * 0.62 + 0.5;
  let stray = select((r2 - 0.5) * 0.16, (r1 - 0.5) * 1.1, fract(r2 * 7.3) > 0.90);
  out.dye = dyeAt(lot + stray) * (0.72 + 0.56 * fract(r1 * 13.7));
  out.dir = node.zw;
  return out;
}

@fragment
fn fs_main(in: Out) -> @location(0) vec4f {
  let u = in.at.x;
  let t = normalize(in.dir);
  let across = vec2f(-t.y, t.x);
  let n = vec3f(across * u * 0.92, sqrt(max(1.0 - u * u * 0.85, 0.05)));
  let key = normalize(vec3f(-0.50, 0.62, 0.60));
  let dif = max(dot(n, key), 0.0);

  // Silk shines in bands: brightest where the thread lies square to the light,
  // whatever the light's height, so the sheen slides as the current turns.
  let h = normalize(key + vec3f(0.0, 0.0, 1.0));
  let along = dot(vec3f(t, 0.0), h);
  let band = pow(max(1.0 - along * along, 0.0), 22.0);
  let glint = pow(max(dot(n, h), 0.0), 9.0);

  // Two plies wound round each other, seen only close up.
  let ply = 0.88 + 0.12 * sin(in.at.y * 520.0 + u * 2.6);
  var col = in.dye * (0.16 + 0.95 * dif) * ply;
  col += (in.dye * 0.9 + vec3f(0.16, 0.15, 0.13)) * band * glint * 1.15 * view.sheen;

  // A light that runs down some of the threads: the current itself, passing.
  let own = fract(in.at.w * 91.7);
  let run = fract(in.at.y - view.time * (0.16 + 0.12 * own) + own * 7.0);
  let lit = step(0.80, fract(in.at.w * 37.3)) * exp(-run * 11.0) * smoothstep(0.0, 0.015, run);
  col += (in.dye * 1.6 + vec3f(0.55, 0.40, 0.22)) * lit * view.pulse * glint;

  // Low threads are in the shade of the pile.
  col *= 0.30 + 0.85 * smoothstep(0.05, 0.75, in.at.z);
  return vec4f(sqrt(col / (1.0 + col * 0.35)), in.at.z);
}

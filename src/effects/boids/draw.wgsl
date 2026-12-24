// Starlings, built from vertex_index alone: a slim body and two wings that beat
// and roll, so the flock darkens where its birds turn broadside.
import { hash11 } from "../../shaders/common.wgsl";

struct Bird { pos: vec4f, vel: vec4f }

struct View {
  aspect: f32,
  /// Distance from the eye to the middle of the flock, in screen half-heights.
  far: f32,
  zoom: f32,
  time: f32,
  /// Birds drawn for each simulated one, and half a wingspan.
  company: f32,
  size: f32,
  /// Middle of the flock, which the sweep below bends it round.
  roost: vec2f,
}

/// The crowd as the eye finds it: drawn out sideways, pinched and swollen along
/// its length, and bent like a sheet in slow wind. pipeline.ts holds the same
/// sum backwards, so the falcon opens the flock where it is seen.
fn sweep(p: vec3f) -> vec3f {
  let x = p.x - view.roost.x;
  let girth = 0.60 + 0.30 * sin(x * 2.2 + view.time * 0.23);
  let bend = 0.17 * sin(x * 1.7 - view.time * 0.19 + 0.6) + 0.06 * sin(x * 3.9 + view.time * 0.31);
  return vec3f(view.roost.x + x * 1.42, view.roost.y + (p.y - view.roost.y) * girth + bend, p.z);
}

@group(0) @binding(0) var<storage, read> birds: array<Bird>;
@group(0) @binding(1) var<uniform> view: View;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) shade: vec2f,
}

/// x along the body, y out along a wing, z up. Body first, then half a wing in
/// two triangles; the other wing mirrors it.
const BODY = array<vec3f, 6>(
  vec3f(0.62, 0.0, 0.0), vec3f(0.05, 0.15, 0.0), vec3f(0.05, -0.15, 0.0),
  vec3f(-0.62, 0.0, 0.0), vec3f(0.05, 0.15, 0.0), vec3f(0.05, -0.15, 0.0),
);
const WING = array<vec3f, 6>(
  vec3f(0.24, 0.06, 0.0), vec3f(-0.22, 0.06, 0.0), vec3f(0.16, 0.52, 0.55),
  vec3f(-0.22, 0.06, 0.0), vec3f(0.16, 0.52, 0.55), vec3f(-0.26, 1.0, 1.0),
);

@vertex
fn vs_main(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> Out {
  let crowd = u32(view.company);
  let lead = birds[i / crowd];
  let k = i % crowd;
  let id = f32(i) * 0.0137;
  let r1 = hash11(id + 1.0);
  let r2 = hash11(id * 1.7 + 9.0);
  let r3 = hash11(id * 2.3 + 17.0);

  let sp = max(length(lead.vel.xyz), 1e-4);
  // Each one keeps its own slow place beside the bird it follows.
  let a = r1 * 6.2832 + view.time * (0.25 + 0.35 * r3) * select(-1.0, 1.0, r2 > 0.5);
  let h = r2 * 2.0 - 1.0;
  let ring = sqrt(1.0 - h * h);
  let dir = lead.vel.xyz / sp;
  var away = vec3f(cos(a) * ring, h, sin(a) * ring) * (0.035 + 0.135 * sqrt(r3)) * select(1.0, 0.0, k == 0u);
  away += dir * dot(away, dir) * 0.7;
  let p = sweep(lead.pos.xyz + away);

  let ahead = normalize(dir + (vec3f(r1, r2, r3) - 0.5) * 0.35);
  let side0 = normalize(cross(ahead, vec3f(0.0, 1.0, 0.0)) + 1e-5);
  let up0 = cross(side0, ahead);
  let roll = lead.vel.w + (r2 - 0.5) * 0.5;
  let side = side0 * cos(roll) + up0 * sin(roll);
  let up = up0 * cos(roll) - side0 * sin(roll);

  // Beat, beat, beat, glide.
  let clock = view.time * (1.9 + 0.5 * r1) + r3 * 9.0;
  let beating = smoothstep(0.32, 0.42, fract(clock * 0.31)) * smoothstep(1.0, 0.92, fract(clock * 0.31));
  let beat = mix(0.12, sin(clock * 21.0) * 0.75, beating);

  var c = BODY[min(v, 5u)];
  if (v >= 6u) {
    c = WING[(v - 6u) % 6u];
    c.z *= beat;
    c.y *= sqrt(max(1.0 - c.z * c.z * 0.6, 0.2)) * select(1.0, -1.0, v >= 12u);
  }
  var arm = (ahead * c.x + side * c.y + up * c.z) * view.size * (0.85 + 0.3 * r1);
  // We stand below and look up at them.
  let tilt = 0.55;
  arm = vec3f(arm.x, arm.y * cos(tilt) - arm.z * sin(tilt), arm.y * sin(tilt) + arm.z * cos(tilt));

  let scale = view.zoom * view.far / max(view.far - p.z, 0.4);
  let at = (p.xy + arm.xy) * scale;

  var out: Out;
  out.position = vec4f(at.x / view.aspect, at.y, 0.0, 1.0);
  // Far birds sink into the haze.
  out.shade = vec2f(clamp(0.76 + p.z * 0.55, 0.30, 1.0), 1.0);
  return out;
}

@fragment
fn fs_main(in: Out) -> @location(0) vec4f {
  return vec4f(in.shade.x, 0.0, 0.0, in.shade.x);
}

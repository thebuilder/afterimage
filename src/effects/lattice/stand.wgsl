// Where every plate of the shell stands, shared by the picture and by the
// shadow it casts on itself.
import { fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";

export struct Shape {
  time: f32,
  morph: f32,
  facets: f32,
  /// Seconds since the last press.
  tap: f32,
  /// World-space direction toward the pointer, and how far the plates facing
  /// it open: the pointer is a hand that pries the shell apart.
  aim: vec3f,
  open: f32,
  eye: vec3f,
  _a: f32,
  tapAim: vec3f,
  _b: f32,
}

/// A corner of a plate in world space, and how far out the plate stands.
export struct Stand {
  world: vec3f,
  centre: vec3f,
  out: f32,
  own: f32,
}

fn hash(p: vec3f) -> f32 {
  return fract(sin(dot(p, vec3f(12.9898, 78.233, 37.719))) * 43758.5453);
}

/// position: a corner on the unit sphere. centre: the plate's middle on it.
/// foot: 0 at the top rim, 1 down by the core.
export fn stand(position: vec3f, centre: vec3f, foot: f32, model: mat4x4f, shape: Shape) -> Stand {
  let c = normalize(centre);
  // Neighbouring plates share a cell of the noise, so they move in continents.
  let cell = max(shape.facets, 1.0);
  let q = floor(c * cell + 0.5) / cell;
  let n = fbmSimplex3d(q * 1.25 + vec3f(0.0, shape.time * 0.16, shape.time * 0.07), 3, 2.1, 0.5);
  let own = hash(c);

  let cw = normalize((model * vec4f(c, 0.0)).xyz);
  let facing = dot(cw, shape.aim);
  let lift = smoothstep(0.50, 0.98, facing) * shape.open * (0.45 + 0.55 * own);
  // A press sends a ring of lifting plates round the ball.
  let far = acos(clamp(dot(cw, shape.tapAim), -1.0, 1.0));
  let past = (far - shape.tap * 1.7) * 4.0;
  let ring = exp(-past * past) * exp(-shape.tap * 0.55);

  let out0 = 1.0 + max(n, -0.25) * shape.morph * 0.62 + (own - 0.5) * 0.030 + lift * 0.34 + ring * 0.30;
  // Lifted plates turn a little on their own axis and shrink from the seam.
  let twist = (lift * 0.55 + ring * 0.8) * (own - 0.5) * 2.0;
  var arm = position - c;
  arm = arm * cos(twist) + cross(c, arm) * sin(twist);
  let gap = 0.925 - 0.05 * lift;
  let local = (c + arm * gap) * mix(out0, 0.80, foot);
  let world = (model * vec4f(local, 1.0)).xyz;


  var at: Stand;
  at.world = world;
  at.centre = cw;
  at.out = out0;
  at.own = own;
  return at;
}

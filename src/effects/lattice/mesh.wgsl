// A sphere cut into triangular plates of white ceramic, each plate a solid
// prism of its own, riding in and out over a core that burns underneath.
import { Shape, stand } from "./stand.wgsl";
import { hash21 } from "../../shaders/common.wgsl";

struct Camera { viewProjection: mat4x4f }
struct Model { model: mat4x4f }
/// World units between the near and far planes of the light.
const SPAN = 6.0;

struct Sun { viewProjection: mat4x4f }

@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<uniform> model: Model;
@group(0) @binding(2) var<uniform> shape: Shape;
@group(0) @binding(3) var<uniform> sun: Sun;
@group(0) @binding(4) var shadow: texture_2d<f32>;

struct Out {
  @builtin(position) position: vec4f,
  @location(0) world: vec3f,
  @location(1) @interpolate(flat) normal: vec3f,
  /// Distance to the three edges of the top face, in units of its size.
  @location(2) bary: vec3f,
  /// Plate's own number, how far it stands out, 1 on a side wall, depth down it.
  @location(3) info: vec4f,
  @location(4) @interpolate(flat) centre: vec3f,
}

/// In a struct, not loose: the build renames loose parameters, and vgpu matches
/// the mesh's attributes by name.
struct In {
  /// One corner of the plate, on the unit sphere.
  @location(0) position: vec3f,
  /// Middle of the plate, on the unit sphere.
  @location(1) normal: vec3f,
  /// x: 0 top face, 1 side wall. y: 0 at the top rim, 1 at the foot. z: corner number.
  @location(2) kind: vec3f,
}

@vertex
fn vs_main(in: In) -> Out {
  let kind = in.kind;
  let at = stand(in.position, in.normal, kind.y, model.model, shape);
  var out: Out;
  out.position = camera.viewProjection * vec4f(at.world, 1.0);
  out.world = at.world;
  out.normal = at.centre;
  out.bary = vec3f(select(0.0, 1.0, kind.z < 0.5), select(0.0, 1.0, abs(kind.z - 1.0) < 0.5), select(0.0, 1.0, kind.z > 1.5));
  out.info = vec4f(at.own, at.out, kind.x, kind.y);
  out.centre = at.centre * at.out;
  return out;
}

/// The photo studio the glaze reflects: a big window with two mullions, a
/// strip light behind, a pale floor.
fn studio(r: vec3f) -> vec3f {
  var c = mix(vec3f(0.30, 0.29, 0.29), vec3f(0.62, 0.66, 0.72), smoothstep(-0.4, 0.9, r.y));
  let k = normalize(vec3f(-0.62, 0.62, 0.48));
  let u = normalize(cross(vec3f(0.0, 1.0, 0.0), k));
  let v = cross(k, u);
  let q = vec2f(dot(r, u), dot(r, v)) / max(dot(r, k), 0.05);
  let pane = smoothstep(0.42, 0.38, abs(q.x)) * smoothstep(0.52, 0.48, abs(q.y)) * step(0.05, dot(r, k)) *
    smoothstep(0.012, 0.03, abs(q.x)) * smoothstep(0.012, 0.03, abs(abs(q.y) - 0.17));
  c += vec3f(3.4, 3.2, 2.9) * pane;
  c += vec3f(0.7, 1.0, 1.6) * smoothstep(0.90, 0.96, dot(r, normalize(vec3f(0.85, 0.15, -0.30))));
  return c;
}

/// How much of the window reaches this point past the other plates. The map
/// holds each plate's distance along the light; two dozen taps soften the edge.
fn lit(world: vec3f, n: vec3f, px: vec2f) -> f32 {
  let p = sun.viewProjection * vec4f(world + n * 0.012, 1.0);
  let size = vec2f(textureDimensions(shadow));
  let at = (vec2f(p.x, -p.y) * 0.5 + 0.5) * size;
  let turn = fract(52.9829189 * fract(dot(px, vec2f(0.06711056, 0.00583715)))) * 6.2832;
  var sum = 0.0;
  for (var i = 0; i < 24; i++) {
    let a = f32(i) * 2.39996 + turn;
    let o = vec2f(cos(a), sin(a)) * sqrt((f32(i) + 0.5) / 24.0) * 6.5;
    let q = clamp(vec2i(at + o), vec2i(0), vec2i(size) - 1);
    let d = textureLoad(shadow, q, 0).r;
    sum += smoothstep(-0.055, -0.010, d - p.z * SPAN);
  }
  return sum / 24.0;
}

@fragment
fn fs_main(in: Out) -> @location(0) vec4f {
  let view = normalize(shape.eye - in.world);
  let own = in.info.x;
  let wall = in.info.z;
  let depth = clamp(in.info.w, 0.0, 1.0);
  // Flat facets: take the normal from the surface itself.
  let raised = cross(dpdx(in.world), dpdy(in.world));
  var n = select(in.normal, raised / max(length(raised), 1e-12), dot(raised, raised) > 1e-20);
  if (dot(n, view) < 0.0) { n = -n; }

  // A bevel round the top face catches the light.
  let e = min(in.bary.x, min(in.bary.y, in.bary.z));
  let w = fwidth(e) + 1e-5;
  let bevel = (1.0 - wall) * smoothstep(0.075 + w, 0.075 - w, e);
  let edge = normalize(in.world - in.centre + 1e-5);
  n = normalize(mix(n, normalize(n + edge * 0.85), bevel));

  let key = normalize(vec3f(-0.62, 0.62, 0.48));
  let dif = max(dot(n, key), 0.0) * lit(in.world, n, in.position.xy);
  let sky = 0.5 + 0.5 * n.y;
  // Plates that sit low lie in the shade of taller neighbours.
  let r = length(in.world);
  let sunk = clamp((1.10 - r) * 2.6, 0.0, 1.0);

  // Ceramic: warm white, a few plates in celadon and clay, each fired a little
  // differently.
  var base = vec3f(0.84, 0.80, 0.745);
  base = mix(base, vec3f(0.30, 0.47, 0.45), step(0.88, own));
  base = mix(base, vec3f(0.70, 0.31, 0.18), step(0.955, own));
  base *= 0.88 + 0.20 * fract(own * 37.0);
  // Glaze pools thicker toward the middle of a plate and breaks thin and brown
  // over its edges.
  let thin = smoothstep(0.20, 0.0, e) * (1.0 - wall);
  base = mix(base, base * vec3f(0.80, 0.66, 0.54), thin * 0.45);
  let speck = step(0.985, hash21(floor(in.bary.xy * 90.0) + own * 40.0)) * (1.0 - wall) * smoothstep(0.02, 0.008, w);
  base *= 1.0 - 0.45 * speck;

  // Open shade on the far side is lit back by the room, never dead.
  let shade = mix(vec3f(0.30, 0.185, 0.130), vec3f(0.26, 0.31, 0.37), sky);
  let sun3 = vec3f(1.0, 0.93, 0.82) * dif * 2.1 * (1.0 - 0.35 * sunk);
  var col = base * (sun3 + shade * (1.0 - 0.55 * sunk));

  // Glaze on the top faces; the cut sides are raw, a touch darker.
  let refl = reflect(-view, n);
  let fres = 0.05 + 0.95 * pow(1.0 - max(dot(n, view), 0.0), 5.0);
  col = mix(col, base * vec3f(0.92, 0.84, 0.76) * (sun3 * 0.85 + shade * 0.9), wall);
  col += studio(refl) * fres * (1.0 - 0.9 * wall);

  // Fire from below: it pours up the side walls, white at the foot, and dies in
  // deep red before it reaches the rim. It also catches the bevels.
  let beat = 0.88 + 0.12 * sin(shape.time * 0.9 + own * 5.0);
  let glow = wall * clamp((1.24 - r) / 0.36, 0.0, 1.0) * beat;
  col *= 1.0 - 0.55 * wall * smoothstep(0.05, 0.45, depth);
  col += vec3f(2.6, 0.34, 0.03) * pow(glow, 1.7) + vec3f(4.2, 1.9, 0.45) * pow(glow, 4.0) * 1.7;
  col += vec3f(0.60, 0.16, 0.03) * bevel * (0.25 + 0.75 * max(-dot(n, key), 0.0)) * beat * 0.55;
  // Folded below one and stored as a square root, so eight bits hold it and the
  // edges average cleanly. The last pass undoes both.
  return vec4f(sqrt(col / (1.0 + max(col.r, max(col.g, col.b)))), 1.0);
}

// The shell as the window sees it: distance along the light, nearest plate wins.
import { Shape, stand } from "./stand.wgsl";

struct Model { model: mat4x4f }
struct Sun { viewProjection: mat4x4f }
const SPAN = 6.0;

@group(0) @binding(0) var<uniform> model: Model;
@group(0) @binding(1) var<uniform> shape: Shape;
@group(0) @binding(2) var<uniform> sun: Sun;

struct Out { @builtin(position) position: vec4f, @location(0) along: f32 }

/// In a struct, not loose: the build renames loose parameters, and vgpu matches
/// the mesh's attributes by name.
struct In { @location(0) position: vec3f, @location(1) normal: vec3f, @location(2) kind: vec3f }

@vertex fn vs_main(in: In) -> Out {
  var out: Out;
  let at = stand(in.position, in.normal, in.kind.y, model.model, shape);
  out.position = sun.viewProjection * vec4f(at.world, 1.0);
  out.along = out.position.z * SPAN;
  return out;
}
@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  return vec4f(in.along, 0.0, 0.0, 1.0);
}

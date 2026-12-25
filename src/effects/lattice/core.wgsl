// The core: a slow crust of dark slag with bright melt in its cracks.
import { fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";

struct Camera { viewProjection: mat4x4f }
struct Core { time: f32, radius: f32 }
@group(0) @binding(0) var<uniform> camera: Camera;
@group(0) @binding(1) var<uniform> core: Core;

struct Out { @builtin(position) position: vec4f, @location(0) p: vec3f }

// The build shortens the names of loose parameters, and vgpu matches a mesh's
// attributes by name, so what the vertex stage takes has to sit in a struct.
struct In { @location(0) position: vec3f, @location(1) normal: vec3f }

@vertex fn vs_main(in: In) -> Out {
  var out: Out;
  out.p = in.normal;
  out.position = camera.viewProjection * vec4f(in.position * core.radius, 1.0);
  return out;
}
@fragment fn fs_main(in: Out) -> @location(0) vec4f {
  let p = normalize(in.p);
  let a = fbmSimplex3d(p * 2.6 + vec3f(0.0, core.time * 0.06, 0.0), 3, 2.1, 0.5);
  let vein = pow(1.0 - min(abs(a) * 2.6, 1.0), 2.0);
  let col = vec3f(3.4, 0.80, 0.10) * (0.55 + 1.5 * vein) + vec3f(3.2, 2.2, 0.9) * vein * vein * 1.6;
  return vec4f(sqrt(col / (1.0 + max(col.r, max(col.g, col.b)))), 1.0);
}

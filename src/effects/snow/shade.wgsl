// The shadow of a bare tree standing behind the table toward the sun: every
// limb and twig cast onto the snow along the sun's direction, softer the
// higher the branch it comes from. Kept small, since nothing in it is sharp.
import { toTable } from "./table.wgsl";

struct Shade {
  seg: array<vec4f, 64>,   // segments on the table: a.xy, b.xy
  segW: array<vec4f, 64>,  // their radii at a and b, and softness at a and b
}
@group(0) @binding(0) var<uniform> shade: Shade;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = toTable(uv);
  var lit = 1.0;
  for (var i = 0; i < 64; i++) {
    let s = shade.seg[i];
    let w = shade.segW[i];
    if (w.x <= 0.0) { continue; }
    let ab = s.zw - s.xy;
    let t = clamp(dot(p - s.xy, ab) / max(dot(ab, ab), 1e-9), 0.0, 1.0);
    let d = length(p - s.xy - ab * t);
    let r = mix(w.x, w.y, t);
    let soft = mix(w.z, w.w, t);
    // A twig thinner than its own blur casts only a faint shadow.
    let dark = clamp(r / (soft * 0.7 + r * 0.4), 0.0, 1.0);
    lit = min(lit, 1.0 - dark * smoothstep(r + soft, r - soft, d));
  }
  return vec4f(lit, 0.0, 0.0, 1.0);
}

// The light the windows let through, drawn once: glass where there is glass,
// black where lead, iron or stone stands in the way.
import { PANE, glass } from "./glass.wgsl";

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let p = vec2f(PANE.x + uv.x * PANE.z, PANE.y + (1.0 - uv.y) * PANE.z);
  let d = PANE.z / 1024.0;
  var c = vec3f(0.0);
  for (var i = 0; i < 9; i++) {
    let o = (vec2f(f32(i % 3), f32(i / 3)) - 1.0) * d / 3.0;
    let g = glass(p + o, 0.003);
    c += g.rgb * (1.0 - g.a);
  }
  return vec4f(c / 9.0, 1.0);
}

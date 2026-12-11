// A kinetic sculpture in a photo studio: a spiral column of glossy spheres
// on a seamless coloured sweep. Every pixel casts one ray: it is tested
// against each sphere analytically, the nearest hit is lit by a big soft
// key light and a studio of softboxes in reflection, darkened where its
// neighbours crowd it, and the floor takes a soft shadow from each sphere
// and a contact shadow under the base.
import { hash21 } from "../../shaders/common.wgsl";

struct View {
  res: vec2f,
  aspect: f32,
  time: f32,
  cam: vec4f,                  // column screen x, y (board), zoom, gloss
  ground: vec4f,               // backdrop colour, unused
  ball: array<vec4f, 36>,      // centre xyz, radius
  tint: array<vec4f, 36>,      // colour rgb, unused
}
@group(0) @binding(0) var<uniform> view: View;

const N = 36;
const FLOOR = -1.0;
const L = vec3f(-0.45, 0.82, 0.36);

/// Studio reflections: a big softbox overhead to the left, a strip light
/// on the right, the coloured sweep everywhere else.
fn studio(d: vec3f) -> vec3f {
  let g = view.ground.rgb;
  var c = mix(g * 0.55, g * 1.05, smoothstep(-0.6, 0.5, d.y));
  let key = normalize(vec3f(-0.5, 0.75, 0.45));
  c += vec3f(1.0, 0.98, 0.95) * 2.6 * smoothstep(0.86, 0.95, dot(d, key));
  let strip = smoothstep(0.08, 0.02, abs(d.x - 0.8)) * smoothstep(-0.2, 0.2, d.y) * smoothstep(0.9, 0.5, d.y) * step(0.0, d.z);
  c += vec3f(0.95, 0.97, 1.0) * 1.3 * strip;
  return c;
}

/// How much of the key light reaches p past every sphere: a soft penumbra
/// from how close the shadow ray passes to each centre.
fn shade(p: vec3f, skip: i32) -> f32 {
  let l = normalize(L);
  var s = 1.0;
  for (var i = 0; i < N; i++) {
    if (i == skip) { continue; }
    let b = view.ball[i];
    let oc = b.xyz - p;
    let t = dot(oc, l);
    if (t <= 0.0) { continue; }
    let d = length(oc - l * t);
    let pen = b.w * 0.35 + t * 0.12;
    s *= smoothstep(b.w - pen, b.w + pen, d);
  }
  return s;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let x = vec2f(uv.x * view.aspect, 1.0 - uv.y);
  let px = 1.0 / view.res.y;
  let gcol = view.ground.rgb;

  // A camera a little above the base, looking slightly down at the column.
  let o = (x - view.cam.xy) / view.cam.z;
  let ro = vec3f(0.0, 0.35, 4.2);
  let fwd = normalize(vec3f(0.0, -0.08, -1.0));
  let right = vec3f(1.0, 0.0, 0.0);
  let up = cross(right, fwd);
  let rd = normalize(fwd * 1.9 + right * o.x + up * o.y);

  // The nearest sphere.
  var tHit = 1e9;
  var hit = -1;
  for (var i = 0; i < N; i++) {
    let b = view.ball[i];
    let oc = ro - b.xyz;
    let bb = dot(oc, rd);
    let cc = dot(oc, oc) - b.w * b.w;
    let h = bb * bb - cc;
    if (h > 0.0) {
      let t = -bb - sqrt(h);
      if (t > 0.0 && t < tHit) {
        tHit = t;
        hit = i;
      }
    }
  }

  // The sweep: floor and wall one colour, curving into each other, lit
  // brighter toward the top and toward the key light.
  let sy = uv.y;
  var col = gcol * mix(1.06, 0.9, smoothstep(0.05, 0.95, sy)) * (1.0 + 0.06 * (1.0 - uv.x));
  let tf = select(1e9, (FLOOR - ro.y) / rd.y, rd.y < 0.0);
  let pf = ro + rd * tf;
  // Shadows only reach so far from the sculpture; skip the rest of the floor.
  if (hit < 0 && tf < 1e8 && length(pf.xz - vec2f(0.6, -0.4)) < 2.6) {
    let p = pf;
    // On the floor near the sculpture: soft shadows and contact darkness,
    // fading out into the distance where the floor turns up into the wall.
    var ao = 1.0;
    for (var i = 0; i < N; i++) {
      let b = view.ball[i];
      let dd = length(p - b.xyz);
      ao *= 1.0 - 0.6 * b.w * b.w / (dd * dd) * smoothstep(0.0, 0.9, (b.xyz.y - FLOOR) / dd);
    }
    let sh = shade(p, -1);
    let near = smoothstep(-9.0, -3.0, p.z);
    col *= mix(1.0, mix(0.7, 1.0, sh) * clamp(ao, 0.25, 1.0), near);
  }
  if (hit >= 0) {
    let b = view.ball[hit];
    let base = view.tint[hit].rgb;
    let p = ro + rd * tHit;
    let n = normalize(p - b.xyz);
    let l = normalize(L);
    let ndl = max(dot(n, l), 0.0);
    let sh = shade(p + n * 0.002, hit);
    // Occlusion by the neighbours, and bounce light from the coloured floor.
    var ao = 1.0;
    for (var i = 0; i < N; i++) {
      if (i == hit) { continue; }
      let c = view.ball[i];
      let v = c.xyz - p;
      let d2 = dot(v, v);
      ao *= 1.0 - clamp(c.w * c.w / d2 * max(dot(n, v) / sqrt(d2), 0.0), 0.0, 0.6);
    }
    let floorBounce = gcol * 0.45 * max(-n.y, 0.0) * smoothstep(1.4, 0.0, p.y - FLOOR);
    let wrap = max((dot(n, l) + 0.35) / 1.35, 0.0);
    var c = base * (0.2 * ao + 0.95 * wrap * mix(0.35, 1.0, sh)) + base * floorBounce * ao;
    // Gloss: the studio in reflection, by Fresnel, and a tight highlight.
    let r = reflect(rd, n);
    let fr = 0.04 + 0.96 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
    let gloss = view.cam.w;
    c += studio(r) * mix(0.06, 0.5, fr) * gloss * mix(0.55, 1.0, ao);
    let hv = normalize(l - rd);
    c += vec3f(1.0) * pow(max(dot(n, hv), 0.0), 220.0) * 2.0 * sh * gloss;
    col = c;
  }

  // Lens and film: a gentle shoulder, slight vignette, fine grain.
  col = col / (1.0 + 0.18 * max(col.r, max(col.g, col.b)));
  col = pow(col, vec3f(0.95));
  let e = uv * (1.0 - uv);
  col *= mix(0.8, 1.0, pow(clamp(e.x * e.y * 16.0, 0.0, 1.0), 0.3));
  col += (hash21(uv * view.res + fract(view.time) * 7.0) - 0.5) * 0.012;
  return vec4f(col, 1.0);
}

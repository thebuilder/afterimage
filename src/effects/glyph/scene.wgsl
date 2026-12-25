// The board, seen close and at an angle. Every dot is a real disc on a
// diagonal pin, coloured on one face and black on the other, standing in its
// own well in a black panel. For each pixel the nine discs around the point
// where the view meets the board are cut by the ray, far to near; the lamp
// is then tested against the same nine, so a turning disc catches the light
// and throws its shadow over its neighbours.
import { hash21, dither } from "../../shaders/common.wgsl";

struct View {
  eye: vec4f,      // camera, pixel size at distance 1
  u: vec4f,        // right, half width
  v: vec4f,        // up, half height
  w: vec4f,        // forward, _
  pool: vec4f,     // middle of the lamp's pool x, y, reach, _
  size: vec2f,     // discs on the board
  res: vec2f,
}
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var board: texture_2d<f32>;

const PI = 3.14159265;
const R = 0.445;       // a disc, in pitches
const HIGH = 0.16;     // the pins stand this far off the panel
const AX = vec3f(0.70710678, 0.70710678, 0.0);
const BX = vec3f(-0.70710678, 0.70710678, 0.0);
const LAMP = vec3f(0.50, 0.62, 0.60);

const PANEL = vec3f(0.020, 0.021, 0.024);
const BLACK = vec3f(0.017, 0.018, 0.022);
const IVORY = vec3f(0.80, 0.76, 0.66);
const CORAL = vec3f(0.90, 0.115, 0.035);
const AMBER = vec3f(0.96, 0.50, 0.045);

fn stateAt(cell: vec2f) -> vec2f {
  let m = cell - floor(cell / view.size) * view.size;
  return textureLoad(board, vec2i(m), 0).xy;
}

/// How far a disc has turned, 0 black face out to PI coloured face out, with
/// the small lean each one comes to rest at.
fn angle(turn: f32, cell: vec2f) -> f32 {
  let s = turn * turn * (3.0 - 2.0 * turn);
  return s * PI + (hash21(cell * 0.71 + 3.3) - 0.5) * 0.24;
}

/// What a glossy face sees: a long soft box above, a cool wall to the left.
fn room(r: vec3f) -> vec3f {
  let box = smoothstep(0.30, 0.42, r.y) * smoothstep(0.86, 0.70, r.y) * smoothstep(-0.55, -0.25, r.x) * smoothstep(0.95, 0.75, r.x);
  let side = smoothstep(-0.35, -0.95, r.x);
  return vec3f(1.0, 0.93, 0.82) * box * 1.7 + vec3f(0.30, 0.42, 0.62) * side * 0.7 + vec3f(0.035, 0.038, 0.045);
}

/// The lamp's light at a point of the board, past the discs around it.
fn lampAt(p: vec3f, own: vec2f, L: vec3f) -> f32 {
  let c0 = floor(p.xy);
  var open = 1.0;
  for (var k = 0; k < 6; k++) {
    // The six cells the light can come from: this one and those toward it.
    let c = c0 + vec2f(f32(k % 2), f32(k / 2) - 0.0) * vec2f(1.0, 1.0);
    if (all(c == own)) { continue; }
    let st = stateAt(c);
    let a = angle(st.x, c);
    let n = vec3f(0.0, 0.0, 1.0) * cos(a) - BX * sin(a);
    let dn = dot(L, n);
    if (abs(dn) < 0.02) { continue; }
    let s = dot(vec3f(c + 0.5, HIGH) - p, n) / dn;
    if (s < 0.03) { continue; }
    let q = p + L * s - vec3f(c + 0.5, HIGH);
    let soft = 0.03 + 0.10 * s;
    open *= 1.0 - smoothstep(R + soft, R - soft, length(q));
  }
  return open;
}

/// What the lamp and the room make of one point of the board.
fn shade(base: vec4f, n: vec3f, hit: vec3f, own: vec2f, rd: vec3f, disc: f32) -> vec3f {
  let L = normalize(LAMP);
  // The lamp's pool, falling away toward the headline.
  let far2 = (hit.xy - view.pool.xy) / view.pool.z;
  let pool = 1.0 / (1.0 + dot(far2, far2) * 1.6);
  let light = pool * pool * 1.2 + 0.045;
  let lit = lampAt(hit + n * 0.01, own, L);
  let dif = max(dot(n, L), 0.0) * lit;
  let h = normalize(L - rd);
  let spec = pow(max(dot(n, h), 0.0), 60.0) * lit;
  let rr = reflect(rd, n);
  let fres = base.a + (1.0 - base.a) * 0.45 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
  // Wells hold their own shade.
  let deep = mix(0.55 + 0.45 * clamp(hit.z / 0.3, 0.0, 1.0), 1.0, disc);
  var col = base.rgb * (dif * vec3f(3.6, 3.35, 2.95) + vec3f(0.17, 0.20, 0.26) * deep) * light;
  col += (spec * vec3f(1.0, 0.95, 0.86) * 1.2 * base.a * 3.0 + room(rr) * fres * 0.75 * mix(0.35, 1.0, lit)) * light;

  return col;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let s = vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);
  let rd = normalize(view.w.xyz + view.u.xyz * s.x * view.u.w + view.v.xyz * s.y * view.v.w);
  let ro = view.eye.xyz;
  let px = view.eye.w;

  // The panel: wells moulded in black plastic, with a thin raised grid.
  let tp = -ro.z / rd.z;
  let p = ro + rd * tp;
  let foot = tp * px / max(-rd.z, 0.2);
  let f = fract(p.xy) - 0.5;
  let wall = max(abs(f.x), abs(f.y));
  let ridge = smoothstep(0.455 - foot, 0.455 + foot, wall);
  var hit = p;
  var n = normalize(vec3f(f * 0.9 * (1.0 - ridge), 1.0));
  var alb = PANEL * mix(0.45, 1.6, ridge);
  var gloss = 0.10;
  var own = vec2f(-1e4);
  // Seams between the modules, seven characters by five.
  let seam = min(abs(fract(p.x / 42.0 + 0.5) - 0.5) * 42.0, abs(fract(p.y / 36.0 + 0.5) - 0.5) * 36.0);
  alb *= mix(0.15, 1.0, smoothstep(0.05, 0.05 + foot + 0.03, seam));

  // The discs, painted far to near.
  let mid = ro + rd * ((HIGH - ro.z) / rd.z);
  let c0 = floor(mid.xy);
  let toward = select(vec2f(-1.0), vec2f(1.0), rd.xy > vec2f(0.0));
  var back = vec4f(alb, gloss);
  var over = 0.0;         // how much of the pixel the front disc covers
  var front = back;
  var fn1 = n;
  var fhit = p;
  for (var j = 1; j >= -1; j--) {
    for (var i = 1; i >= -1; i--) {
      let c = c0 + vec2f(f32(i), f32(j)) * toward;
      let st = stateAt(c);
      let a = angle(st.x, c);
      let ca = cos(a);
      let sa = sin(a);
      let nn = vec3f(0.0, 0.0, 1.0) * ca - BX * sa;
      let dn = dot(rd, nn);
      let mid3 = vec3f(c + 0.5, HIGH);
      let t = dot(mid3 - ro, nn) / select(min(dn, -0.004), max(dn, 0.004), dn > 0.0);
      if (t <= 0.0 || t > tp + 2.0) { continue; }
      let q = ro + rd * t - mid3;
      let r = length(q);
      if (r > R + 0.35) { continue; }
      // How fast the radius grows from pixel to pixel, for a clean edge.
      let rh = q / max(r, 1e-3);
      let k = dot(rh, rd) / select(min(dn, -0.02), max(dn, 0.02), dn > 0.0);
      let g = vec2f(dot(view.u.xyz, rh) - dot(view.u.xyz, nn) * k, dot(view.v.xyz, rh) - dot(view.v.xyz, nn) * k);
      let w = clamp(length(g) * t * px, 0.004, 0.6);
      // A small nick at each end of the pin.
      let u = dot(q, AX);
      let b = dot(q, BX * ca + vec3f(0.0, 0.0, 1.0) * sa);
      let notch = length(vec2f(abs(u) - R - 0.01, b)) - 0.050;
      let cover = clamp(0.5 - max(r - R, -notch) / w, 0.0, 1.0) * smoothstep(0.0, 0.10, abs(dn));
      if (cover <= 0.0) { continue; }
      let on = dn > 0.0;
      var face = BLACK;
      var shine = 0.13;
      var norm = nn;
      if (on) {
        norm = -nn;
        face = mix(mix(IVORY, CORAL, clamp(st.y, 0.0, 1.0)), AMBER, clamp(st.y - 1.0, 0.0, 1.0));
        shine = 0.07;
        // Paint: a tone of its own, a little worn toward the rim.
        face *= 0.86 + 0.20 * hash21(c + 1.7);
        face *= 1.0 - 0.30 * smoothstep(R - 0.09, R, r);
      }
      // Pressed metal: a shallow dish, so the light slides over the face.
      // Its edge is rolled over, which catches the lamp all along one side.
      norm = normalize(norm + rh * (0.30 * r + 0.85 * smoothstep(R - 0.055, R - 0.01, r)));
      if (cover > 0.5 || over < 0.01) {
        back = mix(back, front, over);
        front = vec4f(face, shine);
        fn1 = norm;
        fhit = mid3 + q;
        own = c;
        over = cover;
      } else {
        back = mix(back, front, over);
        front = mix(front, vec4f(face, shine), cover);
      }
    }
  }

  // Lit apart, then mixed: an edge is half disc and half what lies behind.
  var col = vec3f(0.0);
  if (over < 0.995) { col = shade(back, n, hit, vec2f(-1e4), rd, 0.0); }
  if (over > 0.005) { col = mix(col, shade(front, fn1, fhit, own, rd, 1.0), over); }

  col = col * 1.15;
  col = clamp((col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
  col = pow(col, vec3f(1.0 / 2.2));
  col += dither(uv, view.res);
  return vec4f(col, 1.0);
}

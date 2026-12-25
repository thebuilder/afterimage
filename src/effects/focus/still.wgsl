// Everything that does not move: the sky and far skyline, the facades with
// their lit windows and shopfronts, the road with its lamp pools and markings,
// the street lamps and their reflections in the wet road, and the parapet.
// Drawn in linear light into a half-float texture, and only drawn again when
// the focus or the lens changes.
import { hash21 } from "../../shaders/common.wgsl";
import { Lens, coc, project, building, segment, traceSide, traceFrom, dusk, haze, hiddenOnSide, lineOf, pools, pulse, pointLight, areaLight, rowRange, aboveParapet, F, H0, CAM_H, KERB_L, KERB_R, Z_END, PARAPET_Y, D_PARAPET, D_SKYLINE, BLOCK, GAP, SEG, COLS, STOREY, SHOP_H } from "./scene.wgsl";

struct Params {
  res: vec2f,
  aspect: f32,
  time: f32,
  focus: f32,
  aperture: f32,
  breath: f32,
  _p0: f32,
}
@group(0) @binding(0) var<uniform> params: Params;

fn towerTop(qx: f32) -> f32 {
  let col = floor(qx / 0.016);
  let h = hash21(vec2f(col, 41.0));
  let wide = 1.0 - smoothstep(0.08, 0.42, abs(qx));
  return (0.008 + 0.11 * h * h * h + 0.03 * hash21(vec2f(col, 7.0))) * wide;
}

fn sky(q: vec2f) -> vec3f {
  let c = dusk(q);
  if (q.y < towerTop(q.x)) { return mix(vec3f(0.050, 0.046, 0.090), c, 0.22); }
  return c;
}

fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x), u.y);
}

struct Surf {
  col: vec3f,
  d: f32,      // diopters
  kind: i32,   // 0 sky, 1 road, 2 left buildings, 3 right buildings, 4 parapet, 5 lamp post
}

/// The window layout of a material: across a column (lo, hi), up a storey (lo, hi).
fn windowGrid(mat: f32) -> vec4f {
  if (mat < 0.5) { return vec4f(0.3, 0.7, 0.22, 0.74); }    // brick: tall sash windows
  if (mat < 1.5) { return vec4f(0.27, 0.73, 0.18, 0.76); }  // stone: larger, with sills
  if (mat < 2.5) { return vec4f(0.03, 0.97, 0.1, 0.94); }   // glass: floor-to-ceiling bays
  return vec4f(0.08, 0.92, 0.36, 0.78);                      // concrete: ribbon windows
}

fn albedo(mat: f32, seed: f32) -> vec3f {
  var c = vec3f(0.200, 0.082, 0.050);
  if (mat > 0.5) { c = vec3f(0.250, 0.215, 0.170); }
  if (mat > 1.5) { c = vec3f(0.050, 0.062, 0.085); }
  if (mat > 2.5) { c = vec3f(0.150, 0.148, 0.150); }
  return c * (0.75 + 0.5 * seed);
}

/// A building face at hit (z, face, distance from the axis, height).
fn facade(l: Lens, s: i32, h: vec4f) -> vec3f {
  return haze(masonry(l, s, h), h.x);
}

fn masonry(l: Lens, s: i32, h: vec4f) -> vec3f {
  let z = h.x;
  let xa = h.z;
  let y = h.w;
  let sg = segment(z);
  let bd = building(f32(s), sg.x + 1.0);
  let mat = bd.z;
  let base = albedo(mat, bd.w);
  // How much of the facade one pixel (or the disc) covers, in metres along
  // the street and up the wall. Every pattern below is filtered by it.
  let fw = max(l.px, 0.5 * coc(l, 1.0 / z));
  let fz = fw * z * z / (F * xa);
  let fy = fw * z / F;

  // The street lights the lower floors; each lamp washes its own stretch.
  let k = round((z - 14.0) / 32.0);
  let dz = z - (14.0 + 32.0 * k);
  let wash = exp(-dz * dz / 110.0) * exp(-max(y - 3.0, 0.0) / 8.0);
  let up = exp(-y / 7.0);
  let lightAmt = 1.0;
  // Warm from the lamps and shops below, blue from the sky above, and a last
  // glow from the far end of the avenue.
  let warm = vec3f(1.0, 0.76, 0.50) * (0.10 + 0.95 * up + 1.5 * wash)
    + vec3f(0.30, 0.44, 0.92) * (0.34 + 0.40 * smoothstep(4.0, 40.0, y))
    + vec3f(0.95, 0.36, 0.16) * 0.40 * smoothstep(0.0, 260.0, z);

  // The cornice: a lit lip along the roofline with its shadow under it.
  let cornice = clamp((y - (bd.x - 0.7)) / fy + 0.5, 0.0, 1.0);
  let underLip = clamp((y - (bd.x - 1.4)) / fy + 0.5, 0.0, 1.0) * (1.0 - cornice);

  // Weather: soot in broad patches, runs of it down the wall, and close up
  // the courses of the masonry, each brick fired a little differently.
  let zw = z + f32(s) * 37.0;
  let soot = 0.72 + 0.42 * vnoise(vec2f(zw * 0.23, y * 0.16)) + 0.18 * (vnoise(vec2f(zw * 2.3, y * 0.21)) - 0.5);
  var course = 1.0;
  if (mat < 1.5 || mat > 2.5) {
    let ch = select(0.52, 0.22, mat < 0.5);
    let row = floor(y / ch);
    let along = select(z, xa, h.y > 0.5) / (ch * 2.6) + 0.5 * fract(row * 0.5) * 2.0;
    let near = 1.0 - smoothstep(0.25, 0.75, fy / ch);
    let joint = pulse(y / ch, 0.0, 0.90, fy / ch) * pulse(along, 0.0, 0.96, max(fz, fy) / (ch * 2.6));
    course = mix(1.0, (0.80 + 0.40 * hash21(vec2f(floor(along), row + 7.0))) * mix(0.72, 1.0, joint), near);
  }
  let aged = soot * course;

  if (h.y > 0.5 && mat > 1.5 && mat < 2.5) {
    // The tower's flank is glass as well, and holds the evening sky.
    let pane = hash21(vec2f(floor(xa / 1.6), floor(y / STOREY) + 40.0)) - 0.5;
    var g = dusk(vec2f(0.5 + 0.3 * pane, 0.05 + 0.32 * clamp((y - 6.0) / 60.0, 0.0, 1.0) + 0.05 * pane)) * 0.55;
    g *= mix(0.55, 1.0, pulse(y / STOREY, 0.04, 0.84, fy / STOREY)) * mix(0.6, 1.0, pulse(xa / 1.6, 0.04, 0.96, fy / 1.6));
    return g + base * 0.25 * warm;
  }
  if (h.y > 0.5) {
    // A blank side wall facing down the street, where the nearer neighbour
    // stops short: party-wall brick in shade, lit only near the ground.
    var c = base * vec3f(1.0, 0.92, 0.85) * 0.75 * warm * aged;
    c = mix(c, base * 1.8 * lightAmt * warm, cornice);
    return c * (1.0 - 0.5 * underLip);
  }

  let zl = z - sg.x;
  let cw = SEG / COLS;
  let u = zl / cw;
  let fu = fz / cw;
  let L = windowGrid(mat);
  var c = base * lightAmt * warm * select(aged, 1.0, mat > 1.5 && mat < 2.5);

  // Where one building meets the next: a joint in shadow and a pilaster.
  let inner = pulse(zl / SEG, 0.02, 0.98, fz / SEG);
  c *= mix(0.45, 1.0, inner);

  if (y < SHOP_H) {
    // Shopfronts: dark glass between piers, a fascia above.
    let bay = pulse(u, 0.06, 0.94, fu);
    let glass = bay * pulse(y / SHOP_H, 0.06, 0.8, fy / SHOP_H);
    let fascia = bay * pulse(y / SHOP_H, 0.82, 0.96, fy / SHOP_H);
    c = mix(c, vec3f(0.030, 0.026, 0.028) + base * 0.2, glass);
    c = mix(c, base * 0.5 * lightAmt, fascia);
    // The kerb-side plinth catches the lamps.
    c += base * warm * wash * 1.5 * (1.0 - pulse(y / SHOP_H, 0.04, 1.0, fy / SHOP_H));
    return c;
  }

  let v = (y - SHOP_H) / STOREY;
  let fv = fy / STOREY;
  let roof = 1.0 - clamp((y - (bd.x - 1.6)) / fy + 0.5, 0.0, 1.0);
  let wu = pulse(u, L.x, L.y, fu);
  let wv = pulse(v, L.z, L.w, fv);
  // The glass sits a hand's depth behind the wall, so along the street the
  // far side of every opening shows, and from above its sill.
  let deep = recess(h.x, xa, y);
  let u2 = u + deep.x / cw;
  let v2 = v + deep.y / STOREY;
  let open_ = wu * wv * roof * inner;
  let win = open_ * pulse(u2, L.x, L.y, fu) * pulse(v2, L.z, L.w, fv);

  if (mat > 1.5 && mat < 2.5) {
    // Curtain wall: glass reflecting the city glow, dark spandrels, mullions.
    let pane = hash21(vec2f(floor(u) + sg.x, floor(v) + 3.0)) - 0.5;
    let sky = dusk(vec2f(0.9 + 0.5 * pane, 0.02 + 0.30 * clamp((y - 6.0) / 40.0, 0.0, 1.0) + 0.05 * pane)) * 0.62 + vec3f(0.10, 0.06, 0.03) * up;
    let spandrel = 1.0 - wv;
    c = mix(sky, base * lightAmt * 0.8, spandrel * 0.85);
    c += vec3f(0.035, 0.032, 0.03) * (1.0 - wu) * wv * (0.5 + up);
    c = mix(c, base * 2.0 * lightAmt * warm, cornice * 0.6);
    return c * inner * (1.0 - 0.5 * underLip);
  }

  // Masonry: storey bands, window reveals in shadow with the far jamb catching
  // light, sills below, and the glass itself faintly reflecting the street.
  let band = pulse(v, 0.94, 1.0, fv) * (1.0 - step(2.5, mat));
  c *= 1.0 + 0.6 * band;
  let sill = pulse(u, L.x - 0.03, L.y + 0.03, fu) * pulse(v, L.z - 0.045, L.z, fv);
  // Dark panes hold the opposite roofs and the sky over them; a painted sash
  // divides each.
  let own = hash21(vec2f(floor(u) + sg.x, floor(v)));
  let a = (fract(v2) - L.z) / (L.w - L.z);
  let b = (fract(u2) - L.x) / (L.y - L.x);
  let skyline_ = 0.42 + 0.25 * vnoise(vec2f(u2 * 1.7 + own * 9.0, 4.0)) - 0.012 * (y - 14.0);
  let glassC = mix(vec3f(0.016, 0.018, 0.028) + vec3f(0.05, 0.032, 0.018) * up, vec3f(0.070, 0.095, 0.185) * (0.6 + 0.8 * own), smoothstep(skyline_ - 0.03, skyline_ + 0.03, a));
  let bars = clamp(pulse(b, 0.47, 0.53, fu * 2.5) + pulse(a, 0.51, 0.56, fv * 1.9) + 1.0 - pulse(b, 0.05, 0.95, fu * 2.5) * pulse(a, 0.04, 0.96, fv * 1.9), 0.0, 1.0);
  c = mix(c, base * (warm * 0.62 + vec3f(0.02)), open_ - win);
  c = mix(c, mix(glassC, vec3f(0.17, 0.155, 0.135) * warm * 0.8, bars * (1.0 - smoothstep(0.02, 0.06, fu))), win);
  c = mix(c, base * 2.0 * lightAmt * warm, sill * roof);
  c = mix(c, base * 2.2 * lightAmt * warm, cornice);
  return c * (1.0 - 0.55 * underLip);
}

/// The lit shops and windows of a facade, as the wet road repeats them.
fn mirrored(side: i32, h: vec4f) -> vec3f {
  if (h.y > 0.5) { return vec3f(0.0); }
  let g = colIndex(h.x);
  let j = max(-1.0, floor((h.w - SHOP_H) / STOREY));
  let bd = building(f32(side), h.x);
  let r = hash21(vec2f(g * 1.3 + f32(side) * 71.0, j + 9.0));
  if (j < 0.0) { return shopColour(g, f32(side)) * step(r, 0.72) * 0.60; }
  let glassy = bd.z > 1.5 && bd.z < 2.5;
  return windowColour(hash21(vec2f(g + f32(side) * 31.0, j))) * step(r, litShare(h.x, glassy)) * step(h.w, bd.x - 2.0) * 0.30;
}

/// How far a sight line moves along the street and up while it crosses the
/// depth of a window's opening. Far down the avenue walls are seen so nearly
/// edge on that it would fill the opening, so it stops short of that.
fn recess(z: f32, xa: f32, y: f32) -> vec2f {
  return vec2f(min(0.20 * z / xa, 0.42), clamp(0.20 * (y - CAM_H) / xa, -0.5, 0.5));
}

struct Post {
  col: vec3f,
  cov: f32,
  t: f32,
}

/// Lamp posts on both kerbs: a dark pole and an arm out to the lamp head.
fn posts(l: Lens, q: vec2f, behind: f32) -> Post {
  var out = Post(vec3f(0.0), 0.0, 0.0);
  for (var s = 0; s < 2; s++) {
    let xp = select(KERB_R + 2.0, KERB_L - 2.0, s == 0);
    let xl = select(KERB_R + 0.8, KERB_L - 0.8, s == 0);
    if (q.x * xp <= 0.0) { continue; }
    let z = F * xp / q.x;
    let kc = round((z - 14.0) / 32.0);
    for (var dk = -1.0; dk <= 1.0; dk += 1.0) {
      let k = kc + dk;
      if (k < 0.0) { continue; }
      let zk = 14.0 + 32.0 * k;
      let t = 1.0 / zk;
      if (t <= behind || zk > Z_END) { continue; }
      let fw = max(l.px, 0.5 * coc(l, t));
      let y = CAM_H + q.y * zk / F;
      // Pole.
      let hw = F * 0.11 * t;
      let dx = abs(q.x - F * xp * t);
      var cov = clamp((hw - dx) / fw + 0.5, 0.0, 1.0) * clamp(9.2 - y, 0.0, 1.0) * step(0.0, y) * min(1.0, 2.0 * hw / fw);
      // Arm, rising a little toward the head.
      let xw = q.x * zk / F;
      let along = clamp((xw - xp) / (xl - xp), 0.0, 1.0);
      let ya = 9.0 + 0.35 * along;
      let ha = F * 0.07 * t;
      let inArm = step(min(xp, xl), xw) * step(xw, max(xp, xl));
      cov = max(cov, clamp((ha - abs(y - ya) * F * t) / fw + 0.5, 0.0, 1.0) * inArm * min(1.0, 2.0 * ha / fw));
      if (cov <= out.cov) { continue; }
      let col = vec3f(0.006, 0.006, 0.007) + vec3f(0.05, 0.04, 0.03) * exp(-abs(y - 9.0) * 0.6) + vec3f(0.03, 0.022, 0.015) * exp(-y / 2.0);
      out = Post(col, cov, t);
    }
  }
  return out;
}

/// The surface seen at p: its colour, distance in diopters, and what it is.
fn surface(l: Lens, p: vec2f) -> Surf {
  let q = p - l.centre;
  if (p.y < PARAPET_Y) {
    // The coping of the balcony, wet from the same rain: worn stone that
    // holds the glow over the avenue and, higher up, the blue of the sky.
    let v = (PARAPET_Y - p.y) / PARAPET_Y;
    let across = (p.x - l.centre.x) / 0.62;
    let worn = vnoise(p * vec2f(9.0, 34.0)) * 0.6 + vnoise(p * vec2f(31.0, 90.0) + 7.0) * 0.4;
    let film = smoothstep(0.30, 0.62, worn);
    let glow = vec3f(0.62, 0.27, 0.13) * exp(-across * across) * (0.25 + 0.75 * exp(-v * 2.6));
    var c = vec3f(0.030, 0.030, 0.036) * (0.7 + 0.6 * worn);
    c += (glow + vec3f(0.050, 0.060, 0.120) * (0.35 + 0.65 * v)) * mix(0.16, 0.46, film);
    // The rounded far arris turns up to the light.
    c += vec3f(0.20, 0.13, 0.11) * exp(-pow((v - 0.05) / 0.045, 2.0)) * (0.5 + 0.5 * exp(-across * across));
    return Surf(c, D_PARAPET, 4);
  }
  var out = Surf(sky(q), D_SKYLINE, 0);
  if (q.y < 0.0) {
    let t = -q.y / (F * CAM_H);
    let z = 1.0 / t;
    let x = q.x / (F * t);
    let light = pools(x, z) + 0.06;
    var c = vec3f(0.012, 0.014, 0.022) + vec3f(0.22, 0.15, 0.09) * light * 0.35;
    if (x < KERB_L || x > KERB_R) {
      // Pavement, a step up, its kerb edge catching the lamps.
      c = vec3f(0.034, 0.038, 0.058) + vec3f(0.34, 0.23, 0.14) * light * 0.45;
      // The shop windows spill over the paving in front of them.
      let wallX = select(x + 11.0, 21.0 - x, x > 0.0);
      let shop = 0.55 + 0.45 * step(0.4, hash21(vec2f(floor(z / 3.75), step(0.0, x))));
      c += vec3f(0.42, 0.29, 0.16) * exp(-max(wallX, 0.0) / 2.6) * shop * step(GAP, fract(z / BLOCK) * BLOCK);
      let w = F * t * 0.12;
      let kerb = clamp((w - min(abs(x - KERB_L), abs(x - KERB_R)) * F * t) / l.px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / l.px);
      c += vec3f(0.12, 0.1, 0.08) * kerb * light;
    } else {
      // Lane markings, faded where they would be thinner than a pixel.
      let w = F * t * 0.08;
      var mark = 0.0;
      for (var i = 0; i < 3; i++) {
        let xm = KERB_L + 4.5 * f32(i + 1);
        let solid = select(step(fract(z / 12.0), 0.4), 1.0, i == 1);
        mark = max(mark, solid * clamp((w - abs(x - xm) * F * t) / l.px + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / l.px));
      }
      c += vec3f(0.55, 0.5, 0.4) * mark * light * 0.4;
    }
    // Rain has just stopped: the street mirrors what stands and shines above
    // it, dragged downward by the ripple of the asphalt.
    let grain = hash21(p * 913.0 + 1.7);
    let sway = vnoise(vec2f(x * 1.6, z * 0.35)) - 0.5;
    let wet = 0.50 + 0.50 * smoothstep(0.30, 0.65, vnoise(vec2f(x * 0.42 + 40.0, z * 0.13)));
    var seen = vec3f(0.0);
    for (var i = 0; i < 3; i++) {
      let drag = (f32(i) + grain) / 3.0 - 0.5;
      let mq = vec2f(q.x * (1.0 + sway * 0.012), -q.y * (1.0 + 0.42 * drag + 0.10 * sway));
      var one = dusk(mq) * 0.9;
      for (var s = 0; s < 2; s++) {
        let h = traceFrom(mq, s, -CAM_H);
        if (h.x < 0.0) { continue; }
        one = facade(l, s, h) * 0.8 + mirrored(s, h);
      }
      seen += one / 3.0;
    }
    let fres = 0.05 + 0.80 * pow(1.0 - clamp(CAM_H * t * 1.0, 0.0, 1.0), 4.0);
    c = c * (1.0 - 0.5 * fres) + seen * fres * wet * select(1.0, 0.45, x < KERB_L || x > KERB_R);
    out = Surf(haze(c, z), t, 1);
  }
  for (var s = 0; s < 2; s++) {
    let h = traceSide(q, s);
    if (h.x < 0.0) { continue; }
    out = Surf(facade(l, s, h), 1.0 / h.x, 2 + s);
  }
  let post = posts(l, q, out.d);
  if (post.cov > 0.0) {
    out.col = mix(out.col, post.col, post.cov);
    if (post.cov > 0.5) {
      out.d = post.t;
      out.kind = 5;
    }
  }
  return out;
}

fn windowColour(h: f32) -> vec3f {
  if (h < 0.5) { return vec3f(1.0, 0.7, 0.4); }
  if (h < 0.78) { return vec3f(1.0, 0.88, 0.7); }
  if (h < 0.94) { return vec3f(0.72, 0.85, 1.0); }
  return vec3f(0.6, 1.0, 0.85);
}

/// How many of a building's windows are lit at this hour.
fn litShare(z: f32, glassy: bool) -> f32 {
  return mix(0.26, 0.40, smoothstep(40.0, 110.0, z)) + select(0.0, 0.10, glassy);
}

/// A shop's light: mostly warm, some cool, and here and there a sign's colour.
fn shopColour(g: f32, side: f32) -> vec3f {
  let h = hash21(vec2f(g * 0.71 + 3.0, side * 17.0 + 2.0));
  if (h < 0.46) { return vec3f(1.0, 0.68, 0.36); }
  if (h < 0.70) { return vec3f(1.0, 0.86, 0.66); }
  if (h < 0.84) { return vec3f(0.72, 0.90, 1.0); }
  if (h < 0.92) { return vec3f(1.0, 0.24, 0.30); }
  return vec3f(0.20, 0.85, 0.80);
}

/// The column index along one side: twenty to a block, four to a building.
fn colIndex(z: f32) -> f32 {
  let b = floor(z / BLOCK);
  return b * 20.0 + clamp(floor((z - b * BLOCK - GAP) / (SEG / COLS)), 0.0, 19.0);
}

/// What stands in a lit window, o running -1 to 1 across it: a lamp
/// somewhere in the room, curtains or a blind, the bars of the sash, now and
/// then somebody. Shops have shelves and a counter, offices strip lights.
fn inside(o: vec2f, h: f32, shop: bool, glassy: bool) -> vec3f {
  let h1 = fract(h * 17.31);
  let h2 = fract(h * 53.17);
  let h3 = fract(h * 91.73);
  let lampAt = vec2f(mix(-0.7, 0.7, h1), mix(-0.2, 0.75, h2));
  let ld = (o - lampAt) * vec2f(0.8, 1.1);
  var lum = 0.30 + 1.15 * exp(-dot(ld, ld) * 1.7);
  var hue = vec3f(1.0);
  if (shop) {
    // Shelves of goods against a bright back wall.
    let shelf = floor((o.y + 1.0) * 2.6);
    let item = floor((o.x + 1.0) * 7.0 + shelf * 0.37);
    let tall = fract((o.y + 1.0) * 2.6);
    let g = hash21(vec2f(item + h * 90.0, shelf));
    let goods = step(tall, 0.25 + 0.6 * g) * step(o.y, 0.45);
    lum = 0.75 + 0.55 * smoothstep(-0.4, 0.9, o.y);
    lum *= mix(1.0, 0.22 + 0.5 * fract(g * 7.0), goods);
    hue = mix(hue, 0.6 + 0.8 * vec3f(fract(g * 13.0), fract(g * 29.0), fract(g * 43.0)), goods * 0.5);
    lum *= mix(0.35, 1.0, smoothstep(0.015, 0.05, abs(abs(o.x) - 0.33)));
    lum *= smoothstep(-1.0, -0.82, o.y) * 0.8 + 0.2;
  } else if (glassy) {
    lum = 0.42 + 0.35 * smoothstep(-0.6, 0.9, o.y);
    lum += 1.0 * smoothstep(0.05, 0.02, abs(o.y - 0.66 - 0.05 * o.x)) * step(0.12, fract(o.x * 1.6 + h1));
    lum *= mix(0.35, 1.0, smoothstep(-0.55, -0.45, o.y + 0.12 * step(0.5, fract(o.x * 2.1 + h2))));
    lum *= mix(0.4, 1.0, smoothstep(0.02, 0.05, abs(o.x)));
  } else {
    if (h3 < 0.5) {
      // Curtains drawn part of the way, lit through.
      let open = 0.30 + 0.5 * h1;
      let cloth = smoothstep(open - 0.03, open + 0.03, abs(o.x + 0.2 * (h2 - 0.5)));
      let fold = 0.62 + 0.22 * sin(o.x * 34.0 + h * 40.0);
      lum = mix(lum, 0.62 * fold, cloth);
      hue = mix(hue, vec3f(1.0, 0.72 + 0.2 * h2, 0.55 + 0.2 * h1), cloth);
    } else if (h3 < 0.75) {
      // A blind, let down to a different height in every flat.
      let drop = mix(-0.5, 0.7, h1);
      let down = smoothstep(drop - 0.02, drop + 0.02, o.y);
      lum = mix(lum, 0.70 + 0.12 * o.y, down);
    } else if (h3 < 0.88) {
      // Somebody at the window.
      let at = vec2f(mix(-0.4, 0.4, h2), -0.15);
      let head = length((o - at - vec2f(0.0, 0.18)) * vec2f(1.0, 1.25)) - 0.17;
      let body = max(length((o - at + vec2f(0.0, 0.85)) * vec2f(1.0, 0.55)) - 0.42, o.y - at.y);
      lum *= mix(0.12, 1.0, smoothstep(-0.02, 0.05, min(head, body)));
    }
    let bars = min(abs(o.x) * 0.7, abs(o.y - 0.08));
    lum *= mix(0.18, 1.0, smoothstep(0.018, 0.05, bars));
  }
  return hue * lum;
}

/// The lit windows and shopfronts on one side that can reach the pixel, each
/// on its own building's facade, and none that a nearer building hides.
fn facadeLights(l: Lens, p: vec2f, side: i32, front: Surf) -> vec3f {
  let W = lineOf(side);
  let xs = select(1.0, -1.0, side == 0);
  let q = p - l.centre;
  if (q.x * xs < -0.07) { return vec3f(0.0); }
  let maxR = 0.045;
  let t = clamp(q.x * xs / (F * W), 1.0 / Z_END, 1.0 / 6.0);
  let reach = min(coc(l, t), maxR) + 0.006;
  let dt = reach / (F * W) * 1.15;
  let z0 = 1.0 / (t + dt);
  // A facade set back from the line is met a little further down the street.
  let z1 = 1.28 / max(t - dt, 1.28 / Z_END);
  let g0 = colIndex(z0);
  let g1 = min(colIndex(z1), g0 + 14.0);
  let yc = CAM_H + q.y / (F * t);
  let dy = reach / (F * t) + 2.5;
  let j0 = max(-1.0, floor((yc - dy - SHOP_H) / STOREY));
  let j1 = min(j0 + 6.0, floor((yc + dy - SHOP_H) / STOREY));
  let cw = SEG / COLS;
  var sum = vec3f(0.0);
  for (var g = g0; g <= g1; g += 1.0) {
    let blk = floor(g / 20.0);
    let cin = g - blk * 20.0;
    let sgi = floor(cin / COLS);
    let zs = blk * BLOCK + GAP + sgi * SEG;
    let bd = building(f32(side), zs + 1.0);
    if (bd.x <= 0.0) { continue; }
    let L = windowGrid(bd.z);
    let col = cin - sgi * COLS;
    let xa = W + bd.y;
    let glassy = bd.z > 1.5 && bd.z < 2.5;
    for (var j = j0; j <= j1; j += 1.0) {
      let h = hash21(vec2f(g * 1.3 + f32(side) * 71.0, j + 9.0));
      var zc: f32;
      var yw: f32;
      var half: vec2f;
      var e: f32;
      var tint: vec3f;
      if (j < 0.0) {
        // Shopfronts on the ground floor: wide and warm, most still lit.
        zc = zs + (col + 0.5) * cw;
        if (h > 0.72) { continue; }
        yw = SHOP_H * 0.43;
        half = vec2f(0.42 * cw, SHOP_H * 0.36);
        e = 1.1;
        tint = shopColour(g, f32(side));
      } else {
        zc = zs + (col + 0.5 * (L.x + L.y)) * cw;
        yw = SHOP_H + (j + 0.5 * (L.z + L.w)) * STOREY;
        // People are home and offices are emptying; glass towers stay lit longer.
        let lit = litShare(zc, glassy);
        if (yw > bd.x - 2.0 || h > lit) { continue; }
        half = vec2f(0.5 * (L.y - L.x) * cw, 0.5 * (L.w - L.z) * STOREY);
        e = 0.75 + 0.5 * hash21(vec2f(g, j + 3.0));
        tint = windowColour(hash21(vec2f(g + f32(side) * 31.0, j)));
        if (glassy) { tint = mix(tint, vec3f(0.8, 0.92, 1.0), 0.6); e *= 0.8; }
      }
      if (bd.y > 0.0 && hiddenOnSide(side, xa, yw, zc)) { continue; }
      // The window keeps the wall's perspective: its edges run to the
      // vanishing point, so they are placed at the pixel's own depth.
      let xNear = F * xa / (zc - half.x);
      let xFar = F * xa / (zc + half.x);
      let zp = F * xa / clamp(q.x * xs, xFar, xNear);
      let at = l.centre + vec2f(xs * 0.5 * (xNear + xFar), F * (yw - CAM_H) / zp);
      let hs = vec2f(0.5 * (xNear - xFar), F * half.y / zp);
      var o = (p - at) / hs;
      // In focus, what stands nearer than the window covers it exactly.
      let near = coc(l, 1.0 / zc);
      let hid = select(0.0, 1.0, front.d * (zc - half.x) > 1.03) * (1.0 - smoothstep(0.003, 0.014, near));
      if (hid >= 1.0) { continue; }
      let crisp = (1.0 - smoothstep(0.10, 0.45, near / min(hs.x, hs.y))) * smoothstep(2.0, 6.0, min(hs.x, hs.y) / l.px);
      var room = vec3f(1.0);
      var seen = 1.0 - hid;
      if (crisp > 0.0 && j >= 0.0 && !glassy) {
        // Set back in the wall: its far jamb and its sill cut into the light.
        let deep = recess(zp, xa, CAM_H + q.y * zp / F) / half;
        o += vec2f(-xs * deep.x, deep.y);
        let soft = l.px / hs;
        let cut = clamp((1.0 - abs(o)) / soft + 0.5, vec2f(0.0), vec2f(1.0));
        seen *= mix(1.0, cut.x * cut.y, crisp);
      }
      if (crisp > 0.0) { room = mix(room, inside(o, hash21(vec2f(g + 5.0, j + f32(side) * 13.0)), j < 0.0, glassy), crisp); }
      sum += areaLight(l, p, at, hs, 1.0 / zc, e, tint * room, maxR) * seen;
    }
  }
  return sum;
}

/// Street lamps on both kerbs, and in the wet road their long reflections.
fn lamps(l: Lens, p: vec2f, mirror: bool) -> vec3f {
  var sum = vec3f(0.0);
  for (var s = 0; s < 2; s++) {
    let x = select(KERB_R + 0.8, KERB_L - 0.8, s == 0);
    let y = select(9.0, -9.0, mirror);
    let rr = rowRange(l, p, x, y, 0.02);
    let k0 = max(0.0, floor((rr.y - 14.0) / 32.0));
    let k1 = min(floor((rr.z - 14.0) / 32.0) + 1.0, k0 + 14.0);
    for (var k = k0; k <= k1; k += 1.0) {
      let z = 14.0 + k * 32.0;
      if (z > Z_END) { break; }
      let at = project(l, vec3f(x, y, z));
      let stretch = select(1.0, 4.5, mirror);
      let e = select(1.4, 0.3, mirror) * min(pow(45.0 / z, 1.5), 1.6);
      sum += pointLight(l, p, at, 1.0 / z, e, vec3f(1.0, 0.8, 0.55), F * 0.35 / z, stretch, 1.0);
    }
  }
  return sum;
}

/// The far skyline's windows, too far for anything but points.
fn skyline(l: Lens, p: vec2f) -> vec3f {
  let q = p - l.centre;
  if (abs(q.x) > 0.48 || q.y < -0.03 || q.y > 0.19) { return vec3f(0.0); }
  let cell = vec2f(0.0065, 0.0085);
  let r = min(coc(l, D_SKYLINE), 0.014);
  let R = i32(ceil((r + 0.003) / cell.x));
  let base = floor(q / cell);
  var sum = vec3f(0.0);
  for (var j = -R; j <= R; j++) {
    for (var i = -R; i <= R; i++) {
      let c = base + vec2f(f32(i), f32(j));
      if (hash21(c + 23.0) > 0.28) { continue; }
      let at = (c + 0.5) * cell;
      if (at.y < 0.002 || at.y > towerTop(at.x) - 0.002) { continue; }
      if (length(q - at) > r + 0.003) { continue; }
      // Asked at the light itself, so its disc is there whole or not at all.
      if (surface(l, at + l.centre).kind != 0) { continue; }
      sum += pointLight(l, p, at + l.centre, D_SKYLINE, 0.45 + 0.4 * hash21(c), windowColour(hash21(c + 4.0)), 0.0012, 1.0, 0.014);
    }
  }
  return sum;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let a = params.aspect;
  let px = 1.0 / params.res.y;
  let raw = vec2f(uv.x * a, 1.0 - uv.y);
  let mid = vec2f(a * 0.5, 0.5);
  let p = mid + (raw - mid) * params.breath;
  let l = Lens(vec2f(a * 0.5, H0), params.focus, params.aperture, px, params.time);

  // The surfaces, softened by their own disc. Their patterns are already
  // filtered by it, so seven taps on a turned hexagon only have to carry the
  // outlines. The same taps say what each light is seen through: a window
  // across the street, or a far tower, never shows on a nearer building.
  let s0 = surface(l, p);
  let r = min(coc(l, s0.d), 0.06) * 0.6;
  var col = s0.col;
  var vL = select(0.0, 1.0, s0.kind != 3 && s0.kind != 5);
  var vR = select(0.0, 1.0, s0.kind != 2 && s0.kind != 5);
  var vRoad = select(0.0, 1.0, s0.kind == 1);
  if (r > px) {
    let turn = hash21(floor(raw / px)) * 1.0472;
    for (var i = 0; i < 6; i++) {
      let ang = turn + f32(i) * 1.0472;
      let st = surface(l, p + r * vec2f(cos(ang), sin(ang)));
      col += st.col;
      vL += select(0.0, 1.0, st.kind != 3 && st.kind != 5);
      vR += select(0.0, 1.0, st.kind != 2 && st.kind != 5);
      vRoad += select(0.0, 1.0, st.kind == 1);
    }
    col /= 7.0;
    vL /= 7.0;
    vR /= 7.0;
    vRoad /= 7.0;
  }

  var street = facadeLights(l, p, 0, s0) * vL + facadeLights(l, p, 1, s0) * vR;
  street += lamps(l, p, false);
  street += skyline(l, p);
  // The wet road mirrors the lamps.
  if (vRoad > 0.0) {
    street += lamps(l, p, true) * vRoad;
  }
  col += street * aboveParapet(l, p);
  // Alpha carries how much of the pixel is open road, for the moving pass.
  return vec4f(col, vRoad);
}

import { NOISE_GLSL } from "./noise"
import { DOMAIN, SHAPE_GLSL } from "./shape"

/** Light and materials for the breakfast table. */

export const LIGHT_GLSL = /* glsl */ `
uniform vec3 uSun; uniform float uTime; uniform vec4 uDip; uniform vec3 uDipAxis; uniform vec4 uStream;
uniform sampler2D tBake; uniform sampler2D tLook;
const vec3 SUNC = vec3(5.4, 4.45, 3.25);
// The room: a tall window behind the table to the left, pale walls, a warm floor.
vec3 room(vec3 d, float rough) {
  float az = atan(d.x, -d.z), el = asin(clamp(d.y, -1.0, 1.0));
  vec3 c = mix(vec3(0.20, 0.13, 0.10), vec3(0.42, 0.40, 0.40), smoothstep(-0.4, 0.9, el));
  c *= 0.65 + 0.55 * smoothstep(2.6, 0.2, abs(az + 0.5));
  vec2 w = vec2(az + 0.62, el - 0.72) / vec2(0.62, 0.50);
  float s = 0.035 + rough;
  float pane = smoothstep(1.0 + s, 1.0 - s, abs(w.x)) * smoothstep(1.0 + s, 1.0 - s, abs(w.y));
  float bars = smoothstep(0.03, 0.03 + s, abs(w.x)) * smoothstep(0.03, 0.03 + s, abs(w.y - 0.25));
  bars = mix(bars, 0.92, clamp(rough * 3.0, 0.0, 1.0));
  c += vec3(3.3, 3.45, 3.6) * pane * bars * (0.75 + 0.3 * w.y);
  // A second, smaller window far to the right gives every round thing another edge.
  vec2 r = vec2(az - 1.75, el - 0.45) / vec2(0.28, 0.42);
  c += vec3(0.9, 0.95, 1.05) * smoothstep(1.0 + s, 1.0 - s, abs(r.x)) * smoothstep(1.0 + s, 1.0 - s, abs(r.y));
  // A white card behind the camera, as a photographer would stand one.
  float bz = abs(atan(-d.x, d.z) - 0.35);
  c += vec3(2.3, 2.15, 2.0) * smoothstep(0.13 + s, 0.13 - s, bz) * smoothstep(0.42 + s, 0.42 - s, abs(el - 0.38));
  return c;
}
vec3 skyLight(vec3 n) { // the same room, fully diffuse
  float w = 0.5 + 0.5 * dot(n, normalize(vec3(-0.45, 0.62, -0.64)));
  return vec3(0.20, 0.17, 0.155) + vec3(0.92, 0.95, 1.0) * w * w * 0.72 + vec3(0.20, 0.10, 0.07) * max(-n.y, 0.0);
}
// Sun past an olive branch on the sill: a few bent sprays of long leaves, stirring a little.
float spray(vec2 q, vec2 from, float ang, float bend, float len, float seed) {
  q -= from;
  q = vec2(cos(ang) * q.x + sin(ang) * q.y, cos(ang) * q.y - sin(ang) * q.x);
  if (q.x < -3.0 || q.x > len + 3.0 || abs(q.y) > 9.0) return 0.0;
  q.y -= bend * q.x * q.x + 0.018 * q.x * sin(uTime * 0.8 + seed);
  float soft = 0.16 + 0.02 * abs(q.x);
  float shade = smoothstep(0.13 + soft, 0.0, abs(q.y)) * 0.75 * smoothstep(len, len - 1.5, q.x);
  float c0 = floor(q.x / 1.9);
  for (int i = -1; i <= 1; i++) for (int k = -1; k <= 1; k += 2) {
    float c = c0 + float(i), s = float(k);
    float h = h21(vec2(c * 1.7 + s * 3.1 + 40.0, seed)), h2 = h21(vec2(seed + 9.0, c * 2.3 + s));
    float root = (c + 0.5 + 0.9 * (h2 - 0.5)) * 1.9;
    if (root < 0.0 || root > len) continue;
    vec2 o = vec2(q.x - root, q.y * s);
    float a = 0.35 + 0.95 * h + 0.06 * sin(uTime * 1.2 + c * 1.9 + seed);
    vec2 l = vec2(cos(a) * o.x + sin(a) * o.y, cos(a) * o.y - sin(a) * o.x);
    float L = (2.0 + 1.5 * h2) * (1.0 - 0.45 * root / len), u = clamp(l.x / L, 0.0, 1.0);
    float w = (0.30 + 0.32 * h) * sin(3.14 * pow(u, 0.75));
    shade = max(shade, smoothstep(soft, -soft * 0.8, abs(l.y) - w) * smoothstep(-0.2, 0.15, l.x) * smoothstep(L + soft, L - soft, l.x));
  }
  return shade;
}
float leafShade(vec2 q) {
  float s = spray(q, vec2(-30.0, 5.0), -0.10, 0.012, 21.0, 1.0);
  s = max(s, spray(q, vec2(-27.0, -9.0), 0.42, -0.016, 19.0, 2.0) * 0.9);
  s = max(s, spray(q, vec2(-13.0, -26.0), 0.95, -0.020, 17.0, 3.0));
  s = max(s, spray(q, vec2(6.0, -27.0), 0.75, 0.014, 18.0, 4.0) * 0.9);
  return max(s, spray(q, vec2(-25.0, 15.5), -0.28, 0.010, 15.0, 5.0));
}
float gobo(vec3 p) {
  vec2 q = p.xz - uSun.xz * (p.y / uSun.y);
  float sh = leafShade(q);
  float curtain = smoothstep(-19.0, -8.5, p.x - p.z * 0.85 + 1.6 * sin(p.z * 0.35 + p.x * 0.2));
  return (1.0 - 0.86 * sh) * mix(0.18, 1.0, curtain);
}
float capsule(vec3 p, vec3 a, vec3 ax, float len, float r) {
  // How much of the sun a rod hides, by how near the ray passes it.
  vec3 w = p - a; float b = dot(uSun, ax), d = dot(uSun, w), e = dot(ax, w);
  float den = 1.0 - b * b;
  float s = clamp((e - b * d) / den, 0.0, len);
  float t = max(b * s - d, 0.0);
  float dist = length(w + uSun * t - ax * s);
  return smoothstep(-0.25, 0.25, (dist - r) / (0.35 + t * 0.045));
}
float dipShadow(vec3 p) {
  float s = capsule(p, uDip.xyz, uDipAxis, 2.7, 1.12);
  s *= capsule(p, uDip.xyz, uDipAxis, 30.0, 0.34);
  s *= 0.45 + 0.55 * capsule(p, vec3(uStream.x, 1.0, uStream.y), vec3(0.0, 1.0, 0.0), max(uDip.y - 1.0, 0.1), uStream.z);
  return s;
}
vec2 domUV(vec2 p) { return p / ${DOMAIN.toFixed(1)} + 0.5; }
float inDom(vec2 p) { vec2 q = abs(p); return step(max(q.x, q.y), ${(DOMAIN / 2 - 0.15).toFixed(2)}); }
const vec3 AMBER = vec3(0.12, 0.74, 3.1); // what a centimetre of honey takes out
`

export const TABLE_VERT = /* glsl */ `
varying vec2 vNdc;
void main() { vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

export const TABLE_FRAG = /* glsl */ `
varying vec2 vNdc;
uniform mat4 uInvPV; uniform mat4 uPV; uniform vec3 uCam; uniform float uPix;
uniform vec2 uCup;
${NOISE_GLSL}
${SHAPE_GLSL}
${LIGHT_GLSL}
vec2 field(vec2 p) { // height of the solid, depth of honey on it
  if (inDom(p) < 0.5) return vec2(0.0);
  vec2 uv = domUV(p);
  return vec2(textureLod(tBake, uv, 0.0).r, textureLod(tLook, uv, 0.0).r);
}
float topAt(vec2 p) { vec2 f = field(p); return f.x + f.y; }

// What a glossy thing mirrors: the room, unless the waffle stands in the way.
vec3 mirror(vec3 p, vec3 r, float rough) {
  float hid = 0.0;
  for (int i = 1; i <= 9; i++) {
    float s = 0.10 * float(i * i) + 0.12; vec3 q = p + r * s;
    if (q.y > 6.2) break;
    hid = max(hid, smoothstep(-0.02, 0.10 + 0.06 * s, topAt(q.xz) - q.y));
  }
  return mix(room(r, rough), vec3(0.20, 0.082, 0.022), hid);
}
float weave(vec2 p, float px) {
  // Linen: threads over and under, thick and thin.
  vec2 q = p * 6.5 + (vec2(vn(p * 0.7), vn(p * 0.7 + 9.0)) - 0.5) * 1.6;
  vec2 c = floor(q), f = fract(q) - 0.5;
  float over = mod(c.x + c.y, 2.0);
  float tx = 0.75 + 0.5 * h21(vec2(c.x, 3.0)), ty = 0.75 + 0.5 * h21(vec2(5.0, c.y));
  float a = sqrt(max(0.0, 1.0 - pow(abs(f.x) * 2.0 / tx, 2.0))) * (0.6 + 0.4 * cos(f.y * 3.14));
  float b = sqrt(max(0.0, 1.0 - pow(abs(f.y) * 2.0 / ty, 2.0))) * (0.6 + 0.4 * cos(f.x * 3.14));
  float w = mix(max(a, b * 0.55), max(b, a * 0.55), over);
  return mix(w, 0.62, smoothstep(0.03, 0.10, px));
}
float folds(vec2 p) {
  vec2 q = rot(p, 0.5);
  float a = fbm(q * vec2(0.05, 0.16) + 4.0);
  float k = (a - 0.5) / 0.075;
  return exp(-k * k) * 0.34 + vn(q * vec2(0.13, 0.3)) * 0.7;
}
struct Mat { vec3 alb; vec3 n; float gloss; float glow; };

Mat solid(vec3 p, vec3 gn, float px, bool cloth) {
  Mat m; m.n = gn; m.gloss = 0.0; m.glow = 0.0;
  float dU = outline(upperP(p.xz), 11.0), dL = outline(lowerP(p.xz), 3.0);
  bool up = dU < 0.03 && p.y > 3.25;
  bool lo = !up && dL < 0.03 && p.y > 1.02;
  if (up || lo || (dU < 0.03 && p.y > 1.02)) {
    vec2 l = up ? upperP(p.xz) : lowerP(p.xz);
    float d = up ? dU : dL;
    float k = pocket(l);
    float hi = p.y - (up ? 3.32 : 0.98);
    float wall = 1.0 - smoothstep(0.35, 0.85, gn.y);
    float side = smoothstep(-0.5, -0.05, d);
    vec3 q = vec3(l.x, p.y, l.y);
    // Browned where it touched the iron, pale where the batter only steamed.
    float toast = 0.45 + 0.55 * vn(l * 0.55 + (up ? 2.0 : 7.0)) + 0.35 * (vn(l * 2.3) - 0.5) + 0.25 * (vn3(q * 7.0) - 0.5);
    toast += 0.22 * smoothstep(0.35, 0.0, abs(k - 0.03)) - 0.38 * wall * (1.0 - side * 0.4) - 0.1 * smoothstep(0.0, -0.4, k);
    // The seam where the irons met, paler and rougher than the rest.
    toast -= side * 0.42 * smoothstep(0.42, 0.10, abs(hi - 1.12 + 0.35 * (vn(l * 1.3) - 0.5))) * (0.6 + 0.8 * vn(vec2((l.x + l.y) * 5.0, hi * 3.0)));
    toast -= side * 0.16;
    toast -= side * 0.18 * smoothstep(0.9, 1.4, hi) * smoothstep(2.0, 1.5, hi);
    m.alb = mix(vec3(0.80, 0.50, 0.19), vec3(0.62, 0.27, 0.065), smoothstep(0.15, 0.6, toast));
    m.alb = mix(m.alb, vec3(0.30, 0.095, 0.022), smoothstep(0.62, 1.1, toast));
    // Crust: blisters, pinholes, and the fine crumb of the walls.
    float e = max(0.012, px);
    #define CR(q) (vn3((q) * 4.5) * 0.050 + vn3((q) * 11.0) * 0.030 + abs(vn3((q) * 24.0) - 0.5) * 0.022)
    float c0 = CR(q);
    vec3 g = vec3(CR(q + vec3(e, 0, 0)) - c0, CR(q + vec3(0, e, 0)) - c0, CR(q + vec3(0, 0, e)) - c0) / e;
    g.xz = rot(g.xz, up ? -0.16 : 0.09);
    vec3 cell = floor(q * 5.5); vec3 o = fract(q * 5.5) - 0.5 - 0.5 * (vec3(h31(cell), h31(cell + 7.0), h31(cell + 13.0)) - 0.5);
    float hole = smoothstep(0.10 + 0.16 * h31(cell + 3.0), 0.04, length(o)) * step(mix(0.72, 0.45, side), h31(cell + 21.0));
    m.alb *= 1.0 - 0.6 * hole;
    m.alb *= 0.82 + 0.36 * vn3(q * 19.0);
    m.alb *= 1.0 - side * 0.28 * smoothstep(0.45, 0.85, vn3(q * vec3(3.2, 5.0, 3.2) + 5.0));
    m.alb *= 1.0 + 0.45 * side;
    m.n = normalize(gn - (g - gn * dot(g, gn)) * 0.9);
    m.gloss = 0.10 + 0.10 * smoothstep(0.5, 0.9, toast);
    m.glow = 1.0;
    // Under the overhang of the upper waffle there is only shade.
    if (!up && dU < 0.05) m.alb *= 0.25 + 0.6 * smoothstep(3.4, 2.4, p.y);
    if (!up && dL > 0.03) m.alb *= 0.2;
    return m;
  }
  float r = length(p.xz);
  if (r < 11.15 && !cloth) {
    // Cream stoneware, iron specks, the bare clay showing at the lip.
    float th = atan(p.z, p.x);
    vec3 glaze = vec3(0.79, 0.755, 0.69) * (0.94 + 0.08 * vn(p.xz * 0.5) + 0.03 * sin(r * 7.0));
    vec2 c = floor(p.xz * 3.2); vec2 f = fract(p.xz * 3.2) - 0.25 - 0.5 * vec2(h21(c), h21(c + 5.0));
    float sp = smoothstep(0.03 + 0.12 * pow(h21(c + 9.0), 3.0), 0.015, length(f)) * step(0.55, h21(c + 2.0));
    glaze = mix(glaze, vec3(0.20, 0.11, 0.06), sp * 0.75);
    float lip = smoothstep(10.45, 10.8, r + (vn(vec2(th * 9.0, 1.0)) - 0.5) * 0.35);
    m.alb = mix(glaze, vec3(0.36, 0.19, 0.095) * (0.8 + 0.4 * vn(vec2(th * 60.0, r * 4.0))), lip * 0.9);
    m.gloss = 1.0 - lip * 0.75;
    m.n = normalize(gn + vec3(vn(p.xz * 1.3) - 0.5, 0.0, vn(p.xz * 1.3 + 8.0) - 0.5) * 0.03);
    return m;
  }
  float e = 0.03, w0 = weave(p.xz, px), f0 = folds(p.xz);
  vec2 gw = vec2(weave(p.xz + vec2(e, 0.0), px) - w0, weave(p.xz + vec2(0.0, e), px) - w0) / e * 0.028;
  float E = 0.12; vec2 gf = vec2(folds(p.xz + vec2(E, 0.0)) - f0, folds(p.xz + vec2(0.0, E)) - f0) / E;
  m.n = normalize(vec3(-gw.x - gf.x, 1.0, -gw.y - gf.y));
  float slub = vn(p.xz * vec2(0.7, 7.0)) * 0.5 + vn(p.xz * vec2(7.0, 0.7)) * 0.5;
  m.alb = mix(vec3(0.50, 0.20, 0.185), vec3(0.70, 0.36, 0.33), 0.25 + 0.6 * slub) * (0.55 + 0.6 * w0);
  return m;
}

void main() {
  vec4 fa = uInvPV * vec4(vNdc, 1.0, 1.0);
  vec3 d = normalize(fa.xyz / fa.w - uCam);
  if (d.y > -0.02) d.y = -0.02;
  float t = max((uCam.y - 7.0) / -d.y, 0.0);
  float tEnd = uCam.y / -d.y, tp = t;
  for (int i = 0; i < 90; i++) {
    vec3 q = uCam + d * t;
    float h = q.y - topAt(q.xz);
    if (h < 0.002 || t >= tEnd) break;
    tp = t;
    t += clamp(h * 0.42, 0.025, 1.2);
  }
  t = min(t, tEnd);
  for (int i = 0; i < 6; i++) { float m = 0.5 * (tp + t); vec3 q = uCam + d * m; if (q.y < topAt(q.xz)) t = m; else tp = m; }
  vec3 p = uCam + d * t;
  // The rim overhangs its foot: below the lip you look in under it, at cloth in the plate's own shade.
  float under = 0.0;
  if (p.y < 1.5 && length(p.xz) > 10.6 && length(p.xz) < 11.3 && p.y > 0.02) { under = 1.0; t = tEnd; p = uCam + d * t; }
  float px = uPix * t;
  vec2 uv = domUV(p.xz);
  float ins = inDom(p.xz);
  vec4 B = ins > 0.5 ? textureLod(tBake, uv, 0.0) : vec4(0.0, 0.0, 0.0, 1.0);
  vec4 L = ins > 0.5 ? textureLod(tLook, uv, 0.0) : vec4(0.0, 0.0, 0.0, 1.0);
  // The shadow is worked out cell by cell; blend the cells or a wall shows every one as a stripe.
  if (ins > 0.5) { vec2 c = vec2(0.075, 0.03) / ${DOMAIN.toFixed(1)}; L.a = 0.2 * (L.a + textureLod(tLook, uv + c, 0.0).a + textureLod(tLook, uv - c, 0.0).a + textureLod(tLook, uv + vec2(-c.y, c.x), 0.0).a + textureLod(tLook, uv + vec2(c.y, -c.x), 0.0).a); }
  // Past the edge of the field the plate still throws its shadow and hides some sky.
  float r = length(p.xz);
  // The cup is not part of the field, so its shadow is worked out here.
  float dc = length(p.xz - uCup.xy);
  float cup = p.y < 2.5 ? capsule(p, vec3(uCup.x, 1.4, uCup.y), vec3(0.0, 1.0, 0.0), 2.2, 3.1) * mix(0.25, 1.0, smoothstep(5.0, 6.2, length(p.xz - uCup.xy + uSun.xz / uSun.y * 0.9))) : 1.0;
  float sun = L.a * dipShadow(p) * gobo(p) * cup;
  if (under > 0.5) { sun = 0.0; B = vec4(0.0, 0.0, 0.0, 0.10 + 0.42 * smoothstep(7.6, 11.3, r)); L = vec4(0.0); }
  float open = B.a * (p.y < 1.0 ? mix(0.3, 1.0, smoothstep(4.0, 8.5, dc)) : 1.0);
  vec3 gn = normalize(vec3(-B.y, 1.0, -B.z));
  if (r > 11.2 || ins < 0.5 || under > 0.5) gn = vec3(0.0, 1.0, 0.0);
  float wet = smoothstep(0.006, 0.028, L.r / sqrt(1.0 + dot(B.yz, B.yz)));
  vec3 col;
  // What lies underneath, seen straight or through the honey.
  float side = 0.0;
  vec3 q = p; vec3 through = vec3(1.0); float depth = 0.0; vec3 hn = gn;
  if (wet > 0.0) {
    hn = normalize(vec3(-L.g, 1.0, -L.b));
    if (dot(hn, -d) < 0.05) hn = normalize(hn - d * (0.05 - dot(hn, -d)));
    vec3 rf = refract(d, hn, 1.0 / 1.49);
    float s = 0.0;
    for (int i = 0; i < 14; i++) {
      q = p + rf * s;
      float g = q.y - field(q.xz).x;
      if (g < 0.01) break;
      s += max(g * 0.6, 0.02);
    }
    if (length(q.xz) > 7.0 || q.y < 1.6) s *= 0.8; // clear against the white plate
    depth = s * 1.4;
    vec4 Bq = textureLod(tBake, domUV(q.xz), 0.0);
    gn = normalize(vec3(-Bq.y, 1.0, -Bq.z));
    open = mix(open, Bq.a, 0.5);
    float over = max(textureLod(tLook, domUV(q.xz), 0.0).r, 0.0) / sqrt(1.0 + dot(Bq.yz, Bq.yz) * 0.5);
    // A run on a wall is seen edge to edge, with light that came down through it.
    side = smoothstep(0.75, 0.25, hn.y);
    through = exp(-AMBER * (s * 1.4 * (1.0 + 1.6 * side) + over * (1.15 + side)));
    if (length(q.xz) > 7.0 || q.y < 1.6) through.g *= 0.74 + 0.26 * exp(-s * 9.0);
  }
  Mat m = solid(q, gn, px, under > 0.5);
  if (under > 0.5) m.alb *= smoothstep(6.8, 7.8, r);
  float nl = max(dot(m.n, uSun), 0.0);
  float wrap = mix(nl, max((dot(m.n, uSun) + 0.35) / 1.35, 0.0), m.glow * 0.45);
  float sunQ = sun;
  if (wet > 0.0) { // honey spreads the light that enters it
    sunQ = mix(sun, dipShadow(q) * gobo(q) * (0.15 + 0.85 * L.a), 0.4 * smoothstep(0.3, 0.8, hn.y) * (1.0 - exp(-depth * 5.0)));
    wrap = mix(wrap, 0.62, 0.55 * wet * smoothstep(0.2, 0.7, hn.y) * (1.0 - exp(-depth * 5.0)));
  }
  vec3 E = SUNC * sunQ * wrap + skyLight(m.n) * open * open;
  // Sun that has been through the crust and the crumb comes back out warm.
  E += m.glow * vec3(1.0, 0.42, 0.12) * 0.22 * sun * smoothstep(0.0, -0.4, dot(m.n, uSun) - 0.2);
  // Neighbours lend each other colour in the hollows.
  E += m.alb * (1.0 - open) * (0.4 + 1.1 * sun) * mix(vec3(0.42, 0.33, 0.27), vec3(0.95, 0.6, 0.35), m.glow);
  col = m.alb * E * 0.52;
  vec3 v = -d;
  if (m.gloss > 0.0 && wet < 1.0) {
    vec3 rr = reflect(d, m.n);
    float f = 0.04 + 0.96 * pow(1.0 - max(dot(m.n, v), 0.0), 5.0);
    float rough = mix(0.5, 0.05, m.gloss);
    col += (m.gloss > 0.5 ? mirror(p + gn * 0.05, rr, rough) : room(rr, rough)) * f * mix(0.35, 1.0, m.gloss) * open * (1.0 - wet);
    vec3 hv = normalize(v + uSun);
    col += SUNC * sun * pow(max(dot(m.n, hv), 0.0), mix(18.0, 420.0, m.gloss)) * mix(0.05, 1.6, m.gloss) * (1.0 - wet);
  }
  if (wet > 0.0) {
    vec3 inside = col * through;
    // Fine bubbles and pollen glow a little where the sun is in it.
    vec3 haze = vec3(1.0, 0.46, 0.055) * (1.0 - exp(-depth * 0.55)) * (0.10 * open + 0.42 * sunQ);
    inside += haze * exp(-AMBER * depth * 0.25);
    if (length(q.xz) > 7.0 || q.y < 1.6) inside += vec3(1.0, 0.36, 0.012) * 0.12 * (1.0 - exp(-depth * 3.0));
    inside += vec3(1.0, 0.27, 0.010) * side * 0.13 * (0.45 + sun) * (1.0 - exp(-depth * 5.0));
    float f = 0.039 + 0.961 * pow(1.0 - max(dot(hn, v), 0.0), 5.0);
    vec3 rr = reflect(d, hn);
    if (rr.y < 0.02) rr = normalize(vec3(rr.x, 0.02 - rr.y * 0.3, rr.z));
    vec3 refl = mirror(p + hn * 0.05, rr, mix(0.012, 0.07, side));
    // Warm and restrained, and nothing at all where the film runs out, or it reads as cling film.
    refl *= mix(vec3(0.62, 0.52, 0.40), vec3(0.95, 0.66, 0.38) * 0.35, side) * smoothstep(0.01, 0.16, L.r);
    vec3 hv = normalize(v + uSun);
    float glint = pow(max(dot(hn, hv), 0.0), 1400.0) * 26.0 + pow(max(dot(hn, hv), 0.0), 160.0) * 0.8;
    vec3 honey = inside * (1.0 - f) + refl * f * mix(0.45, 1.0, open) + SUNC * sun * glint * f * 6.0;
    col = mix(col, honey, wet);
  }
  // The far side of the table falls away into the room.
  gl_FragColor = vec4(col, 1.0);
  vec4 cp = uPV * vec4(p, 1.0);
  gl_FragDepth = clamp(cp.z / cp.w * 0.5 + 0.5, 0.0, 1.0);
}
`

export const OBJ_VERT = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying vec4 vI;
#ifdef USE_INSTANCING
attribute vec4 aInfo;
#endif
void main() {
  vec4 l = vec4(position, 1.0); vec3 n = normal; vL = position; vI = vec4(0.0);
  #ifdef USE_INSTANCING
  l = instanceMatrix * l; n = mat3(instanceMatrix) * n; vI = aInfo;
  #endif
  vec4 w = modelMatrix * l; vW = w.xyz; vN = normalize(mat3(modelMatrix) * n);
  gl_Position = projectionMatrix * viewMatrix * w;
}
`
const OBJ_HEAD = /* glsl */ `
varying vec3 vW; varying vec3 vN; varying vec3 vL; varying vec4 vI;
${NOISE_GLSL}
${LIGHT_GLSL}
float sunAt(vec3 p) {
  float lit = 1.0;
  for (int i = 1; i <= 9; i++) {
    float s = 0.16 * float(i) + 0.035 * float(i * i); vec3 q = p + uSun * s;
    if (inDom(q.xz) < 0.5) break;
    float over = textureLod(tBake, domUV(q.xz), 0.0).r - q.y;
    lit = min(lit, 0.5 - over / (0.08 + s * 0.1));
  }
  return clamp(lit, 0.0, 1.0) * gobo(p);
}
float near(vec3 p, vec3 n) { // sky lost to the surface it sits on
  float h = p.y - (inDom(p.xz) > 0.5 ? textureLod(tBake, domUV(p.xz), 0.0).r : 0.0);
  return mix(smoothstep(-0.1, 1.3, h), 1.0, 0.5 + 0.5 * n.y);
}
`

export const RASP_FRAG = /* glsl */ `
${OBJ_HEAD}
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  // vI.xyz: from the berry's middle to this drupelet, w: which one.
  vec3 o = normalize(vI.xyz);
  float s = sunAt(vW + n * 0.05) * dipShadow(vW);
  float crease = smoothstep(-0.15, 0.75, dot(n, o));
  float nl = dot(n, uSun), body = smoothstep(-0.5, 0.7, dot(o, uSun));
  vec3 flesh = mix(vec3(0.44, 0.012, 0.030), vec3(0.62, 0.035, 0.055), h21(vec2(vI.w, 2.0)));
  vec3 c = flesh * (SUNC * s * max(nl, 0.0) * mix(0.25, 1.0, body) + skyLight(n) * near(vW, n)) * mix(0.12, 1.0, crease) * 0.55;
  // Each drupelet is a drop of juice: light goes in one side and out the other.
  c += vec3(0.95, 0.045, 0.035) * SUNC * s * pow(max(dot(-v, uSun) * 0.5 + 0.5, 0.0), 2.0) * smoothstep(0.75, -0.2, abs(nl)) * 0.10 * crease;
  float f = 0.035 + 0.6 * pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 r = reflect(-v, n);
  c += room(r, 0.10) * f * crease * mix(0.3, 1.0, near(vW, n));
  c += SUNC * s * pow(max(dot(n, normalize(v + uSun)), 0.0), 180.0) * 0.35 * crease;
  // A bloom of the finest down.
  c += vec3(0.75, 0.40, 0.42) * pow(1.0 - max(dot(n, v), 0.0), 3.0) * 0.12 * (0.3 + s);
  gl_FragColor = vec4(c, 1.0);
}
`

export const BLUE_FRAG = /* glsl */ `
${OBJ_HEAD}
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  float s = sunAt(vW + n * 0.05) * dipShadow(vW);
  vec3 q = vL * 3.0 + vI.w * 7.0;
  float rub = smoothstep(0.30, 0.62, vn3(q * 0.9) * 0.6 + vn3(q * 2.7) * 0.3 + vn3(q * 9.0) * 0.1);
  float crown = smoothstep(0.42, 0.18, length(vL.xz)) * step(0.0, vL.y);
  vec3 alb = mix(vec3(0.022, 0.022, 0.060), vec3(0.17, 0.22, 0.42), rub * 0.85);
  alb = mix(alb, vec3(0.045, 0.028, 0.045), crown * 0.8);
  float ao = near(vW, n) * mix(1.0, 0.4, crown);
  vec3 c = alb * (SUNC * s * max(dot(n, uSun), 0.0) + skyLight(n) * ao) * 0.6;
  float f = 0.035 + 0.5 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  c += room(reflect(-v, n), 0.12 + rub * 0.4) * f * ao * mix(1.0, 0.35, rub);
  c += SUNC * s * pow(max(dot(n, normalize(v + uSun)), 0.0), mix(220.0, 14.0, rub)) * mix(0.30, 0.03, rub);
  gl_FragColor = vec4(c, 1.0);
}
`

/** The dipper: turned beech, its grooves full of honey. vI is unused; vL.y runs up the handle. */
export const DIP_FRAG = /* glsl */ `
${OBJ_HEAD}
uniform float uHoneyUp;
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  float s = gobo(vW);
  float a = atan(vL.z, vL.x);
  float grain = vn(vec2(a * 5.0 + vn(vL.xy * 2.0), vL.y * 0.5)) * 0.6 + vn(vec2(a * 19.0, vL.y * 1.3)) * 0.4;
  vec3 wood = mix(vec3(0.52, 0.29, 0.13), vec3(0.76, 0.51, 0.27), grain) * (0.92 + 0.16 * vn(vec2(a * 60.0, vL.y * 3.0)));
  float coat = uHoneyUp;
  vec3 c = wood * (SUNC * s * max(dot(n, uSun), 0.0) + skyLight(n)) * 0.5;
  if (coat > 0.5) {
    float edge = 1.0 - max(dot(n, v), 0.0);
    float groove = 0.5 + 0.5 * cos(vL.y / 2.9 * 6.0 * 6.2832);
    float L = 0.05 + 0.50 * edge + 0.95 * groove + 0.3 * vn(vL.xy * 1.5);
    c *= 1.0 - 0.45 * groove;
    vec3 through = exp(-AMBER * L);
    c = c * through * 1.25 + vec3(1.0, 0.36, 0.02) * SUNC * s * 0.030 * exp(-AMBER * L * 0.3) * (0.4 + 1.6 * pow(max(dot(-v, uSun) * 0.5 + 0.5, 0.0), 2.0));
    float f = 0.039 + 0.961 * pow(edge, 5.0);
    c = c * (1.0 - f) + room(reflect(-v, n), 0.30) * f * vec3(0.75, 0.50, 0.26) + SUNC * s * pow(max(dot(n, normalize(v + uSun)), 0.0), 700.0) * 1.2;
  } else {
    c += room(reflect(-v, n), 0.45) * 0.035;
  }
  gl_FragColor = vec4(c, 1.0);
}
`

/** The falling thread, a rope of clear honey lit from behind. */
export const THREAD_FRAG = /* glsl */ `
${OBJ_HEAD}
uniform sampler2D tBack; uniform vec2 uRes; uniform float uThick;
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  float c0 = max(dot(n, v), 0.0);
  float R = max(uThick, 0.05);
  float L = 2.0 * R * c0 * 1.1 + 0.03;
  vec2 uv = gl_FragCoord.xy / uRes;
  // A rope of liquid is a strong lens: what stands behind it is flipped across.
  vec3 nv = (viewMatrix * vec4(n, 0.0)).xyz;
  vec3 back = textureLod(tBack, clamp(uv - nv.xy * vec2(0.05, 0.03), 0.002, 0.998), 0.0).rgb;
  float s = gobo(vW);
  vec3 c = back * exp(-AMBER * L);
  c += vec3(1.0, 0.36, 0.02) * SUNC * s * (0.085 + 0.20 * pow(1.0 - c0, 2.0)) * (1.0 - exp(-L * 2.5)) ;
  c += vec3(1.0, 0.55, 0.12) * SUNC * s * 0.35 * pow(max(dot(refract(-v, n, 0.67), uSun), 0.0), 6.0);
  float f = 0.039 + 0.961 * pow(1.0 - c0, 5.0);
  c = c * (1.0 - f) + room(reflect(-v, n), 0.02) * f + SUNC * s * pow(max(dot(n, normalize(v + uSun)), 0.0), 500.0) * 1.0;
  // Where it goes in, thread and pool are one liquid and the edge between them is gone.
  vec2 lu = domUV(vW.xz);
  float top = textureLod(tBake, lu, 0.0).r + textureLod(tLook, lu, 0.0).r;
  float into = smoothstep(-0.05, 0.12 + 1.7 * R, vW.y - top);
  gl_FragColor = vec4(c, into * smoothstep(0.0, 0.32, c0));
}
`

/** Coffee, out of focus at the back of the table. */
export const CUP_FRAG = /* glsl */ `
${OBJ_HEAD}
uniform float uPart; // 0 glazed cup and saucer, 1 coffee
void main() {
  vec3 v = normalize(cameraPosition - vW), n = normalize(vN);
  if (dot(n, v) < -0.3) n = -n;
  float s = gobo(vW);
  float r = length(vL.xz);
  float f = 0.04 + 0.96 * pow(1.0 - max(dot(n, v), 0.0), 5.0);
  vec3 c;
  if (uPart < 0.5) {
    vec3 alb = mix(vec3(0.24, 0.40, 0.50), vec3(0.38, 0.52, 0.58), vn(vL.xy * 1.2 + vL.z)) ;
    alb = mix(alb, vec3(0.36, 0.20, 0.11), smoothstep(4.62, 4.75, vL.y) + smoothstep(5.55, 5.7, r));
    // Inside the cup, and on the saucer in its shade, the sun is cut off by the wall.
    vec2 sd = normalize(uSun.xz);
    float down = -dot(vL.xz, sd), across = abs(dot(vL.xz, vec2(-sd.y, sd.x)));
    float shade = vL.y < 1.25 ? 1.0 - smoothstep(3.75, 3.1, across) * smoothstep(-2.6, -1.2, down) : 1.0;
    c = alb * (SUNC * s * shade * max(dot(n, uSun), 0.0) + skyLight(n) * (vL.y < 1.25 ? 0.22 + 0.7 * smoothstep(1.9, 5.0, r) : 0.45 + 0.55 * smoothstep(0.4, 2.6, vL.y))) * 0.52;
    // From the saucer in front of it, the cup is what you see mirrored.
    c += room(reflect(-v, n), 0.06) * f * (vL.y < 1.25 ? mix(0.08, 1.0, smoothstep(2.9, 4.2, abs(vL.x + 0.12 * vL.z)) * smoothstep(-1.0, 3.0, abs(vL.x) - vL.z + 3.0)) : 1.0);
  } else {
    float ring = smoothstep(2.5, 3.2, r + 0.5 * (vn(vL.xz * 2.0) - 0.5));
    vec3 alb = mix(vec3(0.040, 0.014, 0.006), vec3(0.50, 0.23, 0.08), ring * 0.85 + 0.30 * smoothstep(0.40, 0.78, fbm(vL.xz * 0.9 + 1.2 * vec2(vn(vL.xz * 0.8), vn(vL.zx * 0.8 + 5.0)))));
    alb *= 0.8 + 0.4 * vn(vL.xz * 9.0);
    float lit = smoothstep(-0.4, 0.4, 3.1 - length(vL.xz - uSun.xz * -1.0));
    c = alb * (SUNC * s * lit * uSun.y + skyLight(n) * 0.7) * 0.5;
    c += room(reflect(-v, n), 0.03) * f * 0.35;
  }
  gl_FragColor = vec4(c, 1.0);
}
`

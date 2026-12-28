import * as THREE from "three"
import { NOISE, PACK } from "../ice/sky"

/** The room, in metres: panelled walls, an oak floor, three tall windows on the left. */
export const ROOM = { x: 4.2, y: 4.1, back: -1.7, front: 6.3 }
/** Towards the sun. */
export const SUN = new THREE.Vector3(-1, 0.44, 0.8).normalize()
const v3 = (v: THREE.Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`

/** What reaches a point: sun through the panes, sky through the windows, and what the floor throws back. */
export const LIGHT = /* glsl */ `
${NOISE}
const vec3 SUN = ${v3(SUN)};
const vec3 RLO = vec3(${-ROOM.x}, 0.0, ${ROOM.back}), RHI = vec3(${ROOM.x}, ${ROOM.y}, ${ROOM.front});
const vec3 EYE0 = vec3(0.0, 1.6, 2.0);
const vec3 SUNLIGHT = vec3(10.5, 8.9, 6.9);
uniform highp sampler2DShadow tShade; uniform mat4 uShade; uniform samplerCube tEnv; uniform float uFirst;
float slot(float a, float half_, float w) { return smoothstep(-w, w, half_ - abs(a)); }
// How much of a window is open at a place on the left wall.
float pane(float z, float y, float w) {
  float s = 0.0;
  for (int i = 0; i < 3; i++) {
    float a = z - (1.2 + 1.8 * float(i));
    float k = slot(a, 0.63, w) * slot(y - 2.0, 1.50, w);
    k *= 1.0 - slot(a, 0.042, w);
    float b = abs(fract((y - 0.5) / 0.60) - 0.5) * 0.60;
    k *= 1.0 - smoothstep(-w, w, b - 0.283);
    s += k;
  }
  return s;
}
float sunlit(vec3 p) {
  float t = (RLO.x - p.x) / SUN.x; vec3 q = p + SUN * t;
  return pane(q.z, q.y, 0.004 + 0.0052 * t);
}
// Taps on the map's own grid, the outer ones weighed by how far in we are, so the edge has no steps.
float shade(vec3 p) {
  vec4 q = uShade * vec4(p, 1.0); vec2 at = q.xy * 1024.0, c = floor(at) + 0.5, f = at - floor(at); float s = 0.0;
  vec3 a = vec3(1.0 - f.x, 1.0, f.x), b = vec3(1.0 - f.y, 1.0, f.y);
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++)
    s += texture(tShade, vec3((c + vec2(float(i), float(j))) / 1024.0, q.z)) * (i == -2 ? a.x : i == 2 ? a.z : 1.0) * (j == -2 ? b.x : j == 2 ? b.z : 1.0);
  return s / 16.0;
}
// The sky in the windows, as nine bright patches.
vec3 sky(vec3 p, vec3 n) {
  float s = 0.0;
  for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) {
    vec3 d = vec3(RLO.x, 1.0 + 1.0 * float(j), 1.2 + 1.8 * float(i)) - p; float r2 = dot(d, d) + 0.25; d *= inversesqrt(r2);
    s += max(dot(d, n) * 0.92 + 0.08, 0.0) * max(-d.x, 0.0) / r2;
  }
  return vec3(0.80, 0.95, 1.10) * s * 2.6;
}
vec3 fill(vec3 p, vec3 n) {
  // The sun's patches on the floor and the wall light the room from below and behind.
  vec3 a = vec3(-1.6, 0.0, 1.2) - p; float ra = dot(a, a) + 1.2; a *= inversesqrt(ra);
  vec3 c = vec3(1.0, 0.66, 0.36) * 2.6 * max(dot(a, n) * 0.7 + 0.3, 0.0) * max(-a.y, 0.1) / ra;
  vec3 up = vec3(0.34, 0.35, 0.33) * (0.75 + 0.25 * n.y);
  return c + up;
}
vec3 ambient(vec3 p, vec3 n) { return sky(p, n) + fill(p, n); }
// What the room looks like from p in the direction d. The picture was taken from one place, so aim for where the ray lands.
vec3 seen(vec3 p, vec3 d, float lod) {
  vec3 t = max((RLO - p) / d, (RHI - p) / d);
  return textureLod(tEnv, p + d * min(t.x, min(t.y, t.z)) - EYE0, lod).rgb;
}
`

/** Every wall, the floor and the ceiling. */
const VERT = "varying vec3 vP; varying vec3 vN; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; vN = -normal; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }"
const FRAG = /* glsl */ `
${LIGHT} ${PACK}
uniform sampler2D tMirror; uniform vec2 uRes; uniform sampler2D tDazzleW; uniform sampler2D tDazzleF; uniform vec4 uFeet[4]; uniform vec3 uEye;
varying vec3 vP; varying vec3 vN;
vec3 open_(vec4 c) { return c.rgb / max(1.0 - max(c.r, max(c.g, c.b)), 0.03); }
// A moulding's section: a quirk, a round and a slope, measured from its outer edge.
float ogee(float d) {
  float a = smoothstep(0.0, 0.010, d) * 0.016;
  float t = clamp((d - 0.012) / 0.030, 0.0, 1.0); a += 0.020 * sqrt(max(1.0 - (2.0 * t - 1.0) * (2.0 * t - 1.0), 0.0)) * step(0.012, d) * step(d, 0.042);
  a -= 0.028 * smoothstep(0.042, 0.080, d);
  return a;
}
float rect(vec2 p, vec2 b) { vec2 q = abs(p) - b; return -(length(max(q, 0.0)) + min(max(q.x, q.y), 0.0)); }
// How far the joinery stands out from the wall. u along it, y up.
float relief(vec2 w) {
  float cell = 1.40, u = abs(fract(w.x / cell + 0.5) - 0.5) * cell;
  float h = ogee(rect(vec2(u, w.y - 2.36), vec2(0.56, 1.18)));
  h += ogee(rect(vec2(u, w.y - 0.545), vec2(0.56, 0.255)));
  // A raised field inside the lower ones.
  h += 0.010 * smoothstep(0.0, 0.03, rect(vec2(u, w.y - 0.545), vec2(0.40, 0.095)));
  float r = w.y - 0.94;
  h += 0.040 * smoothstep(0.0, 0.006, r) * (1.0 - smoothstep(0.050, 0.058, r)) + 0.022 * smoothstep(-0.03, 0.0, r) * (1.0 - smoothstep(0.058, 0.078, r));
  h += 0.030 * (1.0 - smoothstep(0.150, 0.156, w.y)) + 0.016 * (1.0 - smoothstep(0.156, 0.196, w.y));
  float c = w.y - 3.72; h += 0.10 * smoothstep(0.0, 0.20, c) + 0.02 * smoothstep(0.0, 0.008, c);
  return h;
}
vec4 oak(vec2 p, out vec3 n) {
  const float N = 6.0; const float W = 0.092;
  vec2 q = mat2(0.70711, 0.70711, -0.70711, 0.70711) * p / W, c = floor(q); float k = mod(c.x - c.y, 2.0 * N);
  bool flat_ = k < N;
  vec2 id = flat_ ? vec2(c.x - k, c.y) : vec2(c.x, c.y - (2.0 * N - 1.0 - k));
  vec2 l = flat_ ? vec2(q.x - id.x, q.y - id.y) : vec2(q.y - id.y, q.x - id.x);
  float h = fract(sin(dot(id, vec2(12.9898, 78.233)) + (flat_ ? 0.0 : 3.1)) * 43758.5453), h2 = fract(h * 57.31);
  vec2 g = l * W + h * 13.0;
  float px = length(fwidth(p));
  float grain = nz(vec2(g.x * 0.35, g.y * 5.5 + 0.10 * nz(g * vec2(0.9, 1.7)).x)).x, fine = nz(vec2(g.x * 1.1, g.y * 21.0)).w;
  vec3 a = mix(vec3(0.135, 0.074, 0.038), vec3(0.290, 0.180, 0.104), clamp(grain * 1.25 - 0.18 + (h - 0.5) * 0.55, 0.0, 1.0));
  a *= 0.80 + 0.4 * mix(0.5, fine, 1.0 - smoothstep(0.002, 0.012, px));
  // Pores, short dark dashes along the grain.
  a *= 1.0 - 0.35 * smoothstep(0.62, 0.80, nz(vec2(g.x * 2.4, g.y * 34.0) + h).z) * (1.0 - smoothstep(0.002, 0.008, px));
  vec2 e = min(l, vec2(N, 1.0) - l) * W; float gap = min(e.x, e.y);
  float seam = 1.0 - smoothstep(0.0008, 0.0022 + px * 0.6, gap) * 1.0; seam *= min(1.0, 0.0035 / max(px, 0.0035) + 0.25);
  a *= 1.0 - 0.75 * seam;
  n = normalize(vec3((h - 0.5) * 0.012, 1.0, (h2 - 0.5) * 0.012) + vec3(grain - 0.5, 0.0, fine - 0.5) * 0.010);
  return vec4(a, seam);
}
vec3 outside(vec3 p, vec3 d) {
  float up = d.y;
  vec3 c = mix(vec3(6.2, 6.6, 6.9), vec3(2.6, 4.2, 6.6), smoothstep(0.0, 0.7, up));
  // A garden wall of trees, out of focus.
  float a = atan(d.z, -d.x);
  float tree = 0.10 + 0.30 * nz(vec2(a * 0.35, 0.3)).x + 0.12 * nz(vec2(a * 1.3, up * 1.1)).y;
  vec3 leaf = mix(vec3(0.20, 0.32, 0.10), vec3(1.5, 1.7, 0.7), smoothstep(0.45, 0.8, nz(vec2(a * 0.9, up * 1.2)).x));
  c = mix(c, leaf, 1.0 - smoothstep(-0.03, 0.03, up - tree + 0.08));
  return c + vec3(26.0, 21.0, 15.0) * pow(max(dot(d, SUN), 0.0), 160.0);
}
void main() {
  vec3 n = normalize(vN), v = normalize(vP - (uFirst > 0.5 ? EYE0 : uEye)), p = vP; vec3 c; float px = length(fwidth(p));
  if (n.y > 0.5) {
    vec3 f; vec4 o = oak(p.xz, f);
    float s = sunlit(p) * shade(p + vec3(0.0, 0.004, 0.0));
    float ao = 1.0; for (int i = 0; i < 4; i++) { vec2 d = p.xz - uFeet[i].xy; ao *= 1.0 - uFeet[i].w * exp(-dot(d, d) / (uFeet[i].z * uFeet[i].z)); }
    vec3 E = SUNLIGHT * SUN.y * s + ambient(p, vec3(0.0, 1.0, 0.0)) * ao * (1.0 - 0.5 * exp(-(p.z - RLO.z) * 9.0));
    vec2 zq = (p.xz - vec2(-4.2, -1.7)) / vec2(8.4, 5.2); vec3 z = textureLod(tDazzleF, zq, 1.6).rgb * 0.45 + textureLod(tDazzleF, zq, 3.2).rgb * 0.45;
    c = o.rgb * (E + z) * 0.95;
    float F = (0.04 + 0.96 * pow(1.0 - max(-dot(v, f), 0.0), 5.0)) * (1.0 - 0.6 * o.a);
    vec3 r = reflect(v, f);
    vec3 m = uFirst > 0.5 ? vec3(0.4) : open_(textureLod(tMirror, gl_FragCoord.xy / uRes + f.xz * vec2(0.55, 1.1), 1.1 + 2.0 * nz(p.xz * 0.21).x));
    c += m * F * 0.85;
    vec3 H = normalize(SUN - v); c += SUNLIGHT * s * F * 0.30 * pow(max(dot(f, H), 0.0), 190.0) * 8.0;
  } else if (n.y < -0.5) {
    vec2 q = abs(p.xz - vec2(0.0, 2.3)); float d = max(q.x - 3.5, q.y - 3.3);
    float line = ogee(-d) + ogee(-d - 0.16);
    // Plaster coffers, and a rose in the middle.
    vec2 k = abs(fract((p.xz - vec2(0.0, 2.3)) / vec2(1.55, 1.45) + 0.5) - 0.5) * vec2(1.55, 1.45); float rose = length(p.xz - vec2(0.0, 2.3));
    float coffer = min(0.62 - k.x, 0.58 - k.y); line += step(0.16, -d) * step(0.75, rose) * 0.8 * ogee(coffer) + 0.8 * ogee(0.70 - rose) + 0.8 * ogee(0.42 - rose);
    c = vec3(0.70, 0.68, 0.62) * ambient(p, normalize(n + vec3(0.0, 0.0, line * 6.0))) * (0.9 + 3.0 * line);
  } else {
    bool side = abs(n.x) > 0.5;
    vec2 w = side ? vec2(p.z - 0.3, p.y) : vec2(p.x, p.y);
    vec3 T = side ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    float win = 0.0, frame = 0.0;
    if (n.x > 0.5) { win = pane(p.z, p.y, 0.003 + px * 0.5); for (int i = 0; i < 3; i++) { vec2 b = abs(vec2(p.z - (1.2 + 1.8 * float(i)), p.y - 2.0)) - vec2(0.74, 1.62); frame = max(frame, 1.0 - smoothstep(0.0, 0.01, max(b.x, b.y))); } }
    float e = max(0.0012, px * 0.6), h = relief(w);
    vec2 g = vec2(relief(w + vec2(e, 0.0)) - relief(w - vec2(e, 0.0)), relief(w + vec2(0.0, e)) - relief(w - vec2(0.0, e))) / (2.0 * e) * (1.0 - frame);
    // Brushed on by hand: long faint strokes, and it has sunk a little into the boards.
    vec2 brush = vec2(nz(vec2(w.x * 6.0, w.y * 0.45)).x, nz(w * 0.35 + 0.3).y) - 0.5;
    vec3 N = normalize(n - T * (g.x + brush.x * 0.018) - vec3(0.0, 1.0, 0.0) * (g.y + brush.y * 0.02));
    vec3 paint = vec3(0.030, 0.069, 0.052) * (0.92 + 0.3 * brush.y);
    if (frame > 0.0) paint = mix(paint, vec3(0.62, 0.60, 0.53), frame);
    float s = 0.0, open = 1.0;
    vec3 z = vec3(0.0);
    if (!side && n.z > 0.5) {
      vec2 zq = (p.xy - vec2(-4.2, 0.0)) / vec2(8.4, 4.2); z = textureLod(tDazzleW, zq, 1.2).rgb * 0.5 + textureLod(tDazzleW, zq, 3.0).rgb * 0.5;
      s = sunlit(p + n * h) * shade(p + n * 0.012);
      // The mouldings shade each other: walk a little way towards the sun.
      if (s > 0.0) { vec2 dir = vec2(SUN.x, SUN.y) / SUN.z; float hit = 0.0; for (int i = 1; i <= 9; i++) { float t = 0.0065 * float(i) * (1.0 + 0.12 * float(i)); hit = max(hit, (relief(w + dir * t) - h - t) * 260.0); } s *= 1.0 - clamp(hit, 0.0, 1.0); }
      open = 1.0 - 0.55 * smoothstep(0.004, 0.022, relief(w + vec2(0.0, 0.012)) * 0.5 + relief(w - vec2(0.0, 0.012)) * 0.5 - h) - 0.2 * exp(-p.y * 14.0);
    } else if (n.x < -0.5) s = sunlit(p);
    vec3 E = SUNLIGHT * max(dot(N, SUN), 0.0) * s + ambient(p, N) * open + z * max(dot(N, n), 0.0);
    c = paint * E;
    float F = 0.04 + 0.96 * pow(1.0 - clamp(-dot(v, N), 0.0, 1.0), 5.0);
    if (uFirst < 0.5) c += seen(p, reflect(v, normalize(mix(N, n, 0.6))), 4.6) * F * 0.55 * open;
    vec3 H = normalize(SUN - v); float nh = max(dot(N, H), 0.0);
    c += SUNLIGHT * s * 0.04 * pow(nh, 70.0) * 5.0;
    if (n.z < -0.5) {
      // Behind us: double doors standing open on a lit hall, and two gilt mirrors.
      vec2 b = abs(p.xy - vec2(1.5, 1.4)) - vec2(0.85, 1.4); float d = max(b.x, b.y);
      vec3 hall = vec3(1.9, 1.5, 1.0) * (0.35 + 0.65 * smoothstep(0.0, 2.6, p.y)) * (1.0 - 0.5 * smoothstep(0.2, 0.9, abs(p.x - 1.5)));
      c = mix(c, vec3(0.62, 0.60, 0.53) * ambient(p, n), 1.0 - smoothstep(0.10, 0.12, d)); c = mix(c, hall, 1.0 - smoothstep(0.0, 0.02, d));
      vec2 m = abs(p.xy - vec2(-1.6, 2.2)) - vec2(0.62, 0.95); float md = max(m.x, m.y);
      c = mix(c, vec3(0.9, 0.6, 0.2) * (0.5 + 1.5 * smoothstep(0.02, 0.05, abs(md - 0.05))), 1.0 - smoothstep(0.10, 0.11, md)); c = mix(c, vec3(0.9, 1.0, 1.0) * (0.5 + 0.6 * (1.0 - smoothstep(1.2, 3.2, p.y))), 1.0 - smoothstep(0.0, 0.01, md));
    }
    c = mix(c, outside(p, normalize(p - vec3(0.0, 1.5, 1.6))), win);
  }
  gl_FragColor = uFirst > 0.5 ? vec4(c, 1.0) : pack(c);
}`

export function createRoom(shared: Record<string, THREE.IUniform>) {
  const g = new THREE.BoxGeometry(ROOM.x * 2, ROOM.y, ROOM.front - ROOM.back)
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: shared, side: THREE.BackSide }))
  mesh.position.set(0, ROOM.y / 2, (ROOM.front + ROOM.back) / 2)
  mesh.frustumCulled = false
  return mesh
}

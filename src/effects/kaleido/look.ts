import * as THREE from "three"
import { CORNERS, IMAGES, MIRRORS, OUTER } from "./symmetry"
import { MOST_PLANES } from "./stones"

/** Shaders for the globe: a lit core, glass over it, and the mirrors around. */

const v3 = (v: { x: number; y: number; z: number }) => `vec3(${v.x.toFixed(6)}, ${v.y.toFixed(6)}, ${v.z.toFixed(6)})`

/** Half of what the flat picture of the cell spans, at height 1. */
const SPAN = OUTER * 1.06
/** The core's surface. */
export const FLOOR = 1

/** Bright values are folded in before the samples of an edge are averaged, or it stays jagged. */
const PACK = /* glsl */ `
vec4 pack(vec3 c) { c = max(c, vec3(0.0)); return vec4(c / (1.0 + max(c.r, max(c.g, c.b))), 1.0); }
`

const FOLD = /* glsl */ `
const vec3 M0 = ${v3(MIRRORS[0])};
const vec3 M1 = ${v3(MIRRORS[1])};
const vec3 M2 = ${v3(MIRRORS[2])};
// Follows a point back through the mirrors, and counts them in w.
vec4 folded(vec3 p) {
  float n = 0.0;
  for (int i = 0; i < 6; i++) {
    float a = dot(p, M0); if (a < 0.0) { p -= 2.0 * a * M0; n += 1.0; }
    float b = dot(p, M1); if (b < 0.0) { p -= 2.0 * b * M1; n += 1.0; }
    float c = dot(p, M2); if (c < 0.0) { p -= 2.0 * c * M2; n += 1.0; }
    if (a >= 0.0 && b >= 0.0 && c >= 0.0) break;
  }
  return vec4(p, n);
}
vec2 onMap(vec3 p) { return p.xy / p.z * ${(0.5 / SPAN).toFixed(6)} + 0.5; }
`

/** The room the globe hangs in: a tall window, a warm wall and a pale floor. */
const ROOM = /* glsl */ `
uniform vec3 uGround;
float pane(vec2 q, vec2 half_, float soft) { vec2 d = smoothstep(half_ + soft, half_ - soft, abs(q)); return d.x * d.y; }
vec3 room(vec3 d) {
  vec3 c = mix(uGround * 0.3 + 0.12, vec3(1.0, 0.93, 0.85), smoothstep(-0.9, 0.7, d.y));
  // Behind the globe is the light of the ground.
  c = mix(c, uGround * 0.22, smoothstep(0.1, -0.7, d.z));
  vec3 key = normalize(vec3(-0.62, 0.62, 0.56));
  vec3 kx = normalize(cross(vec3(0.0, 1.0, 0.0), key)), ky = cross(key, kx);
  float f = dot(d, key);
  if (f > 0.0) {
    vec2 q = vec2(dot(d, kx), dot(d, ky)) / f;
    float bars = smoothstep(0.008, 0.02, abs(q.x)) * smoothstep(0.008, 0.02, abs(abs(q.y) - 0.105));
    c += vec3(21.0, 19.5, 17.5) * pane(q, vec2(0.21, 0.31), 0.03) * mix(0.35, 1.0, smoothstep(-0.3, 0.3, q.y)) * bars;
  }
  vec3 rim = normalize(vec3(0.95, 0.12, -0.1));
  c += vec3(3.2, 2.3, 1.6) * smoothstep(0.86, 0.94, dot(d, rim));
  c += vec3(0.9, 1.0, 1.3) * smoothstep(0.75, 1.0, -d.y) * 0.6;
  return c;
}
`

const CORE = /* glsl */ `
const vec2 ROSE = vec2(${CORNERS[1].x.toFixed(5)}, ${CORNERS[1].y.toFixed(5)});
// Lines cut on a turning lathe, waving about the corner where ten faces meet, each a small groove that takes the light on one side.
float groove(vec2 q) {
  vec2 o = q - ROSE;
  float r = length(o), a = atan(o.y, o.x);
  float l = r * 70.0 + 0.62 * abs(sin(a * 15.0 + floor(r * 7.0) * 1.5708));
  return l * 6.2832;
}
float engraved(vec2 q, float w) {
  return cos(groove(q)) * (1.0 - smoothstep(0.14, 0.42, w * 70.0)) * smoothstep(0.03, 0.12, length(q - ROSE));
}
// The core glows from the middle of each face, a little less towards the mirrors. w: the size of a pixel on it.
vec3 core(vec2 q, float w) {
  float r = length(q) * ${(1 / OUTER).toFixed(5)};
  vec3 c = mix(vec3(2.5, 2.3, 2.05), vec3(0.75, 0.55, 0.5), smoothstep(0.05, 0.9, r));
  return c * (1.0 + vec3(0.07) * engraved(q, w));
}
`

const SHADE = /* glsl */ `
// Faces turned from the window hold a little less light, so the whole reads round.
float shade(vec3 up) { return mix(0.42, 1.28, smoothstep(-0.4, 1.0, dot(up, normalize(vec3(-0.45, 0.5, 0.74))))); }
`

const PLACED = /* glsl */ `
uniform mat3 uCell[${IMAGES.length / 2 + 12}];
uniform vec3 uEye; uniform vec3 uPos; uniform mat3 uRot; uniform float uSize;
`

const WORLD = /* glsl */ `gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);`

const GEM_VERT = /* glsl */ `
${PLACED}
centroid varying vec3 vPos; flat varying vec3 vN; flat varying vec3 vEye; flat varying mat3 vCell; flat varying vec3 vUp;
void main() {
  mat3 cell = uCell[gl_InstanceID];
  vec3 world = cell * (uRot * (position * uSize) + uPos);
  vEye = transpose(uRot) * (transpose(cell) * uEye - uPos) / uSize;
  vPos = position; vN = normal; vCell = cell; vUp = cell * normalize(uPos);
  // Half of the pictures are mirrored, so which way a face winds says nothing.
  if (dot(normal, vEye - position) <= 0.0) gl_Position = vec4(0.0, 0.0, 9.0, 1.0);
  else ${WORLD}
}
`

const BEHIND = /* glsl */ `
uniform sampler2D tMap; uniform float uBack; uniform float uCut;
// What lies the way this ray leaves the glass: whatever is under it in the cell, or the room.
vec3 behind(vec3 p, vec3 d, float lod) {
  float b = dot(p, d), low = -b / length(p), h = b * b - dot(p, p) + uBack * uBack;
  if (low > 0.06 && h > 0.0) {
    vec3 q = p + d * (-b - sqrt(h));
    // The light sits below: a ray that leaves at a slant finds little of it, and now and then one finds a spark.
    vec2 k = fract(d.xy * 2.7 + 0.5) - 0.5;
    float lamp = 0.36 + pow(low, 3.5) + 3.2 * smoothstep(0.15, 0.07, length(k)) * smoothstep(0.1, 0.35, length(d.xy));
    return textureLod(tMap, onMap(folded(q).xyz), lod).rgb * mix(0.82, lamp, uCut);
  }
  return vec3(-1.0);
}
`

const GEM_FRAG = /* glsl */ `
${PACK} ${FOLD} ${ROOM} ${SHADE} ${BEHIND}
uniform vec3 uPos; uniform mat3 uRot; uniform float uSize;
uniform vec4 uPlane[${MOST_PLANES}]; uniform int uPlanes; uniform vec3 uSoak; uniform float uSpread; uniform float uRipple; uniform float uBody;
centroid varying vec3 vPos; flat varying vec3 vN; flat varying vec3 vEye; flat varying mat3 vCell; flat varying vec3 vUp;
const float IOR = 1.56;
// The slow waves of glass that was rolled by hand.
vec3 rippled(vec2 p) {
  return vec3(sin(p.x * 4.3 + 1.7 * sin(p.y * 3.1)) + 0.5 * sin(p.y * 9.7 + p.x * 5.1), sin(p.y * 4.9 + 1.5 * sin(p.x * 3.7 + 1.0)) + 0.5 * sin(p.x * 8.9 - p.y * 4.3), 0.0);
}
float fresnel(float c, float n) { float r = (n - 1.0) / (n + 1.0); r *= r; return r + (1.0 - r) * pow(max(1.0 - c, 0.0), 5.0); }
void main() {
  vec3 v = normalize(vPos - vEye);
  vec3 face = normalize(vN + rippled(vPos.xy) * uRipple);
  float c0 = max(-dot(v, face), 0.0);
  float F = fresnel(c0, IOR);
  vec3 d = refract(v, face, 1.0 / IOR);
  // How near the next facet is: every edge is ground a little round and holds a line of light.
  float brink = 9.0;
  for (int i = 0; i < uPlanes; i++) {
    float c = dot(uPlane[i].xyz, vN);
    if (c > 0.999) continue;
    brink = min(brink, (uPlane[i].w - dot(uPlane[i].xyz, vPos)) / sqrt(1.0 - c * c));
  }
  float px = max(length(fwidth(vPos)) * 0.7, 1e-4);
  float glint = smoothstep(max(px * 1.4, 0.02), 0.0, brink) * min(1.0, 0.03 / px);
  vec3 p = vPos;
  float way = uBody * uSize; vec3 got = vec3(0.0); vec3 left = vec3(1.0);
  for (int k = 0; k < 5; k++) {
    float t = 1e3; vec3 n = vec3(0.0, 0.0, 1.0);
    for (int i = 0; i < uPlanes; i++) {
      float s = dot(uPlane[i].xyz, d);
      if (s < 1e-4) continue;
      float h = max(uPlane[i].w - dot(uPlane[i].xyz, p), 0.0);
      // Not straight out again over the edge it came in by.
      if (k == 0 && h < 0.03) continue;
      h /= s;
      if (h < t) { t = h; n = uPlane[i].xyz; }
    }
    p += d * t; way += t * uSize;
    float c = dot(d, n);
    n = normalize(n + rippled(p.xy + 3.7) * uRipple);
    vec3 o = refract(d, -n, IOR);
    if (dot(o, o) > 0.0) {
      float T = 1.0 - fresnel(dot(o, n), IOR);
      vec3 at = uRot * (p * uSize) + uPos;
      vec3 r = refract(d, -n, IOR - uSpread), b = refract(d, -n, IOR + uSpread);
      if (dot(b, b) == 0.0) b = o;
      vec3 og = uRot * o;
      vec3 g = behind(at, og, 1.0);
      if (g.x < 0.0) g = room(vCell * og) * 0.75;
      else { vec3 x = behind(at, uRot * r, 1.0), y = behind(at, uRot * b, 1.0); if (x.x >= 0.0) g.r = x.r; if (y.x >= 0.0) g.b = y.b; }
      got += left * T * g * exp(-uSoak * way);
      left *= 1.0 - T;
      if (left.x < 0.06) break;
    }
    d = reflect(d, n);
  }
  // Whatever is still bouncing about inside comes out as the glass's own colour.
  got += left * exp(-uSoak * way) * 0.25;
  // Polished by hand, so no facet is quite flat and a reflection has an edge and a slope.
  vec3 world = vCell * (uRot * reflect(v, normalize(vN + (vPos - vN * dot(vPos, vN)) * 0.12 + (face - vN) * 0.12)));
  // At the rim the lamp is behind the stones, and they glow of themselves.
  float rim = 1.0 - max(dot(vUp, -(vCell * (uRot * v))), 0.0);
  got += exp(-uSoak * uSize * 0.8) * 0.4 * rim * rim;
  F = min(F, 0.4);
  vec3 lit = got * shade(vUp) * (1.0 - F) + room(world) * F;
  gl_FragColor = pack(lit * (1.0 + glint * 0.3) + glint * 0.035 * shade(vUp) * (0.35 + exp(-uSoak * uSize * 0.3)));
}
`

const BEAD_VERT = /* glsl */ `
${PLACED}
centroid varying vec3 vPos; centroid varying vec3 vN; flat varying vec3 vEye; flat varying mat3 vCell; flat varying vec3 vUp;
void main() {
  mat3 cell = uCell[gl_InstanceID];
  vec3 world = cell * (uRot * (position * uSize) + uPos);
  vEye = transpose(uRot) * (transpose(cell) * uEye - uPos) / uSize;
  vPos = position; vN = normal; vCell = cell; vUp = cell * normalize(uPos);
  ${WORLD}
}
`

const BEAD_FRAG = /* glsl */ `
${PACK} ${FOLD} ${ROOM} ${SHADE} ${BEHIND}
uniform vec3 uPos; uniform mat3 uRot; uniform float uSize; uniform vec3 uSoak; uniform float uSpread;
centroid varying vec3 vPos; centroid varying vec3 vN; flat varying vec3 vEye; flat varying mat3 vCell; flat varying vec3 vUp;
void main() {
  // The true sphere, not the mesh.
  vec3 v = normalize(vPos - vEye);
  float b = dot(vEye, v), h = max(1.0 - (dot(vEye, vEye) - b * b), 0.0);
  vec3 n = normalize(vEye + v * (-b - sqrt(h)));
  float c0 = max(-dot(v, n), 0.0);
  float F = 0.05 + 0.95 * pow(max(1.0 - c0, 0.0), 5.0);
  vec3 d = refract(v, n, 1.0 / 1.5);
  float t = -2.0 * dot(n, d);
  vec3 p = n + d * t;
  vec3 o = refract(d, -p, 1.5);
  vec3 g = behind(uRot * (p * uSize) + uPos, uRot * o, 1.0);
  if (g.x < 0.0) g = room(vCell * (uRot * o)) * 0.55;
  vec3 w = vCell * (uRot * reflect(v, n));
  gl_FragColor = pack(g * shade(vUp) * exp(-uSoak * t * uSize) * (1.0 - F) + room(w) * F);
}
`

const METAL_FRAG = /* glsl */ `
${PACK} ${FOLD} ${ROOM} ${SHADE} ${BEHIND}
uniform vec3 uPos; uniform mat3 uRot; uniform float uSize; uniform vec3 uTint;
centroid varying vec3 vPos; centroid varying vec3 vN; flat varying vec3 vEye; flat varying mat3 vCell; flat varying vec3 vUp;
void main() {
  vec3 v = normalize(vPos - vEye), n = normalize(vN);
  float c = max(-dot(v, n), 0.0);
  vec3 r = uRot * reflect(v, n);
  vec3 g = behind(uRot * (vPos * uSize) + uPos, r, 2.5);
  if (g.x < 0.0) g = room(vCell * r); else g *= 0.55;
  vec3 F = uTint + (1.0 - uTint) * pow(max(1.0 - c, 0.0), 5.0);
  gl_FragColor = pack(g * F);
}
`

const CORE_VERT = /* glsl */ `
uniform mat3 uCell[${IMAGES.length / 2 + 12}];
centroid varying vec3 vP; centroid varying vec3 vWorld; flat varying mat3 vCell;
void main() {
  mat3 cell = uCell[gl_InstanceID];
  vP = position; vWorld = cell * position; vCell = cell;
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`
const CORE_FRAG = /* glsl */ `
${PACK} ${FOLD} ${ROOM} ${SHADE} ${CORE}
uniform sampler2D tMap; uniform vec3 uEye;
centroid varying vec3 vP; centroid varying vec3 vWorld; flat varying mat3 vCell;
// What colour the glass over a place is, and how much of it there is.
vec4 over(vec3 p, float lod) {
  vec3 t = clamp(textureLod(tMap, onMap(folded(p).xyz), lod).rgb / max(core(p.xy / p.z, 1.0), vec3(0.05)), 0.0, 1.0);
  float much = 1.0 - min(t.r, min(t.g, t.b));
  return vec4(t * much, much);
}
void main() {
  vec2 q = vP.xy / vP.z;
  vec3 v = normalize(vWorld - uEye), up = normalize(vP), N = vCell * up;
  // Dark enamel, turned on a lathe: its sheen runs across the turning marks, and it mirrors the undersides of the glass.
  float px = length(fwidth(q)) * 0.7;
  vec2 across = normalize(q - ROSE + 1e-5);
  vec3 metal = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float lean = (float(i) - 1.5) * 0.2;
    metal += min(room(reflect(v, normalize(vCell * (up + vec3(across * lean, 0.0))))), vec3(5.0)) * 0.25;
  }
  vec3 r = transpose(vCell) * reflect(v, N);
  vec4 near_ = over(vP + r * (0.02 / max(dot(r, up), 0.25)), 2.0), wide = over(vP, 4.2);
  // Stones stand in the way of the window: a firm shadow close by, on the side away from it.
  vec3 away = -(transpose(vCell) * normalize(vec3(-0.62, 0.62, 0.56)));
  float open = 1.0 - 0.9 * max(over(vP - away * 0.014, 1.2).a, near_.a * 0.8);
  float F = pow(max(1.0 + dot(v, N), 0.0), 5.0);
  // Violet in the dark, wine red where the window strikes it.
  float hot = max(metal.r - 0.95, 0.0);
  vec3 c = (min(metal, vec3(1.6)) * mix(vec3(0.085, 0.026, 0.12), vec3(0.6, 0.4, 0.5), F) + vec3(0.75, 0.2, 0.42) * min(hot, 2.5) * 0.2) * open * shade(N);
  // The lamp inside shows through the enamel, most where one looks straight in, and spills out beside the stones.
  float deep = max(-dot(v, N), 0.0);
  float cut = engraved(q, px);
  c += (vec3(0.24, 0.006, 0.065) * pow(deep, 3.0) + vec3(0.8, 0.17, 0.04) * pow(deep, 22.0) * 0.6) * (1.0 + 0.42 * cut) * open;
  c += vec3(0.5, 0.2, 0.05) * smoothstep(0.3, 1.0, cut) * 0.16 * open * shade(N);
  c += (wide.rgb * 0.3 * open + near_.rgb * 0.08) * shade(N);
  // Where two mirrors meet, a drawn gold wire.
  float edge = min(dot(vP, M0), min(dot(vP, M1), dot(vP, M2)));
  float wire = smoothstep(0.0075 + px, 0.0075, edge);
  float slope = clamp(edge / 0.0075, -1.0, 1.0);
  vec3 side = edge == dot(vP, M0) ? M0 : edge == dot(vP, M1) ? M1 : M2;
  vec3 gold = min(room(reflect(v, normalize(vCell * (side * slope * 0.9 + up)))), vec3(3.0)) * vec3(1.0, 0.66, 0.26);
  c = mix(c, (gold * 0.8 + 0.05) * mix(0.35, 1.0, open) * shade(N), wire);
  gl_FragColor = pack(c);
}
`

const MAP_VERT = /* glsl */ `
uniform vec3 uPos; uniform mat3 uRot; uniform float uSize;
varying vec3 vN;
void main() {
  vec3 p = uRot * (position * uSize) + uPos;
  vN = uRot * normal;
  gl_Position = vec4(p.xy / p.z / ${SPAN.toFixed(6)}, 0.0, 1.0);
}
`
const MAP_FRAG = /* glsl */ `
uniform vec3 uSoak; uniform float uThick; uniform float uClear;
varying vec3 vN;
void main() {
  vec3 n = normalize(vN);
  if (n.z < 0.02) discard;
  gl_FragColor = vec4(exp(-uSoak * uThick) * mix(0.25, 1.0, smoothstep(0.1, 0.95, n.z)) * uClear, 1.0);
}
`

const SHOW_FRAG = /* glsl */ `
uniform sampler2D tSrc; varying vec2 vUv;
void main() { gl_FragColor = texture2D(tSrc, vUv); }
`
const FULL_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }
`
const MAP_CORE_FRAG = /* glsl */ `
${FOLD} ${CORE}
varying vec2 vUv;
void main() { gl_FragColor = vec4(core((vUv * 2.0 - 1.0) * ${SPAN.toFixed(6)}, 0.0), 1.0); }
`
const GROUND_FRAG = /* glsl */ `
${PACK} ${FOLD} ${CORE}
const float WALL = 1.7;
uniform sampler2D tMap; uniform vec3 uEye; uniform mat4 uRay; uniform mat3 uTurn; uniform vec3 uGround;
varying vec2 vUv;
void main() {
  vec4 q = uRay * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 d = normalize(q.xyz / q.w - uEye);
  // A wall behind the globe. There is a lamp in the globe, so its whole pattern stands on the wall, larger the further out.
  vec3 w = uEye + d * ((-WALL - uEye.z) / d.z);
  float off = length(w.xy);
  vec3 to = normalize(w), at = to * uTurn;
  vec3 e1 = normalize(cross(at, vec3(0.31, 0.77, 0.55))), e2 = cross(at, e1);
  vec3 thrown = vec3(0.0);
  float soft = mix(0.009, 0.045, smoothstep(1.0, 3.6, off));
  for (int i = 0; i < 20; i++) {
    float a = float(i) * 2.39996, s = sqrt((float(i) + 0.5) / 20.0) * soft;
    vec3 f = folded(at + (e1 * cos(a) + e2 * sin(a)) * s).xyz;
    vec3 t = clamp(textureLod(tMap, onMap(f), mix(2.0, 3.6, smoothstep(1.0, 3.6, off))).rgb / max(core(f.xy / f.z, 1.0), vec3(0.05)), 0.0, 1.0);
    thrown += t * smoothstep(0.1, 0.7, 1.0 - min(t.r, min(t.g, t.b)));
  }
  thrown *= pow(-to.z, 1.7) / 20.0;
  // The window lights the wall too, and the globe keeps some of that off it.
  float day = mix(1.0, 0.5, smoothstep(-3.5, 4.5, w.x * 0.8 - w.y * 0.6));
  day *= mix(0.62, 1.0, smoothstep(0.75, 1.75, length(w.xy - vec2(0.42, -0.42))));
  vec3 c = uGround * (day * 0.5 + 0.35 * exp(-max(off - 1.2, 0.0) * 1.3) + thrown * 0.95) + thrown * vec3(0.62, 0.13, 0.27);
  gl_FragColor = pack(c);
}
`

export function createLook() {
  const shared = {
    uCell: { value: Array.from({ length: IMAGES.length / 2 + 12 }, () => new THREE.Matrix3()) },
    uEye: { value: new THREE.Vector3() },
    uGround: { value: new THREE.Vector3(1.95, 0.66, 0.045) },
  }
  const all: THREE.Material[] = []
  const make = (vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, more: THREE.ShaderMaterialParameters = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...shared, ...uniforms }, side: THREE.DoubleSide, ...more })
    all.push(m)
    return m
  }
  const flat = { depthTest: false, depthWrite: false } as const
  return {
    shared,
    gem: (u: Record<string, THREE.IUniform>) => make(GEM_VERT, GEM_FRAG, u),
    bead: (u: Record<string, THREE.IUniform>) => make(BEAD_VERT, BEAD_FRAG, u, { side: THREE.FrontSide }),
    metal: (u: Record<string, THREE.IUniform>) => make(BEAD_VERT, METAL_FRAG, u),
    core: (u: Record<string, THREE.IUniform>) => make(CORE_VERT, CORE_FRAG, u),
    ground: (u: Record<string, THREE.IUniform>) => make(FULL_VERT, GROUND_FRAG, u, flat),
    show: (u: Record<string, THREE.IUniform>) => make(FULL_VERT, SHOW_FRAG, u, flat),
    mapCore: () => make(FULL_VERT, MAP_CORE_FRAG, {}, flat),
    onMap: (u: Record<string, THREE.IUniform>) => make(MAP_VERT, MAP_FRAG, u, { ...flat, transparent: true, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor }),
    dispose: () => all.forEach((m) => m.dispose()),
  }
}

/** One face of the globe, rounded, to be drawn once for every picture of the cell. A hair too large, so no light shows between two. */
export function face() {
  const n = 10
  const g = new THREE.InstancedBufferGeometry()
  const at: number[] = []
  const index: number[] = []
  const [a, b, c] = CORNERS
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= i; j++) {
      const [u, v] = [(i - j) / n, j / n]
      const p = new THREE.Vector3((a.x + (b.x - a.x) * u + (c.x - a.x) * v) * 1.003, (a.y + (b.y - a.y) * u + (c.y - a.y) * v) * 1.003, 1).setLength(FLOOR)
      at.push(p.x, p.y, p.z)
      if (i === n) continue
      const k = (i * (i + 1)) / 2 + j
      index.push(k, k + i + 1, k + i + 2)
      if (j < i) index.push(k, k + i + 2, k + 1)
    }
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3))
  g.setIndex(index)
  return g
}

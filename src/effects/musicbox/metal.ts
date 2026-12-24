import * as THREE from "three"
import { TEETH } from "./tune"
import { BACK_Z, BED_Y, COMB_Y, HALF, PITCH, R, TIP_Z, toothX } from "./layout"

/**
 * Polished things are mostly pictures of what stands round them. An
 * environment map only knows the room, so every material here first asks
 * whether its reflection meets the machine itself: the brass cylinder, the row
 * of steel teeth, the bedplate or the velvet, each simple enough to hit exactly.
 */
const f = (x: number) => x.toFixed(4)

const HELP = /* glsl */ `
varying vec3 vWPos; varying vec3 vOPos;
uniform float uTurn;
vec3 gFlat; // the surface before its scratches
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 g = fract(p); g = g * g * (3.0 - 2.0 * g);
  return mix(mix(th(i), th(i + vec2(1, 0)), g.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), g.x), g.y);
}
vec3 tilt(vec3 n, vec3 g) { return normalize(n + (viewMatrix * vec4(g, 0.0)).xyz); }
`
const TRACE = /* glsl */ `
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness);
${THREE.ShaderChunk.envmap_physical_pars_fragment.replace("vec3 getIBLRadiance(", "vec3 getRoomRadiance(")}
vec3 roomAt(vec3 d, float rough) { return textureLod(envMap, envMapRotation * d, roughnessToMip(rough)).rgb * envMapIntensity; }
const vec3 BRASS = vec3(0.90, 0.61, 0.25);
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float rough) {
  // Scratches spread what is mirrored; they do not tear its outline. So find it with the plain surface.
  vec3 r = inverseTransformDirection(reflect(-viewDir, normalize(mix(gFlat, normal, 0.12))), viewMatrix);
  vec3 fine = inverseTransformDirection(reflect(-viewDir, normal), viewMatrix);
  vec3 p = vWPos;
  float best = 1e5; int what = 0;
  #if SELF != 1
  { // the cylinder
    float a = dot(r.yz, r.yz), b = dot(p.yz, r.yz), c = dot(p.yz, p.yz) - ${f(R * R)};
    float d = b * b - a * c;
    if (d > 0.0) { float t = (-b - sqrt(d)) / a; if (t > 0.02 && abs(p.x + r.x * t) < ${f(HALF)}) { best = t; what = 1; } }
  }
  #endif
  #if SELF != 2
  { // the comb, from above or below
    float t = (${f(COMB_Y)} - p.y) / r.y; vec3 q = p + r * t;
    if (t > 0.02 && t < best && q.z > ${f(TIP_Z)} && q.z < 6.8 && q.x < 8.6 && q.x > -16.0) { best = t; what = 2; }
  }
  #endif
  #if SELF != 3
  {
    float t = (${f(BED_Y)} - p.y) / r.y; vec3 q = p + r * t;
    if (t > 0.02 && t < best && q.z > -4.6 && q.z < 8.6 && abs(q.x) < 9.6) { best = t; what = 3; }
  }
  #endif
  {
    float t = (${f(BACK_Z)} - p.z) / r.z; vec3 q = p + r * t;
    if (t > 0.02 && t < best && q.y < 2.6 && q.z < 9.0) { best = t; what = 4; }
    t = (-13.5 - p.x) / r.x; q = p + r * t;
    if (t > 0.02 && t < best && q.y < 2.6 && q.z < 9.0) { best = t; what = 4; }
  }
  #if SELF == 9
  what = 0;
  #endif
  vec3 room = roomAt(normalize(mix(fine, inverseTransformDirection(normal, viewMatrix), pow4(rough))), rough);
  if (what == 0) return room;
  vec3 q = p + r * best;
  if (what == 1) {
    vec3 n = vec3(0.0, q.yz / ${f(R)});
    vec3 c = roomAt(reflect(r, n), max(rough, 0.16)) * BRASS;
    // Pins, seen small in the mirror.
    float pins = tn(vec2(q.x * 9.0, (atan(q.y, q.z) + uTurn) * 18.0));
    c *= mix(0.93, 1.04, smoothstep(0.2, 0.7, pins));
    float under = smoothstep(0.35, -0.6, n.y) * smoothstep(-0.4, 0.6, n.z);
    return c * (1.0 - 0.75 * under);
  }
  if (what == 2) {
    float k = (q.x - ${f(toothX(0))}) / ${f(PITCH)};
    float len = 3.5 - 1.7 * pow(clamp(k / ${f(TEETH.length - 1)}, 0.0, 1.0), 0.8);
    float along = (q.z - ${f(TIP_Z)}) / len;
    float wide = mix(0.21, 0.37, clamp(along, 0.0, 1.0)), soft = 0.03 + rough * 0.5 + best * rough * 0.9;
    float steel = along > 1.0 ? 1.0 : 1.0 - smoothstep(wide - soft, wide + soft, abs(fract(k + 0.5) - 0.5));
    steel = mix(steel, 0.62, smoothstep(0.12, 0.35, fwidth(q.x) * ${f(1 / PITCH)}));
    vec3 c = roomAt(vec3(fine.x, -fine.y, fine.z), max(rough, 0.22)) * vec3(0.62, 0.64, 0.68) * (r.y > 0.0 ? 0.42 : 1.0);
    c = mix(vec3(0.075, 0.048, 0.028), c, steel);
    #if SELF == 1
    // On the barrel the comb comes in softly, blurred by the lathe marks.
    return mix(mix(room, vec3(0.16, 0.13, 0.11), 0.6), c, 0.8 * smoothstep(0.0, 1.5, q.z - ${f(TIP_Z)}));
    #endif
    return c;
  }
  if (what == 3) {
    float dark = smoothstep(0.6, 4.4, length(vec2(q.z, 2.6))) * (q.z > ${f(TIP_Z)} ? 0.35 : 1.0);
    return roomAt(vec3(fine.x, -fine.y, fine.z), max(rough, 0.35)) * mix(BRASS, vec3(0.8), 0.72) * (0.16 + 0.7 * dark)
      // Under the comb the plate lies in shade, and the swirls ground into it break up the picture.
      * mix(1.0, 0.34, smoothstep(2.2, 3.2, q.z) * smoothstep(7.4, 6.4, q.z) * smoothstep(8.2, 6.8, abs(q.x)))
      * (0.7 + 0.6 * tn(q.xz * 1.9)) * (0.45 + 0.55 * smoothstep(0.0, 2.2, best));
  }
  #if SELF == 1
  // The barrel's own gold swallows the cloth.
  return mix(room, vec3(0.16, 0.13, 0.11), 0.6);
  #endif
  float lit = smoothstep(${f(BED_Y)} - 2.0, 2.4, q.y);
  vec2 w = vec2(q.x + q.z, q.y); float a = w.x / 2.7 + w.y / 2.2, b = w.x / 2.7 - w.y / 2.2;
  float puff = sqrt(abs(fract(a + 0.5) - 0.5) * abs(fract(b + 0.5) - 0.5)) * 2.0;
  // Seen through gold, with the warm room in it as well.
  return mix(vec3(0.020, 0.055, 0.26) * (0.25 + 1.5 * lit * puff), vec3(0.15, 0.115, 0.085) * (0.5 + 0.8 * lit), 0.5);
}
// Sky lost to the big neighbours.
float machineAO(vec3 p, vec3 n) {
  float o = 1.0;
  #if SELF != 1
  float d = max(length(p.yz), ${f(R)});
  if (abs(p.x) < 9.0) o -= 0.75 * clamp(${f(R)} / d * max(dot(n.yz, -p.yz / d), 0.0), 0.0, 1.0);
  #endif
  #if SELF != 2
  float in1 = smoothstep(1.6, 2.6, p.z) * smoothstep(7.6, 6.4, p.z) * smoothstep(8.6, 7.4, abs(p.x));
  o *= 1.0 - 0.5 * in1 * smoothstep(0.3, -0.5, p.y) * smoothstep(-0.8, 0.4, n.y + 0.3);
  #endif
  o *= mix(0.35, 1.0, smoothstep(${f(BED_Y)} - 2.2, 1.5, p.y));
  return clamp(o, 0.04, 1.0);
}
`

/** The stock filter scatters five taps with noise, which leaves these thin slits of light ragged. Sixteen even ones do not. */
const SOFT_SHADOW = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/,
  `shadow = 0.0;
    for (int sy = 0; sy < 4; sy++) for (int sx = 0; sx < 4; sx++)
      shadow += texture(shadowMap, vec3(shadowCoord.xy + (vec2(float(sx), float(sy)) - 1.5) * 0.667 * radius, shadowCoord.z)) * 0.0625;`
)

export interface Finish {
  /** Which part this is, so it does not look for itself: 1 cylinder, 2 comb, 3 bedplate, 9 sees the room alone. */
  self?: 1 | 2 | 3 | 9
  /** GLSL run with \`normal\`, \`roughnessFactor\` and \`diffuseColor\` in reach, \`vWPos\` in the world and \`vOPos\` on the part. */
  detail?: string
  /** GLSL that shapes \`transformed\` and \`objectNormal\` ahead of everything else. */
  shape?: { pars: string; normal: string; position: string }
}

export const turn = { value: 0 }

export function finish<M extends THREE.MeshStandardMaterial>(mat: M, { self, detail = "", shape }: Finish = {}): M {
  mat.defines = { ...mat.defines, SELF: self ?? 0 }
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTurn = turn
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos; varying vec3 vOPos;\n${shape?.pars ?? ""}`)
      .replace("#include <beginnormal_vertex>", `#include <beginnormal_vertex>\n${shape?.normal ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${shape?.position ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wPos4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wPos4 = instanceMatrix * wPos4;
        #endif
        vWPos = (modelMatrix * wPos4).xyz; vOPos = position;`
      )
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${HELP}${detail.includes("vRing") ? "varying float vRing;" : ""}`)
      .replace("#include <envmap_physical_pars_fragment>", TRACE)
      .replace("#include <shadowmap_pars_fragment>", SOFT_SHADOW)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\ngFlat = normal;\n${detail}`)
      // Squeezed into 0..1 so a glint and what is behind it average fairly at an edge; the lens opens it again.
      .replace("#include <opaque_fragment>", "#include <opaque_fragment>\ngl_FragColor.rgb /= 1.0 + max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));")
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
        float mao = machineAO(vWPos, inverseTransformDirection(normal, viewMatrix));
        #if SELF == 1
        reflectedLight.directSpecular *= 0.4;
        #endif
        #ifdef USE_SHEEN
        // Little light finds its way into the corner of the box.
        float nook = smoothstep(0.2, 3.4, length(vWPos.xz - vec2(-13.4, -7.8)));
        nook = mix(0.26, 1.0, nook);
        sheenSpecularDirect *= nook; sheenSpecularIndirect *= nook; reflectedLight.directDiffuse *= nook; mao *= nook;
        #endif
        reflectedLight.indirectDiffuse *= mao;
        reflectedLight.indirectSpecular *= mix(1.0, sqrt(mao), clamp(0.35 + roughnessFactor, 0.0, 1.0));`
      )
  }
  mat.customProgramCacheKey = () => `mb${self ?? 0}${detail}${shape?.position ?? ""}`
  return mat
}

/** Fine lines cut round the cylinder as it turned on the lathe. */
export const TURNED = /* glsl */ `
{
  float w = fwidth(vOPos.x) * 90.0;
  float a = tn(vec2(vOPos.x * 90.0, 0.5)) - 0.5, b = tn(vec2(vOPos.x * 21.0, 4.5)) - 0.5;
  normal = tilt(normal, vec3(a * 0.10 * smoothstep(1.2, 0.3, w) + b * 0.035, 0.0, 0.0));
  float smear = tn(vec2(vOPos.x * 1.1, atan(vOPos.y, vOPos.z) * 2.0)) * 0.6 + tn(vec2(vOPos.x * 4.0, atan(vOPos.y, vOPos.z) * 7.0)) * 0.4;
  roughnessFactor = clamp(roughnessFactor + (smear - 0.5) * 0.12 + 0.05 * smoothstep(0.3, 1.2, w), 0.05, 1.0);
  diffuseColor.rgb *= 0.93 + 0.12 * smear;
}
`
/** Perlage: small overlapping swirls ground into the plate, each one shining on its own side. */
export const PERLAGE = /* glsl */ `
if (normalize(inverseTransformDirection(normal, viewMatrix)).y > 0.8) {
  vec2 p = vWPos.xz / 0.62; vec2 hit = vec2(0.0); float top = -1.0;
  vec2 c0 = floor(p + 0.5);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 c = c0 + vec2(float(i), float(j)); vec2 o = p - c - vec2(0.5 * mod(c.y, 2.0) - 0.25, 0.0) - (vec2(th(c), th(c + 7.0)) - 0.5) * 0.06;
    float order = c.y * 100.0 + c.x;
    if (dot(o, o) < 0.52 && (top < 0.0 || order > top - 500.0 && order + 500.0 > top)) { top = order + 500.0; hit = o; }
  }
  float r = length(hit), w = fwidth(vWPos.x) * 60.0;
  vec2 d = hit / max(r, 1e-3);
  float groove = (tn(vec2(r * 42.0, top)) - 0.5) * smoothstep(1.4, 0.3, w);
  float side = sin(atan(hit.y, hit.x) * 2.0 + top);
  normal = tilt(normal, vec3(d.x, 0.0, d.y) * (groove * 0.13 + 0.018) + vec3(-d.y, 0.0, d.x) * side * 0.014);
  diffuseColor.rgb *= 0.86 + 0.16 * smoothstep(0.72, 0.50, r) + 0.10 * groove;
  roughnessFactor += 0.06 * groove;
}
`
/** Lapped steel: straight strokes along the teeth. */
export const LAPPED = /* glsl */ `
{
  float w = fwidth(vWPos.x) * 70.0;
  float a = tn(vec2(vWPos.x * 70.0, vWPos.z * 0.8)) - 0.5, b = tn(vec2(vWPos.x * 13.0, vWPos.z * 0.5)) - 0.5;
  normal = tilt(normal, vec3(a * 0.09 * smoothstep(1.3, 0.3, w) + b * 0.012, 0.0, 0.0));
  float stain = tn(vec2(vWPos.x * 5.0, vWPos.z * 0.6)) * 0.6 + tn(vec2(vWPos.x * 17.0, vWPos.z * 1.1)) * 0.4;
  roughnessFactor = clamp(roughnessFactor + (stain - 0.5) * 0.07, 0.05, 1.0);
}
`
/** A sounding tooth swings through the lamplight faster than the eye, and flashes along its length. */
export const RINGING = /* glsl */ `
totalEmissiveRadiance += vec3(1.0, 0.74, 0.40) * vRing * (0.3 + 0.8 * vRing);
`
/** Cast and hand finished brass, a little uneven. */
export const WORN = /* glsl */ `
{
  float a = tn(vWPos.xy * 3.0 + vWPos.z * 2.0), b = tn(vWPos.zy * 11.0 + vWPos.x * 7.0);
  roughnessFactor = clamp(roughnessFactor + (a - 0.5) * 0.14 + (b - 0.5) * 0.06, 0.05, 1.0);
  normal = tilt(normal, (vec3(a, b, tn(vWPos.xz * 7.0)) - 0.5) * 0.03);
}
`
/** Drawn out along its length, with a satin grain. */
export const BRUSHED = /* glsl */ `
{
  float w = fwidth(vWPos.y + vWPos.z) * 40.0;
  float a = tn(vec2((vWPos.y + vWPos.z) * 40.0, vWPos.x * 0.7)) - 0.5, b = tn(vWPos.xy * 1.7 + vWPos.z);
  normal = tilt(normal, vec3(0.0, a * 0.14, a * 0.14) * smoothstep(1.4, 0.3, w) + (b - 0.5) * 0.02);
  roughnessFactor = clamp(roughnessFactor + (b - 0.5) * 0.12 + a * 0.08, 0.05, 1.0);
  diffuseColor.rgb *= 0.9 + 0.2 * b;
}
`
export const VELVET = /* glsl */ `
{
  float nap = tn(vWPos.xy * 1.4 + vWPos.z * 1.1) * 0.6 + tn(vWPos.xy * 5.0 + vWPos.z * 4.0) * 0.4;
  normal = tilt(normal, (vec3(tn(vWPos.xy * 40.0 + vWPos.z), tn(vWPos.yz * 40.0 + vWPos.x), tn(vWPos.xz * 40.0)) - 0.5) * 0.25 + (nap - 0.5) * vec3(0.25, 0.1, 0.0));
  diffuseColor.rgb *= 0.75 + 0.5 * nap;
}
`
export const WOOD = /* glsl */ `
{
  // The grain runs the length of each rail.
  vec3 rail = vWPos.x < -13.0 && vWPos.z > -7.6 ? vWPos.zyx : vWPos;
  vec3 q = rail * vec3(0.10, 1.0, 1.0);
  float ring = tn(vec2(q.x * 3.0 + q.z * 0.6, q.y * 2.0 + q.z * 1.4) * 1.6), fine = tn(vec2(rail.x * 1.6, (rail.y + rail.z) * 34.0));
  diffuseColor.rgb *= mix(0.45, 1.35, ring) * (0.75 + 0.45 * fine);
  roughnessFactor += (fine - 0.5) * 0.12;
}
`

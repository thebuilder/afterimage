import * as THREE from "three"
import { WATER_Y } from "./layout"

/** What every surface here shares: world position, some noise, even shadows and a squeezed output for the lens. */
export const NOISE = /* glsl */ `
float th(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float tn(vec2 p) {
  vec2 i = floor(p); vec2 g = fract(p); g = g * g * (3.0 - 2.0 * g);
  return mix(mix(th(i), th(i + vec2(1, 0)), g.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), g.x), g.y);
}
float th3(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float tn3(vec3 p) {
  vec3 i = floor(p); vec3 g = fract(p); g = g * g * (3.0 - 2.0 * g);
  return mix(mix(mix(th3(i), th3(i + vec3(1, 0, 0)), g.x), mix(th3(i + vec3(0, 1, 0)), th3(i + vec3(1, 1, 0)), g.x), g.y),
    mix(mix(th3(i + vec3(0, 0, 1)), th3(i + vec3(1, 0, 1)), g.x), mix(th3(i + vec3(0, 1, 1)), th3(i + vec3(1, 1, 1)), g.x), g.y), g.z);
}
// Bedded stone: layers, each broken by upright joints. Distance to the nearest crack, and each block's own numbers.
vec4 stone(vec3 p, out float up) {
  p.y += 0.48 * sin(p.y * 1.9) + 0.8 * sin(p.y * 0.73 + 1.0);
  float l = floor(p.y); up = fract(p.y);
  float t = th(vec2(l, 3.0)) * 1.6; vec2 q = mat2(cos(t), sin(t), -sin(t), cos(t)) * p.xz * mix(0.55, 1.15, th(vec2(l, 7.0))) + 9.0 * th(vec2(l, 5.0));
  vec2 c = floor(q), f = fract(q); vec2 e = min(f, 1.0 - f);
  e += 0.5 * smoothstep(0.35, 0.65, vec2(tn(vec2(c.x * 3.7 + l, p.z * 0.8)), tn(vec2(c.y * 3.7 + l, p.x * 0.8 + 20.0))));
  return vec4(min(min(e.x, e.y) * 1.3, min(up, 1.0 - up)), th3(vec3(c, l)), th3(vec3(c, l + 31.0)), th3(vec3(c, l + 57.0)));
}
`
/** The lens opens this again after the edges have been averaged. */
export const SQUEEZE = "gl_FragColor.rgb /= 1.0 + max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));"

const SOFT_SHADOW = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/,
  `shadow = 0.0;
    for (int sy = 0; sy < 3; sy++) for (int sx = 0; sx < 3; sx++)
      shadow += texture(shadowMap, vec3(shadowCoord.xy + (vec2(float(sx), float(sy)) - 1.0) * radius, shadowCoord.z)) * 0.1111;`
)

export interface Dress {
  /** Extra attributes to hand on, as `name` floats: attribute aName, varying vName. */
  carry?: string[]
  /** GLSL with `normal`, `roughnessFactor`, `diffuseColor`, `vWPos` and `shade` (sky light, 1 is open) in reach. */
  detail?: string
  uniforms?: Record<string, THREE.IUniform>
}

export function dress<M extends THREE.MeshStandardMaterial>(mat: M, { carry = [], detail = "", uniforms = {} }: Dress = {}): M {
  const pars = carry.map((c) => `varying float v${c};`).concat(Object.keys(uniforms).map((u) => `uniform vec3 ${u};`)).join("\n")
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms)
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos; ${carry.map((c) => `attribute float a${c}; varying float v${c};`).join("\n")}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wPos4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wPos4 = instanceMatrix * wPos4;
        #endif
        vWPos = (modelMatrix * wPos4).xyz; ${carry.map((c) => `v${c} = a${c};`).join(" ")}`
      )
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWPos; ${pars}\n${NOISE}\nvec3 tilt(vec3 n, vec3 g) { return normalize(n + (viewMatrix * vec4(g, 0.0)).xyz); }`)
      .replace("#include <shadowmap_pars_fragment>", SOFT_SHADOW)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\nfloat shade = 1.0;\n${detail}`)
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= shade; reflectedLight.indirectSpecular *= shade;")
      .replace("#include <opaque_fragment>", `#include <opaque_fragment>\n${SQUEEZE}`)
  }
  mat.customProgramCacheKey = () => `rw${carry.join()}${detail}`
  return mat
}

/** Flocked grass, limestone, gravel along the line, a dirt road and the lake bed. */
export const LAND = /* glsl */ `
{
  vec3 p = vWPos; vec3 wn = inverseTransformDirection(normal, viewMatrix);
  float px = max(fwidth(p.x) + fwidth(p.z), 1e-4);
  float big = tn(p.xz * 0.55 + 3.0), mid = tn(p.xz * 2.3), flock = mix(0.5, tn(p.xz * 26.0), smoothstep(0.05, 0.02, px)), fine = mix(0.5, tn(p.xz * 60.0), smoothstep(0.022, 0.008, px));
  shade = mix(0.35, 1.0, vOpen);
  vec3 grass = mix(vec3(0.060, 0.125, 0.018), vec3(0.165, 0.225, 0.034), big * 0.65 + mid * 0.35);
  grass = mix(grass, vec3(0.25, 0.23, 0.07), smoothstep(0.62, 0.9, tn(p.xz * 1.1 + 20.0)) * 0.45);
  grass *= 0.62 + 0.5 * flock + 0.3 * fine;
  float grit = tn3(p * 11.0);
  float bare = smoothstep(0.77, 0.70, wn.y + (mid - 0.5) * 0.14 + (grit - 0.5) * 0.10);
  bare = max(bare, smoothstep(3.3, 3.9, p.y));
  bare = max(bare, smoothstep(5.4, 7.6, p.y + (mid - 0.5) * 2.0) * 0.85);
  vec3 col = grass, rg = vec3(0.0);
  vec3 g = (vec3(tn(p.xz * 26.0 + 5.0), 0.5, tn(p.xz * 26.0 + 11.0)) - 0.5) * 0.7 * smoothstep(0.05, 0.02, px);
  // Limestone: beds lying a little tilted, broken into blocks. Only where it shows, since it is most of the work here.
  if (bare > 0.004) {
  vec3 rock;
  float bend = tn(p.xz * 0.3) * 1.2 + p.x * 0.22;
  vec3 sp = vec3(p.x, p.y * 1.7 + bend * 0.5, p.z) + 0.20 * vec3(tn3(p * 1.7), tn3(p * 1.7 + 9.0), tn3(p * 1.7 + 5.0)) + 0.13 * vec3(tn3(p * 6.3), tn3(p * 6.3 + 9.0), tn3(p * 6.3 + 5.0));
  float u1, u2; vec4 s1 = stone(sp * 1.7, u1), s2 = stone(sp * 4.9 + 7.0, u2); float nearBy = smoothstep(0.075, 0.03, px);
  float beds = tn(vec2(p.y * 4.5 + bend * 3.0, tn(p.xz * 0.8) * 2.0)), thin = tn3(vec3(p.x * 5.0, p.y * 15.0 + bend * 9.0, p.z * 5.0));
  float lump = tn3(p * 3.1), wide = tn3(p * 0.9 + 12.0);
  rock = mix(vec3(0.20, 0.195, 0.185), vec3(0.50, 0.47, 0.41), beds * 0.25 + lump * 0.4 + grit * 0.35);
  rock *= mix(0.6, 1.0, smoothstep(0.8, 3.4, p.y));
  rock *= (0.86 + 0.22 * thin) * (0.82 + 0.36 * wide);
  rock *= (0.86 + 0.26 * s1.y) * (0.91 + 0.18 * s2.y) * mix(1.0, mix(0.66, 1.0, smoothstep(0.0, 0.03 + 0.12 * lump, s1.x)), smoothstep(0.42, 0.72, tn3(p * 1.1 + 3.0))) * mix(1.0, 0.62, smoothstep(0.72, 1.0, u1) * s1.z) * mix(1.0, mix(0.74, 1.0, smoothstep(0.0, 0.18, s2.x)) * mix(1.0, 0.8, smoothstep(0.7, 1.0, u2)), nearBy * smoothstep(0.42, 0.62, tn3(p * 2.6 + 33.0)));
  rock = mix(rock, rock * vec3(0.72, 0.76, 0.80), smoothstep(0.5, 0.75, tn3(p * vec3(2.4, 0.9, 2.4) + 60.0)) * 0.5);
  rock = mix(rock, vec3(0.40, 0.30, 0.19), 0.35 * smoothstep(0.55, 0.85, tn3(p * vec3(1.4, 0.5, 1.4) + 30.0)));
  col = mix(grass, rock, bare);
  rg = (vec3(grit, tn3(p * 11.0 + 9.0), tn3(p * 11.0 + 21.0)) - 0.5) * 0.75 + vec3(0.0, 0.5 - u1, 0.0) * 0.45 + (s1.yzw - 0.5) * 0.55 + (s2.yzw - 0.5) * 0.36;
  // The last snow, in the hollows of the top.
  float snow = smoothstep(6.3, 7.4, p.y + 0.9 * step(2.0, p.x) + (lump - 0.5) * 1.6 + (wn.y - 0.6) * 2.6) * smoothstep(0.36, 0.52, wn.y + (grit - 0.5) * 0.1);
  col = mix(col, vec3(0.86, 0.89, 0.94), snow); rg *= 1.0 - 0.8 * snow;
  }
  // Road.
  float road = 9.0;
  vec2 q0 = vec2(5.4, 6.35);
  for (int i = 0; i < 5; i++) {
    vec2 q1 = i == 0 ? vec2(7.6, 5.9) : i == 1 ? vec2(9.3, 4.6) : i == 2 ? vec2(9.5, 2.4) : i == 3 ? vec2(8.6, 0.4) : vec2(9.6, -2.0);
    vec2 a = p.xz - q0, b = q1 - q0; road = min(road, length(a - b * clamp(dot(a, b) / dot(b, b), 0.0, 1.0))); q0 = q1;
  }
  road = smoothstep(0.27, 0.235, road + (mid - 0.5) * 0.12);
  col = mix(col, vec3(0.33, 0.28, 0.21) * (0.45 + 0.6 * flock + 0.5 * fine), road); 
  // Ballast.
  float bal = smoothstep(0.62, 0.44, vNear + (flock - 0.5) * 0.2);
  col = mix(col, vec3(0.30, 0.28, 0.26) * (0.55 + 0.9 * flock), bal);
  // Wet pebbles at the waterline, then the bed.
  float wet = smoothstep(${(WATER_Y + 0.34).toFixed(3)}, ${(WATER_Y + 0.05).toFixed(3)}, p.y + (mid - 0.5) * 0.12);
  col = mix(col, vec3(0.24, 0.22, 0.175) * (0.5 + 0.8 * flock), wet);
  diffuseColor.rgb = col;
  normal = tilt(normal, mix(g, rg * 0.9, bare) * (1.0 - road * 0.6));
  roughnessFactor = mix(0.95, 0.55, wet);
}
`
/** Dressed stone in courses; uv runs along the work and up it. */
export const MASONRY = /* glsl */ `
{
  vec2 c = vUv / vec2(0.34, 0.15); float row = floor(c.y); c.x += 0.5 * mod(row, 2.0) + 0.3 * th(vec2(row, 3.0));
  vec2 id = floor(c), f = fract(c); float px = max(fwidth(c.x), fwidth(c.y));
  float joint = smoothstep(0.0, 0.10 + px, min(min(f.x, 1.0 - f.x) * 2.2, min(f.y, 1.0 - f.y)));
  joint = mix(joint, 0.8, smoothstep(0.35, 0.8, px));
  float tone = th(id), g = tn3(vWPos * 14.0), stain = tn3(vWPos * vec3(2.2, 0.8, 2.2));
  diffuseColor.rgb *= (0.70 + 0.42 * tone) * (0.5 + 0.5 * joint) * (0.8 + 0.4 * g) * (0.72 + 0.45 * stain);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.19, 0.07), 0.55 * smoothstep(0.9, 0.2, vWPos.y) * stain);
  normal = tilt(normal, (vec3(tone, g, th(id + 9.0)) - 0.5) * 0.28);
}
`
/** Clumps of leaves on a crown: broken light, dark gaps. */
export const LEAVES = /* glsl */ `
{
  float a = tn3(vWPos * 13.0), b = tn3(vWPos * 29.0);
  float px = fwidth(vWPos.x) + fwidth(vWPos.y) + fwidth(vWPos.z); b = mix(b, 0.5, smoothstep(0.03, 0.08, px));
  float l = smoothstep(0.24, 0.74, a * 0.58 + b * 0.42);
  diffuseColor.rgb *= 0.62 + 0.75 * l;
  shade = 0.6 + 0.5 * l;
  normal = tilt(normal, (vec3(a, tn3(vWPos * 13.0 + 7.0), tn3(vWPos * 13.0 + 15.0)) - 0.5) * 0.5);
}
`
/** Painted wood, plaster and roofs seen small: a little dirt and unevenness. */
export const PAINTED = /* glsl */ `
{
  float a = tn3(vWPos * 7.0), b = tn3(vWPos * vec3(30.0, 6.0, 30.0));
  diffuseColor.rgb *= 0.82 + 0.2 * a + 0.16 * b;
  normal = tilt(normal, (vec3(a, b, tn3(vWPos * 9.0 + 4.0)) - 0.5) * 0.12);
}
`
export const OAK = /* glsl */ `
{
  float ring = tn(vec2(vWPos.x * 0.35 + vWPos.z * 0.35, vWPos.y * 9.0 + tn(vWPos.xy * vec2(0.4, 0.8)) * 3.0));
  float pore = tn(vec2((vWPos.x + vWPos.z) * 3.0, vWPos.y * 70.0));
  diffuseColor.rgb *= mix(0.72, 1.12, ring) * (0.78 + 0.4 * pore);
  float g = vWPos.y + 0.52; diffuseColor.rgb *= 1.0 - 0.7 * smoothstep(0.03, 0.0, abs(g)); diffuseColor.rgb *= mix(0.4, 1.0, smoothstep(-0.72, -0.45, vWPos.y));
  roughnessFactor += (pore - 0.5) * 0.18;
}
`
/** The top of the table: broad old boards, oiled and rubbed. */
export const TABLE = /* glsl */ `
{
  float w = vWPos.z / 1.15, id = floor(w), f = fract(w), px = fwidth(w);
  float ring = tn(vec2(vWPos.x * 0.30 + id * 9.0, f * 7.0 + tn(vec2(vWPos.x * 0.35, id * 5.0)) * 4.0)), pore = tn(vec2(vWPos.x * 3.0, vWPos.z * 55.0));
  diffuseColor.rgb *= mix(0.62, 1.15, ring) * (0.75 + 0.4 * pore) * (0.82 + 0.36 * th(vec2(id, 4.0)));
  diffuseColor.rgb *= mix(0.25, 1.0, smoothstep(0.0, 0.025 + px, min(f, 1.0 - f)));
  shade = mix(0.15, 1.0, smoothstep(0.0, 1.6, vWPos.z - 10.2)); diffuseColor.rgb *= mix(0.45, 1.0, shade);
  roughnessFactor += (tn(vWPos.xz * 1.3) - 0.5) * 0.2 + (pore - 0.5) * 0.15;
}
`

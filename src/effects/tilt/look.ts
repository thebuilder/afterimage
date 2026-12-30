import * as THREE from "three"
import { MAP } from "./art"

/**
 * What every part of the table is made of. Three things are shared by all of
 * them, looked up from above: how much of the sky is lost to the neighbours,
 * how much lamplight there is, and, for polished things, the printed wood they
 * stand on, which is most of what they show.
 */
export const LAMPS = 40
export const shared = () => ({
  tField: { value: null as THREE.Texture | null },
  tMask: { value: null as THREE.Texture | null },
  tPrint: { value: null as THREE.Texture | null },
  tGlow: { value: null as THREE.Texture | null },
  tMirror: { value: null as THREE.Texture | null },
  tDigits: { value: null as THREE.Texture | null },
  tSide: { value: null as THREE.Texture | null },
  uMirror: { value: new THREE.Matrix4() },
  uBall: { value: new THREE.Vector3(0, -50, 0) },
  uLit: { value: new Float32Array(LAMPS) },
  uScore: { value: new Float32Array(6) },
})
export type Shared = ReturnType<typeof shared>

const f = (x: number) => x.toFixed(4)
const HELP = /* glsl */ `
varying vec3 vWPos;
uniform sampler2D tField, tMask, tPrint, tGlow, tMirror, tDigits;
uniform mat4 uMirror; uniform vec3 uBall; uniform float uLit[${LAMPS}]; uniform float uScore[6];
vec2 mapAt(vec3 p) { return vec2((p.x - ${f(MAP.x0)}) / ${f(MAP.x1 - MAP.x0)}, (-p.z - ${f(MAP.y0)}) / ${f(MAP.y1 - MAP.y0)}); }
float inside(vec2 u) { return step(0.0, u.x) * step(u.x, 1.0) * step(0.0, u.y) * step(u.y, 1.0); }
/** Lamplight, thinner the further up. */
vec3 glowAt(vec3 p) { vec2 u = mapAt(p); return texture2D(tGlow, u).rgb * inside(u) * exp(-max(p.y, 0.0) * 0.10); }
/** The ball shuts out a cone of sky where it stands. */
float ballShade(vec3 p, vec3 n) {
  vec3 d = uBall - p; float l = max(length(d), 1.2);
  return 1.0 - 0.95 * clamp(dot(n, d) / l, 0.0, 1.0) * min(1.0, 2.2 / (l * l));
}
float shut(vec3 p, vec3 n) {
  vec2 u = mapAt(p);
  float g = mix(texture2D(tMask, u, 1.0).g, 1.0, smoothstep(0.2, 5.0, p.y));
  return mix(1.0, g, inside(u)) * ballShade(p, n);
}
float lum(vec3 c) { return dot(c, vec3(0.3, 0.55, 0.15)); }
`

const TRACE = /* glsl */ `
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float roughness);
${THREE.ShaderChunk.envmap_physical_pars_fragment.replace("vec3 getIBLRadiance(", "vec3 getRoomRadiance(")}
vec3 roomAt(vec3 d, float rough) { return textureLod(envMap, envMapRotation * d, roughnessToMip(rough)).rgb * envMapIntensity; }
vec3 getIBLRadiance(const in vec3 viewDir, const in vec3 normal, const in float rough) {
  vec3 r = inverseTransformDirection(reflect(-viewDir, normal), viewMatrix), p = vWPos;
  vec3 c = roomAt(r, rough);
  // The cabinet's walls, red inside and lit from the open top.
  float tx = r.x > 0.0 ? (29.8 - p.x) / r.x : (-25.2 - p.x) / r.x;
  vec3 w = p + r * tx;
  bool within = p.x > -27.3 && p.x < 31.9 && p.z < 3.5;
  if (!within) return c;
  float wall = (1.0 - smoothstep(9.0, 11.5, w.y)) * step(0.05, tx) * step(-108.0, w.z) * step(w.z, 6.0);
  c = mix(c, vec3(0.44, 0.030, 0.035) * (0.25 + 0.07 * w.y), wall);
  if (r.y < -0.005) {
    float t = -p.y / r.y; vec3 q = p + r * t; vec2 u = mapAt(q);
    if (inside(u) > 0.5 && q.x > -25.2 && q.x < 29.8) {
      float lod = clamp(log2(max(t * (rough * 1.6 + 0.012) * 26.0, 1.0)), 0.0, 7.0);
      vec3 ink = textureLod(tField, u, lod).rgb;
      // Close under a thing it is dark.
      vec3 l = ink * (0.62 * textureLod(tMask, u, max(lod - 1.0, 0.0)).g * smoothstep(-0.2, 1.4, length(q.xz - p.xz) + p.y * 0.5) + textureLod(tGlow, u, 0.0).rgb * 0.9);
      // Far off, where the wood ends the wall takes over without a seam.
      float edge = mix(1.0, smoothstep(-25.2, -18.0, q.x) * (1.0 - smoothstep(24.0, 29.8, q.x)) * (1.0 - smoothstep(92.0, 106.0, -q.z)), smoothstep(5.0, 16.0, t));
      c = mix(c, l, edge * (1.0 - 0.55 * pow(max(1.0 + r.y, 0.0), 6.0)));
    }
  }
  #ifdef SEES_PRINT
  if (r.y > 0.02 && p.y < 3.0) {
    float t = (3.3 - p.y) / r.y; vec3 q = p + r * t; vec4 s = textureLod(tPrint, mapAt(q), 2.0);
    c = mix(c, s.rgb * (0.10 + glowAt(q) * 1.1), s.a * step(abs(q.x), 25.0) * step(t, 30.0));
  }
  #endif
  return c;
}
`
/** The shop window's own shape: sun in tall panes, the bars between them soft with distance. */
const PANES = /* glsl */ `
float panes(vec3 p) {
  vec2 q = vec2(p.z + p.y * 0.42, p.x + p.y * 0.62);
  q = vec2(q.x * 0.94 + q.y * 0.34, q.y * 0.94 - q.x * 0.34);
  vec2 d = abs(fract((q + vec2(47.0, 9.0)) / vec2(41.0, 66.0)) - 0.5) * vec2(41.0, 66.0);
  return 0.06 + 0.94 * (1.0 - smoothstep(17.0, 19.8, d.x)) * (1.0 - smoothstep(29.4, 32.2, d.y));
}
`
const SUNLIT = THREE.ShaderChunk.lights_fragment_begin.replace(
  /(#if defined\( USE_SHADOWMAP \) && \( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS \))/,
  "directLight.color *= panes(vWPos);\n$1"
)
/** The stock filter scatters its taps with noise. Sixteen even ones do not. */
const SOFT_SHADOW = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /shadow = \(\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vogelDiskSample\( 0[\s\S]*?\) \* 0\.2;/,
  `shadow = 0.0;
    for (int sy = 0; sy < 4; sy++) for (int sx = 0; sx < 4; sx++)
      shadow += texture(shadowMap, vec3(shadowCoord.xy + (vec2(float(sx), float(sy)) - 1.5) * 0.667 * radius, shadowCoord.z)) * 0.0625;`
)

export interface Skin {
  /** Polished: shows the table round it. */
  trace?: boolean
  /** GLSL after the colour is known: \`diffuseColor\`, \`vWPos\`. */
  colour?: string
  /** GLSL after the normal is known: \`normal\`, \`roughnessFactor\`, \`totalEmissiveRadiance\`. */
  detail?: string
  /** GLSL on the finished light, \`outgoingLight\`. */
  last?: string
  /** How much lamplight goes through it and out at the other side. */
  through?: number
  pars?: string
  defines?: Record<string, number>
}

export function skin<M extends THREE.MeshStandardMaterial>(mat: M, u: Shared, { trace, colour = "", detail = "", last = "", through = 0, pars = "", defines = {} }: Skin = {}): M {
  mat.defines = { ...mat.defines, ...defines }
  mat.shadowSide = THREE.FrontSide
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u)
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wPos4 = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
        wPos4 = instanceMatrix * wPos4;
        #endif
        vWPos = (modelMatrix * wPos4).xyz;`
      )
    let body = s.fragmentShader
      .replace("#include <common>", `#include <common>\n${HELP}${PANES}\n${pars}`)
      .replace("#include <shadowmap_pars_fragment>", SOFT_SHADOW)
      .replace("#include <lights_fragment_begin>", SUNLIT)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${colour}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${detail}`)
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
        {
          vec3 wn = inverseTransformDirection(normal, viewMatrix);
          float o = shut(vWPos, wn);
          reflectedLight.indirectDiffuse *= o;
          reflectedLight.indirectSpecular *= mix(1.0, o, 0.5);
          // The lamps lie low, so what faces down or sideways gets more of them.
          reflectedLight.indirectDiffuse += glowAt(vWPos + wn * 1.2) * diffuseColor.rgb * (1.0 - metalnessFactor) * mix(0.55, 1.0, 0.5 - 0.5 * wn.y + step(vWPos.y, 0.1));
          ${through > 0 ? `totalEmissiveRadiance += glowAt(vWPos) * diffuseColor.rgb * ${f(through)};` : ""}
        }`
      )
      // Squeezed into 0..1 so a glint and what is behind it average fairly at an edge.
      .replace("#include <opaque_fragment>", `${last}\n#include <opaque_fragment>\ngl_FragColor.rgb /= 1.0 + max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));`)
    if (trace) body = body.replace("#include <envmap_physical_pars_fragment>", TRACE)
    s.fragmentShader = body
  }
  mat.customProgramCacheKey = () => `tilt${trace}${colour}${detail}${last}${through}${pars}${JSON.stringify(defines)}`
  return mat
}

/** Lacquer over the print: lamps shine up through it, and everything stands on its own mirror image. */
export const FIELD = {
  colour: /* glsl */ `
  vec4 mask = texture2D(tMask, mapAt(vWPos));
  float lampOn = 0.0;
  {
    diffuseColor.rgb = texture2D(tField, mapAt(vWPos)).rgb;
    // Maple shows through thin ink, just.
    int id = int(textureLod(tMask, mapAt(vWPos), 0.0).b * 255.0 / 6.0 + 0.5);
    if (id > 0) lampOn = uLit[min(id - 1, ${LAMPS - 1})] * mask.r;
    // Where the ball touches down there is no light at all.
    vec2 gap = vWPos.xz - uBall.xz;
    diffuseColor.rgb *= 1.0 - 0.82 * exp(-dot(gap, gap) * 0.5) * (1.0 - smoothstep(1.6, 4.0, uBall.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, mask.r * (1.0 - min(lampOn, 1.0)));
  }`,
  detail: /* glsl */ `totalEmissiveRadiance += diffuseColor.rgb * (lampOn * 4.2) + vec3(1.0, 0.72, 0.4) * lampOn * 0.35;`,
  last: /* glsl */ `
  {
    vec3 v = normalize(cameraPosition - vWPos);
    // Lacquer never dries quite flat.
    vec2 q = vWPos.xz;
    vec2 wob = vec2(sin(q.x * 0.61 + q.y * 0.37) + sin(q.y * 1.13 - q.x * 0.29), sin(q.y * 0.53 - q.x * 0.71) + sin(q.x * 1.31 + q.y * 0.41)) * 0.00022;
    vec4 m = uMirror * vec4(vWPos, 1.0);
    // And it blurs what stands high above it.
    vec2 at = m.xy / m.w + wob, px = 1.1 / vec2(textureSize(tMirror, 0));
    vec3 pic = (texture2D(tMirror, at + px * vec2(-1.0, -0.4)).rgb + texture2D(tMirror, at + px * vec2(0.4, -1.0)).rgb + texture2D(tMirror, at + px * vec2(1.0, 0.4)).rgb + texture2D(tMirror, at + px * vec2(-0.4, 1.0)).rgb) * 0.25;
    pic /= max(1.0 - max(pic.r, max(pic.g, pic.b)), 0.03);
    float fr = 0.045 + 0.955 * pow(1.0 - clamp(v.y, 0.0, 1.0), 5.0);
    outgoingLight = outgoingLight * (1.0 - fr) + pic * fr * 1.6;
  }`,
}

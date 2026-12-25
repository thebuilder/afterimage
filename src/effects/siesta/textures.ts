import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { programsReady } from "../three/ahead"
import { NOISE_GLSL } from "./glsl"

/**
 * Procedural surfaces, baked once on the GPU at start-up into mipmapped
 * textures: the colour in one, and height (R) and roughness (G) in another, so
 * the same bake drives the albedo, the bump and the finish. Every pattern is
 * periodic, so the tiles repeat without a seam.
 */
interface Baked {
  readonly map: THREE.Texture
  readonly data: THREE.Texture
  dispose(): void
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

/** Oak boards. `boards` across the tile, `len` the tile's length in board widths. */
const WOOD = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uLight; uniform vec3 uDark; uniform float uBoards; uniform float uLen; uniform int uMode; uniform float uSeed;
varying vec2 vUv;
void main() {
  // Boards run along v. Each column has its own butt joints.
  float col = floor(vUv.x * uBoards);
  float a = fract(vUv.x * uBoards);
  float segs = uLen > 0.5 ? 1.0 + floor(h11(col * 3.1 + uSeed) * 2.0) : 1.0;
  float l = vUv.y * segs + h11(col * 7.7 + uSeed);
  float seg = floor(l);
  float lt = fract(l);
  float id = col * 17.0 + mod(seg, segs) * 3.0 + uSeed;
  float sd = h11(id);
  // Growth rings seen on a flat-sawn face: wavering stripes along the board
  // that bunch into cathedral arches.
  vec2 per = vec2(1.0, segs);
  float warp = fbmP(vec2(a * 2.0 + sd * 7.0, l * 1.5), vec2(64.0, segs * 1.5)) - 0.5;
  float ring = (a - 0.5) * (2.2 + sd * 1.5) + warp * 0.55 + 0.22 * sin(lt * 6.2831 + sd * 6.0) * (0.3 + sd);
  float rings = fract(ring * (7.0 + sd * 5.0) + sd * 9.0);
  float late = smoothstep(0.55, 0.92, rings) * (1.0 - smoothstep(0.92, 1.0, rings));
  // Open pores: fine dark dashes along the grain.
  float pores = smoothstep(0.66, 0.95, vnoiseP(vec2(a * 90.0, l * 22.0 + sd * 30.0), vec2(90.0 * uBoards, 22.0 * segs)));
  // Medullary flecks, faint and rare.
  float fleck = smoothstep(0.86, 0.97, vnoiseP(vec2(a * 30.0, l * 55.0), vec2(30.0 * uBoards, 55.0 * segs))) * 0.5;
  float tone = 0.93 + 0.14 * sd + 0.1 * (fbmP(vec2(a * 3.0, l * 0.7) + sd * 11.0, vec2(3.0 * uBoards, 0.7 * segs)) - 0.5);
  vec3 c = mix(uLight, uDark, late * 0.50 + pores * 0.12) * tone;
  c = mix(c, uLight * 1.12, fleck * 0.4);
  // Seams: a dark hairline where boards meet, rounded edges.
  float seamA = smoothstep(0.0, 0.006, a) * smoothstep(1.0, 0.994, a);
  float seamL = smoothstep(0.0, 0.0018 * segs, lt) * smoothstep(1.0, 1.0 - 0.0018 * segs, lt);
  float seamB = mix(1.0, seamL, step(0.5, uLen));
  float seam = seamA * seamB;
  c *= mix(0.62, 1.0, seamA) * mix(0.86, 1.0, seamB);
  float height = 0.55 + late * 0.05 - pores * 0.05 - (1.0 - seamA) * 0.5 - (1.0 - seamB) * 0.15;
  // Wax over oak: satin where it is worn, a little glossier on the late wood.
  float rough = 0.48 + 0.12 * (fbmP(vec2(a * 4.0, l * 2.0) + 3.0, vec2(4.0 * uBoards, 2.0 * segs)) - 0.5) - late * 0.06 + pores * 0.18 + (1.0 - seam) * 0.3;
  if (uMode == 2) { gl_FragColor = vec4(height, clamp(rough, 0.05, 1.0), 0.0, 1.0); }
  else { gl_FragColor = vec4(c, 1.0); }
}
`

/** Lime plaster, trowelled: broad cloud, crisp trowel arcs, sand grain. */
const PLASTER = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uLight; uniform vec3 uDark; uniform int uMode;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float cloud = fbmP(p * 4.0, vec2(4.0));
  float trowel = 0.0;
  for (int i = 0; i < 3; i++) {
    float s = float(i) * 3.7;
    vec2 q = p * (3.0 + float(i)) + vec2(s, s * 0.5);
    float arc = fbmP(q * vec2(1.0, 3.0), vec2(3.0 + float(i), (3.0 + float(i)) * 3.0));
    trowel += smoothstep(0.52, 0.56, arc) * (1.0 - smoothstep(0.56, 0.64, arc));
  }
  float grain = vnoiseP(p * 420.0, vec2(420.0));
  vec3 c = mix(uDark, uLight, smoothstep(0.25, 0.75, cloud) * 0.75 + 0.15) * (0.96 + 0.06 * grain) * (1.0 - trowel * 0.03);
  float height = cloud * 0.4 + trowel * 0.18 + grain * 0.12;
  float rough = 0.86 - trowel * 0.12 + grain * 0.06;
  if (uMode == 2) gl_FragColor = vec4(height, rough, 0.0, 1.0);
  else gl_FragColor = vec4(c, 1.0);
}
`

/** Book cloth: a plain weave, slubby threads and a little wear. */
const CLOTH = /* glsl */ `
${NOISE_GLSL}
uniform int uMode;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 160.0;
  float wx = 0.5 + 0.5 * sin(p.x * 6.2831);
  float wy = 0.5 + 0.5 * sin(p.y * 6.2831);
  float over = step(0.5, fract((floor(p.x) + floor(p.y)) * 0.5));
  float w = mix(wx, wy, over);
  float slub = vnoiseP(vec2(p.x * 0.1, floor(p.y)), vec2(16.0, 160.0));
  float tone = 0.82 + 0.18 * w * (0.7 + 0.6 * slub);
  if (uMode == 2) gl_FragColor = vec4(w * 0.6 + slub * 0.2, 0.78 - w * 0.1, 0.0, 1.0);
  else gl_FragColor = vec4(vec3(tone), 1.0);
}
`

/** Brushed and handled brass: streaks one way, scratches two ways, smudges. */
const BRASS = /* glsl */ `
${NOISE_GLSL}
uniform int uMode;
varying vec2 vUv;
void main() {
  vec2 p = vUv;
  float streak = vnoiseP(vec2(p.x * 3.0, p.y * 700.0), vec2(3.0, 700.0));
  float sc1 = smoothstep(0.985, 1.0, vnoiseP(vec2((p.x + p.y) * 400.0, (p.x - p.y) * 6.0), vec2(400.0, 6.0)));
  float sc2 = smoothstep(0.985, 1.0, vnoiseP(vec2((p.x - p.y * 0.6) * 380.0, (p.x * 0.6 + p.y) * 5.0), vec2(380.0, 5.0)));
  float smudge = smoothstep(0.45, 0.75, fbmP(p * 3.0, vec2(3.0)));
  float rough = 0.22 + streak * 0.12 + (sc1 + sc2) * 0.25 + smudge * 0.16;
  if (uMode == 2) gl_FragColor = vec4(streak * 0.3 - (sc1 + sc2) * 0.4, rough, 0.0, 1.0);
  else gl_FragColor = vec4(vec3(1.0 - smudge * 0.12), 1.0);
}
`

/** Page edges of a closed book: fine leaves, a few proud ones, foxing. */
const PAGES = /* glsl */ `
${NOISE_GLSL}
uniform int uMode;
varying vec2 vUv;
void main() {
  float v = vUv.y * 220.0;
  float leaf = 0.5 + 0.5 * sin(v * 6.2831 + vnoiseP(vec2(vUv.x * 6.0, v * 0.2), vec2(6.0, 44.0)) * 2.0);
  float proud = smoothstep(0.8, 0.95, vnoiseP(vec2(vUv.x * 3.0, floor(v)), vec2(3.0, 220.0)));
  float fox = smoothstep(0.55, 0.8, fbmP(vUv * 5.0, vec2(5.0)));
  vec3 c = vec3(0.74, 0.69, 0.58) * (0.86 + 0.14 * leaf + 0.06 * proud) * mix(1.0, 0.86, fox);
  if (uMode == 2) gl_FragColor = vec4(leaf * 0.5 + proud * 0.5, 0.9, 0.0, 1.0);
  else gl_FragColor = vec4(c, 1.0);
}
`

async function bake(renderer: THREE.WebGLRenderer, frag: string, size: [number, number], uniforms: Record<string, THREE.IUniform>, mode: number) {
  const rt = new THREE.WebGLRenderTarget(size[0], size[1], {
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    colorSpace: THREE.NoColorSpace,
  })
  rt.texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms: { ...uniforms, uMode: { value: mode } },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat)
  const scene = new THREE.Scene()
  scene.add(quad)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  // Linked with all the others and waited for off to the side, then drawn.
  renderer.setRenderTarget(rt)
  renderer.compile(scene, cam)
  await programsReady(renderer)
  renderer.setRenderTarget(rt)
  renderer.render(scene, cam)
  renderer.setRenderTarget(null)
  mat.dispose()
  quad.geometry.dispose()
  return rt
}

async function pair(renderer: THREE.WebGLRenderer, frag: string, size: [number, number], uniforms: Record<string, THREE.IUniform>): Promise<Baked> {
  const [a, b] = await Promise.all([bake(renderer, frag, size, uniforms, 0), bake(renderer, frag, size, uniforms, 2)])
  return {
    map: a.texture,
    data: b.texture,
    dispose() {
      a.dispose()
      b.dispose()
    },
  }
}

const col = (r: number, g: number, b: number) => ({ value: new THREE.Vector3(r, g, b) })

export async function bakeAll(renderer: THREE.WebGLRenderer) {
  await breathe()
  const [floor, desk, plaster, cloth, pages, brass] = await Promise.all([
    pair(renderer, WOOD, [1024, 1024], {
      uLight: col(0.40, 0.255, 0.145),
      uDark: col(0.20, 0.115, 0.06),
      uBoards: { value: 14 },
      uLen: { value: 1 },
      uSeed: { value: 1.3 },
    }),
    pair(renderer, WOOD, [1024, 512], {
      uLight: col(0.6, 0.4, 0.22),
      uDark: col(0.33, 0.19, 0.09),
      uBoards: { value: 3 },
      uLen: { value: 0 },
      uSeed: { value: 4.9 },
    }),
    pair(renderer, PLASTER, [1024, 1024], {
      uLight: col(0.66, 0.585, 0.455),
      uDark: col(0.57, 0.495, 0.375),
    }),
    pair(renderer, CLOTH, [512, 512], {}),
    pair(renderer, PAGES, [256, 512], {}),
    pair(renderer, BRASS, [512, 512], {}),
  ])
  return { floor, desk, plaster, cloth, pages, brass }
}

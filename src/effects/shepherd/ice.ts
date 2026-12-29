import * as THREE from "three"
import { FULL_VERT } from "../ice/sky"

/**
 * The ring as moving ice. Every texel is one lane at one place along it, and
 * keeps how far its ice has been knocked off the lane, sideways and up, and how
 * fast it is swinging back. Lanes further in overtake, lanes further out fall
 * behind, and that alone draws a wake out into waves.
 *
 * Distances are in planet radii, angles run round from under the viewer.
 */
export const LANES = { r0: 1.5, r1: 2.8, span: 1.15 } as const
/** Half the width of the gap the moon keeps clear. */
export const GAP = 0.047

const f = (x: number) => x.toFixed(5)

/** How fast the ice at `r` slides past the moon. */
const PACE = 1.5
const EASE = 0.12
export const drift = (b: number) => (-PACE * b) / (1 + Math.abs(b) / EASE)

export const FLOW = /* glsl */ `
uniform sampler2D tIce, tLoad; uniform float uMid;
float drift(float r) { float b = r - uMid; return -${f(PACE)} * b / (1.0 + abs(b) / ${f(EASE)}); }
vec2 lane(float r, float a) { return vec2((r - ${f(LANES.r0)}) / ${f(LANES.r1 - LANES.r0)}, a / ${f(LANES.span * 2)} + 0.5); }
float known(vec2 q) { vec2 e = smoothstep(vec2(0.0), vec2(0.03, 0.06), q) * smoothstep(vec2(0.0), vec2(0.03, 0.06), 1.0 - q); return e.x * e.y; }
`

const STEP = /* glsl */ `
${FLOW}
layout(location = 0) out vec4 oIce;
layout(location = 1) out vec4 oLoad;
in vec2 vUv;
uniform float uDt, uSettle, uPull;
uniform sampler2D tN;
uniform vec3 uMoon; // lane, angle, height
uniform vec2 uGo;   // the moon's own speed, across and along
void main() {
  float r = ${f(LANES.r0)} + vUv.x * ${f(LANES.r1 - LANES.r0)}, a = (vUv.y - 0.5) * ${f(LANES.span * 2)};
  float from = a - drift(r) / r * uDt;
  vec2 q = lane(r, from);
  vec4 s = texture(tIce, q);
  vec4 l = texture(tLoad, q);
  if (q.y < 0.0 || q.y > 1.0) { s = vec4(0.0); l = vec4(1.0, 0.0, 0.0, 0.0); }
  // Neighbouring lanes rub.
  float px = 1.0 / float(textureSize(tIce, 0).x);
  vec4 side = 0.5 * (texture(tIce, q + vec2(px, 0.0)) + texture(tIce, q - vec2(px, 0.0)));
  s = mix(s, side, 1.0 - exp(-uDt * 8.0));

  vec2 d = vec2(r + s.x - uMoon.x, (a - uMoon.y) * uMoon.x);
  float dd = dot(d, d), near = dd + 0.00075;
  // Its pull only shows once it has kept to a lane for a while.
  float pull = uPull * uSettle * uSettle * 2.0e-5 / (near * sqrt(near));
  float go = length(uGo);
  float shove = min(go, 0.9) * exp(-dd / 0.0021) * 1.15;
  float fx = -pull * d.x;
  float fz = pull * (uMoon.z - s.z) * 4.6;
  s.y += (-2.9 * s.x - 0.05 * s.y + fx) * uDt;
  s.w += (-3.6 * s.z - 0.055 * s.w + fz) * uDt;
  // Loose ice has no spring in it. Where the moon has been through, or is on its way, nothing rings on.
  s.yw *= exp(-uDt * 9.0 * max(1.0 - uSettle, l.z));
  s.xz *= exp(-uDt * 2.0 * max(1.0 - uSettle, l.z));
  s.yw = clamp(s.yw, -0.10, 0.10);
  s.x = clamp(s.x + s.y * uDt, -0.05, 0.05);
  s.z = clamp(s.z + s.w * uDt, -0.05, 0.05);

  // What is left in the lane: swept clean near the moon, and all along its orbit once it stays there.
  // Ragged, since what it meets is lumpy.
  float lumpy = texture(tN, vec2(r * 7.0, a * 9.0)).x * 0.6 + texture(tN, vec2(r * 19.0, a * 27.0) + 0.4).y * 0.4;
  dd *= 1.0 + 2.6 * (lumpy - 0.5);
  // On the move it only takes what it runs into.
  float reach = mix(0.029, ${f(GAP * 0.84)}, uSettle);
  float bite = exp(-pow(max(dd, 0.0) / (reach * reach), 3.0));
  float cut = l.x * (1.0 - exp(-uDt * 40.0 * bite));
  l.x -= cut;
  float band = 1.0 - smoothstep(${f(GAP * 0.76)}, ${f(GAP * 1.22)}, abs(r - uMoon.x));
  // It closes from its edges inward.
  float beside = max(texture(tLoad, q + vec2(0.007, 0.0)).x, texture(tLoad, q - vec2(0.007, 0.0)).x);
  l.x += (1.0 - l.x) * (1.0 - exp(-uDt * (0.010 + 0.26 * beside * beside) * (1.0 - band * uSettle)));
  l.x *= exp(-uDt * band * uSettle * (1.0 * exp(-abs(d.y) * 0.5) + 3.5 * exp(-abs(d.y) * 5.0)));
  // Freshly broken ice is brighter.
  l.y = min(l.y * exp(-uDt * 0.22) + cut * 0.5 + shove * uDt * 5.0, 1.0);
  // And this is how broken up it is, chunks and all.
  l.z = min(l.z * exp(-uDt * 0.10) + min(go, 0.5) * uDt * 34.0 * exp(-pow(max(dd, 0.0) / 0.0030, 2.0)), 1.0);
  oIce = s;
  oLoad = l;
}`

export function createIce(renderer: THREE.WebGLRenderer, noise: THREE.Texture) {
  const make = () => {
    const t = new THREE.WebGLRenderTarget(512, 896, { type: THREE.HalfFloatType, depthBuffer: false, count: 2 })
    t.textures[1].type = THREE.HalfFloatType
    return t
  }
  let [now, next] = [make(), make()]
  const uniforms = {
    tIce: { value: now.textures[0] },
    tLoad: { value: now.textures[1] },
    tN: { value: noise },
    uMid: { value: 2.3 },
    uDt: { value: 0 },
    uSettle: { value: 1 },
    uPull: { value: 1 },
    uMoon: { value: new THREE.Vector3(2.3, 0, 0) },
    uGo: { value: new THREE.Vector2() },
  }
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL_VERT.replace("varying", "out"), fragmentShader: STEP, uniforms, depthTest: false, depthWrite: false })
  const blank = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FULL_VERT.replace("varying", "out"),
    fragmentShader: `layout(location = 0) out vec4 a; layout(location = 1) out vec4 b; uniform float uMid; in vec2 vUv;
void main() { float r = ${f(LANES.r0)} + vUv.x * ${f(LANES.r1 - LANES.r0)}; a = vec4(0.0); b = vec4(smoothstep(${f(GAP * 0.76)}, ${f(GAP * 1.22)}, abs(r - uMid)), 0.0, 0.0, 0.0); }`,
    uniforms: { uMid: uniforms.uMid },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), mat)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  return {
    uniforms,
    get textures() {
      return now.textures
    },
    passes: [[mat, cam, next], [blank, cam, next]] as [THREE.Material, THREE.Camera, THREE.WebGLRenderTarget][],
    clear() {
      quad.material = blank
      renderer.setRenderTarget(now)
      renderer.render(scene, cam)
      quad.material = mat
    },
    step(dt: number) {
      uniforms.uDt.value = dt
      uniforms.tIce.value = now.textures[0]
      uniforms.tLoad.value = now.textures[1]
      renderer.setRenderTarget(next)
      renderer.render(scene, cam)
      ;[now, next] = [next, now]
    },
    dispose() {
      now.dispose()
      next.dispose()
      mat.dispose()
      blank.dispose()
      quad.geometry.dispose()
    },
  }
}

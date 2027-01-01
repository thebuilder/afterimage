import * as THREE from "three"
import type { Pass } from "../three/ahead"
const FULL = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"

/** From light to the screen, through a lens: a glow in five widths, a tone curve that keeps colour in the bright. */
const DOWN = /* glsl */ `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
vec3 at(vec2 o) { vec3 c = texture2D(tSrc, vUv + o * uPx).rgb; return uFirst > 0.5 ? min(c, vec3(14.0)) : c; }
void main() {
  vec3 c = at(vec2(0.0)) * 0.25 + (at(vec2(-1.5, -1.5)) + at(vec2(1.5, -1.5)) + at(vec2(-1.5, 1.5)) + at(vec2(1.5, 1.5))) * 0.1875;
  if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.1, 3.2, l); }
  gl_FragColor = vec4(c, 1.0);
}`
const UP = /* glsl */ `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uK;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.25;
  for (int i = 0; i < 4; i++) { vec2 o = vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0; c += texture2D(tSrc, vUv + o * uPx).rgb * 0.125; c += texture2D(tSrc, vUv + (i < 2 ? vec2(o.x, 0.0) : vec2(0.0, o.x)) * uPx * 1.4).rgb * 0.0625; }
  gl_FragColor = vec4(c * uK, 1.0);
}`
const LAST = /* glsl */ `varying vec2 vUv; uniform sampler2D tSrc, tGlow; uniform vec2 uRes; uniform float uShown, uExpose; uniform vec3 uBefore;
vec3 curve(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb + texture2D(tGlow, vUv).rgb * 0.05;
  vec2 q = (vUv - 0.5) * uRes / max(uRes.x, uRes.y);
  c *= (1.0 - 0.30 * smoothstep(0.30, 0.68, length(q))) * uExpose;
  // Curve the brightest channel and carry the others along, then let only the very bright go white.
  float m = max(c.r, max(c.g, c.b)) + 1e-5; vec3 keep = c / m * curve(vec3(m)).r, bleach = curve(c);
  c = mix(keep, bleach, 0.42);
  c = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) - 0.5) / 128.0;
  gl_FragColor = vec4(mix(uBefore, c, uShown), 1.0);
}`

export function createLens(renderer: THREE.WebGLRenderer, before: readonly [number, number, number], expose: number) {
  const make = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }), levels = Array.from({ length: 6 }, make)
  const cam = new THREE.Camera(), quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2)), scene = new THREE.Scene().add(quad)
  quad.frustumCulled = false
  const mat = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, add = false) =>
    new THREE.ShaderMaterial({ vertexShader: FULL, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...(add ? { transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } : {}) })
  const down = mat(DOWN, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } })
  const up = mat(UP, { tSrc: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }, true)
  const last = mat(LAST, { tSrc: { value: hdr.texture }, tGlow: { value: levels[0].texture }, uRes: { value: new THREE.Vector2(1, 1) }, uShown: { value: 0 }, uExpose: { value: expose }, uBefore: { value: new THREE.Vector3(...before) } })
  const pass = (m: THREE.Material, to: THREE.WebGLRenderTarget | null) => {
    quad.material = m
    renderer.setRenderTarget(to)
    renderer.render(scene, cam)
  }
  return {
    hdr,
    passes: [[down, cam, levels[0]], [up, cam, levels[0]], [last, cam, null]] as Pass[],
    resize(w: number, h: number, sw: number, sh: number) {
      hdr.setSize(sw, sh)
      levels.forEach((l, i) => l.setSize(Math.max(2, sw >> (i + 1)), Math.max(2, sh >> (i + 1))))
      last.uniforms.uRes.value.set(w, h)
    },
    draw(shown: number) {
      let from = hdr
      levels.forEach((l, i) => {
        down.uniforms.tSrc.value = from.texture
        down.uniforms.uPx.value.set(1 / from.width, 1 / from.height)
        down.uniforms.uFirst.value = i === 0 ? 1 : 0
        pass(down, l)
        from = l
      })
      for (let i = levels.length - 1; i > 0; i--) {
        up.uniforms.tSrc.value = levels[i].texture
        up.uniforms.uPx.value.set(1 / levels[i].width, 1 / levels[i].height)
        up.uniforms.uK.value = 0.86
        pass(up, levels[i - 1])
      }
      last.uniforms.uShown.value = shown
      pass(last, null)
    },
    dispose() {
      for (const t of [hdr, ...levels]) t.dispose()
      for (const m of [down, up, last]) m.dispose()
      quad.geometry.dispose()
    },
  }
}

import * as THREE from "three"
import type { Pass } from "../three/ahead"
import { smoothOut } from "../three/smooth"

/** From packed light to the screen: glow, tone curve, edges. */
const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"
const OPEN = /* glsl */ `
uniform sampler2D tSrc; varying vec2 vUv;
vec3 light(vec2 uv) { vec3 c = texture2D(tSrc, uv).rgb; return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.03); }
`
const BRIGHT = /* glsl */ `${OPEN} uniform vec2 uPx;
void main() {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += min(light(vUv + (vec2(float(i & 1), float(i >> 1)) * 2.0 - 1.0) * uPx), vec3(9.0)) * 0.25;
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(1.5, 5.0, l), 1.0);
}`
const BLUR = /* glsl */ `uniform sampler2D tSrc; varying vec2 vUv; uniform vec2 uDir;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270;
  c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.3162;
  c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.0703;
  gl_FragColor = vec4(c, 1.0);
}`
const FINAL = /* glsl */ `${OPEN} uniform sampler2D tGlow; uniform vec2 uRes; uniform float uShown; uniform vec3 uBefore; uniform float uExpose;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec3 c = light(vUv) + texture2D(tGlow, vUv).rgb * 0.16;
  vec2 q = (vUv - 0.5) * uRes / max(uRes.x, uRes.y);
  c *= 1.0 - 0.28 * smoothstep(0.28, 0.66, length(q));
  // The tone curve bleaches; give some of the colour back first.
  c = max(mix(vec3(dot(c, vec3(0.3, 0.55, 0.15))), c, 1.18), 0.0);
  c = srgb(aces(c * uExpose));
  c += (fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584)))) - 0.5) / 160.0;
  gl_FragColor = vec4(mix(uBefore, c, uShown), 1.0);
}`

export function createFinish(renderer: THREE.WebGLRenderer, before: readonly [number, number, number], expose = 0.74) {
  const half = { type: THREE.HalfFloatType, depthBuffer: false } as const
  const hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 })
  const [a, b] = [new THREE.WebGLRenderTarget(4, 4, half), new THREE.WebGLRenderTarget(4, 4, half)]
  const smooth = smoothOut(renderer)
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2))
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false })
  const bright = make(BRIGHT, { tSrc: { value: hdr.texture }, uPx: { value: new THREE.Vector2() } })
  const blur = make(BLUR, { tSrc: { value: a.texture }, uDir: { value: new THREE.Vector2() } })
  const final = make(FINAL, { tSrc: { value: hdr.texture }, tGlow: { value: a.texture }, uRes: { value: new THREE.Vector2(1, 1) }, uShown: { value: 0 }, uBefore: { value: new THREE.Vector3(...before) }, uExpose: { value: expose } })
  const pass = (m: THREE.Material, to: THREE.WebGLRenderTarget) => {
    quad.material = m
    renderer.setRenderTarget(to)
    renderer.render(scene, cam)
  }
  return {
    hdr,
    passes: [[bright, cam, a], [blur, cam, b], [final, cam, smooth.target], smooth.pass] as Pass[],
    resize(w: number, h: number) {
      const s = Math.min(1, Math.sqrt(2e6 / (w * h)))
      const [sw, sh] = [Math.max(4, Math.round(w * s)), Math.max(4, Math.round(h * s))]
      hdr.setSize(sw, sh)
      a.setSize(sw >> 2, sh >> 2)
      b.setSize(sw >> 2, sh >> 2)
      smooth.resize(w, h)
      bright.uniforms.uPx.value.set(1 / sw, 1 / sh)
      final.uniforms.uRes.value.set(w, h)
    },
    draw(shown: number) {
      pass(bright, a)
      for (const s of [1, 2.4]) {
        blur.uniforms.tSrc.value = a.texture
        blur.uniforms.uDir.value.set(s / a.width, 0)
        pass(blur, b)
        blur.uniforms.tSrc.value = b.texture
        blur.uniforms.uDir.value.set(0, s / a.height)
        pass(blur, a)
      }
      final.uniforms.uShown.value = shown
      pass(final, smooth.target)
      smooth.draw()
    },
    dispose() {
      for (const t of [hdr, a, b]) t.dispose()
      for (const m of [bright, blur, final]) m.dispose()
      quad.geometry.dispose()
      smooth.dispose()
    },
  }
}

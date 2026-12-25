import * as THREE from "three"

/**
 * The last pass of a three.js scene: smooths the edges multisampling leaves
 * stepped, which is every one where bright meets dark, since the samples are
 * averaged before the tone curve bends them. Draw the finished, display-ready
 * picture into `target`, then `draw()` puts it on the canvas.
 */
const FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uPx;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 at(vec2 uv) { return texture2D(tSrc, uv).rgb; }
void main() {
  vec3 m = at(vUv);
  float nw = luma(at(vUv + vec2(-0.5, 0.5) * uPx));
  float ne = luma(at(vUv + vec2(0.5, 0.5) * uPx));
  float sw = luma(at(vUv + vec2(-0.5, -0.5) * uPx));
  float se = luma(at(vUv + vec2(0.5, -0.5) * uPx));
  float lm = luma(m);
  float lo = min(lm, min(min(nw, ne), min(sw, se)));
  float hi = max(lm, max(max(nw, ne), max(sw, se)));
  gl_FragColor = vec4(m, 1.0);
  if (hi - lo < max(0.04, hi * 0.12)) return;
  vec2 dir = vec2((nw + ne) - (sw + se), (nw + sw) - (ne + se));
  float least = min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * 0.03, 0.008);
  // A short reach: a long one turns pinpoints into crosses.
  dir = clamp(dir / least, vec2(-4.0), vec2(4.0)) * uPx;
  vec3 a = 0.5 * (at(vUv - dir / 6.0) + at(vUv + dir / 6.0));
  vec3 b = a * 0.5 + 0.25 * (at(vUv - dir * 0.5) + at(vUv + dir * 0.5));
  float lb = luma(b);
  gl_FragColor = vec4(lb < lo || lb > hi ? a : b, 1.0);
}`

export function smoothOut(renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.UnsignedByteType, depthBuffer: false })
  const material = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    fragmentShader: FRAG,
    uniforms: { tSrc: { value: target.texture }, uPx: { value: new THREE.Vector2(1, 1) } },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const scene = new THREE.Scene()
  scene.add(quad)
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  return {
    target,
    /** For `compileAhead`. */
    pass: [material, camera, null] as const,
    resize(w: number, h: number) {
      target.setSize(w, h)
      material.uniforms.uPx.value.set(1 / w, 1 / h)
    },
    draw() {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
    },
    dispose() {
      target.dispose()
      material.dispose()
      quad.geometry.dispose()
    },
  }
}

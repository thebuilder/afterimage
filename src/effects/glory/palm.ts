import * as THREE from "three"

/**
 * A fan palm that stands behind you. Only its shade is ever seen, and it is a
 * way off, so the edges are soft.
 */
const VERT = /* glsl */ `uniform mat4 uVP; uniform float uNow; in vec3 aHub; in vec4 aRib; 
void main() {
  // One finger of one fan: a long thin diamond, bending to its tip, all of them on a stalk that rocks.
  float t = position.y, sway = 0.055 * sin(uNow * 0.62 + aHub.x * 3.0) + 0.030 * sin(uNow * 1.31 + aHub.y * 5.0), a = aRib.x + sway + 0.02 * sin(uNow * 1.9 + aRib.w * 20.0) * t;
  vec2 d = vec2(cos(a), sin(a)), e = vec2(-d.y, d.x); float l = aRib.y, w = aRib.z * (t < 0.55 ? 0.10 + 1.63 * t : (1.0 - t) * 2.22);
  vec2 p = d * l * t + e * position.x * w; p.y -= 0.30 * l * t * t * t * (0.5 + aRib.w);
  vec2 hub = aHub.xy + vec2(sway * 0.9, -abs(sway) * 0.2);
  gl_Position = uVP * vec4(vec3(hub + p, aHub.z), 1.0);
}`
const SOFT = "precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uStep; void main() { float s = 0.0, w = 0.0; for (int i = -4; i <= 4; i++) { float k = exp(-float(i * i) * 0.14); s += texture(tSrc, vUv + uStep * float(i)).r * k; w += k; } o = vec4(s / w); }"

export function createPalm(renderer: THREE.WebGLRenderer, view: THREE.Matrix4, random: () => number) {
  const g = new THREE.InstancedBufferGeometry(), hub: number[] = [], rib: number[] = []
  const p: number[] = [], index: number[] = []
  for (let j = 0; j <= 8; j++) p.push(-1, j / 8, 0, 1, j / 8, 0)
  for (let j = 0; j < 8; j++) index.push(j * 2, j * 2 + 1, j * 2 + 3, j * 2, j * 2 + 3, j * 2 + 2)
  // Fans: where the stalk ends, which way they open, how big.
  for (const [x, y, z, open, big] of [[-4.35, 4.75, 1.7, -0.80, 1.25], [-2.95, 5.35, 1.9, -1.30, 1.15], [-4.75, 3.35, 1.6, -0.25, 1.05]]) {
    const n = 19
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1
      hub.push(x, y, z)
      rib.push(open + u * 1.55, big * (1 - 0.3 * u * u) * (0.9 + random() * 0.14), 0.030 + random() * 0.008, random())
    }
    // The stalk.
    hub.push(x, y, z)
    rib.push(open + Math.PI, 2.2, 0.018, 0)
  }
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3))
  g.setIndex(index)
  g.setAttribute("aHub", new THREE.InstancedBufferAttribute(new Float32Array(hub), 3))
  g.setAttribute("aRib", new THREE.InstancedBufferAttribute(new Float32Array(rib), 4))
  g.instanceCount = hub.length / 3
  const two = [0, 1].map(() => new THREE.WebGLRenderTarget(512, 512, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false, samples: 0 }))
  const draw = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: "precision highp float; out vec4 o; void main() { o = vec4(0.93); }", uniforms: { uVP: { value: view }, uNow: { value: 0 } }, side: THREE.DoubleSide, depthTest: false })
  const soft = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: SOFT, uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } }, depthTest: false })
  const fans = new THREE.Mesh(g, draw), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), soft), cam = new THREE.Camera()
  fans.frustumCulled = quad.frustumCulled = false
  const [a, b] = [new THREE.Scene().add(fans), new THREE.Scene().add(quad)]
  return {
    texture: two[0].texture,
    passes: [[a, cam, two[0]], [b, cam, two[1]]] as [THREE.Object3D, THREE.Camera, THREE.WebGLRenderTarget][],
    draw(now: number) {
      draw.uniforms.uNow.value = now
      renderer.setRenderTarget(two[0])
      renderer.setClearColor(0, 0)
      renderer.clear()
      renderer.render(a, cam)
      for (const [from, to, x, y] of [[0, 1, 1, 0], [1, 0, 0, 1]] as const) {
        soft.uniforms.tSrc.value = two[from].texture
        soft.uniforms.uStep.value.set(x / 512, y / 512)
        renderer.setRenderTarget(two[to])
        renderer.render(b, cam)
      }
    },
    dispose() {
      for (const t of [g, draw, soft, quad.geometry, ...two]) t.dispose()
    },
  }
}

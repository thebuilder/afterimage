import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import type { Pass } from "../three/ahead"

/** Morning sun through the shop window, from behind the machine on the left. */
export const SUN = new THREE.Vector3(-0.62, 1.0, -0.42).normalize()

/** What polished things see: a big window, two rows of lamps on the ceiling, pink walls. */
export function roomLight(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(), made: { dispose(): void }[] = []
  s.background = new THREE.Color(0.44, 0.33, 0.31)
  const card = (w: number, h: number, c: readonly [number, number, number], p: readonly [number, number, number], flat = false) => {
    const g = new THREE.PlaneGeometry(w, h), m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide }), mesh = new THREE.Mesh(g, m)
    mesh.position.set(...p)
    if (flat) mesh.rotation.x = Math.PI / 2
    else mesh.lookAt(0, 0, 0)
    s.add(mesh)
    made.push(g, m)
  }
  // The window, in panes, and the sky in it.
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) card(2.3, 2.5, [5.2 - j * 0.6, 5.3, 5.6], [-8 + i * 0.4, 1.9 + j * 2.7, -6 + i * 2.6])
  card(30, 30, [0.36, 0.32, 0.32], [0, 8, 0], true)
  // Neon along it, pink and mint.
  card(0.22, 26, [7.5, 1.3, 2.6], [-1.1, 7.4, 0], true)
  card(0.22, 26, [1.3, 6.0, 4.0], [1.3, 7.4, 0], true)
  // Beams.
  for (let i = 0; i < 5; i++) card(30, 0.5, [0.16, 0.10, 0.09], [0, 7.8, -8 + i * 4], true)
  for (let i = 0; i < 3; i++) for (const x of [-2.6, 2.6]) card(0.9, 2.6, [7.5, 6.2, 4.6], [x, 7.6, -5 + i * 4.4], true)
  card(14, 3, [0.62, 0.20, 0.22], [0, 1.5, 9])
  card(3.0, 5, [1.5, 1.25, 0.95], [9, 3.5, -1])
  card(1.4, 5, [0.16, 0.10, 0.10], [8.7, 3.5, 3.2])
  card(30, 30, [0.16, 0.12, 0.12], [0, -7, 0], true)
  const env = pmrem.fromScene(s, 0.008)
  pmrem.dispose()
  for (const m of made) m.dispose()
  return env
}

/** The milk bar behind the machine, always out of focus: drawn small, then softened. */
export async function createBar(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), made: { dispose(): void }[] = []
  s.background = new THREE.Color(0.80, 0.42, 0.42)
  const flat = (c: readonly [number, number, number]) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...c) })
    made.push(m)
    return m
  }
  const FLOOR = -74, BACK = -300, LEFT = -230
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(g, m)
    mesh.position.set(x, y, z)
    s.add(mesh)
    made.push(g)
    return mesh
  }
  // Chequered floor with the window's light lying across it.
  const tiles = new THREE.ShaderMaterial({
    vertexShader: "varying vec3 vP; void main() { vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }",
    fragmentShader: /* glsl */ `varying vec3 vP;
    float sq(float x, float w) { float t = abs(fract(x * 0.5) - 0.5) * 4.0 - 1.0; return clamp(t / max(w * 2.0, 0.02), -1.0, 1.0); }
    void main() {
      vec2 q = vP.xz / 24.0; vec2 w = fwidth(q);
      float c = 0.5 + 0.5 * sq(q.x, w.x) * sq(q.y, w.y);
      vec3 ink = mix(vec3(0.44, 0.06, 0.07), vec3(0.72, 0.56, 0.47), c);
      // Four panes of sun.
      vec2 p = vec2(vP.x + 0.45 * vP.z + 330.0, vP.z + 210.0);
      float a = 0.0;
      for (int i = 0; i < 4; i++) { vec2 d = abs(p - vec2(60.0, float(i) * 74.0 - 150.0)) - vec2(120.0, 30.0); a += 1.0 - smoothstep(-4.0, 4.0, max(d.x, d.y)); }
      gl_FragColor = vec4(ink * (vec3(0.36, 0.27, 0.24) + vec3(1.0, 0.80, 0.58) * a), 1.0);
    }`,
  })
  made.push(tiles)
  add(new THREE.PlaneGeometry(1200, 900).rotateX(-Math.PI / 2), tiles, 0, FLOOR, 0)
  const wall = add(new THREE.PlaneGeometry(1200, 60), flat([0.62, 0.11, 0.13]), 0, FLOOR + 30, BACK)
  wall.renderOrder = 0
  add(new THREE.PlaneGeometry(1200, 5), flat([1.1, 0.95, 0.85]), 0, FLOOR + 62, BACK + 1)
  // The window on the left wall, and the bright street in it.
  add(new THREE.PlaneGeometry(700, 300).rotateY(Math.PI / 2), flat([0.95, 0.52, 0.50]), LEFT - 60, FLOOR + 150, 0)
  for (let i = 0; i < 4; i++) {
    add(new THREE.PlaneGeometry(66, 130).rotateY(Math.PI / 2), flat([3.4, 3.5, 3.4]), LEFT - 59, FLOOR + 130, -250 + i * 76)
    add(new THREE.PlaneGeometry(66, 46).rotateY(Math.PI / 2), flat([0.9, 1.7, 0.8]), LEFT - 58, FLOOR + 88, -250 + i * 76)
  }
  await breathe()
  // The counter along the back: ribbed mint, a steel top, a cream foot.
  add(new THREE.BoxGeometry(620, 62, 40), flat([0.30, 0.62, 0.50]), 60, FLOOR + 36, BACK + 24)
  for (let i = 0; i < 24; i++) add(new THREE.PlaneGeometry(9, 58), flat(i % 2 ? [0.44, 0.84, 0.68] : [0.36, 0.72, 0.58]), -236 + i * 25.8, FLOOR + 36, BACK + 45)
  add(new THREE.BoxGeometry(632, 5, 48), flat([1.5, 1.35, 1.2]), 60, FLOOR + 69, BACK + 24)
  // A string of bulbs over the counter, and bottles on it catching the sun.
  const bulb = new THREE.SphereGeometry(2.6, 10, 8), glint = new THREE.SphereGeometry(1.8, 8, 6), hot = flat([34, 22, 11]), white = flat([26, 27, 25])
  for (let i = 0; i < 17; i++) add(bulb, hot, -300 + i * 41, FLOOR + 122 + 9 * Math.cos(i * 1.57), BACK + 30)
  for (const [x, y] of [[-214, 78], [-171, 84], [-158, 76], [-60, 82], [96, 79], [131, 86], [204, 78], [262, 83]]) add(glint, white, x, FLOOR + y, BACK + 40)
  // Stools and small round tables, chrome and mint.
  const seat = new THREE.CylinderGeometry(19, 17, 9, 28), leg = new THREE.CylinderGeometry(1.7, 1.7, 60, 10), foot = new THREE.CylinderGeometry(16, 18, 3, 24), top = new THREE.CylinderGeometry(38, 38, 4, 36)
  const red = flat([1.05, 0.10, 0.12]), mint = flat([0.55, 0.92, 0.74]), chrome = flat([0.34, 0.22, 0.20]), dark = flat([0.17, 0.055, 0.05]), cream = flat([1.25, 1.12, 0.95])
  for (const [x, z, k] of [[-150, -190, 0], [-96, -250, 0], [-205, -120, 0], [-128, -60, 0], [140, -230, 0], [190, -150, 0], [-170, -20, 1], [-215, -200, 1], [160, -60, 1]] as const) {
    add(foot, chrome, x, FLOOR + 1.5, z)
    add(leg, chrome, x, FLOOR + 30, z)
    add(k ? top : seat, k ? cream : z % 20 ? red : mint, x, FLOOR + (k ? 66 : 56), z)
    if (!k) {
      // Light from the window on the seat and down the stem.
      add(new THREE.CylinderGeometry(15, 18, 2.5, 28), flat(z % 20 ? [2.1, 0.62, 0.60] : [1.1, 1.6, 1.35]), x - 1.5, FLOOR + 61.5, z)
      add(new THREE.CylinderGeometry(19.6, 19.6, 1.6, 28), flat([1.5, 1.4, 1.35]), x, FLOOR + 53, z)
    }
    add(new THREE.CylinderGeometry(0.6, 0.6, 58, 6), flat([1.7, 1.6, 1.5]), x - 1.2, FLOOR + 30, z + 1.4)
    // Their shade.
    add(new THREE.CircleGeometry(k ? 40 : 22, 28).rotateX(-Math.PI / 2), dark, x + 16, FLOOR + 0.6, z + 10)
  }
  await breathe()

  const [W, H] = [384, 256]
  const o = { type: THREE.HalfFloatType } as const
  const raw = new THREE.WebGLRenderTarget(W, H, o), soft = new THREE.WebGLRenderTarget(W, H, { ...o, depthBuffer: false }), out = new THREE.WebGLRenderTarget(W, H, { ...o, depthBuffer: false })
  const blur = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
    // An open lens: a disc, not a bell.
    fragmentShader: "varying vec2 vUv; uniform sampler2D tS; uniform float uR; uniform float uA; void main() { vec3 c = vec3(0.0); for (int i = 0; i < 48; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 48.0) * uR; c += texture2D(tS, vUv + vec2(cos(a), sin(a) * uA) * r).rgb; } gl_FragColor = vec4(c / 48.0, 1.0); }",
    uniforms: { tS: { value: raw.texture as THREE.Texture }, uR: { value: 0 }, uA: { value: 1 } },
    depthTest: false,
    depthWrite: false,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  quad.frustumCulled = false
  scene.add(quad)
  const back = new THREE.ShaderMaterial({
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.9999, 1.0); }",
    fragmentShader: "varying vec2 vUv; uniform sampler2D tS; void main() { vec3 c = texture2D(tS, vUv).rgb; gl_FragColor = vec4(c / (1.0 + max(c.r, max(c.g, c.b))), 1.0); }",
    uniforms: { tS: { value: out.texture } },
    depthWrite: false,
  })
  const backdrop = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), back)
  backdrop.frustumCulled = false
  backdrop.renderOrder = -1
  made.push(quad.geometry, blur, back, backdrop.geometry)
  const last = new THREE.Vector3(1e9, 0, 0)
  let aspect = 0
  return {
    backdrop,
    passes: [[s, cam, raw], [blur, cam, soft]] as Pass[],
    draw(camera: THREE.PerspectiveCamera) {
      // Only when the eye has moved.
      if (last.distanceTo(camera.position) < 0.02 && aspect === camera.aspect) return
      last.copy(camera.position)
      aspect = camera.aspect
      renderer.setRenderTarget(raw)
      renderer.clear()
      renderer.render(s, camera)
      blur.uniforms.uA.value = camera.aspect
      for (const [from, to, r] of [[raw, soft, 0.015], [soft, out, 0.005]] as const) {
        blur.uniforms.tS.value = from.texture
        blur.uniforms.uR.value = r / Math.max(1, camera.aspect * 0.7)
        renderer.setRenderTarget(to)
        renderer.render(scene, cam)
      }
    },
    dispose() {
      for (const m of made) m.dispose()
      for (const t of [raw, soft, out]) t.dispose()
    },
  }
}

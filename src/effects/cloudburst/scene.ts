import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createLens } from "../glory/finish"
import { grain, NOISE } from "../glory/light"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createCrowd, type Shower } from "./crowd"
import { createFolk } from "./folk"
import { createRain } from "./rain"
import { FIELD, GROUND_FRAG, LAY_FRAG, LIGHT, squareMesh, STILL_FRAG, STILL_VERT, SUN } from "./square"

/**
 * Cloudburst. A square full of people seen from high up, and a shower that goes
 * where your hand goes.
 */
const BEFORE = [0.52, 0.49, 0.45] as const
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const FLOOR = "uniform mat4 uVP; out vec3 vP; void main() { vP = position; gl_Position = uVP * vec4(position, 1.0); }"
const FULL = "out vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }"
/** What the ground remembers: r wet, g how much has gathered. And what comes down on it now: b rain, a cloud. */
const WET = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tWas; uniform vec4 uField; uniform float uDt; ${LIGHT}
void main() { vec2 p = uField.xy + vUv * uField.zw; vec2 w = texture(tWas, vUv).rg; float m = pour(p); w.r = m > 0.05 ? min(1.0, w.r + uDt * 3.4 * m) : max(0.0, w.r - uDt * 0.085); w.g = m > 0.05 ? min(1.0, w.g + uDt * 0.75 * m) : max(0.0, w.g - uDt * 0.055); o = vec4(w, m, gloom(p)); }`
const SKY = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform mat4 uInv; uniform vec3 uEye; uniform float uFlip; ${NOISE} ${LIGHT}
void main() { vec4 a = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 d = normalize(a.xyz / a.w - uEye); if (uFlip > 0.5) d.y = -d.y; vec3 c = heaven(d); vec2 q = d.xz / max(0.25, d.y); float w = texture(tGrain, q * 0.16 + uNow * 0.002).x * 0.65 + texture(tGrain, q * 0.5).y * 0.35; c = mix(c, vec3(1.35, 1.28, 1.18), smoothstep(0.42, 0.66, w) * 0.75); o = vec4(c, 1.0); }`

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false
  await breathe()
  const random = seeded(76), crowd = createCrowd(random), mesh = squareMesh(), still = new THREE.BufferGeometry()
  await breathe()
  still.setAttribute("position", new THREE.BufferAttribute(mesh.pos, 3))
  still.setAttribute("normal", new THREE.BufferAttribute(mesh.nor, 3))
  still.setAttribute("aSkin", new THREE.BufferAttribute(mesh.skin, 1))
  still.setIndex(mesh.index)

  const shade = new THREE.WebGLRenderTarget(2048, 2048, { type: THREE.UnsignedByteType, format: THREE.RedFormat })
  shade.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType)
  shade.depthTexture.compareFunction = THREE.LessEqualCompare
  shade.depthTexture.minFilter = shade.depthTexture.magFilter = THREE.LinearFilter
  const sun = new THREE.OrthographicCamera(-23, 23, 14, -14, 1, 80)
  sun.position.set(0, 0, -2).addScaledVector(SUN, 40)
  sun.lookAt(0, 0, -2)
  sun.updateMatrixWorld()
  const of = (c: THREE.Camera) => new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
  const rains = Array.from({ length: 3 }, () => new THREE.Vector4(0, 0, 3, 0)), noise = grain()
  await breathe()
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }), wet = [0, 1].map(() => new THREE.WebGLRenderTarget(256, 160, { type: THREE.HalfFloatType, depthBuffer: false }))
  const lay = new THREE.WebGLRenderTarget(4, 4, { count: 2, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter })
  const shared: Record<string, THREE.IUniform> = {
    uVP: { value: new THREE.Matrix4() }, uInv: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uNow: { value: 0 }, uRain: { value: rains }, tGrain: { value: noise }, uShade: { value: of(sun) }, tShade: { value: shade.depthTexture },
    tWet: { value: wet[0].texture }, tMirror: { value: mirror.texture }, tLay: { value: lay.textures[0] }, tLean: { value: lay.textures[1] }, uRes: { value: new THREE.Vector2(1, 1) }, uField: { value: new THREE.Vector4(...FIELD) }, uPixel: { value: new THREE.Vector2() }, uFlip: { value: 0 },
  }
  const mat = (vertexShader: string, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms: shared, ...more })
  const flat = { depthTest: false, depthWrite: false }
  const mats = {
    still: mat(STILL_VERT, STILL_FRAG(NOISE), { side: THREE.DoubleSide }), lay: mat(FLOOR, LAY_FRAG(NOISE), { ...flat, side: THREE.DoubleSide }), ground: mat(FLOOR, GROUND_FRAG, { side: THREE.DoubleSide }), sky: mat(FULL.replace("0.0, 1.0)", "0.99999, 1.0)"), SKY, { depthWrite: false }),
    solid: mat("uniform mat4 uShade; void main() { gl_Position = uShade * vec4(position, 1.0); }", "precision highp float; out vec4 o; void main() { o = vec4(1.0); }", { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 }),
    wet: mat(FULL, WET, { ...flat, uniforms: { ...shared, tWas: { value: null }, uDt: { value: 0 } } }),
  }
  const full = new THREE.PlaneGeometry(2, 2), floor = new THREE.PlaneGeometry(120, 60).rotateX(-Math.PI / 2).translate(0, 0, 12)
  const part = (g: THREE.BufferGeometry, m: THREE.Material, order = 0) => {
    const o = new THREE.Mesh(g, m)
    o.frustumCulled = false
    o.renderOrder = order
    return o
  }
  const folk = createFolk(crowd, shared, random), rain = createRain(shared, random)
  await breathe()
  folk.feet.renderOrder = 5
  rain.group.children.forEach((o) => (o.renderOrder = 8))
  const house = part(still, mats.still, 1), ground = part(floor, mats.ground, 3), sky = part(full, mats.sky, 4)
  // Seen twice: as it is, and standing on its head for the wet stone.
  const both = new THREE.Scene().add(folk.far), stage = new THREE.Scene().add(folk.seen, house, sky, ground, folk.feet, rain.group), dark = new THREE.Scene().add(folk.dark, part(still, mats.solid))
  const quad = part(full, mats.wet), quads = new THREE.Scene().add(quad), yard = new THREE.Scene().add(part(floor, mats.lay)), cam = new THREE.Camera(), lens = createLens(renderer, BEFORE, 0.57)

  const camera = new THREE.PerspectiveCamera(30, 1, 1, 120), straight = new THREE.Matrix4(), upside = new THREE.Matrix4()
  let size: readonly [number, number] = [0, 0], shown = 0, frame = 0, tall = false
  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    const s = Math.min(1.25, Math.sqrt(1.9e6 / (w * h))), sw = Math.max(4, Math.round(w * s)), sh = Math.max(4, Math.round(h * s)), a = w / h
    tall = a < 0.95
    camera.aspect = a
    camera.fov = tall ? 38 : Math.min(30, (2 * Math.atan(Math.tan((15 * Math.PI) / 180) * Math.min(1, 1.9 / a)) * 180) / Math.PI)
    camera.position.set(tall ? 1.5 : 0, 21, 24)
    camera.lookAt(tall ? 3.2 : 0, tall ? 0 : 0.7, tall ? -2.5 : -2.5)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    straight.copy(of(camera))
    // Shorter than life, so that a colour in the wet stone stays at the feet of whoever carries it.
    upside.copy(straight).multiply(new THREE.Matrix4().makeScale(1, -0.52, 1))
    shared.uInv.value.copy(straight).invert()
    shared.uEye.value.copy(camera.position)
    shared.uRes.value.set(sw, sh)
    shared.uPixel.value.set((2 * Math.tan((camera.fov * Math.PI) / 360)) / sh, 0)
    mirror.setSize(Math.ceil(sw / 2), Math.ceil(sh / 2))
    lens.resize(w, h, sw, sh)
    lay.setSize(sw, sh)
    shared.uVP.value = straight
    renderer.setRenderTarget(lay)
    renderer.render(yard, cam)
  }
  const spot = (x: number, y: number): [number, number] => {
    const d = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize(), t = Math.min(60, (0.9 - camera.position.y) / Math.min(-0.05, d.y))
    return [camera.position.x + d.x * t, Math.max(-14, camera.position.z + d.z * t)]
  }

  const showers: (Shower & { to: number })[] = Array.from({ length: 3 }, () => ({ x: 0, z: 0, r: 3.4, k: 0, to: 0 }))
  let alone = 9, trip = 0
  const steer = (inputs: FrameInputs, dt: number) => {
    const fingers = inputs.fingers ?? (inputs.pressed ? [{ id: 0, x: inputs.mouse[0], y: inputs.mouse[1] }] : [])
    const at = fingers.length ? fingers.slice(0, 2).map((f) => ({ x: f.x, y: f.y, hard: true })) : inputs.pointer > 0.02 ? [{ x: inputs.mouse[0], y: inputs.mouse[1], hard: false }] : []
    alone = at.length ? 0 : alone + dt
    showers.forEach((s, i) => {
      if (i < 2) {
        const a = at[i]
        s.to = a ? (a.hard ? 1.5 : 1) : 0
        if (a) {
          const [x, z] = spot(a.x, a.y), ease = s.k < 0.05 ? 1 : 1 - Math.exp(-dt * 16)
          s.x += (x - s.x) * ease
          s.z += (z - s.z) * ease
        }
        s.r += ((a?.hard ? 5.6 : 4.2) - s.r) * Math.min(1, dt * 6)
        s.k += (s.to - s.k) * Math.min(1, dt * (s.to > s.k ? 12 : 2.2))
      } else {
        // Nobody there: the weather finds its own way across.
        const on = alone > 1.2
        if (s.k < 0.02) trip += on ? 0 : dt * 0.2
        else trip += dt
        const u = trip * 0.19, w = tall ? 5.5 : 11
        s.x = (tall ? 2.5 : 0) + Math.sin(u) * w
        s.z = -1.6 + Math.sin(u * 1.7 + 0.6) * 5
        s.r = 5.3
        s.k += ((on ? 1 : 0) - s.k) * Math.min(1, dt * (on ? 2 : 3))
      }
      rains[i].set(s.x, s.z, s.r, s.k)
    })
  }
  const clear = (t: THREE.WebGLRenderTarget) => {
    renderer.setRenderTarget(t)
    renderer.setClearColor(0, 0)
    renderer.clear()
  }
  const soak = (dt: number) => {
    mats.wet.uniforms.tWas.value = wet[frame % 2].texture
    mats.wet.uniforms.uDt.value = dt
    renderer.setRenderTarget(wet[1 - (frame % 2)])
    renderer.render(quads, cam)
    shared.tWet.value = wet[1 - (frame % 2)].texture
  }
  // It has been going on for a while when you arrive.
  const quiet: FrameInputs = { time: 0, dt: 0.033, mouse: [0.5, 0.5], pointer: 0, controls: {} }
  trip = -7
  for (let i = 0; i < 150; i++) {
    steer(quiet, 0.033)
    crowd.step(0.033, showers, 1)
    if (i % 10 === 0) await breathe()
  }

  return {
    async prepare(w, h) {
      await compileAhead(renderer, [[stage, cam, lens.hdr], [both, cam, mirror], [dark, cam, shade], [quads, cam, wet[0]], [yard, cam, lay], ...lens.passes] as Pass[])
      resize(w, h)
      for (const t of wet) clear(t)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown = Math.min(1, shown + dt * 2.5)
      shared.uNow.value += dt
      steer(inputs, dt)
      crowd.step(dt, showers, inputs.controls.bustle ?? 1)
      folk.flush()
      soak(dt)
      if (frame % 2 === 0 || frame < 2) {
        clear(shade)
        renderer.render(dark, cam)
      }
      // Shadows one frame, the picture in the puddles the next.
      if (frame % 2 || frame < 2) {
        shared.uVP.value = upside
        shared.uFlip.value = 1
        clear(mirror)
        both.add(house, sky)
        renderer.render(both, cam)
        stage.add(house, sky)
      }
      shared.uVP.value = straight
      shared.uFlip.value = 0
      clear(lens.hdr)
      renderer.render(stage, cam)
      lens.draw(shown)
      frame++
    },
    dispose() {
      folk.dispose()
      rain.dispose()
      lens.dispose()
      for (const t of [still, full, floor, shade, lay, mirror, ...wet, noise, ...Object.values(mats)]) t.dispose()
      renderer.dispose()
    },
  }
}

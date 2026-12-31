import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createLens } from "./finish"
import { createTownLight, FULL, LIGHTS } from "./light"
import { createShells } from "./shells"
import { createSaluteSound } from "./sound"
import { createShow, DEEP, type Rocket } from "./show"
import { buildTown } from "./town"

/**
 * Salute. New Year's Eve over a white harbour town, and the rockets go where
 * your finger goes.
 */
const BEFORE = [0.05, 0.10, 0.17] as const
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false
  await breathe()
  const town = await buildTown(seeded(74))
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(town.position, 3))
  geometry.setAttribute("normal", new THREE.BufferAttribute(town.normal, 4, true))
  geometry.setAttribute("aC", new THREE.BufferAttribute(town.color, 4, true))
  geometry.setAttribute("aG", new THREE.BufferAttribute(town.glow, 4, true))
  const lamps = new THREE.InstancedBufferGeometry()
  lamps.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  lamps.setIndex([0, 1, 2, 0, 2, 3])
  lamps.setAttribute("aAt", new THREE.InstancedBufferAttribute(new Float32Array(town.lamps.flatMap((l) => [...l.at, l.reach])), 4))
  lamps.setAttribute("aP", new THREE.InstancedBufferAttribute(new Float32Array(town.lamps.map((l) => l.power)), 1))
  lamps.instanceCount = town.lamps.length
  await breathe()

  const lights = { uAt: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector4()) }, uGlow: { value: Array.from({ length: LIGHTS }, () => new THREE.Vector3()) } }
  const light = createTownLight(renderer, geometry, lamps, lights)
  await breathe()
  const random = seeded(9)
  const shells = createShells(random, light.wave, lights)
  const above = shells.drawn(light.straight.u), below = shells.drawn(light.below.u)
  const show = createShow(random, shells, lights)
  const sound = await createSaluteSound(seeded(31))
  const lens = createLens(renderer, BEFORE, 1.05)
  // Smoke is soft: a quarter of the size is plenty.
  const haze = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const lay = new THREE.ShaderMaterial({
    vertexShader: FULL,
    fragmentShader: "varying vec2 vUv; uniform sampler2D tSrc; void main() { gl_FragColor = texture2D(tSrc, vUv); }",
    uniforms: { tSrc: { value: haze.texture } },
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lay)
  quad.frustumCulled = false
  const layer = new THREE.Scene().add(quad)

  const camera = new THREE.PerspectiveCamera(42, 1, 1, 6000)
  let size: readonly [number, number] = [0, 0]
  let shown = 0
  let settled = false
  let wide = 80, tall = 110, low = 42, scale = 1, mid = 0, roof = 130
  const waiting: [number, THREE.Vector3][] = []
  const see = (slot: number, at: THREE.Vector3) => {
    if (settled) light.see(slot, at)
    else waiting.push([slot, at.clone()])
  }
  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    const s = Math.min(1.25, Math.sqrt(2e6 / (w * h))), sw = Math.max(4, Math.round(w * s)), sh = Math.max(4, Math.round(h * s)), a = w / h
    camera.aspect = a
    camera.fov = a < 0.95 ? 58 : Math.min(42, 42 * Math.max(0.8, 1.78 / Math.max(a, 1.78)))
    camera.position.set(a < 0.95 ? -6 : 4, 31, 236)
    camera.lookAt(a < 0.95 ? -6 : 4, a < 0.95 ? 62 : 47, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    lens.resize(w, h, sw, sh)
    light.resize(camera, sw, sh)
    haze.setSize(sw >> 2, sh >> 2)
    above.uRes.value.set(sw, sh)
    below.uRes.value.set(light.mirror.width, light.mirror.height)
    const reach = (camera.position.z - DEEP) * Math.tan((camera.fov * Math.PI) / 360)
    wide = Math.min(105, reach * a * (a < 0.95 ? 0.74 : 0.86))
    mid = a < 0.95 ? camera.position.x + wide * 0.16 : 0
    tall = a < 0.95 ? 158 : 92
    const top = new THREE.Vector3(0, 1, 0.5).unproject(camera).sub(camera.position)
    roof = camera.position.y + (top.y * (DEEP - camera.position.z)) / top.z
    low = a < 0.95 ? 90 : 60
    scale = a < 0.95 ? 0.66 : 0.84
    settled = true
    for (const [i, at] of waiting.splice(0)) light.see(i, at)
  }
  const aim = (x: number, y: number) => {
    const v = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position)
    v.multiplyScalar((DEEP - camera.position.z) / v.z).add(camera.position)
    v.y = Math.max(20, v.y)
    return v
  }
  let loud = false
  let wasMuted: boolean | null = null
  const hands = new Map<number, Rocket | null>()

  // The show is under way when you come in.
  for (let i = 0; i < 60 * 5.2; i++) show.step(1 / 60, mid, wide, low, tall, scale, roof, see)
  show.take()
  await breathe()

  return {
    async prepare(w, h) {
      const passes: Pass[] = [...light.passes(lens.hdr), [above.fire, light.cam, lens.hdr], [above.smoke, light.cam, haze], [below.fire, light.cam, light.mirror], [layer, light.cam, lens.hdr], ...lens.passes]
      await compileAhead(renderer, passes)
      light.survey()
      await breathe()
      resize(w, h)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown = Math.min(1, shown + dt * 2.5)
      const fingers = inputs.fingers ?? (inputs.pressed ? [{ id: 0, x: inputs.mouse[0], y: inputs.mouse[1] }] : [])
      for (const f of fingers) {
        const to = aim(f.x, f.y)
        if (!hands.has(f.id)) {
          loud = true
          sound.wake()
          show.launch(to, f.id, true)
          hands.set(f.id, show.rockets.find((r) => r.held === f.id) ?? null)
        }
        hands.get(f.id)?.to.copy(to)
        show.hush()
      }
      for (const [id, r] of hands) if (!fingers.some((f) => f.id === id)) {
        if (r) {
          r.held = -1
          // Let go in full flight: it goes off here. Let go at once: it still gets there.
          if (r.at.y > 24 && r.age > 0.3) r.to.copy(r.at)
        }
        hands.delete(id)
      }
      show.step(dt * (inputs.controls.pace ?? 1), mid, wide, low, tall, scale, roof, see)
      for (const h of show.take()) {
        // Sound takes its time over the water, but not so long that it is someone else's.
        const pan = h.x / 130
        if (h.kind === "lift") sound.play("lift", h.loud * 0.5, pan)
        else if (h.kind === "burst") sound.play("boom", h.loud * 0.8, pan, 0.07 + h.far * 0.0008)
        else sound.play("crackle", h.loud * 0.5, pan, 0.75)
      }
      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) loud = true
      wasMuted = muted
      sound.update(loud && !muted ? (inputs.controls.volume ?? 0.6) : 0)

      light.drawMirror()
      renderer.setRenderTarget(light.mirror)
      renderer.render(below.fire, light.cam)
      light.draw(lens.hdr, show.clock)
      renderer.setRenderTarget(haze)
      renderer.setClearColor(0x000000, 0)
      renderer.clear()
      renderer.render(above.smoke, light.cam)
      renderer.setRenderTarget(lens.hdr)
      renderer.render(layer, light.cam)
      renderer.render(above.fire, light.cam)
      lens.draw(shown)
    },
    dispose() {
      sound.dispose()
      light.dispose()
      shells.dispose()
      for (const m of [...above.mats, ...below.mats, lay]) m.dispose()
      quad.geometry.dispose()
      haze.dispose()
      lens.dispose()
      renderer.dispose()
    },
  }
}

import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createFinish } from "../ice/post"
import { FULL_VERT, NOISE_FRAG } from "../ice/sky"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createBed } from "./bed"
import { createFish } from "./fish"
import { createPlants } from "./plants"
import { createSchool, type Shore } from "./swim"
import { createWater } from "./water"

/**
 * Koi. A garden pond from above, in metres, the water's surface at y = 0. Each
 * frame: the ripples move on, the light they gather is followed to the bottom,
 * shadows are laid out as the sun sees them, the pond is drawn as if it were
 * dry, and then the water over it bends that picture and the garden shines in it.
 */
const BEFORE = [0.05, 0.12, 0.1] as const
const MOST_KOI = 8
const MOST_FOOD = 14
const TILT = 0.44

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

  const noise = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
  const under = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping })
  const cast = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, format: THREE.RedFormat })
  const shared: Record<string, THREE.IUniform> = {
    tN: { value: noise.texture },
    tSurf: { value: null },
    tCaus: { value: null },
    tCast: { value: cast.texture },
    tUnder: { value: under.texture },
    uField: { value: new THREE.Vector4(0, 0, 1, 1) },
    uPool: { value: new THREE.Vector4(0, 0, 1, 1) },
    uCorner: { value: new THREE.Vector4(0, 0, 1, 1) },
    uEye: { value: new THREE.Vector3() },
    uRay: { value: new THREE.Matrix4() },
    uPerMetre: { value: new THREE.Vector2(1, 1) },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uLight: { value: 1 },
  }
  const finish = createFinish(renderer, BEFORE, 0.98)
  await breathe()
  const water = createWater(shared)
  await breathe()
  const bed = createBed(shared, seeded(11))
  for (const s of bed.steps) {
    s()
    await breathe()
  }
  const plants = createPlants(shared, seeded(4), MOST_FOOD)
  await breathe()
  const fish = createFish(shared, MOST_KOI)
  await breathe()
  const school = createSchool(seeded(20))

  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const noiseMat = new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader: NOISE_FRAG, depthTest: false, depthWrite: false })
  const still = new THREE.Scene()
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), noiseMat)
  quad.frustumCulled = false
  still.add(quad)
  const pond = new THREE.Scene()
  pond.add(bed.quad, plants.under, fish.scene)
  const shadows = new THREE.Scene()
  shadows.add(fish.shadows, plants.casts)
  plants.over.add(water.quad)

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 30)
  const at = new THREE.Vector3()
  let size: readonly [number, number] = [0, 0]
  let shore: Shore = { near: 1, far: -1, half: () => 1, tall: false }
  let settled: boolean | null = null
  let fresh = true
  let shown = 0
  let clock = 0
  let owed = 0
  let held = false
  let was: [number, number] | null = null

  const fill = (m: THREE.Material, to: THREE.WebGLRenderTarget) => {
    quad.material = m
    renderer.setRenderTarget(to)
    renderer.render(still, flat)
  }

  /** Where on the water a point of the view lies. */
  const reach = (x: number, y: number, depth = 0): [number, number] => {
    at.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position)
    const s = (-depth - camera.position.y) / at.y
    return [camera.position.x + at.x * s, camera.position.z + at.z * s]
  }

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    const [rw, rh] = [finish.hdr.width, finish.hdr.height]
    under.setSize(rw, rh)
    shared.uRes.value.set(rw, rh)
    const aspect = w / h
    camera.aspect = aspect
    // Far enough back that a phone still has room for a fish across it.
    const far = 4.0 * Math.max(1, Math.min(1.55, 1.05 / aspect))
    camera.position.set(0, far * Math.cos(TILT), far * Math.sin(TILT))
    camera.rotation.set(-Math.PI / 2 + TILT, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    shared.uEye.value.copy(camera.position)
    shared.uRay.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    const tall = 2 * far * Math.tan((camera.fov * Math.PI) / 360)
    shared.uPerMetre.value.set(1 / (tall * aspect), Math.cos(TILT) / tall)

    const [l0, l1] = [reach(0, 0), reach(0, 1)]
    const deep = [reach(0, 0, 0.9), reach(0, 1, 0.9)]
    shore = { far: l0[1], near: l1[1], half: (z) => -l1[0] + ((-l0[0] + l1[0]) * (l1[1] - z)) / (l1[1] - l0[1]), tall: aspect < 0.9 }
    // The stretch of water that matters: all in view, down to the bottom, and where the sun comes in for it.
    const m = 0.12
    const lean = 0.75
    const [x0, x1] = [Math.min(l0[0], deep[0][0]) - m - lean * 0.4, Math.max(-l0[0], -deep[0][0]) + m]
    const [z0, z1] = [Math.min(l0[1], deep[0][1]) - m - lean * 0.3, Math.max(l1[1], deep[1][1]) + m]
    shared.uField.value.set((x0 + x1) / 2, (z0 + z1) / 2, 1 / (x1 - x0), 1 / (z1 - z0))
    water.resize(x1 - x0, z1 - z0)
    const k = 1280 / Math.max(x1 - x0, z1 - z0)
    cast.setSize(Math.round((x1 - x0) * k), Math.round((z1 - z0) * k))
    const mid = (l0[1] + l1[1]) / 2
    shared.uPool.value.set(shore.half(mid) * (shore.tall ? 0.05 : 0.2), mid - 0.05, shore.half(mid) * (shore.tall ? 1.1 : 0.85), (l1[1] - l0[1]) * 0.46)
    // Shade for the name, in the lower left.
    shared.uCorner.value.set(-shore.half(l1[1]) * 0.9, l1[1], shore.half(mid) * (shore.tall ? 1.15 : 0.7), (l1[1] - l0[1]) * (shore.tall ? 0.2 : 0.3))
    bed.pictures.setSize(rw, rh)
    fresh = true
    if (settled !== shore.tall) {
      settled = shore.tall
      school.settle(shore)
    }
    plants.settle(shore)
  }

  /** What only has to be drawn once for a view of this size. */
  const lay = () => {
    fill(noiseMat, noise)
    fill(plants.veinsMat, plants.veins)
    fish.paint(school.koi, fill)
    renderer.setClearColor(new THREE.Color(-3, 0, 0), 1)
    renderer.setRenderTarget(bed.heights)
    renderer.clear()
    renderer.render(bed.casts, camera)
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(bed.pictures)
    renderer.clear()
    renderer.render(bed.scene, camera)
    for (const r of water.ripples) {
      renderer.setRenderTarget(r)
      renderer.clear()
    }
  }

  const ripple = () => {
    const [a, b] = water.ripples
    water.step.uniforms.tWas.value = a.texture
    fill(water.step, b)
    water.ripples.reverse()
    water.step.uniforms.uCount.value = 0
  }

  const draw = () => {
    if (fresh) {
      fresh = false
      lay()
    }
    water.shape.uniforms.tRipple.value = water.ripples[0].texture
    fill(water.shape, water.surface)
    renderer.setRenderTarget(water.caustics)
    renderer.clear()
    renderer.render(water.netScene, flat)
    renderer.setClearColor(new THREE.Color(-1.6, 0, 0), 1)
    renderer.setRenderTarget(cast)
    renderer.clear()
    renderer.render(shadows, camera)
    renderer.setClearColor(0x000000, 0)
    renderer.setRenderTarget(under)
    renderer.clear()
    renderer.render(pond, camera)
    renderer.setRenderTarget(finish.hdr)
    renderer.clear()
    renderer.render(plants.over, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      const passes: Pass[] = [
        [noiseMat, flat, noise], [plants.veinsMat, flat, plants.veins], [fish.paintMat, flat, fish.sample],
        [bed.casts, camera, bed.heights], [bed.scene, camera, bed.pictures],
        [water.step, flat, water.ripples[0]], [water.shape, flat, water.surface], [water.netScene, flat, water.caustics],
        [shadows, camera, cast], [pond, camera, under], [plants.over, camera, finish.hdr], ...finish.passes,
      ]
      await compileAhead(renderer, passes)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown += dt
      clock += dt
      const pressed = inputs.pressed ?? false
      const live = pressed || inputs.pointer > 0.05
      const hand = live ? reach(inputs.mouse[0], inputs.mouse[1]) : null
      shared.uTime.value = clock
      shared.uLight.value = inputs.controls.light ?? 1
      water.step.uniforms.uGain.value = inputs.controls.ripples ?? 1
      if (dt > 0) {
        const dents = school.step(clock, dt, shore, hand, pressed && !held)
        const step = hand && was ? ([hand[0] - was[0], hand[1] - was[1]] as const) : null
        plants.step(clock, dt, shore, hand && step ? [hand[0], hand[1], step[0], step[1]] : null, school.food)
        dents.forEach((d, i) => water.step.uniforms.uDents.value[i].set(...d))
        water.step.uniforms.uCount.value = dents.length
        // The ripples run at their own pace, whatever the screen's.
        owed = Math.min(owed + dt * 60, 3)
        do {
          ripple()
          owed -= 1
        } while (owed >= 0.5)
      }
      was = hand
      held = pressed
      fish.pose(school.koi)
      draw()
    },
    dispose() {
      fish.dispose()
      plants.dispose()
      bed.dispose()
      water.dispose()
      finish.dispose()
      for (const t of [noise, under, cast]) t.dispose()
      noiseMat.dispose()
      quad.geometry.dispose()
      renderer.dispose()
    },
  }
}

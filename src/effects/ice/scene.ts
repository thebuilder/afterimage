import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createCracks } from "./cracks"
import { createLake } from "./lake"
import { createFinish } from "./post"
import { BACK_FRAG, BACK_VERT, FULL_VERT, NOISE_FRAG, SHORE_FRAG } from "./sky"
import { createPowder } from "./powder"
import { createSlabs } from "./slabs"
import { createIceSound } from "./sound"
import { createUnder } from "./under"

/**
 * Singing Ice. A frozen lake you can see into, the sun behind a ridge of broken
 * plates. Press and it cracks, down as well as along.
 */
const BEFORE = [0.05, 0.27, 0.36] as const
const CHIPS = 110
const EYE = 1.32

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

  const half = THREE.HalfFloatType
  const noise = new THREE.WebGLRenderTarget(512, 512, { type: half, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
  const shore = new THREE.WebGLRenderTarget(2048, 384, { type: half, depthBuffer: false })
  const cast = new THREE.WebGLRenderTarget(1024, 1024, { type: half, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
  const under = new THREE.WebGLRenderTarget(4, 4, { type: half, depthBuffer: false, samples: 4 })
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })

  const random = seeded(21)
  const cracks = createCracks(random)
  // One set for every material, so nothing can be told two different things.
  const shared = {
    tN: { value: noise.texture },
    tShore: { value: shore.texture },
    tCast: { value: cast.texture },
    tUnder: { value: under.texture },
    tMirror: { value: mirror.texture },
    tNodes: { value: cracks.tNodes },
    tSlots: { value: cracks.tSlots },
    uEye: { value: new THREE.Vector3(0, EYE, 0) },
    uRay: { value: new THREE.Matrix4() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uWind: { value: 1 },
    uFlip: { value: 1 },
  }
  const finish = createFinish(renderer, BEFORE)
  await breathe()
  const inside = createUnder(shared, seeded(5))
  await breathe()
  const slabs = createSlabs(shared, seeded(23), CHIPS)
  await breathe()
  const lake = createLake(shared)
  await breathe()
  const sound = await createIceSound(seeded(7))

  const quad = new THREE.PlaneGeometry(2, 2)
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const once = (vertexShader: string, fragmentShader: string) => new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: shared, depthTest: false, depthWrite: false })
  const noiseMat = once(FULL_VERT, NOISE_FRAG)
  const shoreMat = once(FULL_VERT, SHORE_FRAG)
  const still = new THREE.Scene()
  const stillQuad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(quad, noiseMat)
  stillQuad.frustumCulled = false
  still.add(stillQuad)

  const world = slabs.scene
  const powder = createPowder(shared, slabs.chips, slabs.feet)
  world.add(...powder.meshes)
  const back = new THREE.Mesh(quad, once(BACK_VERT, BACK_FRAG))
  back.frustumCulled = false
  back.renderOrder = -1
  world.add(back, lake.mound, lake.lake)
  lake.lake.renderOrder = 5

  // ---- What has already happened to this ice. Clear in front, where the page puts its title.
  const within = (x: number, z: number) => !(z > -3.3 && x < -0.35) && !(z > -2.7 && x < 0.7) && z < -1.75
  for (let i = 0; i < 13; i++) {
    const z = -1.6 - i * 1.25
    cracks.run((random() - 0.5) * 12 - 5, z, 1.57 + (random() - 0.5) * 1.5, 9 + random() * 12, { delay: -99, loose: true, depth: 0.6 + random() * 0.7, bend: 0.85, branch: 0.5, through: 0.72, within })
    await breathe()
  }
  for (let i = 0; i < 6; i++) cracks.run((random() - 0.5) * 7, -2 - random() * 2, (random() - 0.5) * 1.5, 7 + random() * 12, { delay: -99, loose: true, depth: 0.6 + random() * 0.6, bend: 0.85, branch: 0.4, through: 0.5, within })
  await breathe()

  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 4000)
  let size: readonly [number, number] = [0, 0]
  const lean = new THREE.Vector2()
  const ray = new THREE.Vector3()
  const spot = new THREE.Vector2()
  let shown = 0
  let clock = 0
  let ready = false
  let held = false
  let nextOwn = 1.1
  let touched = -99
  let armed = false
  let wasMuted: boolean | null = null

  // ---- Chips.
  const chip = Array.from({ length: CHIPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 0, born: -99 }))
  let nextChip = 0
  const dq = new THREE.Quaternion()
  const spray = (x: number, z: number, n: number, k: number, hard: number) => {
    for (let i = 0; i < n; i++) {
      const c = chip[nextChip++ % CHIPS]
      const a = Math.random() * 6.283, out = (0.25 + Math.random() * 1.1) * hard
      c.p.set(x + Math.sin(a) * 0.03 * k, 0.01, z + Math.cos(a) * 0.03 * k)
      c.v.set(Math.sin(a) * out, (0.7 + Math.random() * 1.7) * hard, Math.cos(a) * out).multiplyScalar(Math.sqrt(k))
      c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(26)
      c.q.random()
      c.s = (0.006 + Math.random() ** 4 * 0.042) * k
      c.born = clock
    }
  }
  const fly = (dt: number) => {
    chip.forEach((c, i) => {
      const age = clock - c.born
      const s = age > 9 ? 0 : c.s * (1 - THREE.MathUtils.smoothstep(age, 7, 9))
      if (s > 0 && c.v.lengthSq() > 0) {
        c.v.y -= 9.8 * dt
        c.p.addScaledVector(c.v, dt)
        const turn = c.w.length() * dt
        if (turn > 1e-5) c.q.premultiply(dq.setFromAxisAngle(ray.copy(c.w).normalize(), turn)).normalize()
        const rest = c.s * 0.35
        if (c.p.y < rest) {
          c.p.y = rest
          if (c.v.y < -0.35) c.v.y *= -0.32
          else c.v.y = 0
          // It skates a long way before it stops.
          const slow = Math.exp(-dt * 1.3)
          c.v.x *= slow
          c.v.z *= slow
          c.w.multiplyScalar(Math.exp(-dt * 7))
          if (c.v.y === 0 && Math.hypot(c.v.x, c.v.z) < 0.02) c.v.set(0, 0, 0)
        }
      }
      slabs.chips.setXYZW(i, c.p.x, c.p.y, c.p.z, s)
      slabs.spins.setXYZW(i, c.q.x, c.q.y, c.q.z, c.q.w)
    })
    slabs.chips.needsUpdate = true
    slabs.spins.needsUpdate = true
  }

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    const [rw, rh] = [finish.hdr.width, finish.hdr.height]
    under.setSize(rw, rh)
    mirror.setSize(rw >> 1, rh >> 1)
    shared.uRes.value.set(rw, rh)
    camera.aspect = w / h
    const tall = THREE.MathUtils.clamp((1.1 - w / h) / 0.6, 0, 1)
    camera.fov = 46 + 16 * tall
    camera.updateProjectionMatrix()
  }

  const stand = (t: number) => {
    const tall = THREE.MathUtils.clamp((1.1 - camera.aspect) / 0.6, 0, 1)
    camera.position.set(0.16 * Math.sin(t * 0.13) + lean.x * 0.22, EYE + 0.03 * Math.sin(t * 0.17 + 1) - lean.y * 0.05, 0.1 * Math.sin(t * 0.09))
    camera.rotation.set(-0.225 - 0.03 * tall, -0.02 - 0.2 * tall - 0.012 * Math.sin(t * 0.13), 0, "YXZ")
    camera.updateMatrixWorld()
    shared.uEye.value.copy(camera.position)
    shared.uRay.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
  }

  /** Where on the ice the hand is. Above the horizon counts as far out. */
  const touch = (x: number, y: number) => {
    ray.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    const down = Math.max(-ray.y, camera.position.y / 26)
    const s = camera.position.y / down
    return spot.set(camera.position.x + ray.x * s, camera.position.z + ray.z * s)
  }
  /** How large things have to be out there to look the same. */
  const reach = () => THREE.MathUtils.clamp(Math.hypot(spot.x - camera.position.x, spot.y - camera.position.z) * 0.34, 0.75, 4)

  const draw = () => {
    if (!ready) {
      ready = true
      stillQuad.material = noiseMat
      renderer.setRenderTarget(noise)
      renderer.render(still, flat)
      stillQuad.material = shoreMat
      renderer.setRenderTarget(shore)
      renderer.render(still, flat)
      renderer.setRenderTarget(cast)
      renderer.setClearColor(0xffffff, 1)
      renderer.clear()
      renderer.render(slabs.cast, flat)
      renderer.setClearColor(0x000000, 0)
    }
    renderer.setRenderTarget(under)
    renderer.clear()
    renderer.render(inside.scene, camera)
    shared.uFlip.value = -1
    lake.lake.visible = false
    for (const m of powder.meshes) m.visible = false
    renderer.setRenderTarget(mirror)
    renderer.clear()
    renderer.render(world, camera)
    shared.uFlip.value = 1
    lake.lake.visible = true
    for (const m of powder.meshes) m.visible = true
    renderer.setRenderTarget(finish.hdr)
    renderer.clear()
    renderer.render(world, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      stand(0)
      const passes: Pass[] = [[noiseMat, flat, noise], [shoreMat, flat, shore], [slabs.cast, flat, cast], [inside.scene, camera, under], [world, camera, mirror], [world, camera, finish.hdr], ...finish.passes]
      await compileAhead(renderer, passes)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown += dt
      clock += dt
      const pressed = inputs.pressed ?? false
      const [mx, my] = inputs.mouse
      const over = pressed ? 0 : inputs.pointer
      const ease = 1 - Math.exp(-dt * 1.6)
      if (!pressed) {
        lean.x += ((mx - 0.5) * 2 * over - lean.x) * ease
        lean.y += ((my - 0.5) * 2 * over - lean.y) * ease
      }
      stand(clock)
      shared.uTime.value = clock
      shared.uWind.value = inputs.controls.wind ?? 1
      cracks.tick(clock)

      const pan = (mx - 0.5) * 1.6
      if (pressed) {
        touch(mx, my)
        const k = reach()
        if (!held) {
          armed = true
          sound.wake()
          cracks.star(spot.x, spot.y, k)
          cracks.lead(spot.x, spot.y)
          spray(spot.x, spot.y, 26, k, 1)
          powder.puff(spot.x, spot.y, k, clock)
          sound.crack(0, 1, THREE.MathUtils.clamp((k - 0.75) / 3.2, 0, 1), pan)
        } else {
          const sprung = cracks.follow(spot.x, spot.y, k)
          if (sprung) {
            spray(spot.x, spot.y, 4 * sprung, k, 0.6)
            powder.puff(spot.x, spot.y, k * 0.5, clock)
            sound.crack(1, 0.5 + Math.random() * 0.5, 0.2, pan)
          }
        }
        touched = clock
      } else {
        if (held) cracks.leave(reach())
        // Left alone, it goes by itself now and then.
        if (clock > nextOwn && clock - touched > 4) {
          nextOwn = clock + 5 + random() * 4
          const side = random() < 0.5 ? -1 : 1
          const z = -4 - random() * 5
          const x = side * (3.5 - z * 0.5)
          cracks.run(x, z, Math.atan2(-x * 0.7 + (random() - 0.5) * 2, z + 2.4), Math.hypot(x, z + 2) * (0.9 + random() * 0.3), { speed: 9, loose: true, depth: 0.6 + random() * 0.5, branch: 0.7, through: 0.85, bend: 0.7, within })
          sound.crack(0, 0.5, 0.6, side * 0.6)
        }
      }
      held = pressed
      fly(dt)

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) armed = true
      wasMuted = muted
      sound.update(armed && !muted ? (inputs.controls.volume ?? 0.6) : 0)
      draw()
    },
    dispose() {
      sound.dispose()
      cracks.dispose()
      inside.dispose()
      powder.dispose()
      slabs.dispose()
      lake.dispose()
      finish.dispose()
      for (const t of [noise, shore, cast, under, mirror]) t.dispose()
      for (const m of [noiseMat, shoreMat, back.material]) m.dispose()
      quad.dispose()
      renderer.dispose()
    },
  }
}

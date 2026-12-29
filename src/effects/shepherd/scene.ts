import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createFinish } from "../ice/post"
import { FULL_VERT, NOISE_FRAG } from "../ice/sky"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createBlocks } from "./blocks"
import { createBodies, PITS_FRAG, WEATHER_FRAG } from "./bodies"
import { createIce, drift, LANES } from "./ice"
import { createRing, lanes } from "./ring"

/**
 * Shepherd. A small moon in the gap it keeps open through the rings of a giant
 * planet. Drag it and it ploughs a new one, and the ice rings on behind it.
 */
const BEFORE = [0.05, 0.05, 0.06] as const
const HOME = 2.3
const BIG = 0.0245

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
  const mips = { type: half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, depthBuffer: false } as const
  const noise = new THREE.WebGLRenderTarget(512, 512, { ...mips, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
  const weather = new THREE.WebGLRenderTarget(2048, 1024, { ...mips, type: THREE.UnsignedByteType, wrapS: THREE.RepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 4 })
  const pits = new THREE.WebGLRenderTarget(1024, 512, { ...mips, wrapS: THREE.RepeatWrapping })
  const ice = createIce(renderer, noise.texture)
  const table = lanes(seeded(11))
  await breathe()
  // How far each lane has slid along so far.
  const gone = new Float32Array(1024)
  const slid = new THREE.DataTexture(gone, 1024, 1, THREE.RedFormat, THREE.FloatType)
  slid.needsUpdate = true
  const shared = {
    tN: { value: noise.texture },
    tSky: { value: weather.texture },
    tPits: { value: pits.texture },
    tLanes: { value: table },
    tGone: { value: slid },
    tIce: { value: ice.textures[0] },
    tLoad: { value: ice.textures[1] },
    uMid: ice.uniforms.uMid,
    uBall: { value: new THREE.Vector4(0, 0, HOME, BIG) },
    uVP: { value: new THREE.Matrix4() },
    uClock: { value: 0 },
    uPix: { value: 1000 },
    uDot: { value: 1 },
  }
  const finish = createFinish(renderer, BEFORE, 0.74)
  await breathe()
  const bodies = createBodies(shared, seeded(5))
  await breathe()
  const ring = createRing(shared)
  const blocks = createBlocks(shared, seeded(8))
  const world = new THREE.Scene()
  world.add(bodies.group, ring, ...blocks.meshes)

  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const once = [[NOISE_FRAG, noise], [WEATHER_FRAG, weather], [PITS_FRAG, pits]] as const
  const paints = once.map(([fragmentShader, to]) => [new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader, uniforms: { tN: shared.tN }, depthTest: false, depthWrite: false }), to] as const)
  const quad = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2), paints[0][0])
  quad.frustumCulled = false
  const still = new THREE.Scene()
  still.add(quad)

  const camera = new THREE.PerspectiveCamera(34, 1, 0.02, 80)
  let size: readonly [number, number] = [0, 0]
  let tall = false
  let ready = false
  let shown = 0
  let clock = 0
  let touched = -99
  let held = false
  let settle = 1
  let owed = 0
  /** The lane it has swept, and keeps swept. */
  let clear = HOME
  const lean = new THREE.Vector2()
  const ray = new THREE.Vector3()
  const look = new THREE.Vector3()
  /** The moon: lane, angle, height, and their speeds. */
  const at = { r: HOME, a: 0.035, z: 0, vr: 0, va: 0 }
  const want = { r: HOME, a: 0.035 }
  let trip = 14

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    camera.aspect = w / h
    tall = camera.aspect < 0.95
    camera.fov = tall ? 50 : 36
    camera.updateProjectionMatrix()
    shared.uPix.value = finish.hdr.height / Math.tan((camera.fov * Math.PI) / 360)
    // The far moons keep to the empty part of the sky.
    stand()
    const hang = (o: THREE.Object3D, x: number, y: number, away: number) => o.position.copy(ray.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(away).add(camera.position))
    hang(bodies.far, tall ? -0.55 : -0.80, tall ? 0.90 : 0.34, 9)
    hang(bodies.further, tall ? 0.80 : -0.60, tall ? 0.955 : 0.66, 14)
    shared.uDot.value = Math.max(1, finish.hdr.height / 900)
  }
  const stand = () => {
    const sway = Math.sin(clock * 0.07) * 0.02
    camera.position.set((tall ? 0.10 : 0.16) + lean.x * 0.05 + sway, (tall ? 0.30 : 0.225) - lean.y * 0.035, tall ? 2.86 : 2.80)
    camera.up.set(tall ? 0.16 : 0.20, 1, 0)
    look.set(tall ? 0.02 : -0.02, tall ? 0.13 : 0.075, 2.0)
    camera.lookAt(look)
    camera.updateMatrixWorld()
    shared.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  }
  /** Where the pointer meets the ring, kept to where the moon may go. */
  const aim = (mx: number, my: number) => {
    ray.set(mx * 2 - 1, 1 - my * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    const down = Math.min(ray.y, -0.03)
    const t = Math.min(1.6, -camera.position.y / down)
    const x = camera.position.x + ray.x * t, z = camera.position.z + ray.z * t
    want.r = THREE.MathUtils.clamp(Math.hypot(x, z), 1.72, 2.6)
    want.a = THREE.MathUtils.clamp(Math.atan2(x, z), -0.6, 0.6)
  }
  const flow = (dt: number) => {
    const u = ice.uniforms
    u.uMid.value += (at.r - u.uMid.value) * (1 - Math.exp(-dt * 1.5))
    u.uMoon.value.set(at.r, at.a, at.z)
    u.uGo.value.set(at.vr, at.va * at.r)
    u.uSettle.value = settle
    ice.step(dt)
    for (let i = 0; i < 1024; i++) gone[i] += drift(LANES.r0 + (i / 1023) * (LANES.r1 - LANES.r0) - u.uMid.value) * dt
    slid.needsUpdate = true
  }
  const draw = () => {
    if (!ready) {
      ready = true
      for (const [m, to] of paints) {
        quad.material = m
        renderer.setRenderTarget(to)
        renderer.render(still, flat)
      }
      // The moon has been at this for a long time before anyone looks.
      ice.clear()
      for (let i = 0; i < 160; i++) {
        at.z = 0.006 + 0.009 * Math.sin(i / 10)
        flow(0.1)
      }
    }
    shared.tIce.value = ice.textures[0]
    shared.tLoad.value = ice.textures[1]
    shared.uBall.value.set(at.r * Math.sin(at.a), at.z, at.r * Math.cos(at.a), BIG)
    bodies.moon.position.set(shared.uBall.value.x, at.z, shared.uBall.value.z)
    bodies.moon.scale.setScalar(BIG)
    bodies.moon.rotation.set(0.12 + at.vr * 0.3, at.a + 3.6 + clock * 0.012, -at.va * 0.4)
    bodies.far.scale.setScalar(0.045)
    bodies.further.scale.setScalar(0.13)
    shared.uClock.value = clock
    renderer.setRenderTarget(finish.hdr)
    renderer.setClearColor(0x000000, 1)
    renderer.clear()
    renderer.render(world, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      stand()
      const passes: Pass[] = [...paints.map(([m, to]) => [m, flat, to] as const), ...ice.passes, [world, camera, finish.hdr], ...finish.passes]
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
      const ease = 1 - Math.exp(-dt * 1.4)
      if (!pressed) {
        lean.x += ((mx - 0.5) * 2 * over - lean.x) * ease
        lean.y += ((my - 0.5) * 2 * over - lean.y) * ease
      }
      stand()
      if (pressed) {
        aim(mx, my)
        touched = clock
      } else if (held) {
        // Let go with a flick, it runs on a little.
        want.r = THREE.MathUtils.clamp(at.r + at.vr * 0.25, 1.72, 2.6)
        want.a = THREE.MathUtils.clamp(at.a + at.va * 0.25, -0.6, 0.6)
      }
      held = pressed
      const rest = clock - touched
      if (rest > 7) {
        // Left alone, it moves house now and then, in no hurry.
        trip -= dt
        if (trip < 0) {
          trip = 26
          const lanesHome = tall ? [2.3, 2.12, 2.38] : [2.3, 2.14, 2.42]
          const i = lanesHome.findIndex((r) => Math.abs(r - want.r) < 0.02)
          want.r = lanesHome[(i + 1) % 3]
        }
      }
      const stiff = pressed ? 260 : rest < 1.5 ? 60 : 0.5, brake = 2 * Math.sqrt(stiff)
      const pace = Math.min(3, Math.max(0, inputs.controls.pace ?? 1))
      const steps = Math.max(1, Math.round(dt * 120)), sub = dt / steps
      const homeA = rest > 7 ? THREE.MathUtils.lerp(want.a, 0.035, 1 - Math.exp(-dt * 0.1)) : want.a
      want.a = homeA
      for (let i = 0; i < steps; i++) {
        at.vr += ((want.r - at.r) * stiff - at.vr * brake) * sub
        at.va += ((want.a - at.a) * stiff - at.va * brake) * sub
        at.r += at.vr * sub
        at.a += at.va * sub
      }
      at.z = 0.006 + 0.009 * Math.sin(clock)
      const go = Math.hypot(at.vr, at.va * at.r)
      settle += ((go < 0.03 ? 1 : 0) - settle) * (1 - Math.exp(-dt * (go < 0.03 ? 0.7 : 8)))
      if (settle > 0.8) clear = at.r
      const time = dt * pace
      flow(time)
      // So much ice for every bit of way it makes.
      if (go > 0.05) owed += Math.min(go, 1.8) * dt * 6500 * (inputs.controls.spray ?? 1)
      if (owed >= 1) {
        blocks.knock(Math.floor(owed), at.r, at.a, at.vr, at.va * at.r, BIG, clear)
        owed %= 1
      }
      blocks.step(time, ice.uniforms.uMid.value, at.r, at.a, at.z, at.vr, at.va * at.r, BIG * (1.02 + 0.30 * settle))
      draw()
    },
    dispose() {
      bodies.dispose()
      blocks.dispose()
      ice.dispose()
      ring.geometry.dispose()
      ;(ring.material as THREE.Material).dispose()
      finish.dispose()
      table.dispose()
      slid.dispose()
      for (const [m, to] of paints) {
        m.dispose()
        to.dispose()
      }
      quad.geometry.dispose()
      renderer.dispose()
    },
  }
}

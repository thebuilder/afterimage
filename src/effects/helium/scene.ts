import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createFinish } from "../ice/post"
import { FULL_VERT, NOISE_FRAG } from "../ice/sky"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createBalloons, stepOf } from "./balloons"
import { createBodies, limpFrom } from "./bodies"
import { createProps } from "./props"
import { createRoom, SUN } from "./room"
import { createHeliumSound } from "./sound"

/**
 * Helium. Four foil numerals on ribbons in a panelled room. Hold one and it
 * fills, creases pulling out of it, until it lifts.
 */
const BEFORE = [0.10, 0.16, 0.12] as const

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
  const mips = { type: half, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } as const
  const noise = new THREE.WebGLRenderTarget(512, 512, { ...mips, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping })
  const env = new THREE.WebGLCubeRenderTarget(512, { ...mips })
  const bare = new THREE.WebGLCubeRenderTarget(4, { type: half })
  const map = new THREE.WebGLRenderTarget(1536, 384, { ...mips })
  const wall = new THREE.WebGLRenderTarget(1024, 512, { ...mips, depthBuffer: false }), floor = new THREE.WebGLRenderTarget(1024, 640, { ...mips, depthBuffer: false })
  const mirror = new THREE.WebGLRenderTarget(4, 4, { ...mips })
  const shadeMap = new THREE.WebGLRenderTarget(1024, 1024)
  shadeMap.depthTexture = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType)
  shadeMap.depthTexture.compareFunction = THREE.LessEqualCompare
  shadeMap.depthTexture.magFilter = shadeMap.depthTexture.minFilter = THREE.LinearFilter

  const shared = {
    tN: { value: noise.texture },
    tEnv: { value: env.texture as THREE.Texture },
    tMap: { value: map.texture },
    tMirror: { value: mirror.texture as THREE.Texture | null },
    tDazzleW: { value: wall.texture },
    tDazzleF: { value: floor.texture },
    tShade: { value: shadeMap.depthTexture as THREE.Texture | null },
    uShade: { value: new THREE.Matrix4() },
    uFirst: { value: 0 },
    uFlip: { value: 1 },
    uEye: { value: new THREE.Vector3() },
    uRes: { value: new THREE.Vector2(1, 1) },
    uFeet: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 1, 0)) },
    uBack: { value: Array.from({ length: 4 }, () => new THREE.Matrix4()) },
    uTints: { value: [] as THREE.Vector3[] },
  }
  const gold = () => new THREE.Vector3(1.0, 0.76, 0.42)
  const tints = [gold(), gold(), gold(), gold()]
  shared.uTints.value = tints
  const finish = createFinish(renderer, BEFORE, 0.62)
  await breathe()
  const foil = await createBalloons(shared, tints)
  await breathe()
  const props = createProps(shared, seeded(4))
  await breathe()
  const room = createRoom(shared)
  const sound = await createHeliumSound(seeded(9))
  const world = new THREE.Scene()
  world.add(room, foil.scenes.main, props.group)
  const inside = new THREE.Scene()
  const roomOnly = new THREE.Mesh(room.geometry, room.material)
  roomOnly.position.copy(room.position)
  roomOnly.frustumCulled = false
  inside.add(roomOnly)
  const casts = foil.scenes.shade

  const dark = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  const quad = new THREE.PlaneGeometry(2, 2)
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const noiseMat = new THREE.ShaderMaterial({ vertexShader: FULL_VERT, fragmentShader: NOISE_FRAG, depthTest: false, depthWrite: false })
  const still = new THREE.Scene()
  const stillQuad = new THREE.Mesh(quad, noiseMat)
  stillQuad.frustumCulled = false
  still.add(stillQuad)

  const cube = new THREE.CubeCamera(0.05, 30, env)
  cube.position.set(0, 1.6, 2)
  const sun = new THREE.OrthographicCamera(-3.4, 3.4, 2.4, -2.4, 0.5, 12)
  sun.position.copy(SUN).multiplyScalar(5.5).add(new THREE.Vector3(0, 1.35, 0.1))
  sun.lookAt(0, 1.35, 0.1)
  sun.updateMatrixWorld()
  sun.updateProjectionMatrix()
  shared.uShade.value.makeTranslation(0.5, 0.5, 0.5).multiply(new THREE.Matrix4().makeScale(0.5, 0.5, 0.5)).multiply(sun.projectionMatrix).multiply(sun.matrixWorldInverse)
  // A hair closer to the sun, so nothing shades itself.
  shared.uShade.value.premultiply(new THREE.Matrix4().makeTranslation(0, 0, -0.0014))

  const bodies = createBodies(foil.each)
  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 40)
  let size: readonly [number, number] = [0, 0]
  let tall = 0
  let placed = false
  let ready = false
  let shown = 0
  let clock = 0
  let held = false
  let touched = -99
  let armed = true
  let loud = false
  let wasMuted: boolean | null = null
  let rustle = 0
  const lean = new THREE.Vector2()
  const ray = new THREE.Vector3()
  const foot = new THREE.Vector3()
  const lastStep = [-1, -1, -1, -1]

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    const [rw, rh] = [finish.hdr.width, finish.hdr.height]
    mirror.setSize(rw >> 1, rh >> 1)
    shared.uRes.value.set(rw, rh)
    camera.aspect = w / h
    const before = tall
    tall = camera.aspect < 0.95 ? 1 : 0
    camera.fov = tall ? 58 : 34
    camera.updateProjectionMatrix()
    // The canvas has some other shape before the page has laid it out, and a phone gets turned over. Set
    // them out afresh then: pulled across the room by their ribbons, they are thrown about.
    const afresh = !placed || tall !== before
    bodies.arrange(tall, afresh)
    if (afresh) props.settle()
    // Let them find their places before anyone looks.
    if (afresh) for (let i = 0; i < 720; i++) bodies.step(1 / 120, i / 120 - 6, 1, camera.position, ray)
    placed = true
    props.weights.forEach((g, i) => {
      const b = bodies.bodies[i]
      g.position.set(b.home.x, 0, b.home.y)
      g.rotation.y = i * 1.9
    })
    props.bottle.position.set(tall ? 0 : 1.45, 0, tall ? -1.0 : -0.9)
    props.bottle.rotation.y = -0.35
    props.bottle.scale.x = -1
  }

  const stand = () => {
    // Far enough back for all four, whatever the shape of the screen.
    const need = tall ? 1.48 : 2.72, high = tall ? 1.85 : 1.50
    const t = Math.tan((camera.fov * Math.PI) / 360)
    const away = Math.min(6.0, Math.max(need / (t * camera.aspect), high / t))
    camera.position.set(lean.x * 0.32 + 0.10 * Math.sin(clock * 0.11), (tall ? 1.55 : 1.22) - lean.y * 0.12, away)
    ray.set(0.05, tall ? 1.42 : 1.34, 0)
    camera.lookAt(ray)
    camera.updateMatrixWorld()
    shared.uEye.value.copy(camera.position)
  }
  const aim = (x: number, y: number) => ray.set(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize()

  const draw = () => {
    if (!ready) {
      ready = true
      renderer.setRenderTarget(noise)
      renderer.render(still, flat)
      // First the room by window light, then once more with its own light in it.
      shared.uFirst.value = 1
      shared.tEnv.value = bare.texture
      cube.update(renderer, inside)
      shared.tEnv.value = env.texture
      shared.uFirst.value = 0
    }
    foil.each.forEach(({ own }, i) => {
      const b = bodies.bodies[i], s = stepOf(b.fill)
      own.uStep.value = s
      own.uPlace.value.copy(b.m)
      own.uTight.value = THREE.MathUtils.smoothstep(b.fill, 0.45, 1)
      own.uHang.value.set(0.35 * b.hang.x * (1 - own.uTight.value), b.hang.y * (1 - own.uTight.value) + 0.12 * (1 - own.uTight.value), 0.26 * (1 - own.uTight.value), limpFrom(b.fill))
      shared.uBack.value[i].copy(b.back)
      const y = Math.max(0, b.p.y + b.shape.low[0])
      const slack = 1 - own.uTight.value
      bodies.tie(b, foot)
      shared.uFeet.value[i].set(THREE.MathUtils.lerp(b.p.x, foot.x, slack), THREE.MathUtils.lerp(b.p.z, foot.z - 0.05, slack), 0.22 + y * 0.5, (0.62 + 0.33 * slack) / (1 + y * 2.6))
    })
    if (foil.each.some(({ own }, i) => Math.abs(own.uStep.value - lastStep[i]) > 0.004)) {
      foil.each.forEach(({ own }, i) => (lastStep[i] = own.uStep.value))
      renderer.setRenderTarget(map)
      renderer.clear()
      renderer.render(foil.scenes.map, flat)
    }
    shared.tShade.value = null
    renderer.setRenderTarget(shadeMap)
    renderer.clear()
    renderer.render(casts, sun)
    // The rest of what stands about throws a shadow too, but not the confetti.
    room.visible = foil.scenes.main.visible = props.confetti.visible = false
    world.overrideMaterial = dark
    renderer.render(world, sun)
    world.overrideMaterial = null
    room.visible = foil.scenes.main.visible = props.confetti.visible = true
    shared.tShade.value = shadeMap.depthTexture
    renderer.setRenderTarget(wall)
    renderer.clear()
    renderer.render(foil.scenes.wall, flat)
    renderer.setRenderTarget(floor)
    renderer.clear()
    renderer.render(foil.scenes.floor, flat)
    shared.uFlip.value = -1
    shared.tMirror.value = null
    room.visible = false
    renderer.setRenderTarget(mirror)
    renderer.clear()
    renderer.render(world, camera)
    room.visible = true
    shared.uFlip.value = 1
    shared.tMirror.value = mirror.texture
    renderer.setRenderTarget(finish.hdr)
    renderer.clear()
    renderer.render(world, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      stand()
      const passes: Pass[] = [[noiseMat, flat, noise], [inside, camera, env as unknown as THREE.WebGLRenderTarget], [foil.scenes.map, flat, map], [casts, sun, shadeMap], [dark, sun, shadeMap], [foil.scenes.wall, flat, wall], [foil.scenes.floor, flat, floor], [world, camera, mirror], [world, camera, finish.hdr], ...finish.passes]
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
      if (!pressed) {
        const ease = 1 - Math.exp(-dt * 1.6)
        lean.x += ((mx - 0.5) * 2 * over - lean.x) * ease
        lean.y += ((my - 0.5) * 2 * over - lean.y) * ease
      }
      stand()
      aim(mx, my)
      if (pressed && !held) {
        loud = true
        sound.wake()
        const b = bodies.pick(camera.position, ray)
        if (b) bodies.grab(b, camera.position, ray)
        else {
          // On nothing: a puff of air.
          const t = Math.min((0.1 - camera.position.z) / ray.z, ray.y < 0 ? (0.03 - camera.position.y) / ray.y : 99)
          const [x, y, z] = [camera.position.x + ray.x * t, camera.position.y + ray.y * t, camera.position.z + ray.z * t]
          bodies.blow(x, y, 0.9)
          props.puff(x, y, z, 2.4)
        }
      }
      if (!pressed) bodies.drop()
      held = pressed
      if (pressed) touched = clock

      const list = bodies.bodies
      for (const b of list) {
        const before = b.fill
        const mine = bodies.held === b
        if (mine) {
          b.goal = 0
          b.fill = Math.min(1, b.fill + dt * 0.40)
        } else if (b.goal) {
          b.fill = Math.min(b.goal, b.fill + dt * 0.17)
          if (b.fill >= b.goal) b.goal = 0
        }
        const filling = b.fill > before
        b.hiss += ((filling ? 1 : 0) - b.hiss) * (1 - Math.exp(-dt * 12))
        b.since = filling ? 0 : b.since + dt
        // Foil is not quite tight. It takes a good while.
        if (b.since > 15) b.fill = Math.max(0.32, b.fill - dt * 0.017)
      }
      if (clock > 2 && clock - touched > 5 && !list.some((b) => b.goal)) {
        const low = list.reduce((a, b) => (b.fill < a.fill ? b : a))
        if (low.fill < 0.5) for (const b of list) if (b.fill < 0.95) b.goal = 1
      }
      if (armed && list.every((b) => b.fill > 0.89)) {
        armed = false
        props.burst(680, tall ? 3 : 5.2)
        sound.play("shower", 0.5, 0)
      }
      if (!armed && list.some((b) => b.fill < 0.7)) armed = true

      const wind = inputs.controls.draught ?? 1
      const steps = Math.max(1, Math.round(dt * 120))
      for (let i = 0; i < steps; i++) bodies.step(dt / steps, clock, wind, camera.position, ray)
      props.step(dt, clock, list, bodies.tie)

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) loud = true
      wasMuted = muted
      // Foil crackles as it fills, and when it is pulled about.
      let stir = 0, where = 0, gas = 0
      for (const b of list) {
        const k = b.hiss * 1.1 + (b === bodies.held ? Math.min(1, b.v.length() * 0.7) : 0) + b.bump * 0.5
        stir += k
        where += b.p.x * k
        gas = Math.max(gas, b.hiss * (b === bodies.held ? 1 : 0.45))
        if (b.bump > 0.2 && b.quiet <= 0) {
          sound.play("pat", Math.min(0.7, b.bump), b.p.x * 0.3)
          b.quiet = 0.35
        }
        b.quiet -= dt
      }
      const pan = stir > 0.01 ? (where / stir) * 0.3 : 0
      rustle += dt * stir * 9 * (0.4 + Math.random() * 1.2)
      if (rustle > 1) {
        rustle = 0
        sound.play("crinkle", 0.2 + 0.45 * Math.random() * Math.min(1, stir), pan)
      }
      sound.update(loud && !muted ? (inputs.controls.volume ?? 0.6) : 0, gas, pan)
      draw()
    },
    dispose() {
      sound.dispose()
      foil.dispose()
      props.dispose()
      finish.dispose()
      room.geometry.dispose()
      ;(room.material as THREE.Material).dispose()
      for (const t of [noise, env, bare, map, wall, floor, mirror, shadeMap]) t.dispose()
      shadeMap.depthTexture?.dispose()
      noiseMat.dispose()
      quad.dispose()
      dark.dispose()
      renderer.dispose()
    },
  }
}

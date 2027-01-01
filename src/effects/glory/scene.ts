import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createLens } from "./finish"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { courtMesh, look, type Vec } from "./court"
import { createGrowth } from "./grow"
import { createCourt, FULL, grain, SUN } from "./light"
import { createPalm } from "./palm"
import { createPlant } from "./plant"

/**
 * Morning Glory. A courtyard in hard morning sun, and a climber that grows
 * wherever you draw.
 */
const BEFORE = [0.56, 0.30, 0.18] as const
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
/** What the front view of the foliage covers: left, bottom, width, height. */
const FRAME = [-3.4, -0.2, 7.0, 4.4] as const
const BLUR = /* glsl */ `precision highp float; in vec2 vUv; out vec4 o; uniform sampler2D tSrc; uniform vec2 uStep;
void main() { float s = 0.0, w = 0.0; for (int i = -5; i <= 5; i++) { float k = exp(-float(i * i) * 0.11); s += texture(tSrc, vUv + uStep * float(i)).r * k; w += k; } o = vec4(s / w); }`

type Shoot = NonNullable<ReturnType<ReturnType<typeof createGrowth>["open"]>>
interface Hand {
  lead: Shoot
  /** Others that go the same way, a little to the side. */
  more: { shoot: Shoot; off: readonly [number, number]; wait: number }[]
  at: Vec
  held: number
}

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false
  await breathe()
  const random = seeded(75), growth = createGrowth(random)
  growth.settle()
  await breathe()
  const mesh = courtMesh(), geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(mesh.pos, 3))
  geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.nor, 3))
  geometry.setAttribute("aSkin", new THREE.BufferAttribute(mesh.skin, 1))
  geometry.setIndex(mesh.index)

  const shade = new THREE.WebGLRenderTarget(2048, 2048, { type: THREE.UnsignedByteType, format: THREE.RedFormat })
  shade.depthTexture = new THREE.DepthTexture(2048, 2048, THREE.UnsignedIntType)
  shade.depthTexture.compareFunction = THREE.LessEqualCompare
  shade.depthTexture.minFilter = shade.depthTexture.magFilter = THREE.LinearFilter
  const veil = [0, 1].map(() => new THREE.WebGLRenderTarget(350, 220, { type: THREE.UnsignedByteType, format: THREE.RedFormat, depthBuffer: false }))
  const sun = new THREE.OrthographicCamera(-3.1, 3.1, 2.7, -2.7, 0.5, 14)
  sun.position.set(0.55, 1.5, 0.2).addScaledVector(SUN, 7)
  sun.lookAt(0.55, 1.5, 0.2)
  sun.updateMatrixWorld()
  const ahead = new THREE.OrthographicCamera(FRAME[0], FRAME[0] + FRAME[2], FRAME[1] + FRAME[3], FRAME[1], 0.1, 20)
  ahead.position.set(0, 0, 8)
  ahead.updateMatrixWorld()
  const of = (c: THREE.Camera) => new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse)
  const sunVP = of(sun), frontVP = of(ahead), noise = grain()
  await breathe()
  const hands = Array.from({ length: 8 }, () => new THREE.Vector4(0, -9, 0, 0)), push = Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, 0, 9))
  const shared = {
    uVP: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uNow: { value: 0 }, uHand: { value: hands }, uPush: { value: push }, tGrain: { value: noise },
    uSunVP: { value: sunVP }, uShade: { value: sunVP }, tShade: { value: shade.depthTexture }, tPalm: { value: null as THREE.Texture | null }, tCover: { value: veil[0].texture }, uFrame: { value: new THREE.Vector4(...FRAME) },
  }
  const palm = createPalm(renderer, sunVP, random)
  shared.tPalm.value = palm.texture
  const court = createCourt(renderer, geometry, shared), plant = createPlant(growth, shared)
  await breathe()
  const cam = new THREE.Camera(), stage = new THREE.Scene().add(court.sky, court.wall, plant.seen), shadows = new THREE.Scene().add(plant.dark)
  const solid = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: "uniform mat4 uSunVP; void main() { gl_Position = uSunVP * vec4(position, 1.0); }", fragmentShader: "precision highp float; out vec4 o; void main() { o = vec4(1.0); }", uniforms: shared, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 4 })
  const block = new THREE.Mesh(geometry, solid)
  block.frustumCulled = false
  shadows.add(block)
  const blur = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULL, fragmentShader: BLUR, uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false })
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), blur), quads = new THREE.Scene().add(quad)
  quad.frustumCulled = false
  const lens = createLens(renderer, BEFORE, 0.50)

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 60)
  let size: readonly [number, number] = [0, 0], shown = 0, frame = 0, next = 0.7, first = true, mixing = 0
  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    const s = Math.min(1.25, Math.sqrt(1.9e6 / (w * h))), sw = Math.max(4, Math.round(w * s)), sh = Math.max(4, Math.round(h * s)), a = w / h, tall = a < 0.95
    camera.aspect = a
    // As much of the wall as fits: wide shows window and bed, tall shows the corner and the sky.
    camera.fov = tall ? 36.5 : Math.min(28, (2 * Math.atan(Math.tan((14 * Math.PI) / 180) * Math.min(1, 1.9 / a)) * 180) / Math.PI)
    const x = tall ? 0.18 : 0.02
    camera.position.set(x - (tall ? 1.0 : 1.75), 1.95, 6.3)
    camera.lookAt(x, tall ? 1.72 : 1.40, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    shared.uVP.value.copy(of(camera))
    shared.uEye.value.copy(camera.position)
    lens.resize(w, h, sw, sh)
    court.settle(sw, sh, shared.uVP.value.clone().invert())
  }
  const ray = (x: number, y: number) => {
    const v = new THREE.Vector3(x * 2 - 1, 1 - y * 2, 0.5).unproject(camera).sub(camera.position).normalize()
    return v.toArray() as Vec
  }
  const spot = (x: number, y: number): Vec => {
    const o = camera.position.toArray() as Vec, d = ray(x, y), hit = look(o, d)
    if (hit) return hit
    // Open air: as near to it as there is anything to hold on to.
    const t = (0.05 - o[2]) / d[2]
    return [o[0] + d[0] * t, Math.max(0.05, o[1] + d[1] * t), 0.05]
  }
  const fingers = new Map<number, Hand>()
  /** Shoots that finish by themselves once the hand has gone. */
  const loose: { shoot: Shoot; pace: number }[] = []
  const leave = (s: Shoot, more: number) => {
    if (!s.alive) return
    s.most = Math.min(s.most, s.done + more)
    const k = 0.5 + 0.5 * more, [x, y, z] = s.at
    s.to = [x + s.way[0] * k, y + s.way[1] * k + 0.12, z + s.way[2] * k]
    loose.push({ shoot: s, pace: 0.42 })
  }
  /** Side shoots, up and down, at uneven distances. */
  const fork = (s: Shoot) => {
    if (s.done < s.fork) return
    s.fork = s.done + 0.16 + 0.26 * random()
    const at = s.lastAt, [wx, wy, wz] = s.way, [ox, oy, oz] = s.out, k = random() < 0.5 ? -1 : 1, across: Vec = [(oy * wz - oz * wy) * k, (oz * wx - ox * wz) * k, (ox * wy - oy * wx) * k], far = 0.16 + 0.34 * random()
    const to: Vec = [at[0] + across[0] * far + wx * far * 0.7, at[1] + across[1] * far + wy * far * 0.7 + 0.05, at[2] + across[2] * far]
    // One in three lets go and hangs.
    const falls = s.out[2] > 0.7 && s.at[1] > 1.25 && random() < 0.34
    const side = growth.open([...at], to, far, { mine: true, blooms: 0.5, lift: 0.014, stout: 0.8, free: falls, from: s })
    if (side) loose.push({ shoot: side, pace: 0.5 })
  }
  const begin = (to: Vec): Hand | null => {
    growth.release(28)
    const from = growth.near(to)
    const lead = growth.open(from.at, to, 2.3, { mine: true, blooms: 0.44, wander: random() * 99, from: from.from, lift: 0.02, stout: 1.1, fork: from.far * 0.6 + 0.12 })
    if (!lead) return null
    const more: Hand["more"] = []
    for (const k of [random() < 0.5 ? -1 : 1]) {
      const a = growth.near([from.at[0] + k * 0.1, from.at[1] - 0.05, from.at[2]]), shoot = growth.open(a.at, to, 2.2, { mine: true, blooms: 0.24, lift: 0.012, from: a.from })
      if (shoot) more.push({ shoot, off: [k * (0.07 + 0.10 * random()), -0.05 - 0.12 * random()], wait: 0.10 + 0.12 * random() })
    }
    return { lead, more, at: to, held: 0 }
  }
  const chase = (s: Shoot, to: Vec, dt: number) => {
    if (!s.alive) return
    s.to = to
    const far = Math.hypot(to[0] - s.at[0], to[1] - s.at[1], to[2] - s.at[2])
    growth.crawl(s, Math.min(far < 0.05 ? 0.10 : 0.25 + far * 7, 4.2) * dt, growth.now - dt, growth.now)
  }
  let lastHand: THREE.Vector3 | null = null
  let sinceHand = 0
  const stir = (inputs: FrameInputs, dt: number) => {
    for (const p of push) p.w += dt
    const f = inputs.fingers?.[0], [x, y] = f ? [f.x, f.y] : inputs.mouse
    if (!f && inputs.pointer < 0.02) {
      lastHand = null
      return
    }
    const at = new THREE.Vector3(...spot(x, y))
    at.z += 0.08
    sinceHand += dt
    if (lastHand && at.distanceTo(lastHand) > 0.05) {
      const v = at.clone().sub(lastHand), l = v.length(), k = Math.min(1.1, (l / Math.max(sinceHand, 0.016)) * 0.45) / l
      const i = mixing++ % 8
      hands[i].set(at.x, at.y, at.z, 0)
      push[i].set(v.x * k, v.y * k, -0.25 * Math.min(1, k * l), 0)
    }
    if (!lastHand || at.distanceTo(lastHand) > 0.05) {
      lastHand = at
      sinceHand = 0
    }
  }

  // Shoots that find their own way while nobody is drawing.
  const wild: Shoot[] = []
  const idle = (dt: number, step: number) => {
    next -= dt
    if (next < 0) {
      next = 2.2 + random() * 2.6
      if (fingers.size === 0) {
        // The first one sets out over the bare wall on the left, to show that it can.
        const to: Vec = first ? [-1.75, 2.62, 0] : random() < 0.55 ? [-1.5 + 2.3 * random(), 2.45 + 0.5 * random(), 0] : random() < 0.5 ? [0.3 + 0.7 * random(), 0.7 + 1.6 * random(), 0] : [1.1 + 1.4 * random(), 1.2 + 0.8 * random(), 0.52]
        growth.release(20)
        const root = growth.near(to), s = growth.open(root.at, to, first ? 1.3 : 0.35 + 0.5 * random(), { blooms: 0.3, lift: 0.03, from: root.from })
        if (s) wild.push(s)
        first = false
      }
    }
    for (let i = loose.length - 1; i >= 0; i--) {
      growth.crawl(loose[i].shoot, loose[i].pace * step, growth.now - step, growth.now)
      if (!loose[i].shoot.alive) loose.splice(i, 1)
    }
    for (let i = wild.length - 1; i >= 0; i--) {
      const s = wild[i]
      growth.crawl(s, 0.17 * dt, growth.now - dt, growth.now)
      if (!s.alive) wild.splice(i, 1)
    }
  }

  const clear = (t: THREE.WebGLRenderTarget) => {
    renderer.setRenderTarget(t)
    renderer.setClearColor(0, 0)
    renderer.clear()
  }
  const drawVeil = () => {
    shared.uSunVP.value = frontVP
    block.visible = false
    clear(veil[0])
    renderer.render(shadows, cam)
    block.visible = true
    shared.uSunVP.value = sunVP
    for (const [from, to, x, y] of [[0, 1, 1.5 / 350, 0], [1, 0, 0, 1.5 / 220]] as const) {
      blur.uniforms.tSrc.value = veil[from].texture
      blur.uniforms.uStep.value.set(x, y)
      renderer.setRenderTarget(veil[to])
      renderer.render(quads, cam)
    }
  }

  return {
    async prepare(w, h) {
      const passes: Pass[] = [...court.passes(), [stage, cam, lens.hdr], [shadows, cam, shade], [quads, cam, veil[1]], ...palm.passes, ...lens.passes]
      await compileAhead(renderer, passes)
      resize(w, h)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown = Math.min(1, shown + dt * 2.5)
      growth.tick(dt)
      const down = inputs.fingers ?? (inputs.pressed ? [{ id: 0, x: inputs.mouse[0], y: inputs.mouse[1] }] : [])
      for (const f of down) {
        const to = spot(f.x, f.y), had = fingers.get(f.id)
        if (!had) {
          const hand = begin(to)
          if (hand) fingers.set(f.id, hand)
          continue
        }
        had.at = to
        had.held += dt
        if (!had.lead.alive) {
          // A long line takes more than one shoot.
          const hand = begin(to)
          for (const m of had.more) leave(m.shoot, 0.16)
          if (hand) fingers.set(f.id, { ...hand, held: had.held })
          else fingers.delete(f.id)
        }
      }
      for (const [id, hand] of fingers) {
        const held = down.some((f) => f.id === id)
        chase(hand.lead, hand.at, dt)
        fork(hand.lead)
        for (const m of hand.more) {
          m.wait -= dt
          if (m.wait < 0) chase(m.shoot, [hand.at[0] + m.off[0], hand.at[1] + m.off[1], hand.at[2]], dt)
        }
        // Let go at once, and it still gets there.
        if (!held) {
          hand.held -= dt
          const there = Math.hypot(hand.at[0] - hand.lead.at[0], hand.at[1] - hand.lead.at[1], hand.at[2] - hand.lead.at[2]) < 0.06
          if (there || hand.held < -1.2) {
            leave(hand.lead, 0.34)
            for (const m of hand.more) leave(m.shoot, 0.16)
            fingers.delete(id)
          } else if (hand.held > 0) hand.held = 0
        }
      }
      stir(inputs, dt)
      idle(dt * (inputs.controls.vigour ?? 1), dt)
      plant.flush()
      plant.cut()
      shared.uNow.value = growth.now

      if (frame % 2 === 0) {
        clear(shade)
        renderer.render(shadows, cam)
      }
      if (frame % 2 === 1 || frame === 0) palm.draw(growth.now)
      if (frame % 12 === 0) drawVeil()
      frame++
      clear(lens.hdr)
      renderer.render(stage, cam)
      lens.draw(shown)
    },
    dispose() {
      court.dispose()
      plant.dispose()
      palm.dispose()
      lens.dispose()
      for (const t of [geometry, shade, ...veil, solid, blur, quad.geometry, noise]) t.dispose()
      renderer.dispose()
    },
  }
}

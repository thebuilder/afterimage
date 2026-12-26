import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { createLook, face, FLOOR } from "./look"
import { createFinish } from "./post"
import { createGlassSound } from "./sound"
import { CUTS, MOST_PLANES, type Cut } from "./stones"
import { fold, IMAGES, INNER } from "./symmetry"
import { createTumble } from "./tumble"

/**
 * Three Mirrors. One small cell of loose glass between three leaning mirrors,
 * which make a whole globe of it. Turn the globe and the glass falls.
 */
const BEFORE = [0.93, 0.68, 0.2] as const
/** The middle of each layer of glass. The core is at 1. */
const LAYERS = [1.014, 1.052, 1.078]
/** How much further the glass is turned than the globe. */
const GEAR = 1.7
const OUT = new THREE.Vector3(0, 0, 1)

const GLASS = {
  ruby: [0.8, 0.04, 0.1],
  rose: [0.97, 0.27, 0.42],
  amber: [1.0, 0.56, 0.05],
  sea: [0.05, 0.64, 0.57],
  cobalt: [0.13, 0.3, 0.95],
  sky: [0.14, 0.48, 0.95],
  violet: [0.55, 0.24, 0.85],
  leaf: [0.16, 0.62, 0.2],
  clear: [0.95, 0.97, 0.97],
} as const
type Hue = keyof typeof GLASS

type Kind = Exclude<keyof typeof CUTS, "shard"> | "shard" | "bead" | "ring" | "ball"
/** layer, kind, colour, size against the cell, where, how far turned. */
const HANDFUL: readonly (readonly [number, Kind, Hue, number, number, number, number])[] = [
  [0, "shard", "sky", 0.55, 0.1, 0.2, 0],
  [0, "shard", "rose", 0.5, -0.5, -0.4, 1],
  [0, "shard", "sea", 0.42, -0.2, 0.9, 3],
  [0, "shard", "amber", 0.34, -0.9, 0.1, 3],
  [1, "round", "ruby", 0.56, 0, 0, 0.3],
  [1, "baguette", "cobalt", 0.36, 0.8, -0.3, 1.2],
  [1, "triangle", "amber", 0.42, -0.7, -0.4, 0.5],
  [1, "kite", "sea", 0.42, 0.1, 0.8, 0.9],
  [1, "square", "violet", 0.36, 0.6, 0.6, 0.2],
  [1, "round", "cobalt", 0.26, -0.5, 0.6, 0.2],
  [2, "bead", "leaf", 0.17, 0, 0.3, 0],
  [2, "bead", "ruby", 0.13, 0.4, 0.1, 0],
  [2, "bead", "sky", 0.15, -0.4, 0.1, 0],
  [2, "bead", "amber", 0.11, 0.2, -0.4, 0],
  [2, "bead", "rose", 0.1, -0.2, -0.3, 0],
  [2, "bead", "cobalt", 0.12, 0.7, -0.2, 0],
  [2, "ring", "amber", 0.24, -0.6, -0.4, 0],
  [2, "ring", "amber", 0.15, -0.6, 0.4, 0],
  [2, "round", "rose", 0.2, 0.1, 0.8, 0],
  [2, "ball", "amber", 0.075, 0.5, 0.5, 0],
  [2, "ball", "amber", 0.06, 0.3, 0.6, 0],
  [2, "ball", "amber", 0.06, -0.5, 0.5, 0],
  [2, "bead", "sea", 0.09, -0.8, -0.1, 0],
  [2, "bead", "violet", 0.12, 0.1, 0.1, 0],
]

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false
  await breathe()

  const look = createLook()
  const finish = createFinish(renderer, BEFORE)
  const tumble = createTumble(LAYERS.map((h) => h - 0.02))
  const sound = createGlassSound()
  const geometries: THREE.BufferGeometry[] = []

  // ---- The cell drawn flat: the core, and the core with one more layer over it each time.
  const maps = Array.from({ length: LAYERS.length + 1 }, () => {
    const t = new THREE.WebGLRenderTarget(512, 512, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    return t
  })
  const last = maps[LAYERS.length]
  const flatCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const full = new THREE.PlaneGeometry(2, 2)
  geometries.push(full)
  const floor = new THREE.Scene()
  floor.add(new THREE.Mesh(full, look.mapCore()))
  const sheets = LAYERS.map(() => new THREE.Scene())

  // ---- The globe.
  const scene = new THREE.Scene()
  const seen: THREE.InstancedBufferGeometry[] = []
  const put = (g: THREE.InstancedBufferGeometry, m: THREE.Material, order: number) => {
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    mesh.renderOrder = order
    scene.add(mesh)
    if (!seen.includes(g)) seen.push(g)
    return mesh
  }
  const ground = { tMap: { value: last.texture }, uRay: { value: new THREE.Matrix4() }, uTurn: { value: new THREE.Matrix3() } }
  // All blur, so a small picture of it will do.
  const haze = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false })
  const distance = new THREE.Scene()
  distance.add(new THREE.Mesh(full, look.ground(ground)))
  const behind = new THREE.Scene()
  behind.add(new THREE.Mesh(full, look.show({ tSrc: { value: haze.texture } })))
  put(face(), look.core({ tMap: { value: last.texture } }), 9)

  const cuts = new Map<string, Cut>()
  const round = (g: THREE.BufferGeometry) => {
    const i = new THREE.InstancedBufferGeometry()
    i.setIndex(g.index)
    for (const k of ["position", "normal"]) i.setAttribute(k, g.attributes[k])
    return i
  }
  const ballShape = round(new THREE.IcosahedronGeometry(1.02, 4))
  const ringShape = round(new THREE.TorusGeometry(0.8, 0.2, 14, 44))
  const circle = Array.from({ length: 24 }, (_, i) => new THREE.Vector2(Math.cos((i / 24) * Math.PI * 2), Math.sin((i / 24) * Math.PI * 2)))

  const placed: { uPos: THREE.IUniform<THREE.Vector3>; uRot: THREE.IUniform<THREE.Matrix3>; uSize: THREE.IUniform<number>; size: number; layer: number }[] = []
  let k = 0
  for (const [layer, kind, hue, scale, x, y, turn] of HANDFUL) {
    await breathe()
    const h = LAYERS[layer]
    const size = scale * INNER * h
    const tint = new THREE.Vector3(...GLASS[hue])
    const thick = kind === "shard" ? 0.13 : 0.85
    // The stated colour is what light keeps after crossing a piece of this cut once.
    const uSoak = { value: new THREE.Vector3(-Math.log(tint.x), -Math.log(tint.y), -Math.log(tint.z)).divideScalar(size * thick) }
    const u = { uPos: { value: new THREE.Vector3(0, 0, h) }, uRot: { value: new THREE.Matrix3() } }
    const uSize = { value: size }
    const own = { ...u, uSize, uSoak, tMap: { value: maps[layer].texture }, uBack: { value: layer ? LAYERS[layer - 1] : FLOOR }, uSpread: { value: 0.02 }, uCut: { value: kind === "bead" ? 0.35 : 1 } }
    let shape: THREE.InstancedBufferGeometry
    let outline: readonly THREE.Vector2[]
    if (kind === "bead" || kind === "ring" || kind === "ball") {
      shape = kind === "ring" ? ringShape : ballShape
      outline = circle
      put(shape, kind === "bead" ? look.bead(own) : look.metal({ ...own, uTint: { value: new THREE.Vector3(0.95, 0.72, 0.36) } }), 3 - layer)
    } else {
      const name = kind === "shard" ? kind + k : kind
      let c = cuts.get(name)
      if (!c) cuts.set(name, (c = kind === "shard" ? CUTS.shard(k + 3) : CUTS[kind]()))
      shape = c.geometry as THREE.InstancedBufferGeometry
      outline = c.outline
      const planes = Array.from({ length: MOST_PLANES }, (_, i) => c.planes[i] ?? new THREE.Vector4(0, 0, 1, 99))
      put(shape, look.gem({ ...own, uPlane: { value: planes }, uPlanes: { value: c.planes.length }, uRipple: { value: kind === "shard" ? 0.085 : 0 }, uBody: { value: kind === "shard" ? 0.2 : 0 } }), 3 - layer)
    }
    // Drawn once here, not once for every picture.
    const single = new THREE.BufferGeometry()
    single.setIndex(shape.index)
    for (const a of ["position", "normal"]) single.setAttribute(a, shape.attributes[a])
    const flat = new THREE.Mesh(single, look.onMap({ ...own, uThick: { value: size * thick }, uClear: { value: kind === "ring" || kind === "ball" ? 0.25 : 0.95 } }))
    flat.frustumCulled = false
    sheets[layer].add(flat)
    tumble.add(layer, outline.map((p) => p.clone().multiplyScalar(size * 1.03)), x * INNER, y * INNER, turn)
    placed.push({ ...u, uSize, size, layer })
    k++
  }

  // ---- How the globe hangs, and the hand on it.
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 40)
  const turned = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.35, -0.5, 0.2))
  const swing = new THREE.Vector3()
  const before = new THREE.Vector3()
  const IDLE = new THREE.Vector3(0.05, 0.2, 0.07)
  const centre = new THREE.Vector2()
  let radius = 1
  const from = new THREE.Vector3()
  const to = new THREE.Vector3()
  const axis = new THREE.Vector3()
  const q = new THREE.Quaternion()
  const m4 = new THREE.Matrix4()
  const home = new THREE.Matrix4()
  const down = new THREE.Vector3()
  const pull = new THREE.Vector3()
  const spot = new THREE.Vector2()
  const euler = new THREE.Euler()
  let size: readonly [number, number] = [0, 0]
  /** The hand, eased a little: touches arrive less evenly than frames do. */
  const hand = new THREE.Vector2()
  let held = false
  let travelled = 0
  let shown = 0
  let armed = false
  let wasMuted: boolean | null = null

  /** Where on the globe, or past its edge, the hand is. */
  const grip = (x: number, y: number, out: THREE.Vector3) => {
    out.set((x - centre.x) / radius, (centre.y - y) / radius, 0)
    const r = out.length()
    if (r < 0.75) out.z = Math.sqrt(1 - r * r)
    else out.z = 0.75 * Math.sqrt(1 - 0.5625) / r
    return out.normalize()
  }

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    haze.setSize(Math.ceil(w / 3), Math.ceil(h / 3))
    const tall = h > w * 1.05
    camera.aspect = w / h
    camera.position.set(0, 0, 9)
    // How large the globe is drawn, as a share of the height, and how far off the middle.
    const share = tall ? Math.min(0.40, (0.47 * w) / h) : Math.min(0.445, (0.31 * w) / h)
    radius = share * h
    centre.set(tall ? w * 0.5 : w * 0.6, tall ? h * 0.42 : h * 0.5)
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(Math.asin(1.1 / 9)) / (2 * share)))
    camera.setViewOffset(w, h, w / 2 - centre.x, h / 2 - centre.y, w, h)
    camera.updateMatrixWorld()
    ground.uRay.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse)
    look.shared.uEye.value.copy(camera.position)
  }

  const order = IMAGES.map((_, i) => i)
  const depth = IMAGES.map(() => 0)
  const arrange = () => {
    m4.makeRotationFromQuaternion(turned)
    ground.uTurn.value.setFromMatrix4(m4)
    IMAGES.forEach((g, i) => {
      pull.setFromMatrixColumn(g, 2).applyQuaternion(turned)
      depth[i] = pull.z
    })
    order.sort((a, b) => depth[b] - depth[a])
    const list = look.shared.uCell.value
    let n = 0
    for (const i of order) {
      if (n === list.length || depth[i] < -0.28) break
      list[n++].setFromMatrix4(home.multiplyMatrices(m4, IMAGES[i]))
    }
    for (const g of seen) g.instanceCount = n
  }

  const draw = () => {
    maps.forEach((map, i) => {
      renderer.setRenderTarget(map)
      renderer.render(floor, flatCam)
      for (let s = 0; s < i; s++) renderer.render(sheets[s], flatCam)
    })
    renderer.setRenderTarget(haze)
    renderer.render(distance, flatCam)
    renderer.setRenderTarget(finish.hdr)
    renderer.clear()
    renderer.render(behind, flatCam)
    renderer.render(scene, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  // The end of a kaleidoscope turns further than the picture does.
  let geared = 0
  const fall = (dt: number) => {
    geared += (swing.x + swing.y + swing.z) * dt * GEAR
    home.multiplyMatrices(m4.makeRotationFromQuaternion(turned), IMAGES[0])
    const back = home.transpose()
    down.set(0, -1, 0).applyMatrix4(back)
    // However the globe is held, the glass always has somewhere to fall.
    const flat = Math.max(Math.hypot(down.x, down.y), 1e-3)
    const g = (1.9 * Math.max(flat, 0.6)) / flat
    const [gc, gs] = [Math.cos(geared) * g, Math.sin(geared) * g]
    pull.copy(swing).sub(before).divideScalar(Math.max(dt, 1e-3)).clampLength(0, 40).applyMatrix4(back)
    tumble.advance(dt, down.x * gc - down.y * gs + pull.y * 0.1, down.x * gs + down.y * gc - pull.x * 0.1, pull.z)
    before.copy(swing)
    placed.forEach((p, i) => {
      const b = tumble.pieces[i]
      // It tumbles on a flat floor; the globe is round. Out towards the corners everything is a little closer together.
      pull.set(b.at.x, b.at.y, LAYERS[p.layer])
      const near = LAYERS[p.layer] / pull.length()
      p.uSize.value = p.size * near ** 1.4
      pull.normalize()
      p.uPos.value.copy(pull).multiplyScalar(LAYERS[p.layer] + b.lift)
      q.setFromUnitVectors(OUT, pull)
      p.uRot.value.setFromMatrix4(home.makeRotationFromQuaternion(q).multiply(m4.makeRotationFromEuler(euler.set(b.lean.x, b.lean.y, b.at.z, "XYZ"))))
    })
  }
  // Let it settle before anyone looks.
  before.copy(swing.copy(IDLE))
  for (let i = 0; i < 50; i++) {
    tumble.advance(1 / 30, 0, -1.5, 0)
    await breathe()
  }
  tumble.heard()

  return {
    async prepare(w, h) {
      resize(w, h)
      fall(0)
      arrange()
      const passes: Pass[] = [[floor, flatCam, maps[0]], ...sheets.map((s): Pass => [s, flatCam, maps[0]]), [distance, flatCam, haze], [behind, flatCam, finish.hdr], [scene, camera, finish.hdr], ...finish.passes]
      await compileAhead(renderer, passes)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown += dt
      const pressed = inputs.pressed ?? false
      const [x, y] = [inputs.mouse[0] * w, inputs.mouse[1] * h]
      if (pressed) {
        if (!held) {
          grip(x, y, from)
          hand.set(x, y)
          travelled = 0
          armed = true
          sound.wake()
        } else {
          hand.lerp(spot.set(x, y), 1 - Math.exp(-dt * 38))
          grip(hand.x, hand.y, to)
          const a = from.angleTo(to)
          travelled += a
          q.setFromUnitVectors(from, to)
          turned.premultiply(q).normalize()
          axis.crossVectors(from, to)
          if (axis.lengthSq() > 1e-12) axis.normalize().multiplyScalar(a / Math.max(dt, 1e-3))
          swing.lerp(axis, 1 - Math.exp(-dt * 22))
          from.copy(to)
        }
      } else {
        if (held && travelled < 0.03) {
          // A tap: everything jumps away from where it landed, in every mirror at once.
          grip(x, y, to).applyQuaternion(q.copy(turned).invert())
          fold(to, spot)
          tumble.burst(spot.x, spot.y, 2.6)
        }
        swing.lerp(IDLE, 1 - Math.exp(-dt * 0.9))
        const a = swing.length() * dt * (inputs.controls.pace ?? 1)
        if (a > 1e-7) turned.premultiply(q.setFromAxisAngle(axis.copy(swing).normalize(), a)).normalize()
      }
      held = pressed
      fall(dt)
      arrange()

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) armed = true
      wasMuted = muted
      sound.update(armed && !muted ? (inputs.controls.volume ?? 0.6) : 0)
      const heard = tumble.heard()
      if (armed && !muted) for (const c of heard.slice(0, 2)) sound.clink(c.v, THREE.MathUtils.clamp(c.r / (INNER * 0.6), 0, 1), c.x * 3)

      draw()
    },
    dispose() {
      sound.dispose()
      look.dispose()
      finish.dispose()
      for (const t of [...maps, haze]) t.dispose()
      for (const g of [...geometries, ...seen]) g.dispose()
      renderer.dispose()
    },
  }
}

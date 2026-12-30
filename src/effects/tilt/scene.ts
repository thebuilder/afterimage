import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { createFinish } from "../ice/post"
import { compileAhead, openRenderer, type Pass } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { INSERTS, MAP, paintCaps, paintDigits, paintField, paintGlass, paintMask, paintPlastics, plastics } from "./art"
import { buildTable } from "./build"
import { shared } from "./look"
import { createPlay } from "./play"
import { createBar, roomLight, SUN } from "./room"
import { createTiltSound } from "./sound"
import { BALL, BUMPERS, REST } from "./table"

/**
 * Tilt. A pinball machine from a sunny milk bar. It plays itself until you
 * press: left half, left flipper; right half, right one.
 */
const BEFORE = [0.86, 0.42, 0.48] as const

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
/**
 * Seconds in the game for one outside. At 1 the ball does what steel does on a
 * full-size table, which is more than an eye can follow on a phone.
 */
const TEMPO = 0.62
/** The least time a flipper stays up, and the least the plunger is pulled, in seconds. */
const STROKE = 0.11
const SHOT = 0.28
const C = (globalThis as unknown as { CAM?: number[] }).CAM ?? [-37, 57, 46, -10.5, 4.5, -44, 38]

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.autoClear = false
  await breathe()

  // Chosen for its opening: a long ball that finds the bumpers and the ramp.
  const random = seeded(220)
  const play = createPlay(random)
  const u = shared()
  const finish = createFinish(renderer, BEFORE, 0.78)
  const glow = new THREE.WebGLRenderTarget(116, 228, { type: THREE.HalfFloatType, depthBuffer: false })
  const mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })
  u.tGlow.value = glow.texture
  u.tMirror.value = mirror.texture
  await breathe()
  const table = await buildTable(u, play)
  await breathe()
  const sheets = plastics()
  u.tField.value = await paintField()
  await breathe()
  u.tMask.value = await paintMask(sheets)
  await breathe()
  u.tPrint.value = await paintPlastics(sheets)
  await breathe()
  u.tDigits.value = paintDigits()
  const env = roomLight(renderer)
  await breathe()
  table.maps(await paintCaps(), await paintGlass(), env.texture)
  await breathe()
  const bar = await createBar(renderer)

  const sound = await createTiltSound(seeded(5))
  await breathe()

  const world = new THREE.Scene()
  const cabinet = new THREE.Group()
  cabinet.add(table.above, table.below)
  world.add(cabinet, bar.backdrop)
  world.environment = env.texture
  world.environmentIntensity = 0.50
  const key = new THREE.DirectionalLight(new THREE.Color(1.0, 0.90, 0.76), 5.6)
  key.position.copy(SUN).multiplyScalar(150).add(new THREE.Vector3(2, 0, -50))
  key.target.position.set(2, 0, -50)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -72, right: 72, top: 62, bottom: -62, near: 40, far: 260 })
  key.shadow.radius = 2.2
  key.shadow.bias = -0.0008
  key.shadow.normalBias = 0.06
  world.add(key, key.target)

  // The lamps, as spots of colour on a small map of the table. Everything near them looks itself up in it.
  const spots: { x: number; y: number; r: number; c: THREE.Color; lamp: number }[] = [
    ...INSERTS.map((i, n) => ({ x: i.x, y: i.y, r: i.r * 3.6, c: new THREE.Color(i.ink).multiplyScalar(1.1), lamp: n })),
    ...BUMPERS.map((b, i) => ({ x: b.x, y: b.y, r: 12, c: new THREE.Color(["#ff8a1f", "#b4e04a", "#ffd23f"][i]).multiplyScalar(1.9), lamp: INSERTS.length + i })),
  ]
  const WARM = new THREE.Color(1.0, 0.62, 0.30)
  // Little bulbs that are always on, under the plastics.
  for (const [x, y] of [[-14.6, 25], [14.6, 25], [-13.8, 28.6], [13.8, 28.6], [-23.8, 41], [-23.9, 50], [-23.9, 58], [-23.4, 64], [22.6, 57], [21.4, 63], [22.8, 70], [-18, 97], [-10, 103], [21, 97], [14, 103], [2, 104]]) spots.push({ x, y, r: 8.5, c: WARM.clone().multiplyScalar(0.95), lamp: -1 })
  const lampMat = new THREE.ShaderMaterial({
    vertexShader: "attribute vec3 aC; attribute float aL; uniform float uLit[40]; varying vec2 vP; varying vec3 vC; void main() { vP = position.xy; vC = aC * (aL < 0.0 ? uLit[39] : uLit[int(aL)]); gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vP; varying vec3 vC; void main() { float d = dot(vP, vP); gl_FragColor = vec4(vC * max(0.0, exp(-d * 4.5) - 0.011), 1.0); }",
    uniforms: { uLit: u.uLit },
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  })
  const lampGeo = new THREE.PlaneGeometry(2, 2)
  lampGeo.setAttribute("aC", new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => [s.c.r, s.c.g, s.c.b])), 3))
  lampGeo.setAttribute("aL", new THREE.InstancedBufferAttribute(new Float32Array(spots.map((s) => s.lamp)), 1))
  const lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, spots.length)
  spots.forEach((s, i) => lampMesh.setMatrixAt(i, new THREE.Matrix4().makeScale(s.r, s.r, 1).setPosition(s.x, s.y, 0)))
  lampMesh.frustumCulled = false
  const lampScene = new THREE.Scene()
  lampScene.add(lampMesh)
  const lampCam = new THREE.OrthographicCamera(MAP.x0, MAP.x1, MAP.y1, MAP.y0, -1, 1)

  const camera = new THREE.PerspectiveCamera(34, 1, 4, 900)
  const under = new THREE.PerspectiveCamera()
  let size: readonly [number, number] = [0, 0]
  let clock = 0
  let shown = 0
  let touched = -99
  let wait = 0
  let pullTill = -1
  const upTill = [-1, -1]
  /** What each finger that is down took hold of when it came down. */
  const hands = new Map<number, { side: number; pulls: boolean; x: number; swipe: number }>()
  let party = 0
  let loud = false
  let wasMuted: boolean | null = null
  const lean = new THREE.Vector2()
  const target = new THREE.Vector3()
  const flash = new Float32Array(40)
  const shownScore = new Float32Array(6)
  const roll = new THREE.Quaternion()
  const was = new THREE.Vector3(27.4, BALL, -REST)
  const now = new THREE.Vector3()
  const spin = new THREE.Quaternion()
  const axis = new THREE.Vector3()

  // Nobody walks in on a machine that has just been switched on: a game is under way.
  for (let i = 0; i < 2400; i++) {
    const on = play.think(1 / 60)
    play.flip(0, on[0])
    play.flip(1, on[1])
    play.pull(play.ball.lane && i % 80 < 50)
    play.step(1 / 60)
    if (i % 30 === 0) await breathe()
    const b = play.ball
    if (play.score > 2600 && b.rail < 0 && b.y > 40 && b.y < 58 && Math.abs(b.x) < 12 && b.vy > 90) break
  }
  play.pull(false)
  play.take()
  for (let i = 5, s = play.score; i >= 0; i--, s = Math.floor(s / 10)) shownScore[i] = s % 10
  was.set(play.ball.x, play.ball.z, -play.ball.y)

  const resize = (w: number, h: number) => {
    if (size[0] === w && size[1] === h) return
    size = [w, h]
    renderer.setSize(w, h, false)
    finish.resize(w, h)
    mirror.setSize(finish.hdr.width >> 1, finish.hdr.height >> 1)
    camera.aspect = w / h
    camera.fov = w / h < 0.95 ? 40 : C[6]
    camera.updateProjectionMatrix()
  }

  const stand = () => {
    const a = camera.aspect, tall = a < 0.95
    if (tall) {
      const k = Math.max(1, 0.575 / a)
      camera.position.set(2.3 + lean.x * 6, 108 * k - lean.y * 4, 68 * k)
      target.set(2.3, 0, -42.6)
    } else {
      const k = Math.max(1, 1.5 / a)
      camera.position.set((C[0] ?? 0) + lean.x * 7, C[1] * k - lean.y * 5, C[2] * k)
      target.set(C[3], C[4], C[5])
    }
    camera.lookAt(target)
    camera.updateMatrixWorld()
    // The same view from below the lacquer.
    under.projectionMatrix.copy(camera.projectionMatrix)
    under.projectionMatrixInverse.copy(camera.projectionMatrixInverse)
    under.position.set(camera.position.x, -camera.position.y, camera.position.z)
    under.up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    under.up.y *= -1
    target.set(0, 0, -1).applyQuaternion(camera.quaternion)
    target.y *= -1
    under.lookAt(target.add(under.position))
    under.updateMatrixWorld()
    u.uMirror.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(under.projectionMatrix).multiply(under.matrixWorldInverse)
  }

  const draw = () => {
    renderer.shadowMap.needsUpdate = true
    renderer.setRenderTarget(glow)
    renderer.setClearColor(0x000000, 1)
    renderer.clear()
    renderer.render(lampScene, lampCam)
    bar.draw(camera)
    table.below.visible = bar.backdrop.visible = false
    u.tMirror.value = null
    renderer.setRenderTarget(mirror)
    // What the lacquer sees where there is nothing: the ceiling.
    renderer.setClearColor(new THREE.Color(0.24, 0.20, 0.19), 1)
    renderer.clear()
    renderer.render(world, under)
    table.below.visible = bar.backdrop.visible = true
    u.tMirror.value = mirror.texture
    renderer.setClearColor(0x000000, 1)
    renderer.setRenderTarget(finish.hdr)
    renderer.clear()
    renderer.render(world, camera)
    finish.draw(THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
  }

  /** What the lamps do. */
  const lamps = (dt: number) => {
    const lit = u.uLit.value, n = INSERTS.length
    for (let i = 0; i < 40; i++) flash[i] *= Math.exp(-dt * 6)
    party = Math.max(0, party - dt)
    const on = play.shove.dead > 0 ? 0 : 1
    INSERTS.forEach((ins, i) => {
      let v = 0.15
      if (i < 4) v = play.letters[i].lit ? 1 : 0.18
      else if (i < 8) v = play.lollies[i - 4].up ? 0.35 + 0.55 * (Math.sin(clock * 5 - i * 0.9) > 0.2 ? 1 : 0) : 0.05
      else if (i < 11) v = Math.pow(0.5 + 0.5 * Math.cos(clock * 6 - (i - 8) * 1.4), 3)
      else if (i < 20) v = Math.max(((play.score / 300) | 0) % 10 > i - 11 ? 0.9 : 0.15, Math.pow(Math.max(0, Math.cos(clock * 2.6 - (i - 11) * 0.6)), 3))
      else v = 0.3
      if (party > 0) v = 0.5 + 0.5 * Math.sin(clock * 18 - ins.y * 0.25)
      lit[i] = Math.max(v, flash[i]) * on
    })
    for (let i = 0; i < 3; i++) lit[n + i] = on * Math.max(0.42 + 0.06 * Math.sin(clock * 1.7 + i * 2), flash[n + i] * 1.7, party > 0 ? 0.6 + 0.6 * Math.sin(clock * 20 + i * 2) : 0)
    lit[n + 3] = on * (0.9 + 0.5 * flash[n + 3])
    lit[39] = on * (0.85 + 0.6 * flash[39]) + (1 - on) * 0.08
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      stand()
      lamps(0)
      table.place(was, roll, [play.flippers[0].angle, play.flippers[1].angle], false)
      const passes: Pass[] = [[lampScene, lampCam, glow], ...bar.passes, [world, camera, finish.hdr], ...finish.passes]
      await compileAhead(renderer, passes)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      const dt = Math.min(inputs.dt, 0.05)
      resize(w, h)
      shown += dt
      clock += dt
      const pressed = inputs.pressed ?? false, [mx, my] = inputs.mouse
      const over = pressed ? 0 : inputs.pointer
      if (!pressed) {
        const ease = 1 - Math.exp(-dt * 1.5)
        lean.x += ((mx - 0.5) * 2 * over - lean.x) * ease
        lean.y += ((my - 0.5) * 2 * over - lean.y) * ease
      }
      stand()

      // Harnesses only have the one press.
      const fingers = inputs.fingers ?? (pressed ? [{ id: 0, x: mx, y: my }] : [])
      for (const f of fingers) {
        let hand = hands.get(f.id)
        if (!hand) {
          hands.set(f.id, (hand = { side: f.x < 0.5 ? 0 : 1, pulls: play.ball.lane, x: f.x, swipe: 0 }))
          loud = true
          sound.wake()
          // However short the tap, it is a whole stroke, and a whole shot.
          upTill[hand.side] = clock + STROKE
          if (hand.pulls) pullTill = clock + SHOT
        }
        // A quick push sideways is a shoulder against the cabinet.
        hand.swipe = hand.swipe * Math.exp(-dt * 9) + f.x - hand.x
        hand.x = f.x
        if (Math.abs(hand.swipe) > 0.16) {
          play.push(Math.sign(hand.swipe) * Math.min(1, Math.abs(hand.swipe) * 5))
          hand.swipe = -Math.sign(hand.swipe) * 0.05
        }
        touched = clock
      }
      for (const id of hands.keys()) if (!fingers.some((f) => f.id === id)) hands.delete(id)
      const down = [...hands.values()]

      // While somebody plays, nobody else touches the flippers.
      const pace = TEMPO * (inputs.controls.pace ?? 1), mine = clock - touched < 12
      const wants = mine ? [0, 1].map((k) => clock < upTill[k] || down.some((d) => d.side === k)) : play.think(dt * pace)
      play.flip(0, wants[0])
      play.flip(1, wants[1])
      const pulls = clock < pullTill || down.some((d) => d.pulls)
      wait = play.ball.lane && !pulls ? wait + dt : 0
      const after = mine ? 2.4 : 0.5
      play.pull(pulls || (wait > after && wait < after + 0.85))
      if (wait > after + 0.9) wait = 0

      play.step(dt * pace)
      for (const e of play.take()) {
        const n = INSERTS.length, pan = "x" in e ? e.x / 60 : e.side * 0.2
        if (e.kind === "flip") sound.play("flip", 0.62, pan)
        else if (e.kind === "drop") sound.play("drop", 0.3, pan)
        else if (e.kind === "knock") sound.play(e.stuff, 0.08 + e.hard * 0.5, pan)
        else if (e.kind === "bumper") {
          sound.play("flip", 0.5, pan)
          sound.play((["c", "e", "g"] as const)[e.i], 0.42, pan)
        } else if (e.kind === "sling") {
          sound.play("flip", 0.55, pan)
          sound.play("a", 0.22, pan)
        } else if (e.kind === "cherry") sound.play("a", 0.35 * e.hard + 0.1, pan)
        else if (e.kind === "lolly") {
          sound.play("wood", 0.6, pan)
          sound.play("g", 0.35, pan)
        } else if (e.kind === "letter") sound.play("high", 0.35, pan)
        else if (e.kind === "ramp") sound.play("steel", 0.5, pan)
        else if (e.kind === "off") {
          sound.play("wood", 0.5, pan)
          sound.play("high", 0.4, pan, 0.05)
        } else if (e.kind === "shoot") sound.play("flip", 0.4 + 0.4 * e.hard, pan)
        else if (e.kind === "drain") sound.play("wood", 0.7, pan)
        else if (e.kind === "tilt") sound.play("buzz", 0.5)
        else if (e.kind === "shove") sound.play("rubber", 0.9)
        else [0, 1, 2, 3, 4, 5].forEach((k) => sound.play((["c", "g", "e", "a", "g", "high"] as const)[k], 0.36, 0, k * 0.1 + (k % 2) * 0.02))
        if (e.kind === "bumper") {
          flash[n + e.i] = 1
          flash[39] = Math.max(flash[39], 0.3)
        } else if (e.kind === "sling") flash[39] = 0.8
        else if (e.kind === "lolly") flash[4 + e.i] = 2
        else if (e.kind === "letter") flash[e.i] = 2
        else if (e.kind === "cherry") flash[25 + e.i] = 2
        else if (e.kind === "word" || e.kind === "bank") party = 1.6
        else if (e.kind === "off") party = Math.max(party, 0.7)
      }
      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) loud = true
      wasMuted = muted
      sound.update(loud && !muted ? (inputs.controls.volume ?? 0.6) : 0, play.ball.gone > 0 || play.ball.z > 2 && play.ball.rail < 0 ? 0 : Math.hypot(play.ball.vx, play.ball.vy), play.ball.x / 60)
      lamps(dt)
      let s = play.score
      for (let i = 5; i >= 0; i--) {
        const d = s % 10
        s = Math.floor(s / 10)
        let gap = d - (shownScore[i] % 10)
        if (gap < -0.01) gap += 10
        shownScore[i] = (shownScore[i] + Math.min(gap, dt * 14)) % 10
        u.uScore.value[i] = shownScore[i]
      }

      const b = play.ball
      now.set(b.x, b.z, -b.y)
      axis.copy(now).sub(was)
      const went = axis.length()
      if (went > 1e-4 && went < 12) {
        axis.set(axis.z, 0, -axis.x)
        if (axis.lengthSq() > 1e-8) roll.premultiply(spin.setFromAxisAngle(axis.normalize(), went / BALL))
      }
      table.smear(was, now, went < 12 && b.gone <= 0)
      was.copy(now)
      cabinet.position.x = play.shove.x * 0.5
      cabinet.rotation.z = -play.shove.x * 0.0012
      table.place(now, roll, [play.flippers[0].angle, play.flippers[1].angle], b.gone > 0)
      draw()
    },
    dispose() {
      sound.dispose()
      table.dispose()
      bar.dispose()
      finish.dispose()
      env.dispose()
      for (const t of [u.tField, u.tMask, u.tPrint, u.tDigits]) t.value?.dispose()
      for (const t of [glow, mirror]) t.dispose()
      lampGeo.dispose()
      lampMat.dispose()
      lampMesh.dispose()
      key.shadow.map?.dispose()
      renderer.dispose()
    },
  }
}

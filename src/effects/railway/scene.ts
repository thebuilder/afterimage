import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import type { ThreeScene } from "../three/bridge"
import type { FrameInputs } from "../types"
import { buildGround } from "./ground"
import { LINES, pointOn, TUNNEL, type Stretch, type Way } from "./layout"
import { dress, LAND, SQUEEZE } from "./look"
import { createLens } from "./post"
import { buildScenery, Kit } from "./scenery"
import { buildSetting } from "./setting"
import { createRailSound } from "./sound"
import { createSteam } from "./steam"
import { buildTrain } from "./train"

/**
 * Branch Line. A model railway on a table: one engine, four coaches and two
 * ways home. Take hold of the train and it goes where your hand goes; tap a
 * line and the points are set for it.
 */
const TAU = Math.PI * 2
const FADE = [0.42, 0.55, 0.64] as const
const CRUISE = 2.3
const SUN = new THREE.Vector3(-17, 11.8, 8.5).normalize()

function daylight(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const s = new THREE.Scene()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: "varying vec3 vP; void main() { vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vP; void main() {
        vec3 c = mix(vec3(0.30, 0.40, 0.54), vec3(0.10, 0.21, 0.44), smoothstep(0.0, 0.9, vP.y)); c = mix(c, vec3(0.09, 0.10, 0.05), smoothstep(0.02, -0.12, vP.y));
        c += vec3(1.0, 0.93, 0.8) * (1.1 * pow(max(dot(vP, vec3(${SUN.x}, ${SUN.y}, ${SUN.z})), 0.0), 6.0));
        c += vec3(2.0, 2.0, 1.9) * smoothstep(0.93, 0.95, dot(vP, normalize(vec3(0.5, 0.75, 0.6))));
        gl_FragColor = vec4(c, 1.0); }`,
    })
  )
  s.add(dome)
  const env = pmrem.fromScene(s, 0.02)
  pmrem.dispose()
  dome.geometry.dispose()
  dome.material.dispose()
  return env
}

export default async function create(canvas: HTMLCanvasElement): Promise<ThreeScene> {
  await breathe()
  const renderer = openRenderer(canvas)
  await breathe()
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.2, 0.17, 0.14)
  const camera = new THREE.PerspectiveCamera(26, 1.6, 8, 140)
  await breathe()
  const env = daylight(renderer)
  const inLake = (o: THREE.Object3D) => void o.layers.enable(1)

  await breathe()
  const ground = await buildGround()
  const turf = dress(new THREE.MeshStandardMaterial({ envMap: env.texture, roughness: 0.95 }), { carry: ["Open", "Near"], detail: LAND })
  const land = new THREE.Mesh(ground.geometry, turf)
  land.castShadow = land.receiveShadow = true
  scene.add(land)
  inLake(land)
  const scenery = await buildScenery(scene, ground, env.texture, inLake)
  await breathe()
  const setting = buildSetting(scene, ground)
  await breathe()
  const train = await buildTrain(scene, env.texture, inLake)
  const steam = createSteam(scene, SUN)
  const sound = createRailSound()
  setting.water.uniforms.uSun.value.copy(SUN)

  const key = new THREE.DirectionalLight(new THREE.Color(1.0, 0.82, 0.58), 6.2)
  key.position.copy(SUN).multiplyScalar(40)
  key.castShadow = true
  key.shadow.mapSize.set(3072, 3072)
  Object.assign(key.shadow.camera, { left: -21, right: 21, top: 15, bottom: -15, near: 5, far: 75 })
  key.shadow.radius = 1.0
  key.shadow.bias = -0.0005
  key.shadow.normalBias = 0.025
  key.layers.enable(1)
  scene.add(key)

  // ---- The signal at the junction: one arm for each way.
  const arms: { arm: THREE.Object3D; way: Way; at: number }[] = []
  const enamel = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, envMap: env.texture }))
  {
    const post = new THREE.Group()
    post.position.set(12.35, ground.height(12.35, 4.15) - 0.05, 4.15)
    const k = new Kit().box(0.06, 2.3, 0.06, "#f1ece0", 0, 1.15, 0).box(0.09, 0.3, 0.09, "#26282c", 0, 0.15, 0).box(0.06, 0.05, 0.34, "#26282c", 0, 1.0, 0)
    k.add(new THREE.ConeGeometry(0.05, 0.14, 12), "#a3121a", 0, 2.37, 0)
    const m = new THREE.Mesh(k.build(), enamel)
    m.castShadow = true
    post.add(m)
    for (const [way, y] of [["viaduct", 2.05], ["lake", 1.3]] as const) {
      const g = new Kit().box(0.6, 0.13, 0.025, "#c4161f", -0.32, 0, 0.05).box(0.09, 0.132, 0.028, "#f6f2e8", -0.49, 0, 0.051).box(0.12, 0.16, 0.03, "#26282c", 0, 0, 0.045)
      const arm = new THREE.Mesh(g.build(), enamel)
      arm.position.set(0, y, 0)
      arm.castShadow = true
      post.add(arm)
      arms.push({ arm, way, at: 0 })
    }
    scene.add(post)
  }

  // ---- A lamp every so often along both ways: green down the one that is set, amber while the train is still on the other.
  const lamps: { way: Way; s: number; on: number; busy: number; size: number }[] = []
  const bulbMat = new THREE.ShaderMaterial({
    vertexShader: "varying vec3 vC; varying vec3 vN; void main() { vC = instanceColor; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 vC; varying vec3 vN; void main() { gl_FragColor = vec4(vC * (0.55 + 0.9 * max(vN.z, 0.0)), 1.0); ${SQUEEZE} }`,
  })
  const posts = new Kit()
  const seat: THREE.Vector3[] = []
  for (const way of ["viaduct", "lake"] as const) {
    const line = LINES[way]
    const n = 9
    for (let i = 0; i < n; i++) {
      const s = 1.6 + ((line.length - 3.2) * i) / (n - 1)
      const p = new THREE.Vector3()
      const e = new THREE.Vector3()
      pointOn(line, s, p)
      pointOn(line, s + 0.1, e)
      e.sub(p).normalize()
      const side = i > 0 && i < n - 1 ? -0.66 : 0.66
      const x = p.x - e.z * side
      const z = p.z + e.x * side
      const over = ground.height(x, z) < p.y - 0.8
      if (over && way === "lake") continue
      if (over) {
        // On the viaduct they hang on the outside of the wall.
        const [wx, wz] = [p.x + e.z * 0.47, p.z - e.x * 0.47]
        const ry = Math.atan2(-e.z, e.x)
        posts.box(0.045, 0.2, 0.1, "#4a4c50", p.x + e.z * 0.435, p.y - 0.2, p.z - e.x * 0.435, ry).box(0.14, 0.17, 0.1, "#1d1f22", wx, p.y - 0.06, wz, ry).box(0.16, 0.022, 0.15, "#1d1f22", wx, p.y + 0.035, wz, ry)
        seat.push(new THREE.Vector3(wx, p.y - 0.06, wz + 0.035))
        lamps.push({ way, s, on: 1, busy: 0, size: 0.72 })
        continue
      }
      const y = Math.max(ground.height(x, z), p.y - 0.4)
      posts.box(0.045, 0.62, 0.045, "#e9e4d6", x, y + 0.26, z).box(0.21, 0.26, 0.06, "#1d1f22", x, y + 0.66, z).box(0.23, 0.03, 0.13, "#1d1f22", x, y + 0.8, z + 0.03)
      seat.push(new THREE.Vector3(x, y + 0.67, z + 0.035))
      lamps.push({ way, s, on: way === "viaduct" ? 1 : 0, busy: 0, size: 1 })
    }
  }
  const stand = new THREE.Mesh(posts.build(), enamel)
  stand.castShadow = true
  scene.add(stand)
  await breathe()
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 16, 12), bulbMat, seat.length)
  seat.forEach((p, i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeScale(lamps[i].size, lamps[i].size, lamps[i].size).setPosition(p.x, p.y, p.z)))
  const tint = new THREE.Color()
  const light = () => {
    lamps.forEach((l, i) => bulbs.setColorAt(i, tint.setRGB(4.5 * (1 - l.on) + 0.05, 0.10 + 3.4 * l.on + 1.7 * l.busy * (1 - l.on), 0.06 + 0.35 * l.on)))
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true
  }
  light()
  scene.add(bulbs)

  const lens = createLens(renderer, camera.near, camera.far, FADE)

  // ---- Where the train is: lap by lap, back, then a way home, back, a way home.
  let lap = 1 // even: round the back; odd: one of the two ways
  let along = 17.5
  const taken = new Map<number, Way>([[1, "viaduct"]])
  let set: Way = "viaduct"
  let asked = 0 // laps for which the hand's choice stands
  const stretch = (n: number): Stretch => (n % 2 === 0 ? "back" : (taken.get(n) ?? set))
  const spot = new THREE.Vector3()
  /** A point `back` behind the engine's nose. */
  function track(back: number, out: THREE.Vector3) {
    let n = lap
    let s = along - back
    while (s < 0) {
      n--
      s += LINES[stretch(n)].length
    }
    while (s > LINES[stretch(n)].length) {
      s -= LINES[stretch(n)].length
      n++
    }
    pointOn(LINES[stretch(n)], s, out)
    return out
  }
  function lock() {
    // Every stretch the train stands on keeps its points; the rest are free.
    let n = lap
    let s = along
    const held = new Set<number>([n])
    while (s - train.length < 0) {
      n--
      s += LINES[stretch(n)].length
      held.add(n)
    }
    for (const h of held) if (h % 2 && !taken.has(h)) taken.set(h, set)
    for (const h of taken.keys()) if (!held.has(h)) taken.delete(h)
  }
  function move(d: number) {
    along += d
    while (along > LINES[stretch(lap)].length) {
      along -= LINES[stretch(lap)].length
      lap++
      if (lap % 2) {
        taken.set(lap, set)
        asked = Math.max(0, asked - 1)
      } else if (!asked) {
        // Left alone, it takes turns.
        choose(set === "lake" ? "viaduct" : "lake", false)
      }
    }
    while (along < 0) {
      lap--
      if (lap % 2 && !taken.has(lap)) taken.set(lap, set)
      along += LINES[stretch(lap)].length
    }
    lock()
  }
  const glint = { run: 99, way: 9 }
  function choose(way: Way, byHand: boolean) {
    if (byHand) {
      asked = 3
      glint.run = 0
      glint.way = way === "lake" ? 1 : 2
      sound.points()
    }
    set = way
  }

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  function pose() {
    for (const car of train.cars) {
      track(car.back - car.half, a)
      track(car.back + car.half, b)
      car.group.position.addVectors(a, b).multiplyScalar(0.5)
      const flat = Math.hypot(a.x - b.x, a.z - b.z)
      car.group.rotation.set(0, Math.atan2(-(a.z - b.z), a.x - b.x), Math.atan2(a.y - b.y, flat), "YXZ")
    }
  }

  let size: [number, number] = [0, 0]
  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    lens.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    setting.resize(w * s, h * s)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  /** Distance on the glass, in thousandths of the shorter side, from the hand to a point in the world. */
  const mouse = new THREE.Vector2()
  function apart(p: THREE.Vector3) {
    c.copy(p).project(camera)
    const k = 1000 / Math.min(size[0], size[1])
    return Math.hypot((c.x * 0.5 + 0.5 - mouse.x) * size[0], (0.5 - c.y * 0.5 - mouse.y) * size[1]) * k
  }
  const tunnels: Record<Way, [number, number][]> = { lake: ground.runs("lake", TUNNEL), viaduct: ground.runs("viaduct", TUNNEL) }

  let speed = CRUISE
  let grab: number | null = null // how far behind the nose the hand has hold
  let wasPressed = false
  let wasMuted: boolean | null = null
  let armed = false
  let rolled = 0
  let beats = 0
  let joints = 0
  let blow = 0
  let wisp = 0
  let frame = 0
  let shown = 0
  const sway = new THREE.Vector2()
  const look = new THREE.Vector3()
  const lead = new THREE.Vector3()
  const focus = { value: 0 }

  function press() {
    armed = true
    sound.wake()
    // The train first: it is what people reach for.
    let best = 46
    grab = null
    for (const car of train.cars)
      for (let k = -1; k <= 1; k += 0.25) {
        track(car.back + k * car.long, spot).y += 0.5
        const d = apart(spot)
        if (d < best) {
          best = d
          grab = car.back + k * car.long
        }
      }
    if (grab !== null) return
    let way: Way | null = null
    best = 62
    for (const w of ["lake", "viaduct"] as const) {
      const line = LINES[w]
      for (let s = 3; s < line.length - 3; s += 0.4) {
        if (tunnels[w].some(([f, t]) => s > f * 0.05 && s < t * 0.05)) continue
        pointOn(line, s, spot)
        const d = apart(spot)
        if (d < best) {
          best = d
          way = w
        }
      }
    }
    if (way) choose(way, true)
    else {
      sound.whistle()
      blow = 0.7
    }
  }

  function drive(dt: number, pace: number) {
    if (grab !== null) {
      // Look along the track for the place nearest the hand.
      let best = 1e9
      let want = 0
      for (let d = -9; d <= 9; d += 0.12) {
        const e = apart(track(grab - d, spot).setY(spot.y + 0.5)) + Math.abs(d) * 6
        if (e < best) {
          best = e
          want = d
        }
      }
      const v = THREE.MathUtils.clamp(want * 11, -17, 17)
      speed += (v - speed) * (1 - Math.exp(-dt * 16))
      return
    }
    // Let go and it rolls on, until the engine has it again.
    const over = Math.abs(speed) > CRUISE * 1.5 || speed < 0
    speed += (CRUISE * pace - speed) * (1 - Math.exp(-dt * (over ? 0.8 : 1.2)))
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      pose()
      await compileAhead(renderer, [[scene, camera, lens.hdr], ...lens.passes])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed
      const tall = camera.aspect < 1
      if (scenery.plate) scenery.plate.visible = !tall

      // ---- Camera: standing at the table, leaning a little with the hand.
      const sx = live && grab === null ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.09) * 0.5
      const sy = live && grab === null ? (inputs.mouse[1] - 0.5) * 2 : Math.sin(t * 0.07) * 0.4
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 0.9))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 0.9))
      track(train.length * 0.3, lead)
      if (shown === 0) focus.value = lead.x
      if (grab === null) focus.value += (lead.x - focus.value) * (1 - Math.exp(-dt * 0.8))
      const az = 0.17 + sway.x * 0.07
      const el = (tall ? 0.52 : 0.375) - sway.y * 0.03
      const dist = tall ? 54 : 40 * Math.max(1, 1.55 / camera.aspect)
      look.set(tall ? THREE.MathUtils.clamp(focus.value - 0.7, -10.5, 9.5) : 0.2 + focus.value * 0.08, tall ? 2.5 : 2.3, 0.3)
      camera.position.set(look.x + Math.sin(az) * Math.cos(el) * dist, look.y + Math.sin(el) * dist, look.z + Math.cos(az) * Math.cos(el) * dist)
      camera.lookAt(look)
      camera.updateMatrixWorld()

      // ---- The hand and the engine.
      mouse.set(inputs.mouse[0], inputs.mouse[1])
      if (pressed && !wasPressed) press()
      if (!pressed) grab = null
      wasPressed = pressed
      drive(dt, inputs.controls.pace ?? 1)
      const d = speed * dt
      move(d)
      rolled += d
      pose()
      for (const car of train.cars) for (const x of car.wheels) x.mesh.rotation.z = -(rolled / x.r) % TAU
      train.rods(rolled / train.drive)

      // ---- Steam: two beats a turn, and a jet from the whistle.
      const engine = train.cars[0].group
      engine.updateMatrixWorld()
      const pan = engine.position.x / 20
      const beat = Math.floor(rolled / (train.drive * Math.PI))
      if (beat !== beats) {
        beats = beat
        steam.puff(a.copy(train.chimney).applyMatrix4(engine.matrixWorld), 2.6, 0.7, 2.8)
        if (grab === null || Math.abs(speed) < 6) sound.chuff(0.8, pan)
      }
      // What seeps out between the beats, and while it stands.
      wisp += dt * (3 + Math.abs(speed) * 2.4)
      if (wisp > 1) {
        wisp = 0
        steam.puff(a.copy(train.chimney).applyMatrix4(engine.matrixWorld), 1.9, 0.5, 1.9)
      }
      const joint = Math.floor(rolled / 2.46)
      if (joint !== joints) {
        joints = joint
        sound.joint(pan)
      }
      if (blow > 0) {
        blow -= dt
        steam.puff(a.copy(train.whistle).applyMatrix4(engine.matrixWorld), 3.4, 0.17, 0.8)
      }
      steam.step(dt)
      for (const s of arms) {
        s.at += ((s.way === set ? 1 : 0) - s.at) * (1 - Math.exp(-dt * 9))
        s.arm.rotation.z = -0.95 * s.at
      }
      glint.run += dt * 26
      // They change one after another as the gleam runs by.
      for (const l of lamps) {
        const want = l.way === set ? 1 : 0
        let there = 0
        for (const w of taken.values()) if (w === l.way) there = 1
        l.busy += (there - l.busy) * (1 - Math.exp(-dt * 6))
        if (glint.run > l.s || glint.run > 40) l.on += (want - l.on) * (1 - Math.exp(-dt * 14))
      }
      light()
      scenery.gleam.value.set(glint.way, glint.run, glint.run < 44 ? 5 : 0)

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) {
        armed = true
        sound.wake()
      }
      wasMuted = muted
      sound.update(armed && !muted ? (inputs.controls.volume ?? 0.6) : 0, Math.abs(speed))

      setting.time.value = t
      setting.reflect(renderer, camera, look)
      // Everything but the train stands still, so its shadow can be drawn every other frame unless it is moving fast.
      frame++
      renderer.shadowMap.needsUpdate = frame < 3 || frame % 2 === 0 || Math.abs(speed) > 5
      renderer.setRenderTarget(lens.hdr)
      renderer.clear()
      renderer.render(scene, camera)
      shown += dt
      const sharp = camera.position.distanceTo(b.set(look.x, 2, tall ? 3.5 : 3.2))
      lens.finish(sharp, 0.22, t, THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
    },
    dispose() {
      sound.dispose()
      steam.dispose()
      train.dispose()
      scenery.dispose()
      setting.dispose()
      const geos = new Set<THREE.BufferGeometry>()
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) geos.add(m.geometry)
        if (o instanceof THREE.InstancedMesh) o.dispose()
      })
      for (const g of geos) g.dispose()
      turf.dispose()
      enamel.dispose()
      bulbMat.dispose()
      env.dispose()
      lens.dispose()
      renderer.dispose()
    },
  }
}

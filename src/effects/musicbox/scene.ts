import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { compileAhead, openRenderer } from "../three/ahead"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { COMB_Y, CRANK, PIN, PITCH, R, RATIO, RELEASE, TIP_Z, toothLen, toothX, TOUCH } from "./layout"
import { buildMachine } from "./machine"
import { turn } from "./metal"
import { createLens } from "./post"
import { createCombSound } from "./sound"
import { NOTES, STEPS, TEETH } from "./tune"

/**
 * Silent Night. A cylinder music box, close enough to see it think: every pin
 * on the brass is a note, and it sounds when that pin slips off its tooth. The
 * tune is nowhere else; turn the cylinder backwards and it plays backwards.
 */

const TAU = Math.PI * 2
const FADE = [0.05, 0.06, 0.14] as const
const PACE = TAU / 34 // one verse in 34 seconds

function buildRoom(renderer: THREE.WebGLRenderer) {
  // What the brass sees: a dim warm room, a tall window, and a tree with its lights on.
  const pmrem = new THREE.PMREMGenerator(renderer)
  const s = new THREE.Scene()
  s.background = new THREE.Color(0.17, 0.15, 0.15)
  const geos: THREE.BufferGeometry[] = []
  const mats: THREE.Material[] = []
  const card = (w: number, h: number, c: [number, number, number], p: [number, number, number]) => {
    const g = new THREE.PlaneGeometry(w, h)
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })
    const mesh = new THREE.Mesh(g, m)
    mesh.position.set(...p)
    mesh.lookAt(0, 0, 0)
    s.add(mesh)
    geos.push(g)
    mats.push(m)
  }
  card(3.4, 4.4, [2.6, 2.6, 2.65], [-7.4, 5.4, -3.4])
  card(0.3, 4.6, [0.4, 0.35, 0.3], [-7.1, 5.2, -3.27])
  card(7, 1.6, [2.6, 2.1, 1.5], [1, 7.5, 3.5])
  card(1.6, 5, [2.2, 1.7, 1.1], [8, 3, 3])
  card(30, 30, [0.07, 0.045, 0.035], [0, -8, 0])
  const bulb = new THREE.SphereGeometry(0.13, 10, 8)
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(42, 24, 8) })
  geos.push(bulb)
  mats.push(glow)
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 46; i++) {
    const h = rnd()
    const b = new THREE.Mesh(bulb, glow)
    b.position.set(5 + (rnd() - 0.5) * 6 * (1 - h * 0.8), 0.6 + h * 7, -6 - rnd() * 1.5)
    s.add(b)
  }
  const env = pmrem.fromScene(s, 0.01)
  pmrem.dispose()
  for (const g of geos) g.dispose()
  for (const m of mats) m.dispose()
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

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0.060, 0.042, 0.040)
  const camera = new THREE.PerspectiveCamera(26, 16 / 9, 6, 160)
  await breathe()
  const env = buildRoom(renderer)
  await breathe()
  const machine = await buildMachine(scene, env.texture)

  const key = new THREE.DirectionalLight(new THREE.Color(1.0, 0.86, 0.68), 5.2)
  key.position.set(-15, 25, -9)
  key.target.position.set(0, 0, 2)
  key.castShadow = true
  key.shadow.mapSize.set(3072, 3072)
  Object.assign(key.shadow.camera, { left: -20, right: 17, top: 15, bottom: -13, near: 5, far: 60 })
  key.shadow.radius = 2.4
  key.shadow.bias = -0.0006
  key.shadow.normalBias = 0.05
  scene.add(key, key.target)

  // The tree across the room, far out of focus.
  const bokeh = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 40),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: "varying vec2 vP; varying vec3 vC; uniform float uTime; void main() { vP = position.xy; float k = instanceMatrix[3].x * 7.0; vC = mix(vec3(1.0, 0.50, 0.16), vec3(1.0, 0.72, 0.38), fract(k)) * (0.75 + 0.25 * sin(uTime * (0.5 + fract(k * 3.0)) + k)); gl_Position = projectionMatrix * viewMatrix * modelMatrix * (instanceMatrix * vec4(position, 1.0)); }",
      fragmentShader: "varying vec2 vP; varying vec3 vC; void main() { float r = length(vP); gl_FragColor = vec4(vC * 0.55 * smoothstep(1.0, 0.8, r), 1.0); }",
      uniforms: { uTime: { value: 0 } },
    }),
    54
  )
  {
    let seed = 21
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const m = new THREE.Matrix4()
    // Across the top of the picture, square to the lens.
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.47, 0.66, 0, "YXZ"))
    const at = new THREE.Vector3()
    for (let i = 0; i < bokeh.count; i++) {
      const r = 0.6 + rnd() * 0.7
      bokeh.setMatrixAt(i, m.compose(at.set(-24 + rnd() * 58, 6.5 + rnd() * 9, -42 - rnd() * 8).applyQuaternion(q), q, new THREE.Vector3(r, r, 1)))
    }
  }
  bokeh.frustumCulled = false
  scene.add(bokeh)

  await breathe()
  const lens = createLens(renderer, camera.near, camera.far, FADE)
  const sound = createCombSound()

  // ---- The tune, tooth by tooth.
  const N = TEETH.length
  const phase = NOTES.map((n) => (n.step / STEPS) * TAU)
  const past = NOTES.map(() => 0)
  const amp = new Float32Array(N)
  const age = new Float32Array(N).fill(9)
  const press = new Float32Array(N)
  let turned = -0.12
  let speed = PACE
  let fanTurn = 0
  phase.forEach((p, i) => (past[i] = Math.floor((turned - p) / TAU)))

  function pluck(tooth: number, hard: number, gain = 1) {
    amp[tooth] = 0.13 + 0.11 * hard
    age[tooth] = 0
    sound.pluck(TEETH[tooth], (0.35 + 0.65 * hard) * gain, toothX(tooth) / 11)
  }

  let size: [number, number] = [0, 0]
  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    lens.resize(w, h)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }

  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()
  const level = new THREE.Plane(new THREE.Vector3(0, 1, 0), -COMB_Y)
  const side = new THREE.Plane(new THREE.Vector3(1, 0, 0), -CRANK.x - 0.3)
  const sway = new THREE.Vector2()
  const look = new THREE.Vector3()
  let armed = false
  let wasMuted: boolean | null = null
  let wasPressed = false
  let held: "crank" | "roll" | null = null
  let heldAngle = 0
  let heldY = 0
  let owed = 0 // turn the hand has asked for and the train has not made yet
  let lastTooth: number | null = null
  let shown = 0

  const crankAngle = () => Math.atan2(hit.y - CRANK.y, hit.z - CRANK.z)

  function hand(inputs: FrameInputs, dt: number, live: boolean, pressed: boolean) {
    ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
    ray.setFromCamera(ndc, camera)
    // Which tooth is under the finger?
    let tooth: number | null = null
    let near = 0
    if (live && held === null && ray.ray.intersectPlane(level, hit)) {
      const k = Math.round(hit.x / PITCH + (N - 1) / 2)
      if (k >= 0 && k < N && hit.z > TIP_Z - 0.1 && hit.z < TIP_Z + toothLen(k) * 0.9) {
        tooth = k
        near = 1 - (hit.z - TIP_Z) / toothLen(k)
      }
    }
    if (tooth !== null && lastTooth !== null && tooth !== lastTooth) {
      const step = Math.sign(tooth - lastTooth)
      const count = Math.abs(tooth - lastTooth)
      const hard = Math.min(1, 0.45 + count * 0.12)
      for (let i = 0; i < count; i++) pluck(lastTooth + step * i, hard, 0.75 / Math.sqrt(count))
    }
    lastTooth = tooth
    for (let i = 0; i < N; i++) press[i] += ((i === tooth ? -0.13 * near : 0) - press[i]) * (1 - Math.exp(-dt * 40))

    if (pressed && !wasPressed) {
      armed = true
      sound.wake()
      owed = 0
      if (ray.ray.intersectPlane(side, hit) && Math.hypot(hit.y - CRANK.y, hit.z - CRANK.z) < CRANK.r + 1.1 && hit.z > CRANK.z - CRANK.r - 1) {
        held = "crank"
        heldAngle = crankAngle()
      } else if (tooth === null) {
        held = "roll"
        heldY = inputs.mouse[1]
      } else pluck(tooth, 0.8)
    }
    if (!pressed) held = null
    wasPressed = pressed
    if (held === "crank" && ray.ray.intersectPlane(side, hit)) {
      const a = crankAngle()
      let d = a - heldAngle
      d -= Math.round(d / TAU) * TAU
      heldAngle = a
      owed += d / RATIO
    } else if (held === "roll") {
      const dist = camera.position.length()
      const tall = 2 * dist * Math.tan((camera.fov * Math.PI) / 360)
      owed += ((inputs.mouse[1] - heldY) * tall) / R
      heldY = inputs.mouse[1]
    }
  }

  function drive(dt: number, pace: number) {
    if (held) {
      // Follow the hand closely, but as brass does: with a little weight.
      const v = owed * 22
      speed += (v - speed) * (1 - Math.exp(-dt * 30))
      const step = Math.sign(speed) * Math.min(Math.abs(speed * dt), Math.max(Math.abs(owed), 0))
      owed -= step
      turned += step
      return step / dt
    }
    owed = 0
    speed += (PACE * pace - speed) * (1 - Math.exp(-dt * (Math.abs(speed) > PACE * 3 ? 1.5 : 1.1)))
    turned += speed * dt
    return speed
  }

  function play(dt: number, v: number) {
    const lift = new Float32Array(N)
    let struck = 0
    for (let i = 0; i < NOTES.length; i++) {
      const n = NOTES[i]
      const gone = Math.floor((turned - phase[i]) / TAU)
      if (gone !== past[i]) {
        past[i] = gone
        // Spun hard, a hundred teeth a second is a whirr, not a hundred notes.
        if (struck++ < 7) pluck(n.tooth, n.hard, Math.min(1.25, 0.8 + Math.abs(v) * 0.25))
      }
      const ahead = phase[i] - turned - Math.floor((phase[i] - turned) / TAU) * TAU
      if (ahead < TOUCH) lift[n.tooth] = Math.max(lift[n.tooth], 1 - ahead / TOUCH)
    }
    const b = machine.bend.array as Float32Array
    const glint = machine.ring.array as Float32Array
    for (let i = 0; i < N; i++) {
      age[i] += dt
      const ring = amp[i] * Math.exp(-age[i] * (1.6 + i * 0.05)) * Math.cos(age[i] * (62 + i * 1.7))
      glint[i] = Math.min(1, (amp[i] / 0.2) * Math.exp(-age[i] * 3.2))
      b[i] = press[i] - (lift[i] > 0 ? lift[i] * (R + PIN) * TOUCH * 0.8 : 0) + (lift[i] > 0 ? 0 : ring)
    }
  }

  return {
    async prepare(w, h) {
      resize(w, h)
      await compileAhead(renderer, [[scene, camera, lens.hdr], ...lens.passes])
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed

      // ---- Camera: over the end of the comb, looking down the cylinder.
      const tall = camera.aspect < 1
      const sx = live && !held ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.11) * 0.5
      const sy = live && !held ? (inputs.mouse[1] - 0.5) * 2 : Math.sin(t * 0.09) * 0.4
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 0.9))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 0.9))
      // A tall screen looks along the cylinder, so all of it fits.
      const az = (tall ? 1.08 : 0.66) + sway.x * 0.05
      const el = (tall ? 0.53 : 0.47) - sway.y * 0.035
      const dist = tall ? 78 : 33 * Math.max(1, 1.5 / camera.aspect)
      look.set(tall ? 3.5 : 2.1, tall ? -1.4 : -0.75, tall ? 2.0 : 1.5)
      // From there the steel looks straight into the window.
      machine.gleam = tall ? 0.62 : 0.9
      bokeh.rotation.y = tall ? 0.42 : 0
      camera.position.set(look.x + Math.sin(az) * Math.cos(el) * dist, look.y + Math.sin(el) * dist, look.z + Math.cos(az) * Math.cos(el) * dist)
      camera.lookAt(look)
      camera.updateMatrixWorld()

      hand(inputs, dt, live, pressed)
      const v = drive(dt, inputs.controls.pace ?? 1)
      fanTurn += THREE.MathUtils.clamp(v * 46, -28, 28) * dt
      play(dt, v)
      turn.value = turned
      machine.pose(turned - RELEASE, fanTurn)

      const muted = (inputs.controls.muted ?? 0) > 0.5
      if (wasMuted === true && !muted) {
        armed = true
        sound.wake()
      }
      wasMuted = muted
      sound.update(armed && !muted ? (inputs.controls.volume ?? 0.6) : 0)

      ;(bokeh.material as THREE.ShaderMaterial).uniforms.uTime.value = t
      renderer.setRenderTarget(lens.hdr)
      renderer.clear()
      renderer.render(scene, camera)
      shown += dt
      const focus = camera.position.distanceTo(hit.set(tall ? 5 : 2.2, 0.5, TIP_Z + 1.5))
      lens.finish(focus, 0.62 * (focus / 30), t, THREE.MathUtils.smoothstep(shown, 0.02, 0.6))
    },
    dispose() {
      sound.dispose()
      machine.dispose()
      ;(bokeh.material as THREE.Material).dispose()
      bokeh.dispose()
      env.dispose()
      lens.dispose()
      renderer.dispose()
    },
  }
}

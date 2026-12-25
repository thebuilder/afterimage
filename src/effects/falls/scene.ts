import * as THREE from "three"
import type { FrameInputs } from "../types"
import type { ThreeScene } from "../three/bridge"
import { smoothOut } from "../three/smooth"
import { buildCave, FLOOR_N, floorGrid } from "./cave"
import { BG_RECT, EYE, HEIGHT_FRAG, VALLEY_FRAG } from "./valley"
import { CURTAIN_FRAG, CURTAIN_VERT, DROP_FRAG, DROP_VERT, HALF_W, LIP, POOL_FRAG, SHAFT_FRAG, SIM_FRAG, SPLASH_FRAG } from "./water"

/**
 * Behind the Falls. You stand in a cave behind a waterfall, looking out
 * through the falling water at a valley of forested limestone towers. Put a
 * hand in the water and it parts: the gap falls away below the hand as the
 * water does, the valley shows clear through it, and the sun comes in and
 * lands on the pool and the wet stone. Press to push the water wide open.
 *
 * Units are metres. The curtain is the plane z = 0, the viewer stands at
 * z = 11 looking down -z.
 */

const VERT_FS = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`
const UNPACK = /* glsl */ `vec3 unpack(vec3 c) { return c / max(1.0 - max(c.r, max(c.g, c.b)), 0.02); }`
const BRIGHT_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
varying vec2 vUv;
${UNPACK}
void main() {
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
    + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel).rgb;
  c = unpack(c * 0.25);
  float l = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(min(c * max(l - uThreshold, 0.0) / max(l, 1e-4), vec3(8.0)), 1.0);
}
`
const BLUR_FRAG = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227027;
  c += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}
`
const FINAL_FRAG = /* glsl */ `
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tShaft;
uniform vec2 uRes; uniform float uTime; uniform float uFade; uniform vec3 uFadeCol;
varying vec2 vUv;
${UNPACK}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 c = unpack(texture2D(tScene, vUv).rgb) + texture2D(tShaft, vUv).rgb + texture2D(tBloom, vUv).rgb * 0.22;
  c = srgb(aces(c * 1.05));
  c += (h(vUv * uRes + fract(uTime) * 61.0) - 0.5) * (1.5 / 255.0);
  gl_FragColor = vec4(mix(uFadeCol, c, uFade), 1.0);
}
`

const TILES = 48
const DROPS = 420

export default function create(canvas: HTMLCanvasElement): ThreeScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true })
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace
  renderer.toneMapping = THREE.NoToneMapping
  renderer.autoClear = false

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.2, 60)
  const sun = new THREE.Vector3(-0.34, 0.6, -0.72).normalize()

  // ---- Full-screen passes.
  const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  fsQuad.frustumCulled = false
  const fsScene = new THREE.Scene()
  fsScene.add(fsQuad)
  const mats: THREE.ShaderMaterial[] = []
  const pass = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
    fsQuad.material = mat
    renderer.setRenderTarget(rt)
    renderer.render(fsScene, fsCam)
  }
  const fsMat = (frag: string, uniforms: Record<string, THREE.IUniform>) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT_FS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false })
    mats.push(m)
    return m
  }
  const half = (w: number, h: number, extra: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...extra })

  // ---- The valley, drawn once.
  const heightRT = half(2048, 2048)
  const bgRT = half(2688, 1344, { minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true })
  const heightMat = fsMat(HEIGHT_FRAG, {})
  const valleyMat = fsMat(VALLEY_FRAG, {
    tHeight: { value: heightRT.texture },
    uSun: { value: sun },
    uRect: { value: new THREE.Vector4(BG_RECT.x, BG_RECT.y, BG_RECT.w, BG_RECT.h) },
    uEye: { value: new THREE.Vector3(...EYE) },
  })
  let tile = -1
  function drawValley(n: number) {
    for (; n > 0 && tile < TILES; n--) {
      if (tile < 0) pass(heightMat, heightRT)
      else {
        // One column at a time, so no frame waits long on it. Mipmaps only after the last.
        bgRT.texture.generateMipmaps = tile === TILES - 1
        const w = bgRT.width / TILES
        bgRT.scissorTest = true
        bgRT.scissor.set(Math.floor(tile * w), 0, Math.ceil(w) + 1, bgRT.height)
        pass(valleyMat, bgRT)
      }
      tile++
    }
  }

  // ---- What the hand does to the water.
  const simOpts = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping }
  let simA = half(384, 320, simOpts)
  let simB = half(384, 320, simOpts)
  const simMat = fsMat(SIM_FRAG, { tPrev: { value: null }, uDt: { value: 0 }, uHand: { value: new THREE.Vector4() }, uRad: { value: 0.4 }, uOn: { value: 0 }, uClock: { value: 0 } })

  // The floor's height, for the pool: depth, ripples round the stones and their reflections.
  const floor = floorGrid()
  const floorTex = new THREE.DataTexture(Uint16Array.from(floor, THREE.DataUtils.toHalfFloat), FLOOR_N, FLOOR_N, THREE.RedFormat, THREE.HalfFloatType)
  floorTex.magFilter = floorTex.minFilter = THREE.LinearFilter
  floorTex.needsUpdate = true

  const U: Record<string, THREE.IUniform> = {
    tFloor: { value: floorTex },
    tBg: { value: bgRT.texture },
    tSim: { value: simA.texture },
    uTime: { value: 0 },
    uSun: { value: sun },
    uFlow: { value: 1 },
    uHalf: { value: new THREE.Vector2(640, 400) },
  }

  const disposeCave = buildCave(scene, U, floor)
  const geos: THREE.BufferGeometry[] = []
  const add = (g: THREE.BufferGeometry, frag: string) => {
    const m = new THREE.ShaderMaterial({ vertexShader: CURTAIN_VERT, fragmentShader: frag, uniforms: U })
    mats.push(m)
    geos.push(g)
    const mesh = new THREE.Mesh(g, m)
    mesh.frustumCulled = false
    scene.add(mesh)
    return mesh
  }
  add(new THREE.PlaneGeometry(HALF_W * 2, LIP + 0.4), CURTAIN_FRAG).position.y = (LIP - 0.4) / 2
  const pool = add(new THREE.PlaneGeometry(18, 12).rotateX(-Math.PI / 2), POOL_FRAG)
  pool.position.set(0, 0, 6)
  for (const [z, s] of [[0.14, 2.9], [0.55, 2.4], [1.1, 1.8], [1.8, 1.2]]) {
    const m = add(new THREE.PlaneGeometry(13, s), SPLASH_FRAG)
    m.position.set(0, s / 2, z)
    m.renderOrder = 1
    m.material.transparent = true
    m.material.depthWrite = false
  }

  // ---- Drops thrown off the hand.
  const dropGeo = new THREE.InstancedBufferGeometry()
  dropGeo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  dropGeo.instanceCount = DROPS
  const dPos = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 3), 3)
  const dVel = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 4), 4)
  dropGeo.setAttribute("aPos", dPos)
  dropGeo.setAttribute("aVel", dVel)
  geos.push(dropGeo)
  const dropMat = new THREE.ShaderMaterial({ vertexShader: DROP_VERT, fragmentShader: DROP_FRAG, transparent: true, depthWrite: false })
  mats.push(dropMat)
  const drops = new THREE.Mesh(dropGeo, dropMat)
  drops.frustumCulled = false
  drops.renderOrder = 2
  scene.add(drops)
  let nextDrop = 0
  let owed = 0
  let splashOwed = 0
  function throwDrop(x: number, y: number, r: number, hard: number) {
    const i = nextDrop
    nextDrop = (nextDrop + 1) % DROPS
    const a = (Math.random() - 0.5) * 2.4
    dPos.setXYZ(i, x + Math.sin(a) * r, y + Math.cos(a) * r, 0.06)
    const s = (0.6 + Math.random() * 1.9) * hard
    dVel.setXYZW(i, Math.sin(a) * s * 1.3, Math.cos(a) * s * 0.9 + 0.3, (0.3 + Math.random() * 1.6) * hard, 0.005 + Math.pow(Math.random(), 3) * 0.02)
  }

  // ---- Post.
  const out = smoothOut(renderer)
  const hdr = half(4, 4, { samples: 4, depthBuffer: true })
  const bloomA = half(4, 4)
  const bloomB = half(4, 4)
  const shaftA = half(4, 4)
  const shaftB = half(4, 4)
  const invPV = new THREE.Matrix4()
  const shaftMat = fsMat(SHAFT_FRAG, { ...U, uInvPV: { value: invPV }, uCam: { value: camera.position } })
  const brightMat = fsMat(BRIGHT_FRAG, { tSrc: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1.25 } })
  const blurMat = fsMat(BLUR_FRAG, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } })
  const finalMat = fsMat(FINAL_FRAG, {
    tScene: { value: hdr.texture },
    tBloom: { value: bloomA.texture },
    tShaft: { value: shaftA.texture },
    uRes: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uFade: { value: 0 },
    uFadeCol: { value: new THREE.Vector3(0.05, 0.075, 0.06) },
  })
  const blur = (a: THREE.WebGLRenderTarget, b: THREE.WebGLRenderTarget) => {
    blurMat.uniforms.tSrc.value = a.texture
    blurMat.uniforms.uDir.value.set(1 / a.width, 0)
    pass(blurMat, b)
    blurMat.uniforms.tSrc.value = b.texture
    blurMat.uniforms.uDir.value.set(0, 1 / a.height)
    pass(blurMat, a)
  }

  let size: [number, number] = [0, 0]
  function resize(w: number, h: number) {
    size = [w, h]
    renderer.setPixelRatio(1)
    renderer.setSize(w, h, false)
    out.resize(w, h)
    const s = Math.min(1, Math.sqrt(2.0e6 / (w * h)))
    const sw = Math.max(4, Math.round(w * s))
    const sh = Math.max(4, Math.round(h * s))
    hdr.setSize(sw, sh)
    U.uHalf.value.set(sw / 2, sh / 2)
    for (const rt of [bloomA, bloomB, shaftA, shaftB]) rt.setSize(Math.max(2, sw >> 2), Math.max(2, sh >> 2))
    finalMat.uniforms.uRes.value.set(w, h)
    brightMat.uniforms.uTexel.value.set(1 / sw, 1 / sh)
    camera.aspect = w / h
    // A tall screen looks up and down more of the cave instead of cropping to a strip of water.
    camera.fov = THREE.MathUtils.clamp(40 + (1.25 - camera.aspect) * 26, 40, 57)
    camera.updateProjectionMatrix()
  }

  let shown = 0
  let on = 0
  let rad = 0.4
  let inWater = false
  const hand = new THREE.Vector2(0, 2)
  const last = new THREE.Vector2(0, 2)
  const sway = new THREE.Vector2()
  const ndc = new THREE.Vector3()

  return {
    async prepare() {
      if (size[0] === 0) resize(1280, 800)
      const compile = async (root: THREE.Object3D, cam: THREE.Camera, target: THREE.WebGLRenderTarget | null) => {
        renderer.setRenderTarget(target)
        await renderer.compileAsync(root, cam)
      }
      const post = (mat: THREE.ShaderMaterial, rt: THREE.WebGLRenderTarget | null) => {
        const m = new THREE.Mesh(fsQuad.geometry, mat)
        m.frustumCulled = false
        return compile(m, fsCam, rt)
      }
      await Promise.all([
        post(heightMat, heightRT),
        post(valleyMat, bgRT),
        post(simMat, simA),
        post(shaftMat, shaftA),
        post(brightMat, bloomA),
        post(blurMat, bloomB),
        post(finalMat, out.target),
        compile(scene, camera, hdr),
      ])
      while (tile < TILES) {
        drawValley(2)
        await new Promise((r) => setTimeout(r, 16))
      }
      renderer.setRenderTarget(null)
    },
    render(inputs: FrameInputs, w: number, h: number) {
      if (w !== size[0] || h !== size[1]) resize(w, h)
      drawValley(TILES + 1)
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const pressed = inputs.pressed ?? false
      const live = (inputs.pointer ?? 0) > 0.05 || pressed
      U.uTime.value = t + 20
      U.uFlow.value = inputs.controls.flow ?? 1

      // Camera: standing still, leaning a little with the hand so the cave slides against the valley.
      const sx = live ? (inputs.mouse[0] - 0.5) * 2 : Math.sin(t * 0.11) * 0.5
      const sy = live ? (inputs.mouse[1] - 0.5) * 2 : Math.sin(t * 0.083) * 0.3
      sway.x += (sx - sway.x) * (1 - Math.exp(-dt * 1.3))
      sway.y += (sy - sway.y) * (1 - Math.exp(-dt * 1.3))
      camera.position.set(EYE[0] + sway.x * 0.4, EYE[1] - sway.y * 0.12, EYE[2])
      camera.lookAt(sway.x * 0.1, camera.aspect < 1 ? 2.1 : 2.42, 0)
      camera.updateMatrixWorld()

      // Where the hand meets the water.
      ndc.set(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2, 0.5).unproject(camera).sub(camera.position)
      const k = -camera.position.z / ndc.z
      hand.set(camera.position.x + ndc.x * k, Math.max(0.1, camera.position.y + ndc.y * k))
      const wants = live ? 1 : 0
      if (wants && on < 0.05) last.copy(hand)
      on += (wants - on) * (1 - Math.exp(-dt * (wants ? 26 : 5)))
      const reach = inputs.controls.reach ?? 1
      rad += ((pressed ? 1.05 : 0.42) * reach - rad) * (1 - Math.exp(-dt * (pressed ? 9 : 5)))
      simMat.uniforms.uHand.value.set(hand.x, hand.y, last.x, last.y)
      simMat.uniforms.uRad.value = rad * (0.6 + 0.4 * on)
      simMat.uniforms.uOn.value = THREE.MathUtils.smoothstep(on, 0.15, 0.7)
      simMat.uniforms.uDt.value = dt
      simMat.uniforms.uClock.value = t
      simMat.uniforms.tPrev.value = simA.texture
      pass(simMat, simB)
      ;[simA, simB] = [simB, simA]
      U.tSim.value = simA.texture
      const speed = hand.distanceTo(last) / dt
      last.copy(hand)

      // Spray off the top of the hand, a burst when it goes in.
      const touching = on > 0.4 && Math.abs(hand.x) < 5.6 && hand.y < 5.4
      owed += touching ? dt * (110 + Math.min(speed, 8) * 30) : 0
      if (touching && !inWater) owed += 50
      inWater = touching
      // And spatter where the fall lands.
      for (splashOwed += dt * 95; splashOwed >= 1; splashOwed--) {
        const x = (Math.random() - 0.5) * 9
        if (on > 0.4 && Math.abs(x - hand.x) < rad * 1.6) continue
        throwDrop(x, 0, 0.05, 0.75)
      }
      for (; owed >= 1; owed--) throwDrop(hand.x, hand.y, rad, 1 + rad * 0.4)
      for (let i = 0; i < DROPS; i++) {
        if (dVel.getW(i) <= 0) continue
        dVel.setY(i, dVel.getY(i) - 9.8 * dt)
        dPos.setXYZ(i, dPos.getX(i) + dVel.getX(i) * dt, dPos.getY(i) + dVel.getY(i) * dt, dPos.getZ(i) + dVel.getZ(i) * dt)
        if (dPos.getY(i) < 0) dVel.setW(i, 0)
      }
      dPos.needsUpdate = true
      dVel.needsUpdate = true

      renderer.setRenderTarget(hdr)
      renderer.clear()
      renderer.render(scene, camera)
      invPV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert()
      shaftMat.uniforms.tSim.value = simA.texture
      pass(shaftMat, shaftA)
      blur(shaftA, shaftB)
      pass(brightMat, bloomA)
      blur(bloomA, bloomB)
      shown += dt
      finalMat.uniforms.uFade.value = THREE.MathUtils.smoothstep(shown, 0.02, 0.6)
      finalMat.uniforms.uTime.value = t
      pass(finalMat, out.target)
      out.draw()
    },
    dispose() {
      disposeCave()
      for (const g of geos) g.dispose()
      for (const m of mats) m.dispose()
      for (const rt of [heightRT, bgRT, simA, simB, hdr, bloomA, bloomB, shaftA, shaftB]) rt.dispose()
      floorTex.dispose()
      fsQuad.geometry.dispose()
      out.dispose()
      renderer.dispose()
    },
  }
}

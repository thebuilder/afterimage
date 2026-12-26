import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { BRUSHED, finish, LAPPED, PERLAGE, RINGING, TURNED, VELVET, WOOD, WORN } from "./metal"
import { NOTES, STEPS, TEETH } from "./tune"
import { BACK_Z, BED_Y, COMB_BACK, COMB_Y, CRANK, FLOOR_Y, HALF, PIN, PINION_N, PINION_R, PITCH, R, RATIO, TIP_Z, toothLen, toothX, WHEEL_N, WHEEL_R, WHEEL_X } from "./layout"
import { pen } from "../three/ahead"

/** The movement in its box. Everything that turns is moved by `pose`. */
export async function buildMachine(scene: THREE.Scene, env: THREE.Texture) {
  let seed = 5
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const std = (color: [number, number, number], roughness: number, metalness = 1, k = 1) =>
    new THREE.MeshStandardMaterial({ color: new THREE.Color(...color), roughness, metalness, envMap: env, envMapIntensity: k })

  const brass = finish(std([0.90, 0.61, 0.25], 0.24), { detail: WORN })
  const barrel = finish(std([0.93, 0.64, 0.27], 0.23), { self: 1, detail: TURNED })
  const plate = finish(std([0.88, 0.60, 0.26], 0.27), { self: 3, detail: PERLAGE })
  const satin = finish(std([0.80, 0.63, 0.38], 0.32), { detail: BRUSHED })
  const steel = finish(std([0.60, 0.61, 0.63], 0.22), { detail: WORN })
  const comb = finish(std([0.43, 0.44, 0.455], 0.26), { self: 2, detail: LAPPED })
  const pinMat = finish(std([0.70, 0.69, 0.67], 0.34), {
    self: 1,
    detail: "diffuseColor.rgb *= mix(0.16, 1.0, smoothstep(0.02, 0.15, vOPos.y));",
    // Below the comb only a few would show past the end of the barrel, with nothing to say what they stand on.
    shape: { pars: "", normal: "", position: "transformed *= smoothstep(-0.75, -0.35, (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).y);" },
  })
  const blued = finish(std([0.05, 0.10, 0.42], 0.16), {})
  const velvet = finish(
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.016, 0.055, 0.33), roughness: 0.95, metalness: 0, envMap: env, envMapIntensity: 1, sheen: 1, sheenRoughness: 0.42, sheenColor: new THREE.Color(0.16, 0.32, 1.0) }),
    { detail: VELVET }
  )
  const wood = finish(
    new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.30, 0.095, 0.035), roughness: 0.42, metalness: 0, envMap: env, clearcoat: 1, clearcoatRoughness: 0.08 }),
    { self: 9, detail: WOOD }
  )
  const mats: THREE.Material[] = [brass, satin, barrel, plate, steel, comb, pinMat, blued, velvet, wood]
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = scene) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  const alongX = (g: THREE.BufferGeometry) => g.rotateZ(-Math.PI / 2)
  const lathe = (pts: [number, number][], seg = 64) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)

  /** Extruded curves come out in flats; round them and keep the real corners. */
  const smooth = (g: THREE.BufferGeometry) => {
    const out = toCreasedNormals(g, 0.5)
    if (out !== g) g.dispose()
    return out
  }

  // ---- The cylinder and its pins.
  const drum = new THREE.Group()
  scene.add(drum)
  const e = 0.07
  await breathe()
  add(alongX(lathe([[0.3, -HALF], [R - e, -HALF], [R - e * 0.3, -HALF + e * 0.3], [R, -HALF + e], [R, HALF - e], [R - e * 0.3, HALF - e * 0.3], [R - e, HALF], [0.3, HALF]], 180)), barrel, 0, 0, 0, drum).castShadow = true
  await breathe()
  add(alongX(new THREE.CylinderGeometry(0.24, 0.24, 18.1, 32)), steel, 0.1, 0, 0, drum)

  // The tune that is playing stands in line with the teeth. The others wait between them.
  const spots: [number, number][] = NOTES.map((n) => [toothX(n.tooth), (n.step / STEPS) * Math.PI * 2])
  const busy = new Map<string, true>()
  for (const lane of [-1, 0, 1]) {
    for (let step = 0; step < STEPS; step += 2) {
      const n = 4 + Math.floor(rnd() * 5)
      for (let k = 0; k < n; k++) {
        const t = Math.floor(rnd() * (TEETH.length - 1))
        const key = `${lane}:${step}:${t}`
        if (busy.has(key)) continue
        busy.set(key, true)
        spots.push([toothX(t) + PITCH * (0.5 + lane * 0.16), ((step + (rnd() < 0.2 ? 1 : 0)) / STEPS) * Math.PI * 2 + 0.01 * lane])
      }
    }
  }
  const pinGeo = lathe([[0.041, 0], [0.041, PIN * 0.74], [0.037, PIN * 0.86], [0.028, PIN * 0.94], [0.017, PIN * 0.99], [0, PIN]], 18)
  const pins = new THREE.InstancedMesh(pinGeo, pinMat, spots.length)
  const m4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  await breathe()
  spots.forEach(([x, a], i) => {
    const d = new THREE.Vector3((rnd() - 0.5) * 0.05, Math.sin(a), Math.cos(a)).normalize()
    m4.compose(new THREE.Vector3(x, Math.sin(a) * (R - 0.01), Math.cos(a) * (R - 0.01)), q.setFromUnitVectors(up, d), new THREE.Vector3(1, 1, 1))
    pins.setMatrixAt(i, m4)
  })
  pins.castShadow = true
  pins.receiveShadow = true
  pins.frustumCulled = false
  drum.add(pins)

  // ---- The comb: one tooth a note, bent in the vertex shader.
  const N = TEETH.length
  await breathe()
  const toothGeo = (() => {
    const g = new THREE.BoxGeometry(1, 0.13, 1, 1, 1, 14)
    g.translate(0, -0.065, 0.5)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i)
      p.setX(i, p.getX(i) * PITCH * (0.42 + 0.34 * z))
      // Thin at the tip, where the pin passes.
      if (p.getY(i) < -0.1) p.setY(i, -0.05 - 0.09 * Math.min(1, z * 3))
    }
    g.computeVertexNormals()
    const inst = new THREE.InstancedBufferGeometry()
    inst.index = g.index
    inst.setAttribute("position", g.attributes.position)
    inst.setAttribute("normal", g.attributes.normal)
    inst.setAttribute("uv", g.attributes.uv)
    return inst
  })()
  const bend = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  bend.setUsage(THREE.DynamicDrawUsage)
  const ring = new THREE.InstancedBufferAttribute(new Float32Array(N), 1)
  ring.setUsage(THREE.DynamicDrawUsage)
  toothGeo.setAttribute("aBend", bend)
  toothGeo.setAttribute("aRing", ring)
  toothGeo.setAttribute("aLen", new THREE.InstancedBufferAttribute(new Float32Array(TEETH.map((_, i) => toothLen(i) + 0.1)), 1))
  const shape = {
    pars: "attribute float aBend; attribute float aLen; attribute float aRing; varying float vRing;",
    normal: "{ float s = 1.0 - position.z; float dy = -2.0 * aBend * s / aLen; objectNormal = normalize(vec3(objectNormal.x, objectNormal.y, objectNormal.z / aLen - objectNormal.y * dy)); }",
    position: "{ float s = 1.0 - position.z; transformed.z *= aLen; transformed.y += aBend * s * s; vRing = aRing * s; }",
  }
  const toothMat = finish(std([0.43, 0.44, 0.455], 0.26), { self: 2, detail: LAPPED + RINGING, shape })
  mats.push(toothMat)
  const teeth = new THREE.InstancedMesh(toothGeo, toothMat, N)
  for (let i = 0; i < N; i++) teeth.setMatrixAt(i, m4.makeTranslation(toothX(i), COMB_Y, TIP_Z))
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
  depthMat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${shape.pars}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${shape.position}`)
  }
  mats.push(depthMat)
  teeth.customDepthMaterial = depthMat
  teeth.castShadow = true
  teeth.receiveShadow = true
  teeth.frustumCulled = false
  scene.add(teeth)
  // The bar the teeth are cut from, and the brass block it is screwed to.
  const root = new THREE.Shape()
  const back = COMB_BACK
  root.moveTo(toothX(0) - PITCH * 0.6, -back)
  for (let i = 0; i < N; i++) {
    const z = -(TIP_Z + toothLen(i) - 0.02)
    if (i === 0) root.lineTo(toothX(0) - PITCH * 0.6, z)
    root.lineTo(toothX(i), z)
    if (i === N - 1) root.lineTo(toothX(i) + PITCH * 0.6, z)
  }
  root.lineTo(toothX(N - 1) + PITCH * 0.6, -back)
  root.closePath()
  await breathe()
  const barGeo = new THREE.ExtrudeGeometry(root, { depth: 0.3, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3 })
  await breathe()
  barGeo.rotateX(-Math.PI / 2)
  // It stands a little proud of the teeth ground out of it.
  const barTop = COMB_Y + 0.1
  add(barGeo, comb, 0, barTop - 0.35, 0)
  // A cast bridge carries it, open between its feet.
  const bridge = new THREE.Shape()
  const topY = COMB_Y - 0.36
  const bw = 7.5
  bridge.moveTo(-bw, BED_Y)
  bridge.lineTo(-bw, topY)
  bridge.lineTo(bw, topY)
  bridge.lineTo(bw, BED_Y)
  const foot = 0.62
  const span = (bw * 2 - foot * 5) / 4
  for (let i = 0; i < 4; i++) {
    const x1 = bw - foot - i * (span + foot)
    const x0 = x1 - span
    bridge.lineTo(x1 + 0.16, BED_Y)
    bridge.lineTo(x1 + 0.1, BED_Y + 0.22)
    bridge.lineTo(x1, BED_Y + 0.3)
    bridge.bezierCurveTo(x1, topY - 0.45, x1 - 0.5, topY - 0.62, x1 - span / 2, topY - 0.62)
    bridge.bezierCurveTo(x0 + 0.5, topY - 0.62, x0, topY - 0.45, x0, BED_Y + 0.3)
    bridge.lineTo(x0 - 0.1, BED_Y + 0.22)
    bridge.lineTo(x0 - 0.16, BED_Y)
  }
  bridge.closePath()
  await breathe()
  const bridgeGeo = new THREE.ExtrudeGeometry(bridge, { depth: 0.95, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 4, curveSegments: 24 })
  await breathe()
  add(smooth(bridgeGeo), satin, 0, 0, COMB_BACK - 1.6)
  await breathe()
  // A fine moulding under the bar.
  add(new RoundedBoxGeometry(15.5, 0.14, 1.35, 3, 0.05), brass, 0, topY - 0.1, COMB_BACK - 1.1)

  // Cut into the bar by the maker.
  const words = document.createElement("canvas")
  words.width = 2048
  words.height = 256
  const g2 = pen(words)
  g2.textAlign = "center"
  g2.textBaseline = "middle"
  await breathe()
  g2.scale(2, 2)
  g2.font = "italic 700 104px Georgia, 'Times New Roman', serif"
  // The lower lip of each cut catches the light.
  g2.fillStyle = "#fff"
  g2.globalAlpha = 0.6
  await breathe()
  g2.fillText("Stille Nacht", 514, 68)
  g2.globalAlpha = 1
  g2.fillStyle = "#17120f"
  g2.strokeStyle = g2.fillStyle
  g2.lineWidth = 1.5
  g2.strokeText("Stille Nacht", 512, 63)
  g2.fillText("Stille Nacht", 512, 63)
  await breathe()
  const wordsTex = new THREE.CanvasTexture(words)
  wordsTex.anisotropy = 16
  const engraving = new THREE.MeshBasicMaterial({ map: wordsTex, transparent: true, opacity: 0.94, polygonOffset: true, polygonOffsetFactor: -2 })
  mats.push(engraving)
  const cut = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.65), engraving)
  cut.rotation.x = -Math.PI / 2
  cut.position.set(-0.08, barTop + 0.004, COMB_BACK - 0.7)
  scene.add(cut)

  const screwHead = (() => {
    const s = new THREE.Shape()
    const r = 0.36
    const w = 0.055
    const a = Math.asin(w / r)
    s.absarc(0, 0, r, a, Math.PI - a, false)
    s.closePath()
    const half = new THREE.ExtrudeGeometry(s, { depth: 0.13, bevelEnabled: true, bevelSize: 0.045, bevelThickness: 0.045, bevelSegments: 3, curveSegments: 24 })
    return half.rotateX(-Math.PI / 2)
  })()
  const washer = lathe([[0.3, 0], [0.56, 0], [0.6, 0.03], [0.6, 0.08], [0.56, 0.11], [0.3, 0.11]], 48)
  await breathe()
  const slotFloor = new THREE.CylinderGeometry(0.36, 0.36, 0.06, 32)
  const screw = (x: number, y: number, z: number, size = 1, ring = true) => {
    const g = new THREE.Group()
    g.position.set(x, y, z)
    g.scale.setScalar(size)
    g.rotation.y = 2.2 + (rnd() - 0.5) * 1.1
    if (ring) add(washer, brass, 0, 0, 0, g)
    const y0 = ring ? 0.13 : 0.03
    add(slotFloor, blued, 0, y0, 0, g)
    add(screwHead, blued, 0, y0 + 0.02, 0, g)
    add(screwHead, blued, 0, y0 + 0.02, 0, g).rotation.y = Math.PI
    scene.add(g)
  }
  for (const x of [-6.3, -2.1, 2.1, 6.3]) screw(x, barTop, COMB_BACK - 0.72, 0.9)
  await breathe()
  // Each foot of the bridge stands on a flange, screwed down.
  const flange = new RoundedBoxGeometry(1.25, 0.16, 1.95, 6, 0.078)
  await breathe()
  for (let i = 0; i < 5; i++) {
    const x = bw - foot / 2 - i * (span + foot)
    add(flange, satin, x, BED_Y + 0.08, COMB_BACK - 0.72)
    screw(x, BED_Y + 0.16, COMB_BACK - 0.08, 0.5)
  }

  await breathe()
  // ---- The bedplate.
  add(new RoundedBoxGeometry(19.4, 0.5, 12.4, 4, 0.1), plate, 0, BED_Y - 0.25, 1.5)
  await breathe()
  for (const [x, z] of [[-9.0, 7.0], [9.0, 7.0], [-9.0, -4.0], [9.0, -4.0]]) screw(x, BED_Y, z, 0.95)

  // ---- The cocks that carry the axle: a foot, a neck and a round boss.
  const cock = (() => {
    const s = new THREE.Shape()
    s.moveTo(-1.5, BED_Y)
    s.lineTo(1.5, BED_Y)
    s.lineTo(1.5, BED_Y + 0.55)
    s.bezierCurveTo(0.9, BED_Y + 0.7, 0.75, -0.9, 0.78, -0.2)
    s.absarc(0, 0, 0.8, -0.25, Math.PI + 0.25, false)
    s.bezierCurveTo(-0.75, -0.9, -0.9, BED_Y + 0.7, -1.5, BED_Y + 0.55)
    s.closePath()
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.3, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 3, curveSegments: 24 })
    return smooth(g.rotateY(Math.PI / 2))
  })()
  add(cock, brass, -8.35, 0, 0)
  add(cock, brass, 7.9, 0, 0)
  await breathe()
  add(alongX(lathe([[0, 0.12], [0.26, 0.12], [0.34, 0.06], [0.36, 0], [0.36, -0.1]], 40)), blued, -8.42, 0, 0).rotation.z += Math.PI

  // ---- Gears.
  const gear = (r: number, n: number, thick: number, spokes: number, hub: number) => {
    const s = new THREE.Shape()
    const add1 = Math.min(0.11, (Math.PI * r) / n)
    for (let i = 0; i < n; i++) {
      const at = (k: number, rr: number) => {
        const a = ((i + k) / n) * Math.PI * 2
        return [Math.cos(a) * rr, Math.sin(a) * rr] as const
      }
      const p = [at(-0.27, r - add1), at(-0.2, r), at(-0.09, r + add1 * 0.9), at(0.09, r + add1 * 0.9), at(0.2, r), at(0.27, r - add1)]
      p.forEach(([x, y], k) => (i === 0 && k === 0 ? s.moveTo(x, y) : s.lineTo(x, y)))
    }
    s.closePath()
    if (spokes) {
      const outer = r - 0.42
      const inner = hub + 0.12
      for (let i = 0; i < spokes; i++) {
        const a0 = (i / spokes) * Math.PI * 2
        const a1 = ((i + 1) / spokes) * Math.PI * 2
        const h = new THREE.Path()
        const g1 = 0.13 / outer
        const g0 = 0.15 / inner
        h.absarc(0, 0, outer, a0 + g1, a1 - g1, false)
        h.absarc(0, 0, inner, a1 - g0, a0 + g0, true)
        h.closePath()
        s.holes.push(h)
      }
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 20 })
    g.translate(0, 0, -thick / 2)
    return g.rotateY(Math.PI / 2)
  }
  await breathe()
  add(gear(WHEEL_R, WHEEL_N, 0.24, 5, 0.62), brass, WHEEL_X, 0, 0, drum)
  await breathe()
  add(alongX(lathe([[0, 0.34], [0.2, 0.34], [0.5, 0.3], [0.62, 0.22], [0.62, -0.22], [0, -0.22]], 48)), brass, WHEEL_X, 0, 0, drum)
  await breathe()
  add(alongX(lathe([[0, 0.2], [0.2, 0.2], [0.27, 0.12], [0.28, 0], [0, 0]], 40)), blued, WHEEL_X + 0.32, 0, 0, drum)

  const crank = new THREE.Group()
  crank.position.set(0, CRANK.y, CRANK.z)
  scene.add(crank)
  await breathe()
  add(gear(PINION_R, PINION_N, 0.5, 0, 0), steel, WHEEL_X, 0, 0, crank)
  await breathe()
  add(alongX(new THREE.CylinderGeometry(0.17, 0.17, 3.0, 24)), steel, 9.85, 0, 0, crank)
  const arm = new THREE.Shape()
  arm.absarc(0, 0, 0.42, Math.PI * 0.62, Math.PI * 2.38, false)
  arm.bezierCurveTo(0.75, 0.75, 1.25, 0.05, CRANK.r - 0.26, 0.14)
  arm.absarc(CRANK.r, 0, 0.29, Math.PI * 0.85, -Math.PI * 0.85, true)
  arm.bezierCurveTo(1.35, -0.32, 0.65, 0.3, -0.13, 0.4)
  arm.closePath()
  await breathe()
  const armGeo = new THREE.ExtrudeGeometry(arm, { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4, curveSegments: 28 })
  await breathe()
  // Drawn flat with +x towards the handle; stood up so +x becomes +z.
  armGeo.rotateY(-Math.PI / 2)
  add(smooth(armGeo), brass, CRANK.x, 0, 0, crank)
  add(alongX(lathe([[0, 0.14], [0.14, 0.14], [0.2, 0.08], [0.22, 0], [0, 0]], 32)), blued, CRANK.x + 0.04, 0, 0, crank)
  const ivory = finish(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(0.80, 0.70, 0.52), roughness: 0.3, metalness: 0, envMap: env, clearcoat: 1, clearcoatRoughness: 0.1 }), {})
  mats.push(ivory)
  const grip = new THREE.SplineCurve([[0.24, 0], [0.24, 0.08], [0.17, 0.15], [0.21, 0.27], [0.33, 0.52], [0.415, 0.88], [0.43, 1.2], [0.365, 1.52], [0.2, 1.72], [0.001, 1.77]].map(([r, y]) => new THREE.Vector2(r, y)))
    .getPoints(54)
    .map((p): [number, number] => [p.x, p.y])
  const knob = new THREE.Group()
  knob.position.set(CRANK.x + 0.05, 0, CRANK.r)
  crank.add(knob)
  await breathe()
  add(alongX(lathe(grip, 56)), ivory, 0.02, 0, 0, knob)
  // The bracket the crank shaft runs in.
  const bracket = add(cock, brass, 9.35, CRANK.y - 0.02, CRANK.z)
  bracket.scale.set(0.8, 0.735, 0.6)

  // ---- The governor: a train that ends in a little fan, whose vanes hold the speed down against the air.
  const mid = new THREE.Group()
  mid.position.set(0, 0.55, -Math.sqrt((WHEEL_R + 0.42) ** 2 - 0.55 ** 2))
  scene.add(mid)
  await breathe()
  add(gear(0.42, 12, 0.4, 0, 0), steel, WHEEL_X, 0, 0, mid)
  await breathe()
  add(gear(1.35, 48, 0.16, 4, 0.36), brass, 7.7, 0, 0, mid)
  await breathe()
  add(alongX(new THREE.CylinderGeometry(0.12, 0.12, 3.2, 20)), steel, 8.0, 0, 0, mid)
  // It runs in a cock of its own.
  add(cock, brass, 9.3, mid.position.y, mid.position.z).scale.set(0.8, (mid.position.y - BED_Y) / -BED_Y, 0.5)
  add(alongX(lathe([[0, 0.12], [0.1, 0.12], [0.16, 0.05], [0.17, 0], [0, 0]], 28)), blued, 9.6, mid.position.y, mid.position.z)
  const fan = new THREE.Group()
  fan.position.set(7.7, 0, mid.position.z - 1.5)
  scene.add(fan)
  add(new THREE.CylinderGeometry(0.09, 0.09, 4.6, 16), steel, 0, -0.4, 0, fan)
  for (const s of [-1, 1]) add(new RoundedBoxGeometry(0.8, 1.1, 0.05, 2, 0.02), brass, s * 0.48, 1.35, 0, fan)

  await breathe()
  // The fan's post and the arm that holds its spindle upright.
  add(lathe([[0, BED_Y], [0.34, BED_Y], [0.34, BED_Y + 0.12], [0.2, BED_Y + 0.22], [0.15, BED_Y + 0.5], [0.15, 1.95], [0.22, 2.0], [0.22, 2.2], [0, 2.2]], 32), brass, 6.5, 0, fan.position.z)
  add(new THREE.CapsuleGeometry(0.13, 1.4, 12, 28).rotateZ(Math.PI / 2), brass, 7.1, 2.16, fan.position.z)
  add(new THREE.SphereGeometry(0.13, 20, 12), blued, 7.7, 2.24, fan.position.z)
  add(gear(0.3, 10, 0.5, 0, 0).rotateZ(Math.PI / 2), steel, 0, 0.55, 0, fan)

  // ---- The box: tufted velvet and a rosewood rim.
  const TW = 2.7
  const TH = 2.2
  const tuft = (u: number, v: number) => {
    // Diamonds of stuffing, pulled in along the pleats and most at the buttons.
    const a = u / TW + v / TH
    const b = u / TW - v / TH
    const fa = Math.abs(a - Math.round(a)) * 2
    const fb = Math.abs(b - Math.round(b)) * 2
    const puff = Math.pow(Math.min(1, fa * 1.02), 0.5) * Math.pow(Math.min(1, fb * 1.02), 0.5)
    return puff * 0.85
  }
  const pad = (w: number, h: number) => {
    const g = new THREE.PlaneGeometry(w, h, Math.round(w * 9), Math.round(h * 9))
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const y = p.getY(i)
      p.setZ(i, tuft(x, y) + 0.05 * Math.sin(x * 2.1 + y * 3.7) * Math.sin(y * 2.9))
    }
    g.computeVertexNormals()
    return g
  }
  const button = new THREE.SphereGeometry(0.17, 20, 12)
  await breathe()
  const buttons = (w: number, h: number, parent: THREE.Object3D) => {
    // Pleats cross where a and b are both whole.
    for (let i = -20; i <= 20; i++)
      for (let j = -20; j <= 20; j++) {
        const u = ((i + j) / 2) * TW
        const v = ((i - j) / 2) * TH
        if (Math.abs(u) < w / 2 - 0.2 && Math.abs(v) < h / 2 - 0.2) add(button, brass, u, v, 0.12, parent).scale.z = 0.6
      }
  }
  const wallTop = 3.0
  const wallH = wallTop - FLOOR_Y + 1
  const trim = (g: THREE.BufferGeometry, lo: number, hi: number) => {
    // The stuffing ends behind the rail, or a corner of it looks over the top.
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setX(i, THREE.MathUtils.clamp(p.getX(i), lo, hi))
    return g
  }
  await breathe()
  const backPad = add(trim(pad(34, wallH), -13.9, 17), velvet, 0, wallTop - wallH / 2, BACK_Z - 0.6)
  await breathe()
  buttons(34, wallH, backPad)
  await breathe()
  const leftPad = add(trim(pad(26, wallH), -13, 11.9), velvet, -13.6, wallTop - wallH / 2, 4)
  leftPad.rotation.y = Math.PI / 2
  await breathe()
  buttons(26, wallH, leftPad)
  await breathe()
  // The bed is loose cloth, pressed flat where the plate stands and gathered into soft folds round it.
  const cloth = new THREE.PlaneGeometry(58, 46, 320, 250).translate(9, -8, 0)
  const cp = cloth.attributes.position
  await breathe()
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i)
    const y = cp.getY(i)
    const out = Math.max(Math.abs(x) - 9.7, Math.abs(y - 4.5) - 6.2)
    const free = THREE.MathUtils.smoothstep(out, -0.3, 3.2)
    const w = x + 1.7 * Math.sin(y * 0.31 + 0.6) + 0.8 * Math.sin(y * 0.83 + x * 0.2)
    const u = y + 1.9 * Math.sin(x * 0.27 + 1.1) + 0.7 * Math.sin(x * 0.71)
    const fold = (a: number) => 1 - Math.pow(Math.abs(Math.sin(a)), 0.75)
    const h = 0.75 * fold(u * 0.52 + 0.12 * w) + 0.45 * fold(w * 0.37 - u * 0.33 + 2.0) + 0.16 * fold(u * 1.3 + w * 0.5)
    // It swells up against the edge of the plate.
    const lip = 0.55 * Math.exp(-((out - 1.1) ** 2) / 0.9)
    // And it is pressed into a hollow where the handle comes round.
    const hollow = 1 - THREE.MathUtils.smoothstep(Math.hypot(Math.max(Math.abs(x - 12.4) - 0.6, 0), Math.max(Math.abs(6 - y - CRANK.z) - 0.9, 0)), 0.7, 2.1)
    const rise = 1.1 + free * h * 1.15 + lip
    cp.setZ(i, THREE.MathUtils.lerp(rise, Math.min(rise, 0.62), hollow))
  }
  await breathe()
  cloth.computeVertexNormals()
  await breathe()
  const floorPad = add(cloth, velvet, 0, FLOOR_Y - 0.1, 6)
  floorPad.rotation.x = -Math.PI / 2
  add(new RoundedBoxGeometry(44.4, 1.0, 1.3, 4, 0.22), wood, 7.8, wallTop + 0.3, BACK_Z - 0.75)
  add(new RoundedBoxGeometry(1.3, 1.0, 30, 4, 0.22), wood, -13.75, wallTop + 0.3, 6.6)

  // A brass bead covers the edge of the cloth.
  add(alongX(new THREE.CylinderGeometry(0.2, 0.2, 43, 48)), brass, 8.6, wallTop - 0.22, BACK_Z + 0.12)
  add(new THREE.CylinderGeometry(0.2, 0.2, 30, 48).rotateX(Math.PI / 2), brass, -12.88, wallTop - 0.22, 7.2)

  return {
    /** How much of the room the comb gives back. */
    set gleam(k: number) {
      comb.envMapIntensity = toothMat.envMapIntensity = k
    },
    bend,
    ring,
    pose(turned: number, fanTurn: number) {
      drum.rotation.x = turned
      crank.rotation.x = -turned * RATIO
      // The handle turns on its own pin, so the grain in it stays upright in the hand.
      knob.rotation.x = turned * RATIO
      mid.rotation.x = -turned * (WHEEL_R / 0.42)
      fan.rotation.y = fanTurn
      bend.needsUpdate = true
      ring.needsUpdate = true
    },
    dispose() {
      const geos = new Set<THREE.BufferGeometry>()
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.geometry) geos.add(m.geometry)
      })
      for (const g of geos) g.dispose()
      pins.dispose()
      wordsTex.dispose()
      teeth.dispose()
      for (const m of mats) m.dispose()
    },
  }
}

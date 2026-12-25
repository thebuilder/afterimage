import * as THREE from "three"
import { breathe } from "@/lib/breathe"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { dress } from "./look"
import { Kit } from "./scenery"

const RAIL = 0.058

interface Car {
  group: THREE.Group
  /** Middle of the car behind the front of the train, and half the distance between its bogies. */
  back: number
  half: number
  wheels: { mesh: THREE.Object3D; r: number }[]
  /** Half its length, for the hand. */
  long: number
}

interface Train {
  cars: Car[]
  length: number
  /** Driving wheel radius: four beats of steam a turn. */
  drive: number
  chimney: THREE.Vector3
  whistle: THREE.Vector3
  /** Set the rods for a wheel angle. */
  rods(angle: number): void
  meshes: THREE.Object3D[]
  dispose(): void
}

const RED = "#a3121a"
const CREAM = "#efe2c0"
const BLACK = "#17181b"
const GOLD = "#d8a63a"

function wheelGeo(r: number, spokes: number, rim: string, hub: string) {
  const k = new Kit()
  const z = new THREE.Matrix4().makeRotationX(Math.PI / 2)
  const ring = new THREE.Shape()
  ring.absarc(0, 0, r, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, r * 0.8, 0, Math.PI * 2, true)
  ring.holes.push(hole)
  k.add(new THREE.ExtrudeGeometry(ring, { depth: 0.05, bevelEnabled: false, curveSegments: 32 }), "#c9c6c0", 0, 0, -0.025)
  const inner = new THREE.Shape()
  inner.absarc(0, 0, r * 0.93, 0, Math.PI * 2, false)
  const h2 = new THREE.Path()
  h2.absarc(0, 0, r * 0.76, 0, Math.PI * 2, true)
  inner.holes.push(h2)
  k.add(new THREE.ExtrudeGeometry(inner, { depth: 0.056, bevelEnabled: false, curveSegments: 32 }), rim, 0, 0, -0.028)
  k.add(new THREE.CylinderGeometry(r * 1.09, r * 1.09, 0.014, 32).applyMatrix4(z), "#c9c6c0", 0, 0, -0.028)
  k.add(new THREE.CylinderGeometry(r * 0.24, r * 0.24, 0.06, 16).applyMatrix4(z), hub)
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2
    k.box(r * 0.62, r * 0.09 + 0.006, 0.03, rim, Math.cos(a) * r * 0.48, Math.sin(a) * r * 0.48, 0, 0, 0, a)
  }
  return k.build()
}

export async function buildTrain(scene: THREE.Scene, env: THREE.Texture, mirror: (o: THREE.Object3D) => void): Promise<Train> {
  const mats: THREE.Material[] = []
  const gloss = dress(
    new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.9, clearcoatRoughness: 0.12, envMap: env }),
    { detail: "{ float a = tn3(vWPos * 9.0); roughnessFactor += (a - 0.5) * 0.15; }" }
  )
  const metal = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.85, envMap: env }))
  const glass = dress(new THREE.MeshPhysicalMaterial({ color: "#10181d", roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03, envMap: env, envMapIntensity: 1.6 }), {
    carry: ["Up", "Along"],
    // Seat backs and a lit far window inside, and the sky lying across the glass.
    detail: `{ float seat = step(vUp, -0.25 + 0.2 * step(0.0, sin(vAlong * 44.0))); vec3 room = mix(vec3(0.13, 0.12, 0.09), vec3(0.10, 0.02, 0.018), seat);
      room += vec3(0.16, 0.20, 0.22) * smoothstep(0.35, 0.2, abs(vUp - 0.25)) * (1.0 - seat) * step(-0.4, sin(vAlong * 22.0 + 1.0));
      totalEmissiveRadiance += room * 0.8 + vec3(0.42, 0.50, 0.58) * smoothstep(0.42, 0.62, tn(vec2(vWPos.x * 2.6 + vWPos.y * 2.0, 4.0))) * smoothstep(-0.9, 0.9, vUp) * 0.55; }`,
  })
  const paned = (g: THREE.BufferGeometry, mid: number) => {
    const q = g.attributes.position
    const up = new Float32Array(q.count)
    const along = new Float32Array(q.count)
    for (let i = 0; i < q.count; i++) {
      up[i] = (q.getY(i) - mid) / 0.095
      along[i] = q.getX(i)
    }
    g.setAttribute("aUp", new THREE.BufferAttribute(up, 1))
    g.setAttribute("aAlong", new THREE.BufferAttribute(along, 1))
    return g
  }
  mats.push(gloss, metal, glass)
  const meshes: THREE.Object3D[] = []
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => {
    const o = new THREE.Mesh(g, m)
    o.castShadow = o.receiveShadow = true
    to.add(o)
    mirror(o)
    meshes.push(o)
    return o
  }
  const cars: Car[] = []
  const axle = (car: Car, geo: THREE.BufferGeometry, r: number, x: number) => {
    const g = new THREE.Group()
    g.position.set(x, RAIL + r, 0)
    for (const s of [-1, 1]) {
      const w = mesh(geo, metal, g)
      w.position.z = s * 0.155
      w.rotation.y = s > 0 ? 0 : Math.PI
    }
    car.group.add(g)
    car.wheels.push({ mesh: g, r })
  }
  const car = (back: number, long: number, half: number): Car => {
    const c: Car = { group: new THREE.Group(), back, half, wheels: [], long }
    scene.add(c.group)
    cars.push(c)
    return c
  }
  const X = (g: THREE.BufferGeometry) => g.rotateZ(-Math.PI / 2)
  const drive = 0.2
  const big = wheelGeo(drive, 12, RED, "#c9c6c0")
  await breathe()
  const small = wheelGeo(0.115, 9, RED, "#c9c6c0")
  await breathe()
  const plain = wheelGeo(0.12, 8, "#2a2724", "#8a8680")

  // ---- The engine, nose towards +x.
  const loco = car(1.22, 1.22, 0.55)
  const p = new Kit()
  const m = new Kit()
  const cy = 0.68
  // Frames, running boards, buffer beam.
  p.box(2.2, 0.12, 0.2, RED, 0.02, 0.33, 0).box(1.75, 0.028, 0.6, BLACK, 0.3, 0.455, 0)
  for (const s of [-1, 1]) p.box(1.75, 0.045, 0.018, RED, 0.3, 0.438, s * 0.302).box(1.75, 0.006, 0.02, GOLD, 0.3, 0.423, s * 0.303)
  p.box(0.06, 0.15, 0.6, RED, 1.16, 0.37, 0)
  for (const s of [-1, 1]) {
    m.add(X(new THREE.CylinderGeometry(0.03, 0.03, 0.09, 14)), "#b9b6b0", 1.22, 0.38, s * 0.2).add(X(new THREE.CylinderGeometry(0.06, 0.06, 0.018, 20)), "#b9b6b0", 1.27, 0.38, s * 0.2)
    p.box(0.14, 0.02, 0.07, BLACK, 1.14, 0.17, s * 0.23).box(0.02, 0.25, 0.02, BLACK, 1.12, 0.3, s * 0.26)
  }
  // Boiler with its bands, smokebox and door.
  p.add(X(new THREE.CylinderGeometry(0.215, 0.215, 1.12, 48)), RED, 0.26, cy, 0)
  await breathe()
  // The firebox joins it to the cab.
  p.add(new RoundedBoxGeometry(0.4, 0.5, 0.46, 4, 0.07), RED, -0.4, 0.68, 0)
  await breathe()
  for (const x of [-0.22, -0.5]) m.add(new RoundedBoxGeometry(0.018, 0.508, 0.468, 4, 0.009), GOLD, x, 0.68, 0)
  await breathe()
  p.add(X(new THREE.CylinderGeometry(0.225, 0.225, 0.32, 48)), BLACK, 0.96, cy, 0)
  p.add(new THREE.SphereGeometry(0.21, 36, 10, 0, 6.2832, 0, Math.PI / 2).rotateZ(-Math.PI / 2).scale(0.24, 1, 1), BLACK, 1.12, cy, 0)
  p.box(0.36, 0.24, 0.3, BLACK, 0.94, 0.5, 0)
  m.add(X(new THREE.TorusGeometry(0.2, 0.01, 8, 40).rotateX(Math.PI / 2)), "#a9a59c", 1.125, cy, 0)
  m.box(0.02, 0.17, 0.018, "#d8d4ca", 1.18, cy, 0, 0, 0.5).box(0.02, 0.13, 0.018, "#d8d4ca", 1.185, cy, 0, 0, -0.7)
  for (const x of [-0.25, 0.08, 0.42, 0.78]) m.add(X(new THREE.CylinderGeometry(0.2205, 0.2205, 0.022, 48)), GOLD, x, cy, 0)
  // Chimney, dome, safety valves, whistle.
  p.add(new THREE.LatheGeometry([[0.12, 0], [0.085, 0.04], [0.068, 0.09], [0.066, 0.2], [0.075, 0.23], [0.09, 0.235], [0.09, 0.262], [0.062, 0.265], [0.05, 0.2]].map(([r, y]) => new THREE.Vector2(r, y)), 36), BLACK, 0.97, cy + 0.205, 0)
  await breathe()
  m.add(new THREE.TorusGeometry(0.083, 0.012, 8, 36).rotateX(Math.PI / 2), GOLD, 0.97, cy + 0.45, 0)
  m.add(new THREE.LatheGeometry([[0.14, 0], [0.105, 0.035], [0.098, 0.09], [0.085, 0.135], [0.055, 0.17], [0.001, 0.182]].map(([r, y]) => new THREE.Vector2(r, y)), 40), GOLD, 0.42, cy + 0.195, 0)
  p.add(new THREE.LatheGeometry([[0.11, 0], [0.09, 0.03], [0.086, 0.09], [0.05, 0.13], [0.001, 0.14]].map(([r, y]) => new THREE.Vector2(r, y)), 36), RED, 0.68, cy + 0.2, 0)
  for (const s of [-1, 1]) m.add(new THREE.CylinderGeometry(0.018, 0.022, 0.12, 12), GOLD, -0.1, cy + 0.26, s * 0.045)
  m.add(new THREE.CylinderGeometry(0.016, 0.016, 0.1, 12), GOLD, -0.22, cy + 0.27, 0)
  // Handrails, pipes.
  for (const s of [-1, 1]) {
    m.add(X(new THREE.CylinderGeometry(0.008, 0.008, 1.3, 8)), "#d8d4ca", 0.42, cy + 0.09, s * 0.236)
    for (const x of [-0.1, 0.25, 0.6, 1.0]) m.add(new THREE.SphereGeometry(0.014, 8, 6), "#d8d4ca", x, cy + 0.09, s * 0.23)
    m.add(X(new THREE.CylinderGeometry(0.014, 0.014, 0.9, 8)), "#b56a3a", 0.3, cy - 0.13, s * 0.2)
    // Cylinders in front.
    p.add(X(new THREE.CylinderGeometry(0.095, 0.095, 0.3, 28)), RED, 0.95, 0.29, s * 0.29)
    m.add(X(new THREE.CylinderGeometry(0.098, 0.098, 0.022, 28)), "#c9c6c0", 1.105, 0.29, s * 0.29).add(X(new THREE.CylinderGeometry(0.098, 0.098, 0.022, 28)), "#c9c6c0", 0.795, 0.29, s * 0.29)
    p.box(0.24, 0.09, 0.11, BLACK, 0.95, 0.41, s * 0.28)
    // Lamps.
    m.add(X(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 18)), GOLD, 1.18, 0.52, s * 0.2)
    p.add(X(new THREE.CylinderGeometry(0.036, 0.036, 0.006, 18)), "#fff6dc", 1.222, 0.52, s * 0.2)
  }
  // Cab: sides with a cut-out, front, a rounded roof.
  for (const s of [-1, 1]) {
    p.box(0.52, 0.3, 0.025, RED, -0.8, 0.6, s * 0.29).box(0.07, 0.34, 0.025, RED, -0.575, 0.9, s * 0.29).box(0.05, 0.34, 0.025, RED, -1.035, 0.9, s * 0.29)
    m.box(0.44, 0.007, 0.006, GOLD, -0.8, 0.72, s * 0.304).box(0.44, 0.007, 0.006, GOLD, -0.8, 0.49, s * 0.304).box(0.007, 0.235, 0.006, GOLD, -1.02, 0.605, s * 0.304).box(0.007, 0.235, 0.006, GOLD, -0.58, 0.605, s * 0.304)
    // Her number, 17.
    m.box(0.17, 0.085, 0.008, GOLD, -0.8, 0.61, s * 0.305)
    p.box(0.011, 0.055, 0.006, BLACK, -0.8 - s * 0.028, 0.61, s * 0.309).box(0.04, 0.011, 0.006, BLACK, -0.8 + s * 0.02, 0.632, s * 0.309).box(0.011, 0.05, 0.006, BLACK, -0.8 + s * 0.022, 0.607, s * 0.309, 0, 0, -s * 0.35)
  }
  p.box(0.025, 0.62, 0.58, RED, -0.55, 0.76, 0).box(0.5, 0.03, 0.56, BLACK, -0.8, 0.46, 0)
  await breathe()
  {
    const roof = new THREE.Shape()
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16 - 0.5) * 1.12
      roof[i ? "lineTo" : "moveTo"](Math.sin(a) * 0.62, Math.cos(a) * 0.62 - 0.52)
    }
    for (let i = 16; i >= 0; i--) {
      const a = (i / 16 - 0.5) * 1.12
      roof.lineTo(Math.sin(a) * 0.59, Math.cos(a) * 0.59 - 0.52)
    }
    p.add(new THREE.ExtrudeGeometry(roof, { depth: 0.68, bevelEnabled: false }).translate(0, 0, -0.34).rotateY(Math.PI / 2), BLACK, -0.82, 1.075, 0)
  }
  mesh(p.build(), gloss, loco.group)
  mesh(m.build(), metal, loco.group)
  for (const s of [-1, 1]) {
    const g = mesh(paned(new THREE.BoxGeometry(0.01, 0.13, 0.13), 0), glass, loco.group)
    g.position.set(-0.532, 0.95, s * 0.19)
  }
  for (const x of [-0.38, 0.06, 0.5]) axle(loco, big, drive, x)
  axle(loco, small, 0.115, 0.93)
  // Rods, a quarter turn apart.
  const rods: { side: THREE.Object3D; main: THREE.Object3D; cross: THREE.Object3D; s: number }[] = []
  await breathe()
  for (const s of [-1, 1]) {
    const k = new Kit().box(0.94, 0.036, 0.018, "#d2cfc8")
    for (const x of [-0.44, 0, 0.44]) k.add(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 14).rotateX(Math.PI / 2), "#e2dfd8", x, 0, 0)
    const side = mesh(k.build(), metal, loco.group)
    const main = mesh(new Kit().box(0.56, 0.032, 0.018, "#d2cfc8", 0.28, 0, 0).build(), metal, loco.group)
    const cross = mesh(new Kit().box(0.07, 0.07, 0.04, "#c0bdb6").add(X(new THREE.CylinderGeometry(0.013, 0.013, 0.3, 8)), "#e2dfd8", 0.16, 0, 0).build(), metal, loco.group)
    rods.push({ side, main, cross, s })
  }

  // ---- The tender.
  const tender = car(2.98, 0.68, 0.38)
  await breathe()
  {
    const t = new Kit()
    t.box(1.24, 0.1, 0.5, BLACK, 0, 0.3, 0).add(new RoundedBoxGeometry(1.2, 0.42, 0.6, 3, 0.03), RED, 0, 0.58, 0).box(1.22, 0.02, 0.63, BLACK, 0, 0.36, 0)
    const g = new Kit()
    // Drawbar, fall plate and the water pipes to the engine.
    t.box(0.34, 0.05, 0.1, BLACK, 0.74, 0.3, 0).box(0.26, 0.018, 0.4, "#3a3c40", 0.7, 0.44, 0)
    for (const s of [-1, 1]) t.add(X(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8)), "#22211f", 0.74, 0.33, s * 0.17)
    for (const s of [-1, 1]) {
      g.box(1.04, 0.007, 0.01, GOLD, 0, 0.72, s * 0.302).box(1.04, 0.007, 0.01, GOLD, 0, 0.45, s * 0.302).box(0.007, 0.27, 0.01, GOLD, 0.52, 0.585, s * 0.302).box(0.007, 0.27, 0.01, GOLD, -0.52, 0.585, s * 0.302)
      t.box(1.2, 0.06, 0.02, RED, 0, 0.81, s * 0.29)
      for (const x of [-0.38, 0, 0.38]) t.box(0.1, 0.1, 0.04, BLACK, x, 0.2, s * 0.23)
    }
    let seed = 3
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 90; i++) {
      const x = (rnd() - 0.5) * 1.02
      const z = (rnd() - 0.5) * 0.44
      t.add(new THREE.IcosahedronGeometry(0.035 + rnd() * 0.035, 0), "#0e0e10", x, 0.79 + 0.12 * (1 - (x / 0.55) ** 2) * (1 - (z / 0.27) ** 2) * rnd() + 0.01, z, rnd() * 6, rnd() * 6)
    }
    mesh(t.build(), gloss, tender.group)
    mesh(g.build(), metal, tender.group)
    for (const x of [-0.38, 0, 0.38]) axle(tender, plain, 0.12, x)
  }

  await breathe()
  // ---- Four coaches, crimson and cream.
  const coachBody = (() => {
    const L = 2.3
    const k = new Kit()
    const g = new Kit()
    const w = new Kit()
    k.box(L, 0.07, 0.46, BLACK, 0, 0.3, 0)
    k.add(new RoundedBoxGeometry(L, 0.24, 0.6, 3, 0.02), RED, 0, 0.44, 0)
    k.box(L * 0.997, 0.36, 0.585, CREAM, 0, 0.7, 0)
    // Roof: a shallow arch with a clerestory line of ventilators.
    const roof = new THREE.Shape()
    roof.moveTo(-0.325, 0)
    roof.bezierCurveTo(-0.31, 0.11, -0.16, 0.15, 0, 0.15)
    roof.bezierCurveTo(0.16, 0.15, 0.31, 0.11, 0.325, 0)
    roof.closePath()
    k.add(new THREE.ExtrudeGeometry(roof, { depth: L + 0.05, bevelEnabled: false, curveSegments: 16 }).translate(0, 0, -(L + 0.05) / 2).rotateY(Math.PI / 2), "#6d6a66", 0, 0.875, 0)
    for (let i = 0; i < 6; i++) k.add(X(new THREE.CylinderGeometry(0.03, 0.03, 0.07, 10)), "#55524f", (i - 2.5) * 0.36, 1.035, 0)
    for (const s of [-1, 1]) {
      g.box(L, 0.007, 0.012, GOLD, 0, 0.557, s * 0.299).box(L, 0.007, 0.012, GOLD, 0, 0.35, s * 0.301)
      for (let i = 0; i < 7; i++) {
        const x = (i - 3) * 0.285
        w.box(0.19, 0.19, 0.014, "#ffffff", x, 0.715, s * 0.293)
        k.box(0.205, 0.012, 0.022, "#7a2a1c", x, 0.815, s * 0.294).box(0.205, 0.012, 0.022, "#7a2a1c", x, 0.615, s * 0.294)
        for (const e of [-1, 1]) k.box(0.012, 0.2, 0.022, "#7a2a1c", x + e * 0.1, 0.715, s * 0.294)
      }
      for (const e of [-1, 1]) {
        k.box(0.13, 0.5, 0.012, "#8a0f17", e * 1.06, 0.6, s * 0.298)
        w.box(0.075, 0.16, 0.016, "#ffffff", e * 1.06, 0.725, s * 0.299)
        g.box(0.01, 0.12, 0.03, GOLD, e * 0.985, 0.6, s * 0.303)
      }
      k.box(1.9, 0.025, 0.05, BLACK, 0, 0.17, s * 0.27)
    }
    for (const e of [-1, 1]) {
      k.box(0.1, 0.52, 0.3, "#22211f", e * (L / 2 + 0.04), 0.61, 0)
      k.box(0.55, 0.08, 0.04, BLACK, e * 0.72, 0.2, 0.225).box(0.55, 0.08, 0.04, BLACK, e * 0.72, 0.2, -0.225)
      for (const s of [-1, 1]) g.add(X(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 16)), "#8e8a83", e * (L / 2 + 0.04), 0.33, s * 0.19)
    }
    return { paint: k.build(), brass: g.build(), panes: paned(w.build(), 0.715) }
  })()
  let end = 3.76
  await breathe()
  for (let i = 0; i < 4; i++) {
    const c = car(end + 1.22, 1.22, 0.72)
    mesh(coachBody.paint, gloss, c.group)
    mesh(coachBody.brass, metal, c.group)
    mesh(coachBody.panes, glass, c.group)
    for (const x of [-0.87, -0.57, 0.57, 0.87]) axle(c, plain, 0.12, x)
    end += 2.46
  }

  return {
    cars,
    length: end,
    drive,
    chimney: new THREE.Vector3(0.97, 1.16, 0),
    whistle: new THREE.Vector3(-0.22, 1.02, 0),
    rods(angle) {
      for (const r of rods) {
        const a = -angle + (r.s > 0 ? Math.PI / 2 : 0)
        const px = Math.cos(a) * 0.1
        const py = Math.sin(a) * 0.1
        const y = RAIL + drive
        r.side.position.set(0.06 + px, y + py, r.s * 0.215)
        const reach = Math.sqrt(0.56 * 0.56 - (0.29 - y - py) ** 2)
        const cx = 0.06 + px + reach
        r.main.position.set(0.06 + px, y + py, r.s * 0.24)
        r.main.rotation.z = Math.atan2(0.29 - y - py, reach)
        r.cross.position.set(cx, 0.29, r.s * 0.24)
      }
    },
    meshes,
    dispose() {
      for (const x of mats) x.dispose()
    },
  }
}

import * as THREE from "three"
import { mergeGeometries, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { breathe } from "@/lib/breathe"
import { INK, INSERTS, MAP, plastics } from "./art"
import { FIELD as LACQUER, skin, type Shared } from "./look"
import type { createPlay } from "./play"
import { ARCH, BALL, BUMPERS, CHERRIES, FIELD, FLIP, INLANE, LANES, layout, LOLLIES, LOLLY_TURN, PULL, RAMP, REST, SLINGS, type Vec } from "./table"

type Play = ReturnType<typeof createPlay>
type Geo = THREE.BufferGeometry
const TAU = Math.PI * 2
const V = (x: number, y: number, h: number) => new THREE.Vector3(x, h, -y)

/** Everything of one stuff, in one mesh. */
class Heap {
  geos: Geo[] = []
  add(g: Geo, ink = "#ffffff") {
    const c = new THREE.Color(ink), n = g.attributes.position.count, a = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3)
    g = g.index ? g : withIndex(g)
    g.setAttribute("color", new THREE.BufferAttribute(a, 3))
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k)
    this.geos.push(g)
    return g
  }
  merge() {
    const g = mergeGeometries(this.geos)!
    for (const o of this.geos) o.dispose()
    return g
  }
}
const withIndex = (g: Geo) => {
  g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
  return g
}

/** Turned on a lathe: pairs of radius and height. */
const turned = (pts: readonly (readonly [number, number])[], at: Vec, seg = 24) => {
  // Lathes face outwards when the outline climbs.
  if (pts[0][1] > pts[pts.length - 1][1]) pts = [...pts].reverse()
  const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg)
  return g.translate(at[0], 0, -at[1])
}
const wire = (pts: THREE.Vector3[], r: number, seg: number, closed = false, sides = 8) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, closed, "centripetal"), seg, r, sides, closed)
const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, sides = 10) => {
  const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), sides)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()))
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)
}
const shapeOf = (pts: readonly Vec[]) => new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])))
/** A flat outline on the table, given a thickness. */
const slab = (pts: readonly Vec[], from: number, thick: number, bevel = 0.08, soft = 2) => {
  const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: Math.max(0.01, thick - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: soft, curveSegments: 6 })
  g.rotateX(-Math.PI / 2)
  return g.translate(0, from + bevel, 0)
}
const block = (w: number, h: number, d: number, r = 0.2) => {
  const s = new THREE.Shape()
  const [x, y] = [w / 2, h / 2]
  s.moveTo(-x + r, -y).lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r).lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y).lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r).lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y)
  const g = new THREE.ExtrudeGeometry(s, { depth: d - r, bevelEnabled: true, bevelSize: r / 2, bevelThickness: r / 2, bevelOffset: -r / 2, bevelSegments: 2, curveSegments: 4 })
  return g.translate(0, 0, -(d - r) / 2)
}
/** A rubber ring stretched round posts: arcs at the corners, straight between. */
const band = (pts: readonly Vec[], out: number, h: number, r: number) => {
  const line: THREE.Vector3[] = []
  const n = pts.length, area = pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % n][1] - p[1] * pts[(i + 1) % n][0], 0), s = Math.sign(area)
  pts.forEach((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]
    const a0 = Math.atan2(-(p[0] - a[0]) * s, (p[1] - a[1]) * s)
    let a1 = Math.atan2(-(b[0] - p[0]) * s, (b[1] - p[1]) * s)
    while ((a1 - a0) * s < 0) a1 += TAU * s
    for (let k = 0; k <= 6; k++) {
      const t = a0 + ((a1 - a0) * k) / 6
      line.push(V(p[0] + Math.cos(t) * out, p[1] + Math.sin(t) * out, h))
    }
    const t = a1
    for (let k = 1; k < 8; k++) line.push(V(p[0] + Math.cos(t) * out + ((b[0] - p[0]) * k) / 8, p[1] + Math.sin(t) * out + ((b[1] - p[1]) * k) / 8, h))
  })
  return wire(line, r, line.length * 2, true, 8)
}

/** A leaf with a fold down the middle and a droop to its tip. */
const leafGeo = (turn: number) => {
  const g = new THREE.PlaneGeometry(2.7, 1, 14, 6), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / 2.7 + 0.5, w = p.getY(i) * 1.5 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(Math.max(0, t), 0.8))), 0.8)
    p.setXYZ(i, t * 2.7, Math.abs(w) * 0.45 + 0.5 * Math.sin(t * 2.4) - 0.35 * t * t, -w)
  }
  g.computeVertexNormals()
  return g.rotateY(turn)
}

export async function buildTable(u: Shared, play: Play) {
  const steel = new Heap(), paint = new Heap(), rubber = new Heap(), clear = new Heap(), low = new Heap(), lowSteel = new Heap()
  const { posts } = layout()

  // Screws, everywhere something is held by one.
  const screw = (x: number, y: number, h: number, r = 0.42) => {
    steel.add(turned([[0, h + r * 0.55], [r * 0.5, h + r * 0.5], [r * 0.85, h + r * 0.28], [r, h]], [x, y], 14))
  }
  /** A post: a coloured star-shaped pillar with a ring of rubber round its waist. */
  const post = (x: number, y: number, r: number, ink: string, high = 3.2, ring = true) => {
    const s: Vec[] = Array.from({ length: 48 }, (_, i) => {
      const a = (i / 48) * TAU, q = r * (0.62 + 0.07 * Math.cos(a * 6))
      return [x + Math.cos(a) * q, y + Math.sin(a) * q]
    })
    clear.add(slab(s, 0, high, 0.06), ink)
    clear.add(turned([[r * 0.95, 0], [r * 0.95, 0.25], [r * 0.62, 0.42]], [x, y], 20), ink)
    if (ring) rubber.add(new THREE.TorusGeometry(r - 0.28, 0.3, 10, 28).rotateX(Math.PI / 2).translate(x, 1.35, -y), INK.cream)
    screw(x, y, high)
  }
  for (const p of posts) if (!p.part) post(p.at[0], p.at[1], p.r, INK.red)

  // The kicking triangles at the bottom.
  SLINGS.forEach((t) => {
    for (const p of t) post(p[0], p[1], 0.75, INK.red, 3.2, false)
    rubber.add(band(t, 0.45, 1.35, 0.26), INK.cream)
    rubber.add(band(t, 0.42, 2.35, 0.2), INK.cream)
  })

  // The flippers turn in steel bushings.
  for (const s of [-1, 1]) steel.add(turned([[1.5, 0], [1.5, 0.08], [1.3, 0.13], [0.5, 0.13]], [s * FLIP.x, FLIP.y], 32))

  // Cherries: a red bull's eye in a chrome ring on a stalk.
  CHERRIES.forEach((c, i) => {
    paint.add(turned([[0, 3.6], [0.55, 3.5], [1.1, 3.1], [1.5, 2.35], [1.55, 1.6], [1.3, 0.8], [0.8, 0.3], [0.55, 0]], [c.x, c.y], 28), INK.red)
    steel.add(wire([V(c.x, c.y, 3.45), V(c.x - 0.12, c.y + 0.2, 4.3), V(c.x + 0.12, c.y + 0.7, 5.2), V(c.x + 0.8, c.y + 1.4, 5.8)], 0.085, 20))
    paint.add(leafGeo(i ? 0.5 : 0.9).translate(c.x + 0.75, 5.75, -c.y - 1.35), i ? "#5fa83c" : INK.leaf)
    steel.add(turned([[1.1, 0], [1.1, 0.14], [0.7, 0.3]], [c.x, c.y], 24))
  })
  await breathe()

  // Lanes at the top: short guides with rounded ends.
  LANES.x.forEach((x) => {
    const pts: Vec[] = []
    for (let k = 0; k <= 8; k++) pts.push([x + 0.42 * Math.cos(Math.PI + (k / 8) * Math.PI), LANES.y0 + 0.42 * Math.sin(Math.PI + (k / 8) * Math.PI)])
    for (let k = 0; k <= 8; k++) pts.push([x + 0.42 * Math.cos((k / 8) * Math.PI), LANES.y1 + 0.42 * Math.sin((k / 8) * Math.PI)])
    clear.add(slab(pts, 0, 2.5, 0.08), INK.red)
    screw(x, LANES.y0 + 0.9, 2.5, 0.32)
    screw(x, LANES.y1 - 0.9, 2.5, 0.32)
  })
  // Wire loops that the ball runs over.
  for (let i = 0; i < 4; i++) {
    const x = (LANES.x[i] + LANES.x[i + 1]) / 2
    steel.add(wire([V(x, 88.3, -0.2), V(x, 88.4, 0.22), V(x, 89.5, 0.42), V(x, 90.6, 0.22), V(x, 90.7, -0.2)], 0.07, 16, false, 6))
  }
  for (const x of [-18.9, 18.9, -23.1, 23.1]) steel.add(wire([V(x, 24.3, -0.2), V(x, 24.4, 0.22), V(x, 25.4, 0.42), V(x, 26.4, 0.22), V(x, 26.5, -0.2)], 0.07, 16, false, 6))

  // Guides: strips of steel on edge, and wire.
  const strip = (a: Vec, b: Vec, high: number, r = 0.16) => {
    const d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]), n = [(-d[1] / l) * r, (d[0] / l) * r]
    steel.add(slab([[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], 0, high, 0.03))
  }
  for (const w of layout().walls) if (w.stuff === "steel" && w.part !== "gate" && !(w.a[1] === LANES.y0) && Math.abs(w.a[0]) !== INLANE.x) strip(w.a, w.b, 2.7, w.r)
  for (const s of [-1, 1]) {
    const e = INLANE.end
    for (const h of [0.9, 1.9]) steel.add(wire([V(s * INLANE.x, INLANE.top, h), V(s * INLANE.x, INLANE.y + 1.2, h), V(s * (INLANE.x - 0.35), INLANE.y + 0.1, h), V(s * (INLANE.x - 1.6), INLANE.y - 1.6 * INLANE.slope, h), V(s * (e[0] + 3), e[1] + 3 * INLANE.slope, h), V(s * e[0], e[1], h)], 0.16, 40))
    for (const [x, y] of [[INLANE.x, INLANE.top], [INLANE.x, INLANE.y + 0.8], [16.2, INLANE.y - (INLANE.x - 16.2) * INLANE.slope], [e[0] + 0.5, e[1] + 0.5 * INLANE.slope]]) steel.add(rod(V(s * x, y, 0), V(s * x, y, 1.95), 0.16, 8))
  }
  // The arch, with a lip.
  {
    const pts: Vec[] = [], back: Vec[] = []
    for (let k = 0; k <= 64; k++) {
      const a = (k / 64) * Math.PI
      pts.push([ARCH.x + Math.cos(a) * (ARCH.r - 0.02), ARCH.y + Math.sin(a) * (ARCH.r - 0.02)])
      back.unshift([ARCH.x + Math.cos(a) * (ARCH.r + 0.18), ARCH.y + Math.sin(a) * (ARCH.r + 0.18)])
    }
    steel.add(slab([...pts, ...back], 0, 5.1, 0.02))
  }
  await breathe()

  // Printed plastics on their pillars, with a bright cut edge.
  const print = new Heap()
  const sheets = plastics()
  for (const s of sheets) {
    const g = slab(s.at, s.high, s.look === "apron" ? 0.3 : 0.32, 0.04)
    print.add(g)
    for (const p of s.pillars) {
      steel.add(rod(V(p[0], p[1], s.high - 0.6), V(p[0], p[1], s.high + 0.2), 0.3, 8))
      screw(p[0], p[1], s.high + 0.32, 0.5)
    }
  }
  for (const x of [-22.6, 22.6]) screw(x, 12.6, 3.7, 0.4)
  // The cards are pinned at their corners.
  for (const x of [-17, 17]) for (const i of [-1, 1]) for (const j of [-1, 1]) screw(x + i * 4.75, 3.6 + j * 2.9, 3.7, 0.2)
  // The apron stands on a lip of its own.
  low.add(slab([[-24.9, -4.8], [24.9, -4.8], [24.9, 15.2], [22.5, 15.2], [8.8, 4.6], [-8.8, 4.6], [-22.5, 15.2], [-24.9, 15.2]], 0, 3.38, 0), INK.wine)

  // Its near edge is shod with steel, down to the slot the ball falls into.
  {
    const e: Vec[] = [[-24.8, 15.35], [-22.45, 15.35], [-8.75, 4.75], [8.75, 4.75], [22.45, 15.35], [24.8, 15.35]]
    for (let i = 0; i < 5; i++) strip(e[i], e[i + 1], 3.95, 0.2)
  }

  // The way up: a clear chute, then wire. Its walls are low at both ends.
  const wall = (k: number) => 0.55 + 0.45 * Math.min(1, k * 4) - 0.62 * THREE.MathUtils.smoothstep(k, 0.72, 1)
  const T = play.ramp.points.map((p) => new THREE.Vector3(p[0], p[2], -p[1])), turnAt = 47
  const sideAt = (i: number) => {
    const a = T[Math.max(0, i - 1)], b = T[Math.min(T.length - 1, i + 1)], d = b.clone().sub(a)
    return new THREE.Vector3(-d.z, 0, d.x).normalize()
  }
  {
    const pos: number[] = [], idx: number[] = [], uv: number[] = []
    const cut: readonly Vec[] = [[-RAMP.half, 2.2], [-RAMP.half, -1.0], [-RAMP.half + 0.35, -1.36], [RAMP.half - 0.35, -1.36], [RAMP.half, -1.0], [RAMP.half, 2.2]]
    for (let i = 0; i <= turnAt; i++) {
      const s = sideAt(i), k = i / turnAt, narrow = 1 - 0.28 * THREE.MathUtils.smoothstep(k, 0.55, 1)
      cut.forEach(([x, y], j) => {
        const p = T[i].clone().addScaledVector(s, x * narrow)
        pos.push(p.x, Math.max(0.03, p.y + (y > 0 ? y * wall(k) : y)), p.z)
        uv.push(j, k)
        if (i < turnAt && j < cut.length - 1) {
          const a = i * cut.length + j, b = a + cut.length
          idx.push(a, a + 1, b, b, a + 1, b + 1)
        }
      })
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    var chute = g
    // A band of steel where the wire takes over.
    {
      const line: THREE.Vector3[] = [], s = sideAt(turnAt - 1)
      for (const [x, y] of [[-1.98, 1.0], [-1.98, -0.9], [-1.7, -1.42], [1.7, -1.42], [1.98, -0.9], [1.98, 1.0]]) line.push(T[turnAt - 1].clone().addScaledVector(s, x).add(new THREE.Vector3(0, y, 0)))
      steel.add(wire(line, 0.24, 40))
    }
    // Its lips are the wire's own two side rails, run all the way down.
    for (const s of [-1, 1]) {
      const line: THREE.Vector3[] = []
      for (let i = 0; i < T.length; i += 3) {
        const k = Math.min(1, i / turnAt), narrow = 1 - 0.28 * THREE.MathUtils.smoothstep(k, 0.55, 1), on = THREE.MathUtils.smoothstep(i, turnAt, turnAt + 9)
        const p = T[i].clone().addScaledVector(sideAt(i), s * THREE.MathUtils.lerp(RAMP.half * narrow, 1.72, on))
        p.y += THREE.MathUtils.lerp(2.2 * wall(k), 0.1, on)
        line.push(p)
      }
      steel.add(wire(line, 0.15, line.length * 5))
    }
    // Struts from the lips down to the wood, and round under the floor higher up.
    for (const i of [0, 12, 26])
      for (const s of [-1, 1]) {
        const k = i / turnAt, narrow = 1 - 0.28 * THREE.MathUtils.smoothstep(k, 0.55, 1), p = T[i].clone().addScaledVector(sideAt(i), s * (RAMP.half * narrow + 0.12))
        steel.add(rod(new THREE.Vector3(p.x, 0, p.z), p.clone().add(new THREE.Vector3(0, 2.2 * wall(k), 0)), 0.17, 8))
        steel.add(turned([[0.55, 0], [0.55, 0.12], [0.2, 0.22]], [p.x, -p.z], 14))
      }
    // The flap of sprung steel a ball climbs first.
    const [mx, my] = RAMP.mouth
    steel.add(slab([[mx - 2.3, my - 0.7], [mx + 2.3, my - 0.7], [mx + 2.6, my + 1.6], [mx - 2.4, my + 1.6]], 0.0, 0.07, 0.02))
    for (const x of [-1.6, 0, 1.6]) screw(mx + x, my + 0.9, 0.08, 0.26)
  }
  {
    const from = turnAt - 6, N = T.length - 1
    const lane = (side: number, up: number, r: number, wide = 1) => {
      const line: THREE.Vector3[] = []
      for (let i = from; i <= N; i += 4) line.push(T[i].clone().addScaledVector(sideAt(i), side * wide).add(new THREE.Vector3(0, up, 0)))
      steel.add(wire(line, r, line.length * 6))
    }
    lane(-0.85, -1.22, 0.17)
    lane(0.85, -1.22, 0.17)
    // Where they start they are welded to a bar across the chute's floor.
    {
      const p = T[from].clone().add(new THREE.Vector3(0, -1.22, 0)), s = sideAt(from)
      steel.add(rod(p.clone().addScaledVector(s, -1.9), p.clone().addScaledVector(s, 1.9), 0.2, 10))
    }
    for (let i = turnAt + 8; i <= N - 5; i += 7) {
      const s = sideAt(i), line: THREE.Vector3[] = []
      for (let k = 0; k <= 10; k++) {
        const a = Math.PI + (k / 10) * Math.PI
        line.push(T[i].clone().addScaledVector(s, Math.cos(a) * 1.87).add(new THREE.Vector3(0, 0.1 + Math.sin(a) * 1.6, 0)))
      }
      steel.add(wire(line, 0.13, 14, false, 7))
    }
    // Two legs stand on the guides at the top, clear of the lanes.
    for (const x of [LANES.x[0], LANES.x[4]]) {
      let near = T[60]
      for (let i = 60; i < 125; i++) if (Math.abs(T[i].x - x) < Math.abs(near.x - x)) near = T[i]
      const foot = V(x, LANES.y0 + 0.5, 2.4)
      steel.add(wire([foot, foot.clone().add(new THREE.Vector3(0, 1.6, 0)), near.clone().add(new THREE.Vector3(0, -3.4, 0)), near.clone().add(new THREE.Vector3(0, -1.45, 0))], 0.2, 24))
      steel.add(turned([[0.42, 2.45], [0.42, 2.7], [0.25, 2.85]], [x, LANES.y0 + 0.5], 16))
    }
    // The ends of the wires are rounded off.
    for (const [side, up] of [[-0.85, -1.22], [0.85, -1.22], [-1.72, 0.1], [1.72, 0.1]]) {
      const p = T[N].clone().addScaledVector(sideAt(N), side)
      steel.add(new THREE.SphereGeometry(0.27, 12, 10).translate(p.x, p.y + up, p.z))
    }
    // Brackets along the wall.
    for (const [i, dx] of [[128, 1.9], [160, 1.9], [190, 1.9]] as const) {
      const p = T[Math.min(i, N)], s = sideAt(Math.min(i, N)), top = p.clone().add(new THREE.Vector3(0, -1.5, 0)).addScaledVector(s, 0)
      if (dx) {
        // Against the wall there is a bracket instead.
        steel.add(wire([top, new THREE.Vector3(-23.4, top.y - 0.2, top.z), new THREE.Vector3(-25.1, top.y - 0.1, top.z)], 0.15, 12))
        steel.add(rod(new THREE.Vector3(-25.2, top.y - 0.1, top.z), new THREE.Vector3(-24.9, top.y - 0.1, top.z), 0.7, 14))
      } else {
        steel.add(rod(new THREE.Vector3(top.x, 0, top.z), top, 0.2, 10))
        steel.add(turned([[0.75, 0], [0.75, 0.16], [0.3, 0.3]], [top.x, -top.z], 16))
      }
    }
  }
  await breathe()

  // The cabinet. Sides that rise towards the back, rails of chrome, a bar across the front.
  const rise = (y: number) => 6.6 + 0.088 * Math.max(0, y + 6)
  const sideGeo = (x: number, w: number) => {
    const s = new THREE.Shape([[-7, -44], [111, -44], [111, rise(111)], [-7, rise(-7)]].map(([a, b]) => new THREE.Vector2(a, b)))
    const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false })
    g.rotateY(Math.PI / 2)
    return g.translate(x, 0, 0)
  }
  const sides = new Heap()
  for (const [x, w] of [[-27.4, 2.2], [29.8, 2.2]]) sides.add(sideGeo(x, w), INK.red)
  // Between the shooter's lane and the field.
  paint.add(slab([[25.05, 4], [25.0, 76.3], [25.55, 76.3], [25.5, 4]], 0, 1.7, 0.05), INK.cream)
  for (const [x, s] of [[-26.3, 1], [30.9, 1]]) {
    const cut: Vec[] = [[-1.55, -1.6], [-1.55, 0.05], [-1.42, 0.32], [-1.1, 0.52], [-0.6, 0.65], [0, 0.7], [0.6, 0.65], [1.1, 0.52], [1.42, 0.32], [1.55, 0.05], [1.55, -1.6], [1.42, -1.6], [1.42, 0.2], [-1.42, 0.2], [-1.42, -1.6]]
    const g = new THREE.ExtrudeGeometry(shapeOf(cut), { depth: 117.5, bevelEnabled: false, steps: 1 })
    g.rotateY(Math.PI)
    g.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.atan(0.088)))
    g.translate(x * s, rise(-7) + 0.05, 7)
    lowSteel.add(g)
  }
  {
    // The bar you lean on.
    // Rolled from one sheet: a rounded back, a flat top, a rounded front.
    const cut: Vec[] = [[-3.6, -2.4]]
    for (let k = 0; k <= 60; k++) {
      const a = Math.PI * (1 - k / 60), q = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), 0.62)
      cut.push([-0.6 + 3.0 * q(Math.cos(a)), -0.9 + 2.25 * q(Math.sin(a))])
    }
    cut.push([2.4, -2.4])
    const g = new THREE.ExtrudeGeometry(shapeOf(cut), { depth: 62.6, bevelEnabled: true, bevelSize: 0.7, bevelThickness: 0.7, bevelOffset: -0.7, bevelSegments: 8 })
    g.rotateY(-Math.PI / 2)
    lowSteel.add(g.translate(33.6, 6.5, 7.6))
    low.add(block(59.2, 46, 2.4).translate(2.3, -18, 7.2), INK.red)
  }
  // Buttons on the sides.
  for (const [x, d] of [[-27.4, -1], [32, 1]]) {
    lowSteel.add(new THREE.CylinderGeometry(1.7, 1.7, 0.5, 28).rotateZ(Math.PI / 2).translate(x + d * 0.2, 2.2, 1.5))
    low.add(new THREE.CylinderGeometry(1.15, 1.2, 1.2, 28).rotateZ(Math.PI / 2).translate(x + d * 0.6, 2.2, 1.5), INK.cream)
  }
  // The box at the back.
  const HB = 13.5
  low.add(block(66, 58, 17).translate(2.3, HB + 29, -119), INK.red)
  for (const x of [-27.6, 32.2]) low.add(block(3.6, 52, 1.4).translate(x, HB + 27, -110.4), INK.wine)
  for (const y of [HB + 2.0, HB + 53.4]) low.add(block(63.4, 3.6, 1.4).translate(2.3, y, -110.4), INK.wine)
  lowSteel.add(block(57.6, 0.5, 0.6, 0.1).translate(2.3, HB + 3.9, -109.8))
  lowSteel.add(block(57.6, 0.5, 0.6, 0.1).translate(2.3, HB + 51.3, -109.8))
  for (const x of [-26.2, 30.8]) lowSteel.add(block(0.5, 47.6, 0.6, 0.1).translate(x, HB + 27.6, -109.8))
  low.add(block(57.6, 14, 1.6).translate(2.3, 6.4, -109.4), INK.red)
  const glass = new THREE.PlaneGeometry(56.6, 47)
  glass.translate(2.3, HB + 27.6, -109.95)

  await breathe()
  // The bumpers: a skirt, a body, and the slice on top.
  const capGeo = new THREE.LatheGeometry([[3.9, -0.1], [4.3, -0.08], [4.35, 0.08], [4.15, 0.36], [3.5, 0.78], [2.4, 1.22], [1.2, 1.48], [0, 1.55]].map(([a, b]) => new THREE.Vector2(a, b)), 56)
  {
    const p = capGeo.attributes.position, t = capGeo.attributes.uv
    for (let i = 0; i < p.count; i++) t.setXY(i, 0.5 + (p.getX(i) / 4.35) * 0.485, 0.5 - (p.getZ(i) / 4.35) * 0.485)
  }
  const caps = new Heap()
  BUMPERS.forEach((b, i) => {
    const at: Vec = [b.x, b.y]
    paint.add(turned([[3.6, 0], [3.62, 0.35], [3.2, 0.62], [2.5, 0.75], [2.45, 1.5], [2.62, 1.6], [2.62, 1.9], [2.45, 2.0], [2.45, 3.2], [3.1, 3.9], [3.9, 4.1], [3.95, 4.25]], at, 40), INK.cream)
    // The ring that comes down on the ball.
    steel.add(new THREE.TorusGeometry(3.45, 0.24, 10, 48).rotateX(Math.PI / 2).translate(b.x, 2.75, -b.y))
    for (let k = 0; k < 3; k++) steel.add(rod(V(b.x + Math.cos(k * 2.1) * 3.3, b.y + Math.sin(k * 2.1) * 3.3, 2.75), V(b.x + Math.cos(k * 2.1) * 2.7, b.y + Math.sin(k * 2.1) * 2.7, 4.2), 0.13, 8))
    const g = capGeo.clone().translate(b.x, 4.25, -b.y), t = g.attributes.uv
    for (let k = 0; k < t.count; k++) t.setXY(k, (t.getX(k) + i) / 4, (t.getY(k) + 1) / 2)
    caps.add(g)
    for (const a of [0.9, 0.9 + Math.PI]) screw(b.x + Math.cos(a) * 2.9, b.y + Math.sin(a) * 2.9, 5.26, 0.3)
  })

  const tex = (map: THREE.Texture | null, o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ map, ...o })
  const M = {
    field: skin(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 }), u, { ...LACQUER }),
    steel: skin(new THREE.MeshStandardMaterial({ color: "#e9eaec", roughness: 0.13, metalness: 1, vertexColors: true, envMapIntensity: 0.95 }), u, { trace: true }),
    // Brushed along its length, and rubbed bright by forty years of palms.
    satin: skin(new THREE.MeshStandardMaterial({ color: "#dfe5ec", roughness: 0.2, metalness: 1, vertexColors: true, envMapIntensity: 1.25 }), u, {
      trace: true,
      detail: /* glsl */ `
      {
        bool bar = vWPos.z > 5.0; vec2 q = bar ? vWPos.zx : vWPos.xz;
        float w = fwidth(q.x) * 30.0, g = 0.0;
        for (int i = 0; i < 3; i++) { float k = q.x * (17.0 + 19.0 * float(i)), n = floor(k), t = smoothstep(0.0, 1.0, fract(k)); g += mix(fract(sin(n * 12.99) * 437.5), fract(sin((n + 1.0) * 12.99) * 437.5), t) - 0.5; }
        g *= (1.0 - smoothstep(0.4, 2.0, w));
        roughnessFactor = clamp(roughnessFactor + g * 0.07 + 0.04 * sin(q.y * 0.13) * sin(q.x * 1.7 + q.y * 0.05), 0.08, 1.0);
        normal = normalize(normal + (viewMatrix * vec4((bar ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) * g * 0.05, 0.0)).xyz);
        diffuseColor.rgb *= 1.0 + g * 0.10;
      }`,
    }),
    paint: skin(new THREE.MeshStandardMaterial({ roughness: 0.24, metalness: 0, vertexColors: true }), u, { trace: true }),
    clear: skin(new THREE.MeshStandardMaterial({ roughness: 0.16, metalness: 0, vertexColors: true }), u, { trace: true, through: 1.6 }),
    rubber: skin(new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0, vertexColors: true }), u),
    print: skin(new THREE.MeshStandardMaterial({ roughness: 0.14, metalness: 0 }), u, {
      trace: true,
      through: 0.55,
      colour: "vec3 own = texture2D(tPrint, mapAt(vWPos)).rgb; diffuseColor.rgb = own;",
      // Sheet acrylic pipes light to where it was sawn.
      detail: "if (inverseTransformDirection(normal, viewMatrix).y < 0.6) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.72), 0.55); totalEmissiveRadiance += vec3(0.22, 0.16, 0.13); }",
    }),
    caps: skin(tex(null, { roughness: 0.12, metalness: 0 }), u, {
      trace: true,
      detail: `{ int k = int((vMapUv.x) * 4.0); float l = uLit[${INSERTS.length} + min(k, 2)]; vec2 c = vec2(fract(vMapUv.x * 4.0), fract(vMapUv.y * 2.0)) - 0.5;
        float core = exp(-dot(c, c) * 11.0); vec3 deep = pow(diffuseColor.rgb, vec3(1.5)); diffuseColor.rgb *= 0.55; totalEmissiveRadiance += deep * (0.35 + l * (1.0 + 2.4 * core)); }`,
    }),
    pops: skin(tex(null, { roughness: 0.18, metalness: 0 }), u, { trace: true, through: 0.8 }),
    sides: skin(new THREE.MeshStandardMaterial({ roughness: 0.26, metalness: 0, vertexColors: true }), u, {
      trace: true,
      pars: "uniform sampler2D tSide;",
      colour: /* glsl */ `
      {
        float up = vWPos.y - (6.6 + 0.088 * max(0.0, -vWPos.z + 6.0));
        if (vWPos.x > -25.3 && vWPos.x < 29.9 && vWPos.z < 5.5 && vWPos.z > -108.5) {
          // Inside: deeper, with a cream line and a thin yellow one under it.
          diffuseColor.rgb = mix(vec3(0.17, 0.008, 0.020), vec3(0.50, 0.016, 0.026), smoothstep(-14.0, 1.0, up));
          float w = fwidth(up);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.66), 1.0 - smoothstep(0.32, 0.32 + w, abs(up + 2.6)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.53, 0.03), 1.0 - smoothstep(0.12, 0.12 + w, abs(up + 3.7)));
        } else if (vWPos.x < -27.3 && vWPos.z > -110.0) {
          vec2 q = vec2((vWPos.z + 112.0) / 92.0, (up + 41.0) / 40.0);
          if (q.y > 0.0 && q.y < 1.0) diffuseColor.rgb = textureGrad(tSide, vec2(0.5 + fract(q.x) * 0.5, q.y * 0.5), dFdx(q) * 0.5, dFdy(q) * 0.5).rgb;
        } else if (vWPos.z > 8.0) {
          // The front: the same two lines round the corner, and half a slice of lime.
          vec2 q = (vWPos.xy - vec2(16.5, -22.5)) / 8.5;
          if (dot(q, q) < 1.0) diffuseColor.rgb = textureGrad(tSide, vec2(0.375, 0.75) + q * vec2(0.121, 0.242), dFdx(q) * 0.12, dFdy(q) * 0.24).rgb;
          float w = fwidth(vWPos.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.66), 1.0 - smoothstep(0.7, 0.7 + w, abs(vWPos.y + 3.2)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.53, 0.03), 1.0 - smoothstep(0.22, 0.22 + w, abs(vWPos.y + 4.9)));
        }
      }`,
    }),
    ball: skin(new THREE.MeshStandardMaterial({ color: "#f4f5f7", roughness: 0.035, metalness: 1 }), u, { trace: true, defines: { SEES_PRINT: 1 } }),
    ghost: skin(new THREE.MeshStandardMaterial({ color: "#c3c5ca", roughness: 0.3, metalness: 1, transparent: true, opacity: 0.4, depthWrite: false }), u, { trace: true, last: "diffuseColor.a *= pow(1.0 - smoothstep(1.3, 5.2, length(vWPos - uBall)), 1.5);" }),
    chute: skin(new THREE.MeshStandardMaterial({ color: INK.sun, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }), u, {
      through: 0.8,
      last: "{ float e = pow(1.0 - abs(dot(normalize(cameraPosition - vWPos), inverseTransformDirection(normal, viewMatrix))), 3.0); diffuseColor.a = mix(0.55, 0.96, e); }",
    }),
    glass: skin(tex(null, { roughness: 0.06, metalness: 0 }), u, {
      colour: /* glsl */ `
      vec3 lit = diffuseColor.rgb; vec2 g = vec2((vWPos.x - 2.3) / 56.6 * 60.0, (vWPos.y - ${(HB + 27.6 - 23.5).toFixed(2)}) / 47.0 * 46.0);
      float reel = 0.0;
      if (g.x > -13.8 && g.x < 13.8 && g.y > 1.0 && g.y < 7.2) {
        float k = (g.x + 13.8) / 4.6; int i = int(k); float y = (g.y - 4.1) / 3.1;
        float a = asin(clamp(y, -1.0, 1.0));
        float at = uScore[i] + 0.5 + a * 0.80;
        lit = texture2D(tDigits, vec2(fract(k), at / 10.0)).rgb * cos(a) * smoothstep(0.0, 0.03, fract(k)) * smoothstep(1.0, 0.97, fract(k));
        reel = 1.0;
      }
      diffuseColor.rgb = lit * 0.25;`,
      detail: `{ float d = length(vec2(g.x * 0.8, g.y - 18.0)); totalEmissiveRadiance += lit * mix(0.95 + 0.55 * exp(-d * d * 0.004) + 0.10 * sin(g.x * 0.5) , 0.75, reel) * (0.55 + 0.6 * uLit[${INSERTS.length + 3}]); }`,
    }),
  }

  const above = new THREE.Group(), below = new THREE.Group()
  const put = (g: Geo, m: THREE.Material, to = above, cast = true) => {
    const mesh = new THREE.Mesh(g, m)
    mesh.castShadow = cast
    mesh.receiveShadow = true
    to.add(mesh)
    return mesh
  }
  const board = new THREE.PlaneGeometry(FIELD.lane + 25.4, 113).rotateX(-Math.PI / 2).translate((FIELD.lane - 25.2) / 2, 0, -51.5)
  const field = put(board, M.field, below, false)
  put(steel.merge(), M.steel)
  await breathe()
  put(paint.merge(), M.paint)
  put(clear.merge(), M.clear)
  put(rubber.merge(), M.rubber)
  await breathe()
  put(print.merge(), M.print)
  const lids = put(caps.merge(), M.caps)
  put(sides.merge(), M.sides, below)
  put(low.merge(), M.sides, below)
  put(lowSteel.merge(), M.satin, below)
  put(glass, M.glass, below, false)
  put(chute, M.chute, above, false).renderOrder = 5

  // What moves.
  const ball = put(new THREE.SphereGeometry(BALL, 48, 32), M.ball)
  const flips = play.flippers.map((f) => {
    const g = new THREE.Group()
    const outline = (r0: number, r1: number): Vec[] => {
      const lean = Math.asin((r0 - r1) / FLIP.len), out: Vec[] = []
      for (let k = 0; k <= 40; k++) {
        const a = Math.PI / 2 - lean + (k / 40) * (Math.PI + 2 * lean)
        out.push([Math.cos(a) * r0, Math.sin(a) * r0])
      }
      for (let k = 0; k <= 28; k++) {
        const a = -Math.PI / 2 + lean + (k / 28) * (Math.PI - 2 * lean)
        out.push([FLIP.len + Math.cos(a) * r1, Math.sin(a) * r1])
      }
      return out
    }
    const heap = new Heap(), red = new Heap()
    heap.add(toCreasedNormals(slab(outline(FLIP.r0 - 0.3, FLIP.r1 - 0.28), 0.14, 2.66, 0.16, 5), 0.7), INK.cream)
    heap.add(turned([[0, 3.2], [0.55, 3.2], [0.7, 3.05], [0.72, 2.7]], [0, 0], 24), INK.red)
    // A leaf let into the top of it.
    heap.add(slab(Array.from({ length: 48 }, (_, k): Vec => {
      const t = k < 24 ? k / 24 : 2 - k / 24
      return [1.7 + t * 4.6, (k < 24 ? 1 : -1) * 0.5 * Math.pow(Math.sin(Math.PI * Math.pow(t, 0.75)), 0.9)]
    }), 2.74, 0.1, 0.03), INK.leaf)
    red.add(toCreasedNormals(slab(outline(FLIP.r0, FLIP.r1), 0.5, 1.75, 0.34, 6), 0.7), INK.red)
    put(heap.merge(), M.paint, g as THREE.Group)
    put(red.merge(), M.rubber, g as THREE.Group)
    g.position.set(f.side * FLIP.x, 0, -FLIP.y)
    above.add(g)
    return g
  })
  // A lolly: rounded top, stick, its flavour on the front.
  const pops = LOLLIES.map((l, i) => {
    const g = new THREE.Group(), w = l.w / 2 - 0.08
    const s = new THREE.Shape()
    s.moveTo(-w, 0.5).lineTo(-w, 3.0).absarc(0, 3.0, w, Math.PI, 0, true).lineTo(w, 0.5).quadraticCurveTo(w, 0.2, w - 0.3, 0.2).lineTo(-w + 0.3, 0.2).quadraticCurveTo(-w, 0.2, -w, 0.5)
    const geo = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelOffset: -0.16, bevelSegments: 3, curveSegments: 14 })
    const p = geo.attributes.position, t = geo.attributes.uv
    for (let k = 0; k < p.count; k++) t.setXY(k, (i + 0.5 + (p.getX(k) / (w * 2)) * 0.9) / 8, (p.getY(k) / 4.7) * 0.49)
    geo.translate(0, 0, -0.17)
    const lolly = new Heap()
    lolly.add(geo)
    put(lolly.merge(), M.pops, g)
    // It faces right, and a little down the table.
    g.rotation.y = Math.PI / 2 - LOLLY_TURN
    g.position.set(l.x, 0, -l.y)
    above.add(g)
    return g
  })
  // The plunger: a rod with a spring round it.
  const plunger = new THREE.Group()
  {
    const h = new Heap()
    h.add(rod(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 24), 0.3, 12))
    h.add(new THREE.CylinderGeometry(0.62, 0.62, 0.7, 20).rotateX(Math.PI / 2))
    put(h.merge(), M.steel, plunger)
    above.add(plunger)
  }
  const LONG = REST - BALL + 2.4
  const springLine = (n: number) => Array.from({ length: n * 10 + 1 }, (_, i) => new THREE.Vector3(Math.cos((i / 10) * TAU) * 0.62, Math.sin((i / 10) * TAU) * 0.62, (i / (n * 10)) * LONG))
  const coil = new Heap()
  coil.add(wire(springLine(20), 0.11, 400, false, 6))
  // At four metres a second it is not in one place for a whole frame.
  const ghost = put(ball.geometry, M.ghost, above, false)
  ghost.renderOrder = 4
  const spring = put(coil.merge(), M.steel)

  return {
    above,
    below,
    field,
    materials: Object.values(M),
    lids,
    /** Everything put where the game says it is. */
    place(b: THREE.Vector3, roll: THREE.Quaternion, angles: readonly number[], gone: boolean) {
      ball.visible = !gone
      ball.position.copy(b)
      ball.quaternion.copy(roll)
      u.uBall.value.set(b.x, gone ? -60 : b.y, b.z)
      flips.forEach((g, i) => (g.rotation.y = i ? Math.PI - angles[i] : angles[i]))
      pops.forEach((g, i) => (g.position.y = -4.55 * play.lollies[i].gone))
      const end = REST - BALL - play.plunger.pull * PULL
      plunger.position.set(27.4, BALL, -end + 0.35)
      spring.position.set(27.4, BALL, -end + 0.8)
      spring.scale.set(1, 1, (end + 2.4) / LONG)
    },
    smear(from: THREE.Vector3, to: THREE.Vector3, on: boolean) {
      const far = from.distanceTo(to)
      ghost.visible = on && far > 0.8
      ghost.position.lerpVectors(to, from, 0.26)
      ghost.scale.set(1, 1, 1 + (far * 0.26) / BALL).multiplyScalar(0.985)
      if (far > 0.01) ghost.lookAt(to)
      M.ghost.opacity = 0.72 * Math.min(1, (far - 0.8) / 2)
    },
    maps(caps: THREE.Texture, back: THREE.Texture, env: THREE.Texture) {
      // Chrome gets more of the room than paint does, or it goes grey.
      M.steel.envMap = M.ball.envMap = M.ghost.envMap = M.satin.envMap = env
      M.ball.envMapIntensity = 0.62
      M.ghost.envMapIntensity = 0.36
      M.caps.map = M.pops.map = caps
      M.glass.map = back
      u.tSide.value = caps
    },
    dispose() {
      for (const g of [above, below]) g.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
      capGeo.dispose()
      for (const m of Object.values(M)) m.dispose()
    },
  }
}
void MAP

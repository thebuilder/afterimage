import * as THREE from "three"
import { breathe } from "@/lib/breathe"

/**
 * A cherry tree grown from one seed: a flared trunk rooted in the ground that
 * splits into a few wide limbs, each dividing again and again, reaching out
 * from the crown and drooping at the tips the way an old cherry does.
 *
 * Bark is one tapered tube per branch. A child starts inside its parent and
 * leaves along the parent's own direction before it bends away, so limbs peel
 * off one another and no joint shows. Blossom grows the way it does on a real
 * cherry: in bunches on short spurs along the outer branches, every bunch
 * sitting on the bark.
 */

interface Tree {
  readonly bark: THREE.BufferGeometry
  /** Per bunch of flowers: position (x, y, z) and size. */
  readonly flowers: Float32Array
  /** Per bunch: which way it faces, away from the bark. */
  readonly facing: Float32Array
  /** Per bunch: how exposed it is in the crown, 0 deep in shade, 1 in the sun. */
  readonly openness: Float32Array
  readonly count: number
}

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export async function growTree(seed: number, root: THREE.Vector3, maxFlowers: number, sun: THREE.Vector3): Promise<Tree> {
  const r = rng(seed)
  // Blossom draws from its own stream, so tuning it never regrows the tree.
  const rb = rng(seed * 7 + 1)
  const pos: number[] = []
  const idx: number[] = []
  const thick: number[] = []
  const fl: number[] = []
  const fc: number[] = []
  const crown = new THREE.Vector3(root.x - 0.9, root.y + 4.2, root.z)
  const tmp = new THREE.Vector3()
  const side = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)

  const lattice = (x: number, y: number, z: number) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453
    return v - Math.floor(v)
  }
  /** Smooth noise, -1 to 1, for burrs and hollows in the wood. */
  function gnarl(x: number, y: number, z: number) {
    const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z)
    const s = (t: number) => t * t * (3 - 2 * t)
    const u = s(x - i), v = s(y - j), w = s(z - k)
    let n = 0
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = c >> 2
      n += lattice(i + a, j + b, k + d) * (a ? u : 1 - u) * (b ? v : 1 - v) * (d ? w : 1 - w)
    }
    return n * 2 - 1
  }

  /** A tapered limb; `flare` widens the start (the trunk's foot). */
  function tube(curve: THREE.CubicBezierCurve3, r0: number, r1: number, depth: number, flare = 0) {
    const sides = depth === 0 ? 40 : depth < 3 ? 20 : depth < 5 ? 9 : 5
    const segs = depth === 0 ? 30 : depth < 3 ? 22 : depth < 5 ? 9 : 5
    const base = pos.length / 3
    const frames = curve.computeFrenetFrames(segs, false)
    for (let i = 0; i <= segs; i++) {
      const u = i / segs
      const p = curve.getPoint(u)
      const rad = (r0 + (r1 - r0) * u) * (1 + flare * Math.pow(1 - u, 5))
      const N = frames.normals[i]
      const B = frames.binormals[i]
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2
        tmp.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a))
        // Old wood is not round: it swells, hollows and carries burrs, all in
        // the tree's own space, so limbs that part share the same skin.
        let k = 1
        if (depth < 5) {
          const x = p.x + tmp.x * rad, y = p.y + tmp.y * rad, z = p.z + tmp.z * rad
          k += 0.13 * gnarl(x * 2.6, y * 1.7, z * 2.6) + 0.07 * gnarl(x * 7, y * 4, z * 7)
        }
        k += flare * 0.22 * Math.pow(1 - u, 4) * Math.sin(a * 6 + 1)
        pos.push(p.x + tmp.x * rad * k, p.y + tmp.y * rad * k, p.z + tmp.z * rad * k)
        thick.push(rad)
      }
    }
    for (let i = 0; i < segs; i++)
      for (let j = 0; j < sides; j++) {
        const a = base + i * sides + j
        const b = base + i * sides + ((j + 1) % sides)
        // Outward facing: (along, around) winds counter-clockwise seen from outside.
        idx.push(a, b, a + sides, b, b + sides, a + sides)
      }
  }

  /** Blossom spurs along a branch, each a tight bunch of flowers on the bark. */
  function blossom(curve: THREE.CubicBezierCurve3, len: number, r0: number, r1: number, depth: number) {
    const spurs = Math.round(len * (depth >= 6 ? 44 : depth >= 5 ? 34 : depth >= 4 ? 20 : depth === 3 ? 13 : 7))
    for (let s = 0; s < spurs; s++) {
      // On the great limbs they only begin toward the end, thickening as the wood thins.
      const u = depth < 4 ? 1.02 - (depth === 3 ? 0.9 : 0.55) * Math.pow(rb(), 1.7) : 0.10 + 0.92 * Math.pow(rb(), 0.85)
      const q = curve.getPoint(Math.min(u, 1))
      const t = curve.getTangent(Math.min(u, 1))
      const rad = r0 + (r1 - r0) * u
      // A point on the bark, favouring the upper and outer side.
      side.set(rb() - 0.5, rb() * 0.9 - 0.25, rb() - 0.5)
      side.addScaledVector(t, -side.dot(t))
      if (side.lengthSq() < 1e-6) side.set(0, 1, 0)
      side.normalize()
      const off = rad + 0.035 + 0.05 * rb()
      fl.push(q.x + side.x * off, q.y + side.y * off, q.z + side.z * off, 0.60 + 0.75 * rb() * rb() + 0.12 * rb())
      tmp.set(side.x + (rb() - 0.5) * 0.9, side.y + (rb() - 0.5) * 0.9, side.z + (rb() - 0.5) * 0.9).normalize()
      fc.push(tmp.x, tmp.y, tmp.z)
    }
  }

  /**
   * One limb. It leaves along `from`, the way its parent was already going,
   * and bends away to `d`, so where limbs part they peel off one another and
   * no joint shows.
   */
  async function branch(p: THREE.Vector3, from: THREE.Vector3, d: THREE.Vector3, len: number, r0: number, depth: number) {
    await breathe()
    side.set(r() - 0.5, (r() - 0.5) * 0.8, r() - 0.5).multiplyScalar(len * (depth === 0 ? 0.14 : 0.42))
    // A great limb seen end on looks sawn off, so these stay broadside to us.
    if (depth > 0 && depth < 4) side.z *= 0.25
    const c1 = p.clone().addScaledVector(from, len * 0.30)
    const c2 = p.clone().addScaledVector(d, len * 0.62).add(side)
    const end = p.clone().addScaledVector(d, len)
    // Tips hang, limbs lift again at their ends.
    end.y += len * (depth === 0 ? 0 : depth < 3 ? 0.10 : depth < 5 ? 0 : -0.14)
    const curve = new THREE.CubicBezierCurve3(p.clone(), c1, c2, end)
    const r1 = r0 * (depth === 0 ? 0.80 : depth < 4 ? 0.54 : 0.64)
    tube(curve, r0, r1, depth, depth === 0 ? 0.9 : 0)
    if (depth >= 2) blossom(curve, len, r0, r1, depth)
    if (depth >= 7) return

    const tangent = curve.getTangent(1)
    const kids = depth === 0 ? 4 : depth < 3 ? 3 : r() < 0.42 ? 3 : 2
    const spin = r() * 6.28
    for (let c = 0; c < kids; c++) {
      const nd = tangent.clone()
      const ang = depth === 0 ? [2.9, 0.15, 1.3, 4.4][c] + r() * 0.4 : (c / kids) * Math.PI * 2 + spin + r() * 0.9
      if (depth === 0) {
        // The great limbs: wide to both sides, one toward us, one away.
        const lift = [0.52, 0.62, 1.05, 0.72][c]
        nd.set(Math.cos(ang) * Math.cos(lift), Math.sin(lift), Math.sin(ang) * Math.cos(lift) * 0.8)
      } else {
        const ax = new THREE.Vector3().crossVectors(nd, up)
        if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0)
        ax.normalize().applyAxisAngle(nd, ang)
        nd.applyAxisAngle(ax, c === 0 ? 0.16 + r() * 0.25 : 0.55 + r() * 0.45)
        // Limbs reach outward from the crown's middle and droop at the tips.
        tmp.set(end.x - crown.x, 0, end.z - crown.z)
        if (tmp.lengthSq() > 1e-4) nd.addScaledVector(tmp.normalize(), depth < 3 ? 0.30 : 0.16)
        if (depth >= 4) nd.y -= 0.09 * (depth - 3)
        else nd.y = Math.max(nd.y, 0.10)
        nd.z *= depth < 3 ? 0.6 : 0.82
      }
      nd.normalize()
      const nl = len * (depth === 0 ? 1.18 : 0.76) * (c === 0 || depth === 0 ? 1 : 0.86) * (0.82 + 0.34 * r())
      const cr = r1 * (depth === 0 ? [0.80, 0.86, 0.62, 0.58][c] : c === 0 ? 0.98 : 0.74)
      // Side limbs leave from a little lower down, still inside the wood.
      const at = c === 0 && depth > 0 ? 1 : depth === 0 ? 0.90 + 0.03 * c : 1 - 0.10 * c - 0.05 * r()
      const start = curve.getPoint(at)
      await branch(start, curve.getTangent(at).lerp(nd, depth === 0 ? 0.45 : c === 0 ? 0 : 0.35).normalize(), nd, nl, cr, depth + 1)
    }
  }

  // Roots: buttresses that spread from the foot of the trunk into the soil.
  const nRoots = 8
  await breathe()
  for (let k = 0; k < nRoots; k++) {
    const a = (k / nRoots) * Math.PI * 2 + r() * 0.5
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
    const reach = 1.0 + r() * 0.9
    const p0 = root.clone().add(new THREE.Vector3(0, 0.75, 0)).addScaledVector(dir, 0.10)
    const p3 = root.clone().addScaledVector(dir, reach).add(new THREE.Vector3((r() - 0.5) * 0.4, -0.02, (r() - 0.5) * 0.4))
    const c1 = p0.clone().addScaledVector(dir, 0.24).add(new THREE.Vector3(0, -0.45, 0))
    const c2 = p3.clone().addScaledVector(dir, -0.45).add(new THREE.Vector3(0, 0.26, 0))
    tube(new THREE.CubicBezierCurve3(p0, c1, c2, p3), 0.25, 0.035, 1)
  }
  const lean = new THREE.Vector3(-0.16, 1, 0.03).normalize()
  await breathe()
  await branch(root.clone(), new THREE.Vector3(0.10, 1, 0).normalize(), lean, 2.0, 0.43, 0)

  await breathe()
  const bark = new THREE.BufferGeometry()
  bark.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  bark.setAttribute("aThick", new THREE.Float32BufferAttribute(thick, 1))
  bark.setIndex(idx)
  await breathe()
  bark.computeVertexNormals()
  await breathe()

  // Keep an even sample of the flowers, not the first ones grown.
  const all = fl.length / 4
  const count = Math.min(all, maxFlowers)
  const order = Array.from({ length: all }, (_, i) => i)
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(r() * (all - i))
    const t = order[i]
    order[i] = order[j]
    order[j] = t
  }
  await breathe()
  const flowers = new Float32Array(count * 4)
  const facing = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const o = order[i]
    for (let c = 0; c < 4; c++) flowers[i * 4 + c] = fl[o * 4 + c]
    for (let c = 0; c < 3; c++) facing[i * 3 + c] = fc[o * 3 + c]
  }

  // How much light reaches each bunch: the blossom is counted into a coarse
  // grid, and a walk from the bunch toward the sun, the sky and the open side
  // adds up what stands in the way. Clumps get lit tops and shaded undersides.
  const CELL = 0.24
  const grid = new Map<number, number>()
  const key = (x: number, y: number, z: number) => Math.floor(x / CELL + 512) + Math.floor(y / CELL + 512) * 1024 + Math.floor(z / CELL + 512) * 1048576
  await breathe()
  for (let i = 0; i < count; i++) {
    const k = key(flowers[i * 4], flowers[i * 4 + 1], flowers[i * 4 + 2])
    grid.set(k, (grid.get(k) ?? 0) + 1)
  }
  const ways: [THREE.Vector3, number][] = [
    [sun, 0.5],
    [new THREE.Vector3(0.1, 1, 0.1).normalize(), 0.3],
    [new THREE.Vector3(-0.3, -0.1, 1).normalize(), 0.2],
  ]
  const openness = new Float32Array(count)
  await breathe()
  for (let i = 0; i < count; i++) {
    if (i % 1000 === 0) await breathe()
    let light = 0
    for (const [w, share] of ways) {
      let through = 0
      for (let s = 1; s <= 9; s++) {
        const d = s * CELL * 0.9
        through += grid.get(key(flowers[i * 4] + w.x * d, flowers[i * 4 + 1] + w.y * d, flowers[i * 4 + 2] + w.z * d)) ?? 0
      }
      light += share * Math.exp(-through * 0.060)
    }
    openness[i] = 0.1 + 0.9 * Math.min(1, light * 1.25)
  }
  await breathe()
  return { bark, flowers, facing, openness, count }
}

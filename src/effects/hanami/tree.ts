import * as THREE from "three"

/**
 * A cherry tree grown from one seed: a flared trunk rooted in the ground that
 * splits into a few wide limbs, each dividing again and again, reaching out
 * from the crown and drooping at the tips the way an old cherry does.
 *
 * Bark is one tapered tube per branch. Every child starts inside its parent
 * at about the parent's own radius and every fork gets a knuckle, so limbs
 * grow out of each other instead of meeting as open tubes. Blossom grows the
 * way it does on a real cherry: from short spurs on the outer branches, each
 * spur a cluster of a few flowers on short stalks, so every flower is attached.
 */

export interface Tree {
  readonly bark: THREE.BufferGeometry
  /** Per flower: position (x, y, z) and size. */
  readonly flowers: Float32Array
  /** Per flower: which way it faces (along its stalk). */
  readonly facing: Float32Array
  /** Per flower: where its stalk leaves the branch. */
  readonly stalk: Float32Array
  /** Per flower: how exposed it is in the crown, 0 deep inside, 1 outside. */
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

export function growTree(seed: number, root: THREE.Vector3, maxFlowers: number): Tree {
  const r = rng(seed)
  // Blossom draws from its own stream, so tuning it never regrows the tree.
  const rb = rng(seed * 7 + 1)
  const pos: number[] = []
  const nrm: number[] = []
  const idx: number[] = []
  const fl: number[] = []
  const fc: number[] = []
  const st: number[] = []
  const crown = new THREE.Vector3(root.x - 1.2, root.y + 4.6, root.z)
  const tmp = new THREE.Vector3()
  const side = new THREE.Vector3()
  const up = new THREE.Vector3(0, 1, 0)

  /** A tapered tube; `flare` widens the start (the trunk's foot). */
  function tube(curve: THREE.CubicBezierCurve3, r0: number, r1: number, depth: number, flare = 0) {
    const sides = depth < 2 ? 14 : depth < 4 ? 9 : 6
    const segs = depth < 2 ? 14 : depth < 4 ? 7 : 4
    const base = pos.length / 3
    const frames = curve.computeFrenetFrames(segs, false)
    for (let i = 0; i <= segs; i++) {
      const u = i / segs
      const p = curve.getPoint(u)
      const rad = (r0 + (r1 - r0) * u) * (1 + flare * Math.pow(1 - u, 4))
      const N = frames.normals[i]
      const B = frames.binormals[i]
      for (let j = 0; j < sides; j++) {
        const a = (j / sides) * Math.PI * 2
        tmp.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a))
        // Old bark is not round: knobbly ridges and buttresses.
        const k = 1 + (depth < 2 ? 0.1 : 0.05) * Math.sin(a * 3 + u * 5 + depth) + flare * 0.25 * Math.pow(1 - u, 3) * Math.sin(a * 5)
        pos.push(p.x + tmp.x * rad * k, p.y + tmp.y * rad * k, p.z + tmp.z * rad * k)
        nrm.push(tmp.x, tmp.y, tmp.z)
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

  /** A knuckle where limbs part, so a fork is closed whatever its angle. */
  function knuckle(c: THREE.Vector3, rad: number) {
    const g = new THREE.IcosahedronGeometry(rad, rad > 0.05 ? 2 : 1)
    const p = g.attributes.position
    const base = pos.length / 3
    for (let i = 0; i < p.count; i++) {
      tmp.set(p.getX(i), p.getY(i), p.getZ(i))
      pos.push(c.x + tmp.x, c.y + tmp.y, c.z + tmp.z)
      tmp.normalize()
      nrm.push(tmp.x, tmp.y, tmp.z)
    }
    // Icosahedron geometry is non-indexed: one triangle per three vertices.
    for (let i = 0; i < p.count; i++) idx.push(base + i)
    g.dispose()
  }

  /** Blossom spurs along a branch: clusters of flowers on short stalks. */
  function blossom(curve: THREE.CubicBezierCurve3, len: number, r0: number, r1: number, depth: number) {
    const spurs = Math.round(len * (depth >= 6 ? 46 : depth >= 5 ? 38 : depth >= 4 ? 22 : 8))
    for (let s = 0; s < spurs; s++) {
      const u = 0.12 + 0.88 * Math.pow(rb(), 0.8)
      const q = curve.getPoint(u)
      const t = curve.getTangent(u)
      const rad = r0 + (r1 - r0) * u
      // A point on the bark, favouring the upper and outer side.
      side.set(rb() - 0.5, rb() * 0.8, rb() - 0.5)
      side.addScaledVector(t, -side.dot(t))
      if (side.lengthSq() < 1e-6) side.set(0, 1, 0)
      side.normalize()
      const sx = q.x + side.x * rad, sy = q.y + side.y * rad, sz = q.z + side.z * rad
      const n = 3 + Math.floor(rb() * 4)
      for (let k = 0; k < n; k++) {
        // Each stalk leans out from the spur, a little down under the weight.
        tmp.set(side.x + (rb() - 0.5) * 2.2, side.y + (rb() - 0.5) * 1.8 - 0.3, side.z + (rb() - 0.5) * 2.2).normalize()
        const L = 0.04 + 0.06 * rb()
        fl.push(sx + tmp.x * L, sy + tmp.y * L, sz + tmp.z * L, 0.85 + 0.35 * rb())
        fc.push(tmp.x, tmp.y, tmp.z)
        st.push(sx, sy, sz)
      }
    }
  }

  function branch(p: THREE.Vector3, d: THREE.Vector3, len: number, r0: number, depth: number) {
    // A gently bent limb.
    side.set(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).multiplyScalar(len * (depth === 0 ? 0.3 : 0.4))
    const end = p.clone().addScaledVector(d, len)
    const c1 = p.clone().addScaledVector(d, len * 0.33).add(side)
    const c2 = p.clone().addScaledVector(d, len * 0.66).addScaledVector(side, 0.5)
    const curve = new THREE.CubicBezierCurve3(p.clone(), c1, c2, end)
    const r1 = r0 * (depth === 0 ? 0.72 : 0.6)
    tube(curve, r0, r1, depth, depth === 0 ? 0.55 : 0)
    if (depth >= 3) blossom(curve, len, r0, r1, depth)
    if (depth >= 7 || r1 < 0.008) return

    const kids = depth === 0 ? 4 : depth < 3 ? 3 : r() < 0.35 ? 3 : 2
    const tangent = curve.getTangent(1)
    if (r1 > 0.012) knuckle(end, r1 * 1.08)
    for (let c = 0; c < kids; c++) {
      const nd = tangent.clone()
      const ang = (c / kids) * Math.PI * 2 + r() * 1.2
      const ax = new THREE.Vector3().crossVectors(nd, up)
      if (ax.lengthSq() < 1e-4) ax.set(1, 0, 0)
      ax.normalize().applyAxisAngle(nd, ang)
      const tilt = depth === 0 ? 0.85 + r() * 0.35 : 0.35 + r() * 0.45
      nd.applyAxisAngle(ax, tilt)
      // Limbs reach outward from the crown's middle and droop at the tips.
      tmp.set(end.x - crown.x, 0, end.z - crown.z)
      if (tmp.lengthSq() > 1e-4) nd.addScaledVector(tmp.normalize(), depth < 3 ? 0.35 : 0.2)
      nd.y -= depth >= 4 ? 0.12 * (depth - 3) : 0
      if (depth < 2) nd.y = Math.max(nd.y, 0.25)
      nd.z *= 0.7
      nd.normalize()
      const nl = len * (depth === 0 ? 1.25 : 0.76) * (0.8 + 0.35 * r())
      // The child starts inside the parent at about the parent's radius, so it
      // grows out of it; a side branch starts a little thinner.
      const cr = r1 * (c === 0 ? 0.92 : kids === 2 ? 0.82 : 0.72)
      const start = end.clone().addScaledVector(nd, -r1 * 0.6)
      branch(start, nd, nl + r1 * 0.6, cr, depth + 1)
    }
  }

  // Roots: buttresses that spread from the foot of the trunk into the soil.
  const nRoots = 6
  for (let k = 0; k < nRoots; k++) {
    const a = (k / nRoots) * Math.PI * 2 + r() * 0.5
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a))
    const p0 = root.clone().add(new THREE.Vector3(0, 0.6, 0)).addScaledVector(dir, 0.12)
    const p3 = root.clone().addScaledVector(dir, 1.1 + r() * 0.6).add(new THREE.Vector3(0, -0.25, 0))
    const c1 = p0.clone().addScaledVector(dir, 0.35).add(new THREE.Vector3(0, -0.3, 0))
    const c2 = p3.clone().addScaledVector(dir, -0.35).add(new THREE.Vector3(0, 0.22, 0))
    tube(new THREE.CubicBezierCurve3(p0, c1, c2, p3), 0.26, 0.04, 1)
  }
  branch(root.clone(), new THREE.Vector3(-0.12, 1, 0.02).normalize(), 2.1, 0.5, 0)

  const bark = new THREE.BufferGeometry()
  bark.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  bark.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3))
  bark.setIndex(idx)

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
  const flowers = new Float32Array(count * 4)
  const facing = new Float32Array(count * 3)
  const stalk = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const o = order[i]
    for (let c = 0; c < 4; c++) flowers[i * 4 + c] = fl[o * 4 + c]
    for (let c = 0; c < 3; c++) {
      facing[i * 3 + c] = fc[o * 3 + c]
      stalk[i * 3 + c] = st[o * 3 + c]
    }
  }

  // How exposed each flower is: the outside of the crown catches the light.
  let cx = 0, cy = 0, cz = 0
  for (let i = 0; i < count; i++) {
    cx += flowers[i * 4]
    cy += flowers[i * 4 + 1]
    cz += flowers[i * 4 + 2]
  }
  cx /= count
  cy /= count
  cz /= count
  let maxD = 0
  const dist = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    dist[i] = Math.hypot((flowers[i * 4] - cx) * 0.8, (flowers[i * 4 + 1] - cy) * 1.3, (flowers[i * 4 + 2] - cz) * 0.8)
    maxD = Math.max(maxD, dist[i])
  }
  const openness = new Float32Array(count)
  for (let i = 0; i < count; i++) openness[i] = Math.min(1, Math.pow(dist[i] / maxD, 1.4) * 1.3 + 0.2)
  return { bark, flowers, facing, stalk, openness, count }
}

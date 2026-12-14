import * as THREE from "three"

/**
 * A cherry tree grown from one seed: a short trunk that splits into a few
 * wide limbs, each dividing again and again, spreading out and drooping at the
 * tips the way an old cherry does. Bark is one tapered tube per branch, all in
 * one geometry; blossom clusters are scattered along the outer branches.
 */

export interface Tree {
  readonly bark: THREE.BufferGeometry
  /** Flower positions (x, y, z) and a size, plus how far out in the crown each sits. */
  readonly flowers: Float32Array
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
  const pos: number[] = []
  const nrm: number[] = []
  const dep: number[] = []
  const idx: number[] = []
  const flowers: number[] = []
  const crown = new THREE.Vector3(root.x - 1.2, root.y + 4.6, root.z)
  const SIDES = 8
  const tmp = new THREE.Vector3()
  const side = new THREE.Vector3()
  const up = new THREE.Vector3()

  function tube(curve: THREE.CubicBezierCurve3, r0: number, r1: number, depth: number) {
    const segs = depth < 2 ? 10 : 5
    const base = pos.length / 3
    const frames = curve.computeFrenetFrames(segs, false)
    for (let i = 0; i <= segs; i++) {
      const u = i / segs
      const p = curve.getPoint(u)
      const rad = r0 + (r1 - r0) * u
      const N = frames.normals[i]
      const B = frames.binormals[i]
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2
        tmp.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a))
        // Old bark is not round: knobbly ridges along the limb.
        const k = 1 + 0.08 * Math.sin(a * 3 + u * 7 + depth)
        pos.push(p.x + tmp.x * rad * k, p.y + tmp.y * rad * k, p.z + tmp.z * rad * k)
        nrm.push(tmp.x, tmp.y, tmp.z)
        dep.push(depth)
      }
    }
    for (let i = 0; i < segs; i++)
      for (let j = 0; j < SIDES; j++) {
        const a = base + i * SIDES + j
        const b = base + i * SIDES + ((j + 1) % SIDES)
        idx.push(a, a + SIDES, b, b, a + SIDES, b + SIDES)
      }
  }

  function branch(p: THREE.Vector3, d: THREE.Vector3, len: number, rad: number, depth: number) {
    // A gently bent limb.
    side.set(r() - 0.5, (r() - 0.5) * 0.5, r() - 0.5).multiplyScalar(len * (depth === 0 ? 0.55 : 0.4))
    const end = p.clone().addScaledVector(d, len)
    const c1 = p.clone().addScaledVector(d, len * 0.33).add(side)
    const c2 = p.clone().addScaledVector(d, len * 0.66).addScaledVector(side, 0.5)
    const curve = new THREE.CubicBezierCurve3(p.clone(), c1, c2, end)
    const rEnd = rad * 0.66
    tube(curve, rad, rEnd, depth)

    // Blossom along the outer branches, thickest toward the tips.
    if (depth >= 3) {
      const n = Math.round(len * (depth >= 5 ? 70 : depth >= 4 ? 44 : 20))
      for (let k = 0; k < n; k++) {
        const u = 0.15 + 0.85 * Math.pow(r(), 0.7)
        const q = curve.getPoint(u)
        const spread = 0.08 + 0.22 * r()
        flowers.push(q.x + (r() - 0.5) * spread * 2, q.y + (r() - 0.3) * spread * 1.6, q.z + (r() - 0.5) * spread * 2, 0.8 + 0.45 * r())
      }
    }
    if (depth >= 6 || rad < 0.012) return

    const kids = depth === 0 ? 4 : depth < 3 ? 3 : r() < 0.35 ? 3 : 2
    const tangent = curve.getTangent(1)
    for (let c = 0; c < kids; c++) {
      const nd = tangent.clone()
      // Spread round the parent, more at the base of the crown.
      const ang = (c / kids) * Math.PI * 2 + r() * 1.2
      up.set(0, 1, 0)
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
      const nl = len * (depth === 0 ? 1.25 : 0.78) * (0.8 + 0.35 * r())
      branch(end, nd, nl, rEnd * (kids === 2 ? 0.82 : 0.72), depth + 1)
    }
  }

  branch(root.clone(), new THREE.Vector3(-0.12, 1, 0.02).normalize(), 2.1, 0.55, 0)

  const bark = new THREE.BufferGeometry()
  bark.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  bark.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3))
  bark.setAttribute("aDepth", new THREE.Float32BufferAttribute(dep, 1))
  bark.setIndex(idx)

  // Keep an even sample of the blossom spots, not the first ones grown.
  const all = flowers.length / 4
  const count = Math.min(all, maxFlowers)
  const order = Array.from({ length: all }, (_, i) => i)
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(r() * (all - i))
    const t = order[i]
    order[i] = order[j]
    order[j] = t
  }
  const fl = new Float32Array(count * 4)
  for (let i = 0; i < count; i++) for (let c = 0; c < 4; c++) fl[i * 4 + c] = flowers[order[i] * 4 + c]
  // How exposed each flower is: the outside of the crown catches the light.
  let cx = 0, cy = 0, cz = 0
  for (let i = 0; i < count; i++) {
    cx += fl[i * 4]
    cy += fl[i * 4 + 1]
    cz += fl[i * 4 + 2]
  }
  cx /= count
  cy /= count
  cz /= count
  let maxD = 0
  const dist = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const d = Math.hypot((fl[i * 4] - cx) * 0.8, (fl[i * 4 + 1] - cy) * 1.3, (fl[i * 4 + 2] - cz) * 0.8)
    dist[i] = d
    maxD = Math.max(maxD, d)
  }
  const openness = new Float32Array(count)
  for (let i = 0; i < count; i++) openness[i] = Math.min(1, Math.pow(dist[i] / maxD, 1.4) * 1.3 + 0.15)
  return { bark, flowers: fl, openness, count }
}

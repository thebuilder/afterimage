import * as THREE from "three"
import { PACK } from "../ice/sky"
import type { Body } from "./bodies"
import { LIGHT } from "./room"

/** The plain things: ribbons, their weights, the gas bottle, confetti. */
const FRAG = /* glsl */ `
${LIGHT} ${PACK}
uniform vec3 uEye; uniform float uFlip; uniform vec3 uColor; uniform float uMetal; uniform float uRough; uniform float uWorn;
varying vec3 vP; varying vec3 vN; varying vec3 vC;
void main() {
  vec3 v = normalize(vP - vec3(uEye.x, uEye.y * uFlip, uEye.z)), n = normalize(vN); if (dot(n, v) > 0.0) n = -n;
  vec3 base = uColor * vC; float rough = uRough;
  if (uWorn > 0.0) { vec2 q = vec2(atan(vN.z, vN.x) * 0.2, vP.y); float w = nz(q * 1.3).z * 0.6 + nz(q * 5.0).z * 0.4; rough += (w - 0.59) * 0.5 * uWorn; base *= 1.0 - 0.5 * uWorn * smoothstep(0.66, 0.80, w); }
  float s = sunlit(vP); if (s > 0.0) s *= shade(vP + n * 0.010 + SUN * 0.012);
  float c0 = clamp(-dot(v, n), 0.0, 1.0);
  vec3 F0 = mix(vec3(0.045), base, uMetal), F = F0 + (1.0 - F0) * pow(1.0 - c0, 5.0) * (1.0 - rough);
  float near = 0.55 + 0.45 * smoothstep(0.0, 0.12, vP.y);
  vec3 c = base * (1.0 - uMetal) * (SUNLIGHT * s * max(dot(n, SUN), 0.0) + ambient(vP, n) * near);
  c += seen(vP, reflect(v, n), 1.2 + rough * 6.0) * F * near;
  float al = max(rough * rough, 0.004), nh = max(dot(n, normalize(SUN - v)), 0.0), D = al * al / (3.1416 * pow(nh * nh * (al * al - 1.0) + 1.0, 2.0));
  c += SUNLIGHT * s * F * min(D, 40.0) * 0.25 * step(0.0, dot(n, SUN));
  gl_FragColor = pack(c);
}`
const VERT = "varying vec3 vP; varying vec3 vN; varying vec3 vC; uniform float uFlip; void main() { vC = vec3(1.0); vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * vec4(w.x, w.y * uFlip, w.z, 1.0); }"
const BITS_VERT = /* glsl */ `
attribute vec4 iAt; attribute vec4 iTurn; attribute vec3 iColor; varying vec3 vP; varying vec3 vN; varying vec3 vC; uniform float uFlip;
vec3 rot(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 p = position; p.z += p.x * p.x * 14.0 * (fract(iColor.x * 91.7) - 0.3);
  vP = iAt.xyz + rot(iTurn, p * iAt.w); vN = rot(iTurn, normalize(vec3(-28.0 * p.x * (fract(iColor.x * 91.7) - 0.3), 0.0, 1.0))); vC = iColor;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP.x, vP.y * uFlip, vP.z, 1.0);
}`

const NODES = 26
const HOSE = 46
const BITS = 1100

/** A line held at both ends, under its own weight: ribbon or hose. */
function swing(p: Float32Array, q: Float32Array, n: number, seg: number, foot: readonly number[], top: readonly number[], dt: number, weight: number, low: number, post?: THREE.Vector3) {
  const damp = Math.exp(-dt * 2.6)
  for (let i = 1; i < n - 1; i++)
    for (let c = 0; c < 3; c++) {
      const o = p[i * 3 + c]
      p[i * 3 + c] += (o - q[i * 3 + c]) * damp + (c === 1 ? -weight * dt * dt : 0)
      q[i * 3 + c] = o
    }
  for (let it = 0; it < 14; it++) {
    for (let c = 0; c < 3; c++) {
      p[c] = foot[c]
      p[(n - 1) * 3 + c] = top[c]
    }
    for (let i = 0; i < n - 1; i++) {
      const a = i * 3, x = p[a + 3] - p[a], y = p[a + 4] - p[a + 1], z = p[a + 5] - p[a + 2], l = Math.hypot(x, y, z) + 1e-9
      const wa = i === 0 ? 0 : 1, wb = i === n - 2 ? 0 : 1, h = (l - seg) / l / Math.max(1, wa + wb)
      p[a] += x * h * wa
      p[a + 1] += y * h * wa
      p[a + 2] += z * h * wa
      p[a + 3] -= x * h * wb
      p[a + 4] -= y * h * wb
      p[a + 5] -= z * h * wb
    }
    // It bends but does not crease.
    for (let i = 0; i < n - 2; i++) {
      const a = i * 3, c = a + 6, x = p[c] - p[a], y = p[c + 1] - p[a + 1], z = p[c + 2] - p[a + 2], l = Math.hypot(x, y, z) + 1e-9
      if (l > seg * 1.75) continue
      const h = ((l - seg * 1.75) / l) * 0.35
      if (i > 0) {
        p[a] += x * h
        p[a + 1] += y * h
        p[a + 2] += z * h
      }
      if (i < n - 3) {
        p[c] -= x * h
        p[c + 1] -= y * h
        p[c + 2] -= z * h
      }
    }
    // Never further from either end than there is ribbon.
    for (let i = 1; i < n - 1; i++)
      for (const [e, most] of [[0, i * seg], [n - 1, (n - 1 - i) * seg]]) {
        const x = p[i * 3] - p[e * 3], y = p[i * 3 + 1] - p[e * 3 + 1], z = p[i * 3 + 2] - p[e * 3 + 2], l = Math.hypot(x, y, z)
        if (l > most && (e === 0 || it < 13)) {
          p[i * 3] -= (x * (l - most)) / l
          p[i * 3 + 1] -= (y * (l - most)) / l
          p[i * 3 + 2] -= (z * (l - most)) / l
        }
      }
    for (let i = 1; i < n - 1; i++) if (p[i * 3 + 1] < low) p[i * 3 + 1] = low
    // Round the bottle, not through it.
    if (post)
      for (let i = 1; i < n - 1; i++) {
        const x = p[i * 3] - post.x, z = p[i * 3 + 2] - post.z, l = Math.hypot(x, z) + 1e-9, r = p[i * 3 + 1] > 1.0 ? 0.095 : 0.138
        if (l < r) {
          p[i * 3] = post.x + (x / l) * r
          p[i * 3 + 2] = post.z + (z / l) * r
        }
      }
  }
}

export function createProps(shared: Record<string, THREE.IUniform>, random: () => number) {
  const group = new THREE.Group()
  const made: { dispose(): void }[] = []
  const material = (color: readonly [number, number, number], metal: number, rough: number, worn = 0, vertexShader = VERT) => {
    const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader: FRAG, side: THREE.DoubleSide, forceSinglePass: true, uniforms: { ...shared, uColor: { value: new THREE.Vector3(...color) }, uMetal: { value: metal }, uRough: { value: rough }, uWorn: { value: worn } } })
    made.push(m)
    return m
  }
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m)
    mesh.position.set(x, y, z)
    mesh.frustumCulled = false
    made.push(g)
    group.add(mesh)
    return mesh
  }
  const brass = material([0.86, 0.60, 0.27], 1, 0.2, 0.5)
  const satin = material([0.80, 0.70, 0.52], 0, 0.42)

  // ---- Ribbons, each a chain that the numeral lifts.
  const ribbons = Array.from({ length: 4 }, () => {
    const g = new THREE.BufferGeometry()
    const pos = new THREE.BufferAttribute(new Float32Array(NODES * 6), 3), nrm = new THREE.BufferAttribute(new Float32Array(NODES * 6), 3)
    pos.setUsage(THREE.DynamicDrawUsage)
    nrm.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute("position", pos)
    g.setAttribute("normal", nrm)
    g.setIndex(Array.from({ length: NODES - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2]).flat())
    add(g, satin)
    return { pos, nrm, p: new Float32Array(NODES * 3), q: new Float32Array(NODES * 3), ready: false }
  })
  // Curled ends, drawn over a scissor blade.
  const curl = (turns: number, r: number, long: number, wide: number) => {
    const n = turns * 18, pos: number[] = [], nrm: number[] = [], index: number[] = []
    for (let i = 0; i <= n; i++) {
      const t = i / n, a = t * turns * 6.283, rr = r * (0.35 + 0.65 * Math.sin(Math.min(t * 2.2, 1.57))) * (1 - t * 0.25)
      const [c, s] = [Math.cos(a), Math.sin(a)]
      for (const k of [-1, 1]) {
        pos.push(c * rr, t * long + k * wide * 0.5, s * rr)
        nrm.push(c, 0.1, s)
      }
      if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nrm, 3))
    g.setIndex(index)
    return g
  }
  const dome = new THREE.LatheGeometry([[0, 0.074], [0.007, 0.074], [0.009, 0.066], [0.006, 0.058], [0.012, 0.054], [0.03, 0.046], [0.043, 0.030], [0.048, 0.013], [0.052, 0.009], [0.052, 0.001], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 40)
  const weights = Array.from({ length: 4 }, () => {
    const o = new THREE.Group()
    const ball = add(dome, brass)
    o.add(ball)
    for (let i = 0; i < 5; i++) {
      const c = add(curl(3 + Math.floor(random() * 3), 0.011 + random() * 0.008, 0.13 + random() * 0.10, 0.008), satin)
      c.position.y = 0.062
      c.rotation.set((0.9 + random() * 0.75) * (random() < 0.5 ? -1 : 1), random() * 6.28, 0, "YXZ")
      o.add(c)
    }
    group.add(o)
    return o
  })

  // ---- The gas bottle.
  const bottle = new THREE.Group()
  const lathe = (pts: number[][], seg = 56) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)
  const shoulder = Array.from({ length: 12 }, (_, i) => { const a = (i / 11) * 1.32; return [0.036 + 0.086 * Math.cos(a), 0.93 + 0.11 * Math.sin(a)] })
  const paint = material([0.36, 0.32, 0.25], 0, 0.34, 0.06), steel = material([0.62, 0.62, 0.60], 1, 0.28, 0.6), black = material([0.02, 0.02, 0.022], 0, 0.8), white = material([0.035, 0.085, 0.065], 0, 0.35), dial = material([0.8, 0.78, 0.7], 0, 0.35)
  bottle.add(add(lathe([[0, 0], [0.118, 0], [0.128, 0.006], [0.128, 0.05], [0.122, 0.056], [0.122, 0.93], ...shoulder]), paint))
  bottle.add(add(lathe([[0.1225, 0.62], [0.1235, 0.621], [0.1235, 0.779], [0.1225, 0.78]]), white))
  bottle.add(add(lathe([[0.058, 1.03], [0.050, 1.05], [0.032, 1.055], [0.032, 1.10], [0.022, 1.105], [0.022, 1.175], [0.010, 1.18], [0.010, 1.205], [0, 1.205]], 32), brass))
  const wheel = add(new THREE.TorusGeometry(0.038, 0.0075, 10, 40), steel, 0, 1.212)
  wheel.rotation.x = Math.PI / 2
  bottle.add(wheel)
  for (let i = 0; i < 3; i++) {
    const s = add(new THREE.CylinderGeometry(0.004, 0.004, 0.072, 8), steel, 0, 1.212)
    s.rotation.set(Math.PI / 2, 0, (i / 3) * Math.PI)
    bottle.add(s)
  }
  const side = add(lathe([[0.012, 0], [0.012, 0.05], [0.017, 0.051], [0.017, 0.070], [0.010, 0.072], [0.009, 0.10]], 24), brass, 0, 1.14)
  side.rotation.set(0, 0, 1.45)
  bottle.add(side)
  const gauge = new THREE.Group()
  const face = add(lathe([[0, 0.021], [0.028, 0.021], [0.0285, 0.020]], 40), dial), ring = add(lathe([[0, 0], [0.030, 0], [0.033, 0.004], [0.033, 0.022], [0.031, 0.026], [0.028, 0.022]], 40), brass), hand = add(new THREE.BoxGeometry(0.0022, 0.001, 0.021), black, 0.004, 0.0225, -0.006)
  hand.rotation.y = -0.6
  gauge.add(face, ring, hand)
  gauge.position.set(-0.02, 1.135, 0.032)
  gauge.rotation.x = Math.PI / 2 - 0.1
  bottle.add(gauge)
  group.add(bottle)

  // The hose, from the valve to the neck of the last numeral.
  const ROUND = 14, tube = new THREE.BufferGeometry()
  const tubePos = new THREE.BufferAttribute(new Float32Array(HOSE * ROUND * 3), 3), tubeNrm = new THREE.BufferAttribute(new Float32Array(HOSE * ROUND * 3), 3)
  tubePos.setUsage(THREE.DynamicDrawUsage)
  tubeNrm.setUsage(THREE.DynamicDrawUsage)
  tube.setAttribute("position", tubePos)
  tube.setAttribute("normal", tubeNrm)
  tube.setIndex(Array.from({ length: (HOSE - 1) * ROUND }, (_, i) => { const a = i, b = i - (i % ROUND) + ((i + 1) % ROUND); return [a, b, a + ROUND, b, b + ROUND, a + ROUND] }).flat())
  add(tube, black)
  const nozzle = add(lathe([[0, -0.02], [0.0125, -0.02], [0.0125, 0.02], [0.008, 0.026], [0.005, 0.06], [0, 0.06]], 20), brass)
  const hose = { p: new Float32Array(HOSE * 3), q: new Float32Array(HOSE * 3), ready: false }
  const valve = new THREE.Vector3(), along = new THREE.Vector3(), out = new THREE.Vector3(), over = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)

  // ---- Confetti.
  const bitG = new THREE.InstancedBufferGeometry()
  const card = new THREE.PlaneGeometry(0.017, 0.030, 4, 1)
  bitG.setAttribute("position", card.attributes.position)
  bitG.setIndex(card.index)
  const at = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 4), 4), turn = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 4), 4), tone = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3), 3)
  at.setUsage(THREE.DynamicDrawUsage)
  turn.setUsage(THREE.DynamicDrawUsage)
  bitG.setAttribute("iAt", at)
  bitG.setAttribute("iTurn", turn)
  bitG.setAttribute("iColor", tone)
  bitG.instanceCount = BITS
  const confetti = add(bitG, material([1, 1, 1], 0.45, 0.24, 0, BITS_VERT))
  const bits = Array.from({ length: BITS }, (_, i) => {
    const c = [[0.95, 0.70, 0.32], [0.92, 0.92, 0.90], [0.93, 0.55, 0.42], [0.95, 0.76, 0.42]][Math.floor(random() * 4)]
    const k = 0.92 + random() * 0.08
    tone.setXYZ(i, c[0] * k, c[1] * k, c[2] * k)
    return { p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), wait: 0, down: true, seed: random() * 100 }
  })
  const flat = new THREE.Quaternion(), axis = new THREE.Vector3(), eu = new THREE.Euler()
  const lie = (b: (typeof bits)[number]) => {
    b.q.setFromEuler(eu.set(-Math.PI / 2 + (Math.random() - 0.5) * 0.35, 0, Math.random() * 6.28, "YXZ")).premultiply(flat.setFromAxisAngle(axis.set(0, 1, 0), Math.random() * 6.28))
    b.down = true
  }
  const write = (i: number) => {
    const b = bits[i]
    at.setXYZW(i, b.p.x, b.p.y, b.p.z, b.wait > 0 ? 0 : 0.72 + 0.006 * b.seed)
    turn.setXYZW(i, b.q.x, b.q.y, b.q.z, b.q.w)
  }
  // Some has come down before.
  bits.forEach((b, i) => {
    b.p.set((random() + random() - 1) * 3.6, 0.003 + random() * 0.005, -1.4 + random() * 4.6)
    if (i > 420) b.wait = 1e9
    lie(b)
    write(i)
  })
  let next = 420

  return {
    group,
    weights,
    bottle,
    confetti,
    /** The numerals have been set out anew: ribbons and hose start over from where they are. */
    settle() {
      for (const r of ribbons) r.ready = false
      hose.ready = false
    },
    burst(n: number, wide: number) {
      for (let i = 0; i < n; i++) {
        const b = bits[next]
        next = (next + 1) % BITS
        b.p.set((Math.random() - 0.5) * wide, 4.0, -1.0 + Math.random() * 2.6)
        b.v.set((Math.random() - 0.5) * 1.2, -0.4 - Math.random(), (Math.random() - 0.5) * 0.8)
        b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18)
        b.wait = Math.random() ** 1.5 * 1.6
        b.down = false
      }
    },
    /** Air along the floor and through whatever is falling. */
    puff(x: number, y: number, z: number, power: number) {
      for (const b of bits) {
        if (b.wait > 0) continue
        const dx = b.p.x - x, dy = b.p.y - y, dz = b.p.z - z, r2 = dx * dx + dy * dy + dz * dz
        if (r2 > 1.2) continue
        const k = (power * (1 - r2 / 1.2)) / (Math.sqrt(r2) + 0.25)
        if (b.down && k < 0.5) continue
        b.v.set(dx * k + (Math.random() - 0.5) * 0.3, (0.5 + Math.random()) * k * 0.55, dz * k)
        b.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14)
        b.down = false
      }
    },
    step(dt: number, time: number, bodies: readonly Body[], tie: (b: Body, out: THREE.Vector3) => THREE.Vector3) {
      let moved = false
      bits.forEach((b, i) => {
        if (b.down) return
        moved = true
        if (b.wait > 0) {
          b.wait -= dt
          if (b.wait > 0) return
        }
        // Falling flat it is held up, falling on edge it slips: so it swings from side to side.
        axis.set(0, 0, 1).applyQuaternion(b.q)
        const s = axis.dot(b.v)
        const drag = 1 - Math.exp(-dt * 9)
        b.v.addScaledVector(axis, -s * drag)
        b.v.multiplyScalar(Math.exp(-dt * 0.9))
        b.v.y -= 4.2 * dt
        b.v.x += Math.sin(time * 1.3 + b.seed) * 0.5 * dt
        const sp = b.w.length()
        if (sp > 1e-3) b.q.premultiply(flat.setFromAxisAngle(axis.copy(b.w).divideScalar(sp), sp * dt)).normalize()
        b.p.addScaledVector(b.v, dt)
        if (b.p.y < 0.006) {
          b.p.y = 0.003 + Math.random() * 0.005
          lie(b)
        }
        write(i)
      })
      if (moved) at.needsUpdate = turn.needsUpdate = true

      ribbons.forEach((r, k) => {
        const b = bodies[k], { p, q } = r
        tie(b, axis)
        const foot = [b.home.x, 0.072, b.home.y]
        // What is not needed stays wound on the weight.
        const seg = Math.min(b.length * 1.02, 0.03 + 1.05 * Math.hypot(axis.x - foot[0], axis.y - foot[1], axis.z - foot[2])) / (NODES - 1)
        if (!r.ready) {
          for (let i = 0; i < NODES; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 3 + c] = foot[c] + ((axis.getComponent(c) - foot[c]) * i) / (NODES - 1) + (c === 1 ? 0 : Math.sin(i * 0.9 + k + c) * 0.02 * Math.sin((i / (NODES - 1)) * 3.14))
          r.ready = true
        }
        swing(p, q, NODES, seg, foot, [axis.x, axis.y, axis.z], dt, 3.2, 0.005)
        for (let i = 0; i < NODES; i++) {
          const a = Math.max(0, i - 1) * 3, c = Math.min(NODES - 1, i + 1) * 3
          axis.set(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]).normalize()
          // Ribbon never hangs flat to the eye: it turns slowly as it goes up.
          const t = i * 0.42 + k * 1.7 + 0.25 * Math.sin(time * 0.6 + k)
          const wx = Math.cos(t), wz = Math.sin(t), d = wx * axis.x + wz * axis.z
          let sx = wx - axis.x * d, sy = -axis.y * d, sz = wz - axis.z * d
          const l = Math.hypot(sx, sy, sz) || 1
          sx /= l
          sy /= l
          sz /= l
          for (const s of [0, 1]) {
            const w = (s - 0.5) * 0.011
            r.pos.setXYZ(i * 2 + s, p[i * 3] + sx * w, p[i * 3 + 1] + sy * w, p[i * 3 + 2] + sz * w)
            r.nrm.setXYZ(i * 2 + s, axis.y * sz - axis.z * sy, axis.z * sx - axis.x * sz, axis.x * sy - axis.y * sx)
          }
        }
        r.pos.needsUpdate = r.nrm.needsUpdate = true
      })

      {
        const { p, q } = hose, seg = 2.15 / (HOSE - 1)
        bottle.updateMatrixWorld()
        valve.set(-0.095, 1.152, 0).applyMatrix4(bottle.matrixWorld)
        tie(bodies[3], axis)
        const from = [valve.x, valve.y, valve.z], to = [axis.x, Math.max(axis.y, 0.02), axis.z - Math.max(0, 0.1 - axis.y) * 3]
        const first = !hose.ready
        if (first) {
          for (let i = 0; i < HOSE; i++) for (let c = 0; c < 3; c++) p[i * 3 + c] = q[i * 3 + c] = from[c] + ((to[c] - from[c]) * i) / (HOSE - 1) + (c === 2 ? 0.25 * Math.sin((i / (HOSE - 1)) * 3.14) : c === 0 ? 0.3 * Math.sin((i / (HOSE - 1)) * 3.14) : 0)
          hose.ready = true
        }
        for (let k = 0; k < (first ? 240 : 1); k++) swing(p, q, HOSE, seg, from, to, first ? 1 / 60 : dt, 7, 0.0095, bottle.position)
        // A ring round every node, each turned as little as it can be from the one before.
        out.set(0, 0, 1)
        for (let i = 0; i < HOSE; i++) {
          const a = Math.max(0, i - 1) * 3, c = Math.min(HOSE - 1, i + 1) * 3
          along.set(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]).normalize()
          out.addScaledVector(along, -out.dot(along)).normalize()
          over.crossVectors(along, out)
          for (let k = 0; k < ROUND; k++) {
            const t = (k / ROUND) * 6.2832, x = Math.cos(t), y = Math.sin(t), j = i * ROUND + k
            const nx = out.x * x + over.x * y, ny = out.y * x + over.y * y, nz = out.z * x + over.z * y
            tubeNrm.setXYZ(j, nx, ny, nz)
            tubePos.setXYZ(j, p[i * 3] + nx * 0.0085, p[i * 3 + 1] + ny * 0.0085, p[i * 3 + 2] + nz * 0.0085)
          }
        }
        tubePos.needsUpdate = tubeNrm.needsUpdate = true
        nozzle.position.set(to[0], to[1], to[2]).addScaledVector(along, -0.02)
        nozzle.quaternion.setFromUnitVectors(up, along)
      }
    },
    dispose() {
      for (const m of made) m.dispose()
    },
  }
}

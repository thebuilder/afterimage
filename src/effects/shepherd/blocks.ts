import * as THREE from "three"
import { PACK } from "../ice/sky"
import { FLOW, GAP, drift } from "./ice"
import { LIT } from "./ring"

/** Loose blocks of ice: thousands riding in the near lanes, and a spray of them thrown up by the moon. */
const VERT = /* glsl */ `${FLOW} ${LIT}
attribute vec4 aAt; attribute vec4 aOwn; // lane, angle, height, size; a turn and a shade
varying vec3 vN, vP, vTone, vL;
uniform float uClock, uFree, uPix;
mat3 spin(vec3 k, float a) { float c = cos(a), s = sin(a); vec3 t = k * (1.0 - c); return mat3(t.x * k.x + c, t.x * k.y + s * k.z, t.x * k.z - s * k.y, t.x * k.y - s * k.z, t.y * k.y + c, t.y * k.z + s * k.x, t.x * k.z + s * k.y, t.y * k.z - s * k.x, t.z * k.z + c); }
void main() {
  vec2 q = lane(aAt.x, aAt.y);
  float k = known(q) * (1.0 - uFree);
  vec4 s = texture2D(tIce, q) * k; vec2 l = mix(vec2(1.0, 0.0), texture2D(tLoad, q).xy, k);
  float r = aAt.x + s.x, own = fract(aOwn.w * 53.7), size = aAt.w * smoothstep(own * 0.75, own * 0.75 + 0.2, l.x);
  vec3 c = vec3(r * sin(aAt.y), s.z + aAt.z * (1.0 + l.y * 5.0), r * cos(aAt.y));
  // Too small to see is worse than not there: let those go.
  float apart = length(c - cameraPosition);
  size *= smoothstep(0.7, 1.5, size / apart * uPix);
  vL = position; mat3 m = spin(normalize(aOwn.xyz), aOwn.w * 6.283 + uClock * (0.10 + 0.5 * uFree) * (aOwn.w - 0.5) * 4.0);
  vN = m * normal; vP = c + m * (position * (0.75 + 0.5 * abs(aOwn.xyz))) * size;
  vTone = (0.74 + 1.0 * pow(fract(aOwn.w * 17.0), 3.0)) * mix(textureLod(tLanes, vec2((aAt.x - 1.2) / 1.6, 0.5), 5.0).rgb * 1.25 + 0.06, vec3(0.80, 0.80, 0.80), uFree * 0.30);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`
const FRAG = /* glsl */ `${PACK} ${LIT}
uniform sampler2D tN; uniform float uFree;
varying vec3 vN, vP, vTone, vL;
void main() {
  vec3 n = normalize(vN), e = normalize(cameraPosition - vP);
  float day = 0.0, sun = past(vP) * pastMoon(vP);
  // Broken faces, pitted and frosted.
  vec4 a = texture2D(tN, vL.xy * 0.13 + vTone.xy), b = texture2D(tN, vL.zy * 0.13 + vTone.zx);
  n = normalize(n + (vec3(a.x, b.x, a.y) - 0.5) * 1.1 + (vec3(a.w, b.w, b.y) - 0.5) * 0.5);
  day = max(dot(n, SUN), 0.0);
  float through = pow(max(dot(-e, SUN), 0.0), 4.0);
  vec3 c = vTone * (0.72 + 0.56 * b.w) * (0.80 + 0.30 * smoothstep(-0.7, 0.4, vL.y));
  vec3 col = c * vec3(1.0, 0.965, 0.91) * (0.98 * day + 0.14 * through) * sun;
  col += vec3(3.5) * pow(max(dot(n, normalize(SUN + e)), 0.0), 60.0) * sun;
  col += c * (mix(vec3(0.34, 0.39, 0.45), vec3(0.22, 0.225, 0.24), uFree) * smoothstep(0.9, -0.6, n.y) + vec3(0.05, 0.052, 0.06));
  gl_FragColor = pack(col);
}`

const CAST_VERT = /* glsl */ `${FLOW} ${LIT}
attribute vec4 aAt; varying vec2 vAt; varying float vOn; uniform float uPix;
void main() {
  vec2 q = lane(aAt.x, aAt.y); float k = known(q);
  vec4 s = texture2D(tIce, q) * k; vec2 l = mix(vec2(1.0, 0.0), texture2D(tLoad, q).xy, k);
  float r = aAt.x + s.x, size = aAt.w;
  vec3 c = vec3(r * sin(aAt.y), s.z + 0.0004, r * cos(aAt.y));
  vec2 to = -normalize(SUN.xz), side = vec2(-to.y, to.x);
  vOn = smoothstep(0.75, 0.97, l.x) * (1.0 - smoothstep(0.015, 0.045, aAt.z)) * smoothstep(1.0, 2.5, size / length(c - cameraPosition) * uPix);
  // Thrown up, its shadow runs out ahead of it.
  c.xz += to * max(aAt.z - 0.001, 0.0) * 5.8;
  c.xz += (to * position.x * 4.0 + side * position.y * 0.85) * size;
  vAt = position.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(c, 1.0);
  if (vOn < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`
const CAST = `varying vec2 vAt; varying float vOn;
void main() { float a = (1.0 - smoothstep(0.55, 1.0, abs(vAt.y) + vAt.x * 0.25)) * (1.0 - smoothstep(0.35, 1.0, vAt.x)); gl_FragColor = vec4(0.0, 0.0, 0.0, a * vOn * 0.6); }`

const MANY = 1500
/** And close by, where the ring comes apart into them. */
const NEAR = 11000
/** Knocked loose by the moon: a few big ones, and all the small stuff that goes with them. */
const BIG_ONES = 700
const SMALL_ONES = 6500

export function createBlocks(shared: Record<string, THREE.IUniform>, rand: () => number) {
  const lump = new THREE.IcosahedronGeometry(1, 1)
  const pos = lump.attributes.position as THREE.BufferAttribute
  const p = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i)
    const h = Math.sin(p.x * 5.1 + p.y * 3.3) * Math.sin(p.z * 4.7 - p.y * 2.9) * 0.22 + Math.sin(p.x * 9 + p.z * 7) * 0.10
    p.multiplyScalar(1 + h)
    // Broken, not worn: a few flat sides.
    p.y = THREE.MathUtils.clamp(p.y, -0.62, 0.55)
    p.x = THREE.MathUtils.clamp(p.x, -0.8, 0.72)
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  lump.computeVertexNormals()
  // Flat sides, sharp edges.
  const make = (n: number, free: number, shape: THREE.BufferGeometry = lump) => {
    const g = new THREE.InstancedBufferGeometry()
    g.setAttribute("position", shape.attributes.position)
    g.setAttribute("normal", shape.attributes.normal)
    const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4), own = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
    at.setUsage(THREE.DynamicDrawUsage)
    g.setAttribute("aAt", at)
    g.setAttribute("aOwn", own)
    g.instanceCount = n
    for (let i = 0; i < n; i++) own.setXYZW(i, rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1, rand())
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...shared, uFree: { value: free } } })
    const mesh = new THREE.Mesh(g, mat)
    mesh.frustumCulled = false
    mesh.renderOrder = 6
    return { mesh, at, data: at.array as Float32Array, g, mat }
  }
  // Up close they stand shoulder to shoulder, so those are simpler, and flat sided.
  const chip = new THREE.IcosahedronGeometry(1, 0)
  const corner = chip.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < corner.count; i++) {
    p.fromBufferAttribute(corner, i)
    p.multiplyScalar(1 + 0.30 * Math.sin(p.x * 7.3 + p.y * 4.1 + p.z * 9.7))
    corner.setXYZ(i, p.x, p.y * 0.8, p.z)
  }
  chip.computeVertexNormals()
  const field = make(MANY, 0), crowd = make(NEAR, 0, chip), loose = [make(BIG_ONES, 1), make(SMALL_ONES, 1, chip)]
  // The shadow each one drags over the ice.
  const under = new THREE.ShaderMaterial({ vertexShader: CAST_VERT, fragmentShader: CAST, uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  const casts = [field, crowd, ...loose].map(({ at }) => {
    const strip = new THREE.InstancedBufferGeometry()
    strip.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, -1, 0, 0, 1, 0, 1, 1, 0, 0, -1, 0, 1, 1, 0, 1, -1, 0]), 3))
    strip.setAttribute("aAt", at)
    strip.instanceCount = at.count
    const mesh = new THREE.Mesh(strip, under)
    mesh.frustumCulled = false
    mesh.renderOrder = 5.5
    return mesh
  })
  const WIDE = 0.62
  for (let i = 0; i < MANY; i++) {
    const size = 0.0013 + 0.0030 * Math.pow(rand(), 4)
    field.data.set([1.98 + 0.75 * Math.sqrt(rand()), (rand() * 2 - 1) * WIDE, (rand() - 0.4) * 0.0035, size], i * 4)
  }
  const CLOSE = 0.34
  const groups = Array.from({ length: 26 }, () => 2.03 + 0.62 * Math.pow(rand(), 0.8))
  for (let i = 0; i < NEAR; i++) {
    const size = 0.0006 + 0.0017 * Math.pow(rand(), 3.5)
    // They keep to some lanes more than others.
    const lane = rand() < 0.6 ? groups[Math.floor(rand() * groups.length)] + (rand() + rand() - 1) * 0.011 : 1.98 + 0.68 * Math.pow(rand(), 0.7)
    crowd.data.set([lane, (rand() * 2 - 1) * CLOSE, size * 0.25, size], i * 4)
  }
  const sets = loose.map((x, big) => {
    const n = x.at.count
    return { ...x, n, cast: casts[2 + big], big: big === 0, vel: new Float32Array(n * 3), life: new Float32Array(n), full: new Float32Array(n), grip: Float32Array.from({ length: n }, () => 3.5 + 5 * rand()), next: 0 }
  })
  return {
    meshes: [...casts, field.mesh, crowd.mesh, ...loose.map((x) => x.mesh)],
    /** Broken off at the front of a moon at (r, a) that is going (across, along), a body `wide` in radius. Nothing comes out of the lane at `clear`, that one is empty. */
    knock(count: number, r: number, a: number, across: number, along: number, wide: number, clear: number) {
      const go = Math.hypot(across, along), to = Math.atan2(along, across)
      for (const set of sets) {
        const n = Math.round(count * (set.big ? 0.09 : 0.91) + rand() - 0.5)
        for (let k = 0; k < n; k++) {
          const i = (set.next = (set.next + 1) % set.n)
          const g = to + (rand() + rand() - 1) * 1.9, x = Math.cos(g), y = Math.sin(g), far = wide * (0.95 + 0.35 * rand())
          if (Math.abs(r + x * far - clear) < GAP * 0.85) {
            set.life[i] = set.data[i * 4 + 3] = 0
            continue
          }
          set.full[i] = set.big ? 0.0022 + 0.0042 * Math.pow(rand(), 3) : 0.0007 + 0.0017 * Math.pow(rand(), 2.5)
          set.data.set([r + x * far, a + (y * far) / r, 0.004 * (rand() - 0.4), set.full[i]], i * 4)
          // Hit square on it flies ahead, caught by the side it only rolls away.
          const hit = go * Math.max(0.15, Math.cos(g - to)) * (0.5 + 0.9 * rand())
          const hop = rand() < 0.3 ? 0.05 + 0.20 * rand() : 0.03 * rand()
          set.vel.set([x * hit + (rand() - 0.5) * 0.12 * go, y * hit + (rand() - 0.5) * 0.12 * go, hop * Math.min(1, 0.25 + go)], i * 3)
          set.life[i] = 9 + rand() * 9
        }
      }
    },
    step(dt: number, mid: number, r: number, a: number, z: number, across: number, along: number, wide: number) {
      for (const [set, far] of [[field, WIDE], [crowd, CLOSE]] as const) {
        const d = set.data
        for (let i = 0; i < d.length; i += 4) {
          let a = d[i + 1] + (drift(d[i] - mid) / d[i]) * dt
          if (a > far) a -= far * 2
          else if (a < -far) a += far * 2
          d[i + 1] = a
        }
        set.at.needsUpdate = true
      }
      for (const set of sets) {
        const s = set.data, { vel, life } = set
        let any = false
        for (let i = 0; i < set.n; i++) {
          if (life[i] <= 0) continue
          any = true
          life[i] -= dt
          const j = i * 4, v = i * 3
          // It bumps into the rest of the ice: soon at rest when it stays low, further on when it is thrown clear.
          const low = Math.max(0, 1 - Math.abs(s[j + 2]) / 0.008), slow = Math.exp(-dt * (0.5 + set.grip[i] * low))
          vel[v] *= slow
          vel[v + 1] *= slow
          vel[v + 2] = (vel[v + 2] - s[j + 2] * 16 * dt) * Math.exp(-dt * (1 + 2.5 * low))
          // No two lie in quite the same orbit, so a heap spreads out in time.
          s[j] += (vel[v] + (set.grip[i] - 6) * 0.0016) * dt
          s[j + 1] += ((vel[v + 1] + drift(s[j] - mid)) / s[j]) * dt
          s[j + 2] += vel[v + 2] * dt
          // And the moon is solid: whatever it catches up with is pushed along in front.
          const x = s[j] - r, y = (s[j + 1] - a) * r, h = s[j + 2] - z, d = Math.hypot(x, y, h)
          if (d < wide && d > 1e-5) {
            const nx = x / d, ny = y / d, nz = h / d
            s[j] += nx * (wide - d)
            s[j + 1] += (ny * (wide - d)) / r
            s[j + 2] += nz * (wide - d)
            const into = (vel[v] - across) * nx + (vel[v + 1] - along) * ny + vel[v + 2] * nz
            if (into < 0) {
              vel[v] -= nx * into * 1.15
              vel[v + 1] -= ny * into * 1.15
              vel[v + 2] -= nz * into * 0.5
            }
          }
          // The oldest make room before their place is needed.
          if ((i - set.next + set.n) % set.n < set.n * 0.08) life[i] = Math.min(life[i], 0.9)
          s[j + 3] = set.full[i] * THREE.MathUtils.smoothstep(life[i], 0, 1.4)
        }
        set.mesh.visible = set.cast.visible = any
        if (any) set.at.needsUpdate = true
      }
    },
    dispose() {
      lump.dispose()
      chip.dispose()
      for (const c of casts) c.geometry.dispose()
      under.dispose()
      for (const x of [field, crowd, ...loose]) {
        x.g.dispose()
        x.mat.dispose()
      }
    },
  }
}

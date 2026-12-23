import * as THREE from "three"
import { BERRIES, RASP } from "./shape"
import { BLUE_FRAG, CUP_FRAG, DIP_FRAG,  OBJ_VERT, RASP_FRAG } from "./table"

/** Length of the dipper's head, cm. */
const HEAD = 2.9
const GROOVES = 6
/** Where the coffee stands. */
export const CUP = [-13.2, -10.6] as const

const headR = (y: number) => {
  const u = y / HEAD
  return 1.06 * Math.pow(Math.max(0, Math.sin(Math.PI * (0.10 + 0.82 * u))), 0.62)
}

export function buildProps(scene: THREE.Scene, U: Record<string, THREE.IUniform>) {
  const trash: { dispose(): void }[] = []
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const mat = (frag: string, extra: Record<string, THREE.IUniform> = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader: OBJ_VERT, fragmentShader: frag, uniforms: { ...U, ...extra } })
    trash.push(m)
    return m
  }
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(g, m)
    o.frustumCulled = false
    parent.add(o)
    trash.push(g)
    return o
  }
  const instanced = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4[], info: number[]) => {
    g.setAttribute("aInfo", new THREE.InstancedBufferAttribute(new Float32Array(info), 4))
    const o = new THREE.InstancedMesh(g, m, at.length)
    at.forEach((x, i) => o.setMatrixAt(i, x))
    o.frustumCulled = false
    scene.add(o)
    trash.push(g, o)
  }

  // ---- Raspberries: rings of drupelets on a blunt cone, each lying on its side its own way.
  const mats: THREE.Matrix4[] = []
  const info: number[] = []
  const up = new THREE.Vector3(0, 1, 0)
  BERRIES.slice(0, RASP).forEach(([x, z, r, y], b) => {
    const lean = 0.35 + rnd() * 0.75
    const turn = [2.3, 0.4, 4.4, 1.2, 5.4][b] + rnd() * 0.5
    const axis = new THREE.Vector3(Math.sin(lean) * Math.cos(turn), Math.cos(lean), Math.sin(lean) * Math.sin(turn))
    const q = new THREE.Quaternion().setFromUnitVectors(up, axis)
    const rings = 8
    for (let j = 0; j < rings; j++) {
      const u = j / (rings - 1)
      const ph = -0.75 + u * 2.32
      const ringR = Math.cos(ph) * (0.80 - 0.10 * u)
      const n = Math.max(1, Math.round((ringR * 6.283) / 0.37))
      for (let i = 0; i < n; i++) {
        const a = ((i + (j % 2) * 0.5) / n) * 6.283 + (rnd() - 0.5) * 0.12
        const d = new THREE.Vector3(Math.cos(a) * ringR, Math.sin(ph) * 0.98, Math.sin(a) * ringR)
        const s = r * (0.215 + rnd() * 0.035)
        const c = d.clone().multiplyScalar(r * 0.92).applyQuaternion(q)
        mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z).add(c), q, new THREE.Vector3(s, s, s)))
        info.push(c.x, c.y, c.z, rnd() * 40)
      }
    }
    const s = r * 0.78
    mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)))
    info.push(0.001, 1, 0, 1)
  })
  instanced(new THREE.SphereGeometry(1, 14, 10), mat(RASP_FRAG), mats, info)

  // ---- Blueberries, with the little five-pointed crown.
  const prof: THREE.Vector2[] = []
  for (let i = 0; i <= 26; i++) {
    const a = -Math.PI / 2 + (i / 26) * (Math.PI / 2 + 1.16)
    prof.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a)), Math.sin(a) * 0.9))
  }
  prof.push(new THREE.Vector2(0.42, 0.93), new THREE.Vector2(0.38, 0.95), new THREE.Vector2(0.31, 0.87), new THREE.Vector2(0.2, 0.78), new THREE.Vector2(0.0001, 0.76))
  const bg = new THREE.LatheGeometry(prof, 40)
  const bp = bg.attributes.position as THREE.BufferAttribute
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i)
    const y = bp.getY(i)
    const z = bp.getZ(i)
    const r = Math.hypot(x, z)
    if (y > 0.9 && r > 0.33) {
      const k = 0.5 + 0.5 * Math.cos(Math.atan2(z, x) * 5)
      bp.setXYZ(i, x * (1 + 0.16 * k), y + 0.09 * k - 0.03, z * (1 + 0.16 * k))
    }
  }
  bg.computeVertexNormals()
  const bm: THREE.Matrix4[] = []
  const bi: number[] = []
  BERRIES.slice(RASP).forEach(([x, z, r, y], i) => {
    const lean = 0.25 + ((i * 0.37) % 1) * 1.0
    const turn = 1.0 + ((i * 0.61) % 1) * 2.4
    const q = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(Math.sin(lean) * Math.cos(turn), Math.cos(lean), Math.sin(lean) * Math.sin(turn)).normalize())
    bm.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(r, r, r)))
    bi.push(0, 0, 0, i + 1)
  })
  instanced(bg, mat(BLUE_FRAG), bm, bi)

  // ---- The dipper. Its own y runs from the tip of the head up the handle.
  const dipper = new THREE.Group()
  scene.add(dipper)
  const wood: THREE.Vector2[] = [new THREE.Vector2(0.0001, 0)]
  for (let i = 0; i <= 120; i++) {
    const y = (i / 120) * HEAD
    const g = 0.5 - 0.5 * Math.cos((y / HEAD) * GROOVES * 2 * Math.PI)
    const cut = Math.pow(1 - g, 3)
    wood.push(new THREE.Vector2(Math.max(0.3, headR(y) * (1 - 0.42 * cut)), y))
  }
  for (const [r, y] of [[0.3, HEAD + 0.12], [0.27, HEAD + 0.6], [0.29, 8], [0.36, 16], [0.4, 30]]) wood.push(new THREE.Vector2(r, y))
  mesh(new THREE.LatheGeometry(wood, 48), mat(DIP_FRAG, { uHoneyUp: { value: 0 } }), dipper)
  // Honey wound over the head, thick at the tip, ending in an uneven line near the top.
  const N = 56
  const M = 40
  const pos: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= M; j++)
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * 2 * Math.PI
      const end = HEAD * (0.80 + 0.07 * Math.sin(a * 2 + 1) + 0.05 * Math.sin(a * 5))
      const u = j / M
      const y = -0.16 + u * (end + 0.16)
      const ripple = 0.085 * Math.cos((y / HEAD) * GROOVES * 2 * Math.PI)
      const lip = Math.pow(1 - u, 0.5)
      const base = y < 0.12 ? headR(0.12) * Math.sqrt(Math.max(0, (y + 0.16) / 0.28)) : headR(y)
      const r = Math.max(0, base + 0.10 * lip * Math.min(1, u * 8) - 0.02 - ripple * Math.min(1, u * 5) - (u > 0.96 ? (u - 0.96) * 6 : 0))
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r)
    }
  for (let j = 0; j < M; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i
      idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2)
    }
  const cg = new THREE.BufferGeometry()
  cg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  cg.setIndex(idx)
  cg.computeVertexNormals()
  mesh(cg, mat(DIP_FRAG, { uHoneyUp: { value: 1 } }), dipper)

  // ---- A cup of coffee at the back.
  const cup = new THREE.Group()
  cup.position.set(CUP[0], 0.06, CUP[1])
  scene.add(cup)
  const turned = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 160)
  const clay = mat(CUP_FRAG, { uPart: { value: 0 } })
  clay.side = THREE.DoubleSide
  mesh(turned([[0.001, 0.12], [2.6, 0.12], [3.4, 0.2], [5.0, 0.75], [5.75, 1.05], [5.82, 1.16], [5.7, 1.2], [4.9, 0.95], [3.4, 0.45], [2.5, 0.42], [0.001, 0.42]]), clay, cup)
  mesh(turned([[1.9, 0.45], [2.0, 0.75], [2.7, 1.1], [3.2, 1.9], [3.4, 3.1], [3.45, 4.7], [3.4, 4.8], [3.28, 4.78], [3.2, 4.6], [3.15, 3.0], [2.9, 2.0]]), clay, cup)
  mesh(new THREE.CircleGeometry(3.2, 48).rotateX(-Math.PI / 2).translate(0, 4.05, 0), mat(CUP_FRAG, { uPart: { value: 1 } }), cup)
  const ear = new THREE.TorusGeometry(1.25, 0.3, 12, 40, Math.PI * 1.15).rotateZ(-Math.PI * 0.575).scale(0.95, 1.05, 1).translate(3.35, 2.8, 0).rotateY(0.5)
  mesh(ear, clay, cup)

  return {
    dipper,
    cup,
    dispose() {
      for (const t of trash) t.dispose()
    },
  }
}

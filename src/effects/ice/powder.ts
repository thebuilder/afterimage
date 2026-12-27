import * as THREE from "three"
import { NOISE, PACK, SUN } from "./sky"

/** What makes a chip belong to the ice: the shade and faint double under it, and the dust it came out of. */
const PUFFS = 72

const SHADE_VERT = /* glsl */ `
attribute vec4 iAt; varying vec2 vQ; varying float vDim;
void main() {
  // Away from the sun, further and softer the higher it flies.
  float up = max(iAt.y, 0.0), r = iAt.w * (1.05 + min(up / max(iAt.w, 1e-4), 14.0) * 0.12);
  vec2 q = position.xy; vec2 s = vec2(${(SUN.x / Math.hypot(SUN.x, SUN.z)).toFixed(4)}, ${(SUN.z / Math.hypot(SUN.x, SUN.z)).toFixed(4)});
  vec2 at = iAt.xz - s * (up * 1.6 + iAt.w * 0.35 + q.y * r * 2.0) + vec2(-s.y, s.x) * q.x * r;
  vQ = q; vDim = 0.85 / (1.0 + up / max(iAt.w, 1e-4) * 0.10);
  gl_Position = iAt.w > 0.0 ? projectionMatrix * viewMatrix * vec4(at.x, 0.001, at.y, 1.0) : vec4(0.0, 0.0, 9.0, 1.0);
}`
const SHADE_FRAG = /* glsl */ `
varying vec2 vQ; varying float vDim;
void main() { gl_FragColor = vec4(0.0, 0.035, 0.05, vDim * (1.0 - smoothstep(0.30, 1.0, length(vQ)))); }`

const PUFF_VERT = /* glsl */ `
attribute vec4 iAt; attribute vec4 iGo; uniform float uTime; varying vec2 vQ; varying float vThin; varying float vSeed;
void main() {
  float age = uTime - iAt.w, life = 0.55 + iGo.w * 1.1;
  if (age < 0.0 || age > life) { gl_Position = vec4(0.0, 0.0, 9.0, 1.0); return; }
  float u = age / life, slow = (1.0 - exp(-age * 4.0)) / 4.0;
  vec3 c = vec3(iAt.x, 0.0, iAt.y) + iGo.xyz * slow; c.y = max(c.y - age * age * 0.05, 0.02) + 0.02;
  // The wind has it as soon as it is up.
  c.x += age * age * 0.22;
  float size = iAt.z * (0.035 + 0.17 * sqrt(u));
  vec4 v = viewMatrix * vec4(c, 1.0); v.xy += position.xy * size * vec2(1.25, 0.85);
  vQ = position.xy; vThin = (1.0 - u) * (1.0 - u); vSeed = iGo.w;
  gl_Position = projectionMatrix * v;
}`
const PUFF_FRAG = /* glsl */ `
${NOISE} ${PACK}
varying vec2 vQ; varying float vThin; varying float vSeed;
void main() {
  float l = length(vQ);
  float n = nz(vQ * 0.17 + vSeed * 9.0).x * 0.75 + nz(vQ * 0.6 + vSeed * 5.0).x * 0.35;
  float a = (1.0 - smoothstep(0.1, 1.0, l)) * smoothstep(0.46, 0.80, n - l * 0.12) * vThin * 0.62;
  gl_FragColor = vec4(pack(vec3(0.85, 0.95, 1.05)).rgb, a);
}`

export function createPowder(shared: Record<string, THREE.IUniform>, chips: THREE.InstancedBufferAttribute, feet: THREE.InstancedBufferAttribute) {
  const quad = new THREE.PlaneGeometry(2, 2)
  const at = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4).fill(-99), 4)
  const go = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4)
  const make = (attrs: Record<string, THREE.InstancedBufferAttribute>, n: number, vertexShader: string, fragmentShader: string, order: number) => {
    const g = new THREE.InstancedBufferGeometry()
    g.setIndex(quad.index)
    g.setAttribute("position", quad.attributes.position)
    for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a)
    g.instanceCount = n
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: shared, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }))
    mesh.frustumCulled = false
    mesh.renderOrder = order
    return mesh
  }
  const meshes = [make({ iAt: chips }, chips.count, SHADE_VERT, SHADE_FRAG, 6), make({ iAt: feet }, feet.count, SHADE_VERT, SHADE_FRAG, 6), make({ iAt: at, iGo: go }, PUFFS, PUFF_VERT, PUFF_FRAG, 8)]
  let next = 0
  return {
    meshes,
    puff(x: number, z: number, k: number, now: number) {
      for (let i = 0; i < 14; i++) {
        const j = next++ % PUFFS
        const a = Math.random() * 6.283, out = (0.2 + Math.random() * 0.9) * k
        at.setXYZW(j, x, z, k, now)
        go.setXYZW(j, Math.sin(a) * out, (0.15 + Math.random() * 0.8) * k, Math.cos(a) * out, Math.random())
      }
      at.needsUpdate = true
      go.needsUpdate = true
    },
    dispose() {
      quad.dispose()
      for (const m of meshes) {
        m.geometry.dispose()
        m.material.dispose()
      }
    },
  }
}

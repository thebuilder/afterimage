import * as THREE from "three"
import { NOISE, SQUEEZE } from "./look"

const COUNT = 220

/** Puffs of steam: each one a soft ball that swells, slows, drifts and thins. */
export function createSteam(scene: THREE.Scene, sun: THREE.Vector3) {
  const at = new Float32Array(COUNT * 4)
  const look = new Float32Array(COUNT * 4)
  const life = new Float32Array(COUNT)
  const span = new Float32Array(COUNT).fill(1)
  const vel = new Float32Array(COUNT * 3)
  const size = new Float32Array(COUNT)
  let next = 0
  const geo = new THREE.InstancedBufferGeometry()
  geo.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3))
  geo.setIndex([0, 1, 2, 0, 2, 3])
  const a = new THREE.InstancedBufferAttribute(at, 4).setUsage(THREE.DynamicDrawUsage)
  const b = new THREE.InstancedBufferAttribute(look, 4).setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute("aAt", a)
  geo.setAttribute("aLook", b)
  geo.instanceCount = COUNT
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uSun: { value: sun } },
    vertexShader: /* glsl */ `
      attribute vec4 aAt; attribute vec4 aLook; varying vec2 vP; varying vec4 vL; varying vec3 vSun; uniform vec3 uSun;
      void main() { vP = position.xy; vL = aLook; vSun = (viewMatrix * vec4(uSun, 0.0)).xyz;
        vec4 v = viewMatrix * vec4(aAt.xyz, 1.0); v.xy += position.xy * aAt.w; v.z += aAt.w * 0.4; gl_Position = projectionMatrix * v; }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP; varying vec4 vL; varying vec3 vSun; ${NOISE}
      void main() {
        float r = length(vP); if (r > 1.0) discard;
        vec3 q = vec3(vP * 1.7, vL.y * 20.0 + vL.z * 1.3);
        float n = tn3(q * 1.3) * 0.55 + tn3(q * 2.9 + 4.0) * 0.30 + tn3(q * 6.1) * 0.15;
        float d = 1.0 - smoothstep(mix(0.30, 0.05, vL.w), 0.98, r + (n - 0.5) * 1.15);
        vec3 nn = normalize(vec3(vP + (vec2(n, tn3(q * 1.3 + 9.0)) - 0.5) * 1.1, sqrt(max(1.0 - r * r, 0.05))));
        float l = 0.5 + 0.5 * dot(nn, normalize(vSun));
        gl_FragColor = vec4(mix(vec3(0.50, 0.56, 0.66), vec3(1.25, 1.18, 1.06), l * l) * (0.8 + 0.4 * n), d * vL.x);
        ${SQUEEZE}
      }`,
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = 5
  scene.add(mesh)
  let seed = 77
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  return {
    puff(p: THREE.Vector3, up: number, big: number, long: number) {
      const i = next
      next = (next + 1) % COUNT
      at.set([p.x, p.y, p.z, big * 0.3], i * 4)
      vel.set([(rnd() - 0.5) * 0.35, up * (0.85 + rnd() * 0.3), (rnd() - 0.5) * 0.35], i * 3)
      look.set([0, rnd(), 0, 0], i * 4)
      life[i] = 0.0001
      span[i] = long * (0.8 + rnd() * 0.4)
      size[i] = big
    },
    step(dt: number) {
      for (let i = 0; i < COUNT; i++) {
        if (life[i] <= 0) continue
        life[i] += dt
        const k = life[i] / span[i]
        if (k >= 1) {
          life[i] = 0
          look[i * 4] = 0
          at[i * 4 + 3] = 0
          continue
        }
        const drag = Math.exp(-dt * 1.7)
        // A light breeze takes it to the right and away.
        vel[i * 3] = vel[i * 3] * drag + 0.34 * (1 - drag)
        vel[i * 3 + 1] = vel[i * 3 + 1] * drag + 0.3 * (1 - drag)
        vel[i * 3 + 2] = vel[i * 3 + 2] * drag - 0.12 * (1 - drag)
        for (let c = 0; c < 3; c++) at[i * 4 + c] += vel[i * 3 + c] * dt
        at[i * 4 + 3] = size[i] * (0.08 + 1.55 * Math.pow(k, 0.62))
        look[i * 4] = Math.min(1, k * 14) * Math.pow(1 - k, 1.25) * 0.97
        look[i * 4 + 2] = life[i]
        look[i * 4 + 3] = Math.min(1, k * 1.6)
      }
      a.needsUpdate = b.needsUpdate = true
    },
    dispose() {
      geo.dispose()
      mat.dispose()
    },
  }
}

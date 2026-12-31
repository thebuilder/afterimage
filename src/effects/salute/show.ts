import * as THREE from "three"
import { LIGHTS } from "./light"
import { OUT, RAFTS } from "./town"
import type { Rgb, Shell, createShells } from "./shells"

/** Who sends up what, and when. No pictures in here. */
export const DEEP = OUT
const GOLD: Rgb = [1.0, 0.56, 0.16], SILVER: Rgb = [0.80, 0.88, 1.0], RED: Rgb = [1.0, 0.085, 0.075], GREEN: Rgb = [0.13, 1.0, 0.24], BLUE: Rgb = [0.12, 0.32, 1.0]
const TEAL: Rgb = [0.10, 0.86, 0.80], ROSE: Rgb = [1.0, 0.16, 0.42], VIOLET: Rgb = [0.52, 0.17, 1.0], AMBER: Rgb = [1.0, 0.36, 0.05]
const ball: Omit<Shell, "ink"> = { speed: 104, drag: 2.15, life: 1.9, tail: 0.26, width: 0.34, stars: 200, glitter: 0, coal: 0, shape: "ball", heart: 0.18, bright: 6.5 }
const long: Omit<Shell, "ink"> = { ...ball, speed: 98, drag: 1.95, life: 2.3, tail: 0.9, width: 0.28, stars: 170, glitter: 0.35, coal: 0.8, heart: 0, bright: 5.4 }
const crown: Omit<Shell, "ink"> = { speed: 66, drag: 1.28, life: 4.1, tail: 1.9, width: 0.26, stars: 130, glitter: 1, coal: 0.95, shape: "crown", heart: 0, bright: 4.6 }
const palm: Omit<Shell, "ink"> = { speed: 84, drag: 1.6, life: 2.6, tail: 1.1, width: 0.33, stars: 46, glitter: 1, coal: 0.85, shape: "palm", heart: 0, bright: 6.0 }
const ring: Omit<Shell, "ink"> = { ...ball, speed: 108, stars: 150, heart: 0.5, shape: "ring", life: 1.8 }
export const SHELLS: readonly Shell[] = [
  { ...long, ink: [RED, GOLD, GOLD] },
  { ...ball, ink: [TEAL, SILVER, AMBER] },
  { ...crown, ink: [GOLD, GOLD, GOLD] },
  { ...long, ink: [SILVER, SILVER, GOLD], coal: 0.35 },
  { ...ring, ink: [GOLD, SILVER, BLUE] },
  { ...long, ink: [GREEN, SILVER, GOLD] },
  { ...palm, ink: [GOLD, AMBER, GOLD] },
  { ...ball, ink: [BLUE, ROSE, SILVER], heart: 0.24 },
  { ...crown, ink: [SILVER, GOLD, SILVER], coal: 0.55 },
  { ...long, ink: [TEAL, SILVER, GOLD] },
  { ...ball, ink: [AMBER, GREEN, SILVER] },
  { ...crown, ink: [GOLD, GOLD, GOLD] },
  { ...ball, ink: [VIOLET, SILVER, GOLD] },
]

export interface Rocket {
  at: THREE.Vector3
  go: THREE.Vector3
  to: THREE.Vector3
  age: number
  shell: number
  /** The finger that holds it, while one does. */
  held: number
  mine: boolean
  gone: boolean
}
export type Heard = { kind: "lift" | "burst" | "crackle"; x: number; far: number; loud: number }

export function createShow(random: () => number, shells: ReturnType<typeof createShells>, lights: { uAt: { value: THREE.Vector4[] }; uGlow: { value: THREE.Vector3[] } }) {
  const rockets: Rocket[] = []
  const lit = Array.from({ length: LIGHTS }, () => ({ age: 99, last: 1, ink: new THREE.Vector3(), power: 0 }))
  let heard: Heard[] = []
  let clock = 0, next = 0, turn = 0, light = 0, shedding = 0, side = 1
  const still = new THREE.Vector3()

  const launch = (to: THREE.Vector3, held = -1, mine = false) => {
    if (rockets.length > 9) return
    // From whichever raft lies nearest under it.
    const x = RAFTS.reduce((a, b) => (Math.abs(b - to.x) < Math.abs(a - to.x) ? b : a)) + (random() - 0.5) * 5
    rockets.push({ at: new THREE.Vector3(x, 1.5, DEEP), go: new THREE.Vector3((to.x - x) * 0.15, 115, 0), to: to.clone(), age: 0, shell: turn++ % SHELLS.length, held, mine, gone: false })
    heard.push({ kind: "lift", x, far: 0, loud: mine ? 1 : 0.6 })
    for (let i = 0; i < 26; i++) shells.shed(x, 1.5, DEEP, (random() - 0.5) * 14, 8 + random() * 34, (random() - 0.5) * 8, 0.25 + random() * 0.5, [3.4, 1.9, 0.8], 0.5, clock)
  }
  const burst = (r: Rocket, scale: number, roof: number, see: (slot: number, at: THREE.Vector3) => void) => {
    r.gone = true
    const s = SHELLS[r.shell]
    let size = r.mine ? Math.min(1.5, 1.2 + r.age * 0.14) * (0.5 + 0.5 * scale) : (0.84 + random() * 0.3) * scale
    // Never so big that the top of the picture cuts it.
    size = Math.max(r.mine ? 0.85 : 0.5, Math.min(size, ((roof - r.at.y - (r.mine ? (r.go.y * 0.2) / s.drag : 0)) / s.speed) * s.drag * 1.02))
    shells.open(s, r.at, r.mine ? r.go.clone().multiplyScalar(0.2) : still.set(r.go.x * 0.2, 3, 0), size)
    const l = lit[light]
    l.age = 0
    l.last = s.life
    l.ink.set(...s.ink[0]).multiplyScalar(0.74).add(new THREE.Vector3(...s.ink[2]).multiplyScalar(0.12)).addScalar(0.02)
    l.power = s.bright * 720 * size * (s.shape === "palm" ? 0.7 : 1) * (r.mine ? 1.4 : 1)
    lights.uAt.value[light].set(r.at.x, r.at.y, r.at.z, 0)
    see(light, r.at)
    light = (light + 1) % LIGHTS
    heard.push({ kind: "burst", x: r.at.x, far: r.at.y, loud: size * (r.mine ? 1 : 0.7) })
    if (s.glitter > 0.3) heard.push({ kind: "crackle", x: r.at.x, far: r.at.y, loud: s.glitter * 0.6 })
  }

  return {
    rockets,
    launch,
    hush() {
      next = Math.max(next, clock + 3.4)
    },
    take() {
      const h = heard
      heard = []
      return h
    },
    get clock() {
      return clock
    },
    step(dt: number, mid: number, wide: number, low: number, tall: number, scale: number, roof: number, see: (slot: number, at: THREE.Vector3) => void) {
      clock += dt
      if (clock > next) {
        side = -side
        const two = random() < 0.3
        for (let i = 0; i < (two ? 2 : 1); i++) {
          const s = two ? (i ? 1 : -1) : side
          launch(new THREE.Vector3(mid + (s < 0 ? -0.24 - 0.5 * random() : -0.08 + 0.5 * random()) * wide, low + (tall - low) * (s < 0 ? random() : 0.55 + 0.45 * random()), DEEP + 26 - 96 * random()))
        }
        next = clock + 0.36 + random() * 0.56 + (random() < 0.1 ? 0.9 : 0)
      }
      shedding += dt * 460
      const n = Math.floor(shedding)
      shedding -= n
      for (const r of rockets) {
        r.age += dt
        const was = r.at.clone(), gap = r.to.clone().sub(r.at)
        // Held, it circles the fingertip like a moth.
        if (r.held >= 0) gap.add(new THREE.Vector3(Math.cos(r.age * 13) * 2.6, Math.sin(r.age * 13) * 2.6, 0))
        const far = gap.length(), top = Math.min(165, far * 5.2 + 12)
        r.go.lerp(gap.multiplyScalar(top / Math.max(far, 1e-3)), 1 - Math.exp(-dt * (1 + 8 * Math.min(1, r.age / 0.32) ** 2)))
        r.at.addScaledVector(r.go, dt)
        for (let i = 0; i < n; i++) {
          const k = (i + random()) / n, j = 3.2
          shells.shed(was.x + (r.at.x - was.x) * k, was.y + (r.at.y - was.y) * k, r.at.z, r.go.x * 0.12 + (random() - 0.5) * j, r.go.y * 0.12 + (random() - 0.5) * j, (random() - 0.5) * j, 0.5 + random() * random() * 2.0, [5.6, 2.9, 1.1], 0.18 + 0.42 * random() ** 3, clock - dt * (1 - k))
        }
        // Close behind it the sparks run together.
        for (let i = 0; i < n * 2; i++) {
          const k = (i + random()) / (n * 2)
          shells.shed(was.x + (r.at.x - was.x) * k, was.y + (r.at.y - was.y) * k, r.at.z, r.go.x * 0.2 + (random() - 0.5) * 1.5, r.go.y * 0.2 + (random() - 0.5) * 1.5, 0, 0.12 + random() * 0.3, [6.5, 3.8, 1.7], 0.55, clock - dt * (1 - k))
        }
        shells.shed(r.at.x, r.at.y, r.at.z, 0, 0, 0, 0.05, [16, 11, 6], 1.7, clock)
        if (r.held < 0 ? far < 7 || r.age > 1.7 : r.age > 6) burst(r, scale, roof, see)
      }
      for (let i = rockets.length - 1; i >= 0; i--) if (rockets[i].gone) rockets.splice(i, 1)
      lit.forEach((l, i) => {
        l.age += dt
        const t = l.age / l.last, on = l.age > l.last ? 0 : l.power * (1.5 * Math.exp(-l.age * 9) + 0.9 * (1 - t) ** 3 * (1 + 0.5 * Math.min(1, l.age * 3)))
        lights.uGlow.value[i].copy(l.ink).multiplyScalar(on)
        lights.uAt.value[i].y -= dt * 2.5
      })
      shells.step(dt, clock)
    },
  }
}

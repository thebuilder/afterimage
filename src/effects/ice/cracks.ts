import * as THREE from "three"

/**
 * The lake's fractures. Each is a line of nodes on the surface, found once when
 * it starts and then uncovered as its front runs along it. A running crack
 * stops where it meets an older one, which is what makes a net of them look
 * like ice and not like scribble.
 */
export const NODES = 64
export const SLOTS = 168
/** More than this and the oldest freeze shut again. */
const MOST = 146
const HEAL = 3.5

interface Crack {
  slot: number
  n: number
  length: number
  born: number
  speed: number
  dies: number
  xs: Float32Array
  zs: Float32Array
  /** The box it lies in: x from and to, z from and to. */
  box: [number, number, number, number]
}

export interface Run {
  /** Seconds until its front gets here. */
  delay?: number
  speed?: number
  /** How far down it goes. */
  depth?: number
  bend?: number
  branch?: number
  /** Chance of running on through an older crack. */
  through?: number
  /** Where it may go. It stops at the edge of that. */
  within?: (x: number, z: number) => boolean
  /** It thins out where it starts too, having come from nowhere in sight. */
  loose?: boolean
}

export function createCracks(random: () => number) {
  const nodes = new Float32Array(NODES * SLOTS * 4)
  const slots = new Float32Array(2 * SLOTS * 4)
  const tex = (data: Float32Array, w: number) => {
    const t = new THREE.DataTexture(data, w, SLOTS, THREE.RGBAFormat, THREE.FloatType)
    t.needsUpdate = true
    return t
  }
  const tNodes = tex(nodes, NODES)
  const tSlots = tex(slots, 2)
  let live: Crack[] = []
  const free = Array.from({ length: SLOTS }, (_, i) => SLOTS - 1 - i)
  let now = 0
  let led: { c: Crack; x: number; z: number; since: number; side: number } | null = null

  const stale = () => {
    tNodes.needsUpdate = true
    tSlots.needsUpdate = true
  }

  function open(speed: number, delay: number, depth: number): Crack | null {
    const alive = live.filter((c) => c.dies === 0)
    for (let i = 0; i <= alive.length - MOST; i++) {
      alive[i].dies = now
      slots[alive[i].slot * 8 + 7] = now
    }
    if (!free.length) {
      // None healed in time: take the one that has been healing longest.
      const c = live.find((o) => o !== led?.c)
      if (!c) return null
      live = live.filter((o) => o !== c)
      free.push(c.slot)
    }
    const slot = free.pop()!
    const c: Crack = { slot, n: 0, length: 0, born: now + delay, speed, dies: 0, xs: new Float32Array(NODES), zs: new Float32Array(NODES), box: [1e9, -1e9, 1e9, -1e9] }
    slots.set([c.born, speed, depth, random() * 100, 0, 0, (random() - 0.5) * 1.1, 0], slot * 8)
    live.push(c)
    return c
  }

  function add(c: Crack, x: number, z: number) {
    if (c.n > 0) c.length += Math.hypot(x - c.xs[c.n - 1], z - c.zs[c.n - 1])
    c.xs[c.n] = x
    c.zs[c.n] = z
    c.box = [Math.min(c.box[0], x), Math.max(c.box[1], x), Math.min(c.box[2], z), Math.max(c.box[3], z)]
    // The rest of the row waits at the last node, so nothing is drawn past it.
    for (let i = c.n; i < NODES; i++) nodes.set([x, z, c.length, 0], (c.slot * NODES + i) * 4)
    c.n++
    slots[c.slot * 8 + 4] = c.n
    slots[c.slot * 8 + 5] = c.length
  }

  /** Where the step from a to b first meets another crack, as a share of the step, or 2. */
  function meets(ax: number, az: number, bx: number, bz: number, self: Crack) {
    let best = 2
    for (const c of live) {
      if (c === self || c.dies) continue
      if (Math.max(ax, bx) < c.box[0] || Math.min(ax, bx) > c.box[1] || Math.max(az, bz) < c.box[2] || Math.min(az, bz) > c.box[3]) continue
      for (let i = 0; i + 1 < c.n; i++) {
        const px = c.xs[i], pz = c.zs[i], rx = c.xs[i + 1] - px, rz = c.zs[i + 1] - pz
        const dx = bx - ax, dz = bz - az
        const den = dx * rz - dz * rx
        if (Math.abs(den) < 1e-9) continue
        const t = ((px - ax) * rz - (pz - az) * rx) / den
        const u = ((px - ax) * dz - (pz - az) * dx) / den
        if (t > 1e-3 && t < best && t <= 1 && u >= 0 && u <= 1) best = t
      }
    }
    return best
  }

  function run(x: number, z: number, heading: number, length: number, o: Run = {}) {
    const { delay = 0, speed = 15, depth = 0.6, bend = 1, branch = 0.5, through = 0.25, within, loose = false } = o
    const c = open(speed, delay, depth)
    if (!c) return
    if (loose) slots[c.slot * 8 + 3] += 2000
    add(c, x, z)
    const steps = Math.min(NODES - 1, Math.max(9, Math.round(length / 0.045)))
    const step = length / steps
    // It wanders in long curves with small kinks, and is drawn back to its heading.
    const k1 = 0.5 + random() * 0.8, k2 = 2.2 + random() * 2, p1 = random() * 6.3, p2 = random() * 6.3
    let from = 0
    let next = length * (0.18 + random() * 0.3)
    for (let i = 1; i <= steps; i++) {
      const s = i * step
      const a = heading + bend * (0.34 * Math.sin((s / length) * 6 * k1 + p1) - 0.34 * Math.sin(p1) + 0.14 * Math.sin((s / length) * 14 * k2 + p2) + (random() - 0.5) * 0.36)
      const nx = x + Math.sin(a) * step
      const nz = z - Math.cos(a) * step
      if (within && !within(nx, nz)) break
      const t = i > 1 ? meets(x, z, nx, nz, c) : 2
      if (t <= 1 && random() > through) {
        add(c, x + (nx - x) * t, z + (nz - z) * t)
        // Marked as ending on another, so it is not drawn thinning out.
        slots[c.slot * 8 + 3] += 1000
        break
      }
      add(c, nx, nz)
      x = nx
      z = nz
      if (s - from > next && s < length * 0.72 && length > 0.5 && branch > 0 && random() < branch * 1.5) {
        from = s
        next = length * (0.16 + random() * 0.3)
        const side = random() < 0.5 ? -1 : 1
        run(x, z, a + side * (0.4 + random() * 0.55), length * (0.12 + random() * 0.32), { delay: delay + s / speed, speed: speed * 0.7, depth: depth * (0.45 + random() * 0.4), bend, branch: branch > 0.3 && length > 2 ? 0.25 : 0, through, within })
      }
    }
    stale()
  }

  return {
    tNodes,
    tSlots,
    run,
    /** A blow: rays and broken rings round it, and two runs away from it. `k`: the size of things out there. */
    star(x: number, z: number, k: number, hard = 1) {
      const n = 6 + Math.floor(random() * 3)
      const a0 = random() * 6.28
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i + (random() - 0.5) * 0.55) / n) * 6.283
        run(x, z, a, k * (0.35 + random() ** 2 * 1.5) * hard, { speed: 9 * k, depth: 0.10 + random() * 0.22, bend: 0.32, branch: 0.3, through: 1 })
      }
      // Across the view and away from it, so that both can be seen to go.
      const away = (random() < 0.5 ? -1 : 1) * (0.75 + random() * 0.6)
      for (const s of [0, Math.PI]) run(x, z, away + s + (random() - 0.5) * 0.4, k * (5.5 + random() * 4) * hard, { speed: 10 * Math.sqrt(k), depth: 0.7 + random() * 0.5, bend: 0.5, branch: 0.6, through: 0.96 })
      stale()
    },
    /** The hand leads a crack from here. */
    lead(x: number, z: number) {
      const c = open(400, 0, 1.15)
      if (!c) return
      add(c, x, z)
      led = { c, x, z, since: 0, side: random() < 0.5 ? -1 : 1 }
      stale()
    },
    /** It has come this far. Returns how many side cracks sprang off. */
    follow(x: number, z: number, k: number) {
      if (!led) return 0
      let sprung = 0
      const step = 0.075 * k
      for (let guard = 0; guard < 40; guard++) {
        const dx = x - led.x, dz = z - led.z, d = Math.hypot(dx, dz)
        if (d < step) break
        // Not quite where the hand went: ice breaks in short straight pieces.
        const off = (random() - 0.5) * 0.42 * step
        const nx = led.x + (dx / d) * step - (dz / d) * off
        const nz = led.z + (dz / d) * step + (dx / d) * off
        add(led.c, nx, nz)
        led.x = nx
        led.z = nz
        led.since += step
        if (led.since > (0.55 + random() * 0.8) * k) {
          led.since = 0
          led.side *= random() < 0.75 ? -1 : 1
          run(nx, nz, Math.atan2(dx, -dz) + led.side * (0.5 + random() * 0.75), k * (0.35 + random() ** 2 * 2.6), { speed: 11 * k, depth: 0.12 + random() * 0.4, bend: 0.5, branch: 0.25, through: 0.3 })
          sprung++
        }
        if (led.c.n === NODES) {
          const next = open(400, 0, 1.15)
          if (!next) {
            led = null
            break
          }
          add(next, nx, nz)
          led.c = next
        }
        stale()
      }
      return sprung
    },
    /** Let go: it runs on a little by itself. */
    leave(k: number) {
      if (!led) return
      const { c, x, z } = led
      led = null
      if (c.n < 3) return
      const j = Math.max(0, c.n - 5)
      run(x, z, Math.atan2(x - c.xs[j], -(z - c.zs[j])), k * (0.8 + random() * 1.6), { speed: 14 * k, depth: 0.5, branch: 0.4 })
    },
    tick(t: number) {
      now = t
      const gone = live.filter((c) => c.dies && t - c.dies > HEAL)
      if (!gone.length) return
      live = live.filter((c) => !gone.includes(c))
      for (const c of gone) {
        free.push(c.slot)
        slots[c.slot * 8 + 4] = 0
        for (let i = 0; i < NODES; i++) nodes.set([0, 999, 0, 0], (c.slot * NODES + i) * 4)
      }
      stale()
    },
    dispose() {
      tNodes.dispose()
      tSlots.dispose()
    },
  }
}

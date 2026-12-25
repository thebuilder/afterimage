/**
 * The school. Each fish steers by a handful of local rules: keep a little room
 * from its neighbours, swim the way they swim, circle the school's centre at
 * its own radius and depth (a bait ball mills round like a slow tornado), go
 * for food it can see, keep clear of the hand, and bolt when something fast
 * comes close. Fear passes from fish to fish, so a fright runs through the
 * school as a wave, and every fish that turns hard flashes its silver side.
 *
 * Neighbours come from a uniform grid rebuilt each step (counting sort), so a
 * step costs about the number of fish times the handful that share a cell.
 */

export const MAX_FISH = 1400
export const MAX_FOOD = 90

const CELL = 0.42
const GX = 48
const GY = 30
const GZ = 48

export interface School {
  readonly n: number
  readonly pos: Float32Array
  readonly vel: Float32Array
  readonly phase: Float32Array
  readonly fear: Float32Array
  readonly roll: Float32Array
  readonly size: Float32Array
  readonly food: Float32Array
  foodCount: number
  readonly centre: [number, number, number]
  step(dt: number, t: number, hand: Hand): void
  drop(x: number, y: number, z: number): void
  startle(x: number, y: number, z: number, radius: number): void
}

export interface Hand {
  /** World point of the pointer, at the school's depth. */
  readonly x: number
  readonly y: number
  readonly z: number
  /** 0..1 how present the hand is. */
  readonly on: number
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

export function createSchool(): School {
  const n = MAX_FISH
  const r = rng(7)
  const pos = new Float32Array(n * 3)
  const vel = new Float32Array(n * 3)
  const phase = new Float32Array(n)
  const fear = new Float32Array(n)
  const roll = new Float32Array(n)
  const size = new Float32Array(n)
  const ringR = new Float32Array(n)
  const layer = new Float32Array(n)
  const hunger = new Float32Array(n)
  const head = new Float32Array(n * 3)
  const food = new Float32Array(MAX_FOOD * 4) // x, y, z, age
  const centre: [number, number, number] = [2.2, 4.4, -1.0]
  let foodCount = 0
  const startleAt = [0, 0, 0]

  for (let i = 0; i < n; i++) {
    // A filled disc of rings, thick in the middle: a ball, not a doughnut.
    const u = r()
    ringR[i] = 0.45 + 2.6 * Math.sqrt(u)
    layer[i] = (r() + r() + r() - 1.5) * 1.5 * (1.15 - 0.45 * u)
    hunger[i] = 0.35 + 0.65 * r()
    size[i] = 0.82 + 0.36 * r()
    phase[i] = r() * 6.283
    const a = r() * 6.283
    pos[i * 3] = centre[0] + Math.cos(a) * ringR[i]
    pos[i * 3 + 1] = centre[1] + layer[i]
    pos[i * 3 + 2] = centre[2] + Math.sin(a) * ringR[i]
    vel[i * 3] = -Math.sin(a) * 1.4
    vel[i * 3 + 2] = Math.cos(a) * 1.4
    head[i * 3] = -Math.sin(a)
    head[i * 3 + 2] = Math.cos(a)
  }

  const cells = GX * GY * GZ
  const cellStart = new Int32Array(cells + 1)
  const cellOf = new Int32Array(n)
  const sorted = new Int32Array(n)
  const fill = new Int32Array(cells)

  function rebuild(cx: number, cy: number, cz: number) {
    cellStart.fill(0)
    for (let i = 0; i < n; i++) {
      const gx = Math.floor((pos[i * 3] - cx) / CELL + GX / 2)
      const gy = Math.floor((pos[i * 3 + 1] - cy) / CELL + GY / 2)
      const gz = Math.floor((pos[i * 3 + 2] - cz) / CELL + GZ / 2)
      if (gx < 0 || gy < 0 || gz < 0 || gx >= GX || gy >= GY || gz >= GZ) {
        cellOf[i] = -1
        continue
      }
      const c = (gz * GY + gy) * GX + gx
      cellOf[i] = c
      cellStart[c + 1]++
    }
    for (let c = 0; c < cells; c++) cellStart[c + 1] += cellStart[c]
    fill.set(cellStart.subarray(0, cells))
    for (let i = 0; i < n; i++) {
      const c = cellOf[i]
      if (c >= 0) sorted[fill[c]++] = i
    }
  }

  function step(dt: number, t: number, hand: Hand) {
    // The school's centre wanders slowly through the right half of the view.
    centre[0] = 2.0 + 1.3 * Math.sin(t * 0.061) + 0.5 * Math.sin(t * 0.17)
    centre[1] = 4.5 + 0.7 * Math.sin(t * 0.083 + 1.0)
    centre[2] = -1.2 + 1.6 * Math.cos(t * 0.047)
    const [cx, cy, cz] = centre
    rebuild(cx, cy, cz)

    // Food sinks and swirls a little.
    for (let k = 0; k < foodCount; k++) {
      const o = k * 4
      food[o + 3] += dt
      const a = food[o + 3]
      food[o + 1] -= dt * (0.16 + 0.05 * Math.sin(k * 3.1))
      food[o] += Math.sin(a * 1.3 + k) * 0.08 * dt
      food[o + 2] += Math.cos(a * 1.1 + k * 1.7) * 0.08 * dt
      if (food[o + 1] < 0.15 || a > 40) removeFood(k--)
    }

    const sep = 0.26
    const sep2 = sep * sep
    const look2 = (CELL * 1.0) ** 2
    const fearDecay = Math.exp(-dt * 0.9)
    for (let i = 0; i < n; i++) {
      const ix = i * 3
      const px = pos[ix], py = pos[ix + 1], pz = pos[ix + 2]
      let vx = vel[ix], vy = vel[ix + 1], vz = vel[ix + 2]

      // Mill: circle the centre at this fish's own radius and depth.
      const dx = px - cx, dz = pz - cz
      const rh = Math.hypot(dx, dz) + 1e-5
      const tx = -dz / rh, tz = dx / rh
      const swim = 1.35 + 0.25 * Math.sin(t * 0.3 + i)
      let wx = tx * swim + (dx / rh) * (ringR[i] - rh) * 0.9
      let wz = tz * swim + (dz / rh) * (ringR[i] - rh) * 0.9
      let wy = (cy + layer[i] + 0.25 * Math.sin(t * 0.5 + i * 0.37) - py) * 0.8

      // Food: the hungry ones go for the nearest flake they can see.
      if (foodCount > 0) {
        let best = -1
        let bd = 30
        for (let k = 0; k < foodCount; k++) {
          const o = k * 4
          const d2 = (food[o] - px) ** 2 + (food[o + 1] - py) ** 2 + (food[o + 2] - pz) ** 2
          if (d2 < bd) {
            bd = d2
            best = k
          }
        }
        if (best >= 0) {
          const o = best * 4
          const d = Math.sqrt(bd) + 1e-5
          if (d < 0.1) {
            removeFood(best)
          } else {
            const pull = hunger[i] * (1 - Math.min(1, d / 5.5))
            const s = 2.4
            wx += (((food[o] - px) / d) * s - wx) * pull
            wy += (((food[o + 1] - py) / d) * s - wy) * pull
            wz += (((food[o + 2] - pz) / d) * s - wz) * pull
          }
        }
      }

      // The hand: keep clear of it.
      if (hand.on > 0.01) {
        const hx = px - hand.x, hy = py - hand.y, hz = pz - hand.z
        const d = Math.sqrt(hx * hx + hy * hy + hz * hz) + 1e-5
        const r0 = 1.5
        if (d < r0) {
          const k = (1 - d / r0) ** 2 * 6 * hand.on
          wx += (hx / d) * k
          wy += (hy / d) * k
          wz += (hz / d) * k
        }
      }

      // Neighbours: room, alignment, and fear passed along.
      let sx = 0, sy = 0, sz = 0
      let ax = 0, ay = 0, az = 0, na = 0
      let f = fear[i] * fearDecay
      const c = cellOf[i]
      if (c >= 0) {
        const gx = c % GX
        const gy = Math.floor(c / GX) % GY
        const gz = Math.floor(c / (GX * GY))
        for (let oz = -1; oz <= 1; oz++) {
          const zz = gz + oz
          if (zz < 0 || zz >= GZ) continue
          for (let oy = -1; oy <= 1; oy++) {
            const yy = gy + oy
            if (yy < 0 || yy >= GY) continue
            for (let ox = -1; ox <= 1; ox++) {
              const xx = gx + ox
              if (xx < 0 || xx >= GX) continue
              const cc = (zz * GY + yy) * GX + xx
              for (let s = cellStart[cc], e = cellStart[cc + 1]; s < e; s++) {
                const j = sorted[s]
                if (j === i) continue
                const jx = j * 3
                const ex = px - pos[jx], ey = py - pos[jx + 1], ez = pz - pos[jx + 2]
                const d2 = ex * ex + ey * ey + ez * ez
                if (d2 > look2) continue
                if (d2 < sep2) {
                  const k = (sep2 - d2) / sep2 / (Math.sqrt(d2) + 0.02)
                  sx += ex * k
                  sy += ey * k
                  sz += ez * k
                }
                ax += vel[jx]
                ay += vel[jx + 1]
                az += vel[jx + 2]
                na++
                // A fright jumps to the neighbours, a little weaker.
                const fj = fear[j] * 0.93
                if (fj > f + 0.04 && fj > 0.25) f = fj
              }
            }
          }
        }
      }
      fear[i] = f
      if (na > 0) {
        wx += (ax / na - vx) * 0.35
        wy += (ay / na - vy) * 0.35
        wz += (az / na - vz) * 0.35
      }
      wx += sx * 0.7
      wy += sy * 0.7
      wz += sz * 0.7

      // Bolt away from where the fright began.
      if (f > 0.05) {
        const bx = px - startleAt[0], by = py - startleAt[1], bz = pz - startleAt[2]
        const bd = Math.hypot(bx, by, bz) + 1e-5
        const k = f * 5.5
        wx += (bx / bd) * k
        wy += (by / bd) * k * 0.6
        wz += (bz / bd) * k
      }

      // Steer toward what the rules want, quicker when frightened.
      const agility = 2.2 + 6 * f
      const kk = 1 - Math.exp(-dt * agility)
      vx += (wx - vx) * kk
      vy += (wy - vy) * kk
      vz += (wz - vz) * kk
      let sp = Math.hypot(vx, vy, vz)
      const maxS = 3.2 + 3.5 * f
      if (sp > maxS) {
        vx *= maxS / sp
        vy *= maxS / sp
        vz *= maxS / sp
        sp = maxS
      }
      if (sp < 0.6) {
        const k = 0.6 / (sp + 1e-5)
        vx *= k
        vy *= k
        vz *= k
        sp = 0.6
      }
      // Stay between the sand and the surface.
      if (py < 1.0) vy += (1.0 - py) * 3 * dt
      if (py > 8.8) vy -= (py - 8.8) * 3 * dt
      vel[ix] = vx
      vel[ix + 1] = vy
      vel[ix + 2] = vz
      pos[ix] = px + vx * dt
      pos[ix + 1] = py + vy * dt
      pos[ix + 2] = pz + vz * dt

      // Bank into turns: a hard turn shows the flank to the light.
      const hx = vx / sp, hy = vy / sp, hz = vz / sp
      const turn = (head[ix + 2] * hx - head[ix] * hz) / Math.max(dt, 1e-3)
      head[ix] = hx
      head[ix + 1] = hy
      head[ix + 2] = hz
      const want = Math.max(-1.2, Math.min(1.2, turn * 0.35)) + f * Math.sin(phase[i] * 0.5) * 0.9
      roll[i] += (want - roll[i]) * (1 - Math.exp(-dt * 6))
      phase[i] += dt * (6 + sp * 5.5)
    }
  }

  function removeFood(k: number) {
    const last = foodCount - 1
    if (k !== last) for (let c = 0; c < 4; c++) food[k * 4 + c] = food[last * 4 + c]
    foodCount--
  }

  return {
    n,
    pos,
    vel,
    phase,
    fear,
    roll,
    size,
    food,
    get foodCount() {
      return foodCount
    },
    set foodCount(v: number) {
      foodCount = v
    },
    centre,
    step,
    drop(x: number, y: number, z: number) {
      if (foodCount >= MAX_FOOD) return
      const o = foodCount * 4
      food[o] = x
      food[o + 1] = y
      food[o + 2] = z
      food[o + 3] = 0
      foodCount++
    },
    startle(x: number, y: number, z: number, radius: number) {
      startleAt[0] = x
      startleAt[1] = y
      startleAt[2] = z
      for (let i = 0; i < n; i++) {
        const d = Math.hypot(pos[i * 3] - x, pos[i * 3 + 1] - y, pos[i * 3 + 2] - z)
        if (d < radius) fear[i] = Math.max(fear[i], 1 - 0.3 * (d / radius))
      }
    },
  }
}

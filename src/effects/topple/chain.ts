/**
 * The chain. Dominoes stand along one long spiral, each a rigid board that
 * pivots on its front bottom edge. A falling domino swings down under
 * gravity until its top meets the next one, knocks it, and then leans on it:
 * its angle may never pass the angle at which its top rests against the back
 * of the next board. That one rule, applied from the far end back to the
 * start every step, makes the wave, the stack of leaning boards behind it,
 * and lets a board you set upright prop the one behind it at the right angle.
 */

export const H = 1
export const W = 0.5
export const T = 0.16
export const S = 0.6
const GAP = S - T

export const STANDING = 0
export const FALLING = 1
export const RIGHTING = 2

export interface Chain {
  readonly n: number
  readonly x: Float32Array
  readonly z: Float32Array
  readonly yaw: Float32Array
  readonly theta: Float32Array
  readonly state: Uint8Array
  /** Time of the last knock or righting, for the idle loop. */
  readonly active: () => number
  step(dt: number, t: number, gravity: number): void
  knock(i: number, w: number): void
  right(i: number): void
  nearest(px: number, pz: number, maxD: number): number
  fallen(): number
  /** Lay the first k boards down as if the wave had already passed them. */
  lay(k: number): void
}

/** Largest angle domino i can have while domino i+1 stands at `next`. */
function lean(next: number) {
  return next + Math.asin(Math.min(1, (GAP * Math.cos(next)) / H))
}
const CONTACT = lean(0)
const FLAT = Math.PI / 2
const REST = FLAT - 0.035

export function createChain(count: number, r0: number, armGap: number): Chain {
  const n = count
  const x = new Float32Array(n)
  const z = new Float32Array(n)
  const yaw = new Float32Array(n)
  const theta = new Float32Array(n)
  const omega = new Float32Array(n)
  const state = new Uint8Array(n)
  const a = armGap / (Math.PI * 2)
  let phi = r0 / a
  for (let i = 0; i < n; i++) {
    const r = a * phi
    x[i] = Math.cos(phi) * r
    z[i] = Math.sin(phi) * r
    // Facing along the spiral, outward.
    const dx = Math.cos(phi) * a - Math.sin(phi) * r
    const dz = Math.sin(phi) * a + Math.cos(phi) * r
    yaw[i] = Math.atan2(dx, dz)
    phi += S / Math.sqrt(r * r + a * a)
  }
  let lastActive = -99
  const knockFrom = (i: number, w: number) => {
    if (i < 0 || i >= n || state[i] !== STANDING) return
    state[i] = FALLING
    omega[i] = w
    theta[i] = Math.max(theta[i], 0.03)
  }
  let fallenCount = 0

  return {
    n,
    x,
    z,
    yaw,
    theta,
    state,
    active: () => lastActive,
    step(dt: number, t: number, gravity: number) {
      // Swing: a board on its edge, I = mh^2/3, torque from its centre.
      const k = (1.5 * gravity) / H
      for (let i = 0; i < n; i++) {
        const s = state[i]
        if (s === FALLING) {
          omega[i] += k * Math.sin(theta[i] + 0.02) * dt
          theta[i] += omega[i] * dt
        } else if (s === RIGHTING) {
          theta[i] -= dt * (2.5 + theta[i] * 5)
          omega[i] = 0
          if (theta[i] <= 0) {
            theta[i] = 0
            state[i] = STANDING
          }
        }
      }
      // Lean: from the far end back, nobody passes the board in front.
      fallenCount = 0
      for (let i = n - 1; i >= 0; i--) {
        const lim = i === n - 1 ? FLAT : Math.min(REST, lean(theta[i + 1]))
        if (theta[i] > lim) {
          theta[i] = lim
          if (i < n - 1) {
            // The knock: a board meets one still standing and hands on
            // most of its swing.
            if (state[i + 1] === STANDING && state[i] === FALLING) {
              state[i + 1] = FALLING
              omega[i + 1] = Math.max(omega[i + 1], omega[i] * 0.97 + 0.5)
              lastActive = Math.max(lastActive, t - 2)
            }
            omega[i] = Math.min(omega[i], omega[i + 1])
          } else omega[i] = 0
        }
        if (theta[i] > CONTACT + 0.1) fallenCount++
      }
    },
    knock: knockFrom,
    right(i: number) {
      if (i < 0) return
      if (state[i] === STANDING && theta[i] === 0) return
      state[i] = RIGHTING
      omega[i] = 0
    },
    nearest(px: number, pz: number, maxD: number) {
      let best = -1
      let bd = maxD * maxD
      for (let i = 0; i < n; i++) {
        const d = (x[i] - px) ** 2 + (z[i] - pz) ** 2
        if (d < bd) {
          bd = d
          best = i
        }
      }
      return best
    },
    fallen: () => fallenCount,
    lay(k: number) {
      for (let i = 0; i < k; i++) {
        state[i] = FALLING
        theta[i] = REST
      }
      // The last few still lean on each other, up to the one going over.
      for (let i = k - 1; i >= 0; i--) {
        const lim = Math.min(REST, lean(theta[i + 1]))
        if (theta[i] <= lim) break
        theta[i] = lim
      }
      knockFrom(k, 2.4)
    },
  }
}

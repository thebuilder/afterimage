/**
 * A dual-line stunt kite in the wind window. The kite lives on a sphere of
 * radius L round the flyer's hands, held downwind. Its state is where it is
 * on that sphere (azimuth phi, elevation theta) and which way it is heading
 * across it (psi: 0 flies straight up toward the zenith, positive turns it
 * to the flyer's right). It always flies forward; pulling one line harder
 * than the other turns it. It is fastest in the middle of the window, low
 * and straight downwind, and slows to a hover at the edges and overhead.
 */

export interface Flight {
  phi: number
  theta: number
  psi: number
  speed: number
  /** Turning rate the lines are asking for, rad/s, smoothed. */
  turn: number
}

export const LINE = 22
/** As high as it climbs, still in the same picture as the sea. */
const TOP = 0.56

export function newFlight(): Flight {
  return { phi: -0.35, theta: 0.45, psi: 0.9, speed: 8, turn: 0 }
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

/** Angle a - b wrapped to (-pi, pi]. */
export function angleDiff(a: number, b: number) {
  let d = a - b
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * One step. `steer` in -1..1 is how hard the flyer pulls right over left,
 * `pull` in 0..1 is how hard they draw both lines in (more power), `gust`
 * the wind's own variation round 1.
 */
export function fly(f: Flight, dt: number, steer: number, pull: number, gust: number, wind: number) {
  const power = Math.max(0, Math.cos(f.theta) * Math.cos(f.phi)) // 1 in the middle of the window
  // Gravity helps a kite diving and slows one climbing.
  const climb = Math.cos(f.psi) * Math.cos(f.theta)
  const target = wind * gust * (2.2 + 17 * power * power * (1 + 0.9 * pull)) - 3.2 * climb + 0.8
  f.speed += (Math.max(1.2, target) - f.speed) * (1 - Math.exp(-dt * 1.8))

  // Turning: the lines, plus the kite weathervaning gently to the zenith
  // when nobody steers, and a hard turn up if it is about to hit the sand.
  let want = steer * (2.6 + f.speed * 0.13)
  if (Math.abs(steer) < 0.05) want += -Math.sin(f.psi) * 0.55
  const low = clamp((0.22 - f.theta) / 0.16, 0, 1)
  if (low > 0 && Math.cos(f.psi) < 0.3) want += (angleDiff(0, f.psi) > 0 ? 1 : -1) * 6 * low
  f.turn += (want - f.turn) * (1 - Math.exp(-dt * 9))
  f.psi = angleDiff(f.psi + f.turn * dt, 0)

  // Move across the sphere.
  const v = f.speed / LINE
  f.theta += Math.cos(f.psi) * v * dt
  f.phi += (Math.sin(f.psi) * v * dt) / Math.max(0.2, Math.cos(f.theta))
  // The window's edges: the kite stalls there and slides along.
  if (f.theta > TOP) {
    f.theta = TOP
    if (Math.cos(f.psi) > 0) f.psi += angleDiff(Math.sign(f.psi || 1) * Math.PI / 2, f.psi) * Math.min(1, dt * 3)
  }
  if (f.theta < 0.06) f.theta = 0.06
  const edge = 0.95
  if (Math.abs(f.phi) > edge) {
    f.phi = Math.sign(f.phi) * edge
    const out = Math.sign(f.phi) * Math.sin(f.psi)
    if (out > 0) f.psi += angleDiff(0, f.psi) * Math.min(1, dt * 2.5)
  }
}

/**
 * The idle flyer: steer round a figure of eight across the window, the way
 * people fly a stunt kite on the beach. Returns a steer value.
 */
export function autopilot(f: Flight, t: number) {
  const s = t * 0.42
  const tp = 0.62 * Math.sin(s)
  const tt = 0.42 + 0.16 * Math.sin(2 * s)
  const dp = (tp - f.phi) * Math.cos(f.theta)
  const dth = tt - f.theta
  const want = Math.atan2(dp + 0.62 * 0.42 * Math.cos(s) * 0.9, dth + 0.16 * 0.84 * Math.cos(2 * s) * 0.9)
  return clamp(angleDiff(want, f.psi) * 1.4, -1, 1)
}

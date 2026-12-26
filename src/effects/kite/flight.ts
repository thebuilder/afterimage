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
  /** How far round its figure of eight the idle flyer has got. */
  lap: number
}

export const LINE = 22
/** As high as it climbs, still in the same picture as the sea. */
const TOP = 0.56
/** As far to either side as it goes. */
const EDGE = 0.95
/** How much of a held turn is let out while the kite heads the way the hand points. */
const LINGER = 0.55

export function newFlight(): Flight {
  return { phi: -0.35, theta: 0.45, psi: 0.9, speed: 8, turn: 0, lap: 0 }
}

const ramp = (x: number, a: number, b: number) => {
  const k = clamp((x - a) / (b - a), 0, 1)
  return k * k * (3 - 2 * k)
}
/** Low enough for a skim, high enough that no wing goes into the sand, or the dunes at the sides. */
const floorAt = (phi: number) => 0.14 + 0.08 * ramp(Math.abs(phi), 0.3, 0.8)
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

  // How far into the rim of the window it is, 0..1: out to a side (signed),
  // overhead, and down by the sand.
  const side = Math.sign(f.phi) * ramp(Math.abs(f.phi), EDGE - 0.26, EDGE)
  const high = ramp(f.theta, TOP - 0.13, TOP)
  const floor = floorAt(f.phi)
  const low = clamp((floor + 0.22 - f.theta) / 0.22, 0, 1)
  const rim = Math.hypot(side, low - high)
  // 1 when it heads straight back into the window, -1 straight out of it.
  const inward = rim > 0 ? (-side * Math.sin(f.psi) + (low - high) * Math.cos(f.psi)) / rim : 0
  const near = Math.min(1, rim)

  // Turning: the lines. The rim never turns the kite against the hand. A pull
  // brings it round quicker while it points out of the window, and lets it run
  // once it points back in, so a held turn flies off the rim instead of looping
  // on the spot there.
  let want = steer * (2.6 + f.speed * 0.13)
  want *= inward < 0 ? 1 - 0.5 * near * inward : 1 - 0.92 * near * ramp(inward, 0.2, 0.8)
  // It lingers on the way the hand points, so held loops travel that way too.
  want *= 1 - LINGER * pull * (1 - Math.abs(side)) * ramp(Math.sign(steer) * Math.sin(f.psi), 0.1, 0.8)
  // With the lines even it climbs to a hover, back toward the middle.
  const home = Math.atan2(-1.3 * f.phi, 0.2 + Math.max(0, TOP - f.theta))
  const ease = 0.7 + 1.6 * near
  want += clamp(angleDiff(home, f.psi) * ease, -ease, ease) * Math.max(0, 1 - Math.abs(steer) / 0.25)
  // A hard turn up if it is about to hit the sand, the way it is already turning.
  const dive = low * ramp(Math.cos(f.psi), 0.6, 0)
  want += (Math.abs(steer) > 0.05 ? Math.sign(steer) : angleDiff(0, f.psi) > 0 ? 1 : -1) * 6 * dive
  f.turn += (want - f.turn) * (1 - Math.exp(-dt * 9))
  f.psi = angleDiff(f.psi + f.turn * dt, 0)

  // Move across the sphere. What would carry it out of the window dies away.
  const v = f.speed / LINE
  let up = Math.cos(f.psi) * v
  let across = (Math.sin(f.psi) * v) / Math.max(0.2, Math.cos(f.theta))
  if (up > 0) up *= 1 - high
  else up *= 1 - ramp(f.theta, floor + 0.08, floor)
  if (across * side > 0) across *= 1 - Math.abs(side)
  f.phi = clamp(f.phi + across * dt, -EDGE, EDGE)
  // The floor rises toward the dunes: lifted over them, not snapped.
  const under = floorAt(f.phi) - f.theta
  f.theta = Math.min(TOP, f.theta + up * dt + Math.max(0, under) * (1 - Math.exp(-dt * 8)))
}

/**
 * The idle flyer: steer round a figure of eight across the window, the way
 * people fly a stunt kite on the beach. It aims at a point a little ahead on
 * the figure, which waits for the kite, so it picks the figure up from
 * wherever the kite was left. Returns a steer value.
 */
export function autopilot(f: Flight) {
  let dp = 0
  let dt = 0
  for (let i = 0; i < 40; i++) {
    dp = (0.62 * Math.sin(f.lap) - f.phi) * Math.cos(f.theta)
    dt = 0.37 + 0.12 * Math.sin(2 * f.lap) - f.theta
    if (Math.hypot(dp, dt) > 0.17) break
    f.lap = (f.lap + 0.04) % (Math.PI * 2)
  }
  return clamp(angleDiff(Math.atan2(dp, dt), f.psi) * 1.4, -1, 1)
}

import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface PenroseSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the phason field: a shift of the pentagrid's offsets
 * that keeps the tiling Penrose but flips tiles as it moves. It used to be
 * one shift for the whole screen, so the hand flipped tiles along whole grid
 * lines far from it. Now the shift is a field over the plane, and the
 * shader reads it once per tile (at the tile's grid crossing, where the
 * three tiles of a flipping hexagon meet), so every flip stays whole.
 *
 * Two things write the field. A lens under the hand: a patch of shift a
 * few tiles wide whose direction turns as the hand travels, so tiles churn
 * beneath it and settle back behind it, and a resting hand still turns one
 * over now and then. And waves: a press sends a ring out
 * from the hand, and behind its front the whole floor carries a new shift,
 * so a ring of flips runs across the screen and leaves the floor re-laid.
 * When a ring has left the screen its shift folds into the base. Left
 * alone, a softer wave sets off near the star every few seconds.
 *
 * Every input has a lagging copy, a fifth of a second behind, so the shader
 * can tell which tiles just turned, dissolve them and make them glow.
 */
const SLOTS = 4
const LAG = 0.2 // seconds the "was" state trails "now"
const SPEED = 6.5 // ring speed, tiles per second
const FRONT = 1.4 // half width of a ring front, tiles

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}
const hash = (a: number) => {
  const x = Math.sin(a * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

type Vec4 = [number, number, number, number]

export function createPenrose(setup: EffectSetup, src: PenroseSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const base: [number, number] = [0, 0]
  // Lens: pointer in tiling space, direction angle, strength. Now and lag.
  const ptr: [number, number] = [0, 0]
  const ptrLag: [number, number] = [0, 0]
  let theta = 0
  let thetaLag = 0
  let amp = 0
  let ampLag = 0
  let radius = 3.2
  let hasPtr = false
  // Rings: origin, start time, sheen; and the shift each one carries.
  const ripA: Vec4[] = Array.from({ length: SLOTS }, () => [0, 0, -99, 0])
  const ripD: Vec4[] = Array.from({ length: SLOTS }, () => [0, 0, 0, 0])
  const reach: number[] = Array.from({ length: SLOTS }, () => 0)
  let wasPressed = false
  let lastRing: [number, number] = [0, 0]
  let lastRingT = -99
  let lastActive = -99
  let idleT = 0.8
  let seed = 0

  /** The base the floor will have once every live ring has folded in. */
  const pending = (): [number, number] => {
    let x = base[0]
    let y = base[1]
    for (let i = 0; i < SLOTS; i++) {
      if (ripA[i][2] > -50) {
        x += ripD[i][0]
        y += ripD[i][1]
      }
    }
    return [x, y]
  }

  /**
   * Send a ring from (x, y). Its shift steers the floor to a new shift near
   * zero, on the far side from where it is headed, so the star never strays
   * far and every ring flips a good share of the tiles.
   */
  const emit = (x: number, y: number, t: number, s: number, far: number) => {
    // Four rings at most. A ring may only fold in once it has crossed the
    // whole screen, or the floor would jump, so a fifth simply waits.
    const slot = ripA.findIndex((r) => r[2] < -50)
    if (slot < 0) return false
    const end = pending()
    seed++
    const away = Math.hypot(end[0], end[1]) > 0.02 ? Math.atan2(-end[1], -end[0]) : hash(seed) * 6.283
    const a = away + (hash(seed + 0.37) - 0.5) * 1.8
    const r = 0.13 * s
    let dx = r * Math.cos(a) - end[0]
    let dy = r * Math.sin(a) - end[1]
    const m = Math.hypot(dx, dy)
    const want = 0.27 * s
    if (m < 1e-4) {
      dx = want
      dy = 0
    } else if (m < want) {
      dx *= want / m
      dy *= want / m
    }
    ripA[slot] = [x, y, t, s]
    ripD[slot] = [dx, dy, 0, 0]
    reach[slot] = far
    return true
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const strength = inputs.controls.reach ?? 1

    // The star at the centre of symmetry sits right of the headline on wide
    // screens and high on tall ones, above it, and the plane turns very slowly.
    const wide = smooth(1.0, 1.6, aspect)
    const tall = 1 - smooth(0.6, 1.0, aspect)
    // Tall screens count tiles across, so a phone keeps about seven.
    const tiles = (inputs.controls.scale ?? 9) * Math.max(1, 0.72 / aspect)
    const origin: [number, number] = [0.2 * aspect * wide, 0.16 * tall]
    const rot = t * 0.004
    const cr = Math.cos(rot)
    const sr = Math.sin(rot)
    const toTiling = (sx: number, sy: number): [number, number] => {
      const qx = sx - origin[0]
      const qy = sy - origin[1]
      return [(cr * qx - sr * qy) * tiles, (sr * qx + cr * qy) * tiles]
    }
    // How far a ring from (x, y) has to travel to leave the screen.
    const farFrom = (x: number, y: number) => {
      let far = 0
      for (const [cx, cy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]] as const) {
        const c = toTiling(cx * aspect, cy)
        far = Math.max(far, Math.hypot(c[0] - x, c[1] - y))
      }
      return far + FRONT + 2
    }

    // The lens follows the hand. Its direction turns with the distance the
    // hand covers, so moving churns the tiles beneath it, and slowly by
    // itself so a resting hand still turns one over now and then.
    if (live) {
      const p = toTiling((inputs.mouse[0] - 0.5) * aspect, 0.5 - inputs.mouse[1])
      if (!hasPtr || amp < 0.01) {
        ptr[0] = ptrLag[0] = p[0]
        ptr[1] = ptrLag[1] = p[1]
        hasPtr = true
      }
      const travel = Math.min(Math.hypot(p[0] - ptr[0], p[1] - ptr[1]), 1.5)
      theta += travel * 0.7 + dt * 0.3
      ptr[0] = p[0]
      ptr[1] = p[1]
      lastActive = t
    }
    const ampWant = live || pressed ? 0.26 * strength : 0
    amp += (ampWant - amp) * (1 - Math.exp(-dt / 0.22))
    radius += ((pressed ? 3.8 : 3.2) - radius) * (1 - Math.exp(-dt / 0.35))
    const kl = 1 - Math.exp(-dt / LAG)
    ptrLag[0] += (ptr[0] - ptrLag[0]) * kl
    ptrLag[1] += (ptr[1] - ptrLag[1]) * kl
    thetaLag += (theta - thetaLag) * kl
    ampLag += (amp - ampLag) * kl

    // A press sends a ring from the hand; holding and dragging keeps sending
    // them every few tiles.
    if (pressed && hasPtr) {
      const moved = Math.hypot(ptr[0] - lastRing[0], ptr[1] - lastRing[1])
      if (!wasPressed || (moved > 3 && t - lastRingT > 0.35) || t - lastRingT > 1.6) {
        if (emit(ptr[0], ptr[1], t, strength, farFrom(ptr[0], ptr[1]))) {
          lastRing = [ptr[0], ptr[1]]
          lastRingT = t
        }
      }
      lastActive = t
    }
    wasPressed = pressed

    // Alone, a softer ring sets off close to the star every few seconds.
    if (t > idleT) {
      if (t - lastActive > 4) {
        const ox = (hash(seed + 5.1) - 0.5) * 3
        const oy = (hash(seed + 8.3) - 0.5) * 3
        emit(ox, oy, t, 0.75, farFrom(ox, oy))
      }
      idleT = t + 6.5
    }

    // Fold in rings whose front, and its lagging copy, have left the screen.
    for (let i = 0; i < SLOTS; i++) {
      const r = ripA[i]
      if (r[2] < -50) continue
      if ((t - r[2] - LAG) * SPEED - FRONT > reach[i]) {
        base[0] += ripD[i][0]
        base[1] += ripD[i][1]
        ripA[i] = [0, 0, -99, 0]
        ripD[i] = [0, 0, 0, 0]
      }
    }

    const rip = ripA.map((r): Vec4 => [r[0], r[1], r[2] < -50 ? -99 : t - r[2], r[3]])
    const half = 0.5
    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        frame: [origin[0], origin[1], tiles, rot],
        base: [base[0], base[1], radius, SPEED],
        lens: [
          [ptr[0], ptr[1], theta, amp],
          [ptr[0] + (ptrLag[0] - ptr[0]) * half, ptr[1] + (ptrLag[1] - ptr[1]) * half, theta + (thetaLag - theta) * half, amp + (ampLag - amp) * half],
          [ptrLag[0], ptrLag[1], thetaLag, ampLag],
        ],
        rip,
        ripD,
        glow: [1, inputs.controls.colour ?? 1, LAG, FRONT],
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

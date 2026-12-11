import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface WhirlSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the spin. The sculpture is 26 spheres on a spiral
 * round a vertical axis, and it has one angular speed. A drag takes hold of
 * it: while held it turns with the hand, and let go it keeps the speed of
 * the flick and runs down slowly through friction. The faster it turns the
 * further the spheres swing out, the top ones most, like a skirt; a sudden
 * change of speed makes the top lag behind and catch up, and the whole
 * column leans a little the way it was flicked. Left alone, a gentle motor
 * keeps it turning, and now and then it gives itself a push.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const N = 36
const COLOURS: [number, number, number][] = [
  [0.93, 0.9, 0.86],
  [0.95, 0.26, 0.5],
  [0.12, 0.28, 0.86],
  [0.93, 0.9, 0.86],
  [0.62, 0.86, 0.18],
  [0.12, 0.28, 0.86],
]

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createWhirl(setup: EffectSetup, src: WhirlSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let angle = 0
  let omega = 1.2
  let lag = 0
  let lagV = 0
  let lean = 0
  let leanV = 0
  let flare = 0
  let wasPressed = false
  let lastX = 0
  let handW = 0
  let lastTouch = -99
  let nextPush = 7

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const wide = smooth(0.9, 1.4, aspect)
    const zoom = Math.min(0.92, aspect * 1.15)
    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const mx = inputs.mouse[0] * aspect

    // The hand: while held, the column turns with the drag. The sideways
    // speed of the hand, over the column's radius on screen, is a spin.
    if (pressed && !wasPressed) lastX = mx
    const prev = omega
    if (pressed) {
      const v = (mx - lastX) / dt
      handW += (v / (0.3 * zoom) - handW) * (1 - Math.exp(-dt * 18))
      omega += (handW - omega) * (1 - Math.exp(-dt * 14))
      lastTouch = t
    } else {
      handW = 0
      // Friction, and a soft motor that keeps it turning when left alone.
      const motor = 0.9 * (inputs.controls.drive ?? 1) * Math.sign(omega || 1)
      omega += (motor - omega) * (1 - Math.exp(-dt * 0.32))
      if (t > nextPush) {
        if (t - lastTouch > 6) omega += Math.sign(omega || 1) * (5 + 3 * Math.random())
        nextPush = t + 9 + 5 * Math.random()
      }
    }
    omega = Math.max(-16, Math.min(16, omega))
    lastX = mx
    wasPressed = pressed
    angle += omega * dt

    // A change of speed makes the top lag and the column lean.
    const accel = (omega - prev) / dt
    const STEPS = 4
    const h = dt / STEPS
    for (let s = 0; s < STEPS; s++) {
      lagV += (-30 * lag - 4.5 * lagV - accel * 0.06) * h
      lag += lagV * h
      leanV += (-40 * lean - 5 * leanV - accel * 0.0025) * h
      lean += leanV * h
    }
    lag = Math.max(-1.2, Math.min(1.2, lag))
    lean = Math.max(-0.12, Math.min(0.12, lean))
    const wantFlare = smooth(1.2, 11, Math.abs(omega))
    flare += (wantFlare - flare) * (1 - Math.exp(-dt * 3))

    const ball: [number, number, number, number][] = []
    const tint: [number, number, number, number][] = []
    const cl = Math.cos(lean)
    const sl = Math.sin(lean)
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1)
      const r = 0.1 - 0.025 * u
      const y = -1 + 0.1 + i * 0.05
      const R = 0.3 + 0.06 * Math.sin(u * Math.PI) + flare * (0.1 + 0.6 * u * u)
      const th = i * 0.42 + angle + lag * u * u
      const lift = flare * 0.05 * u
      let px = Math.cos(th) * R
      const pz = Math.sin(th) * R
      let py = y + lift
      // Lean about the base.
      const by = py + 1
      const nx = px * cl - by * sl
      const ny = px * sl + by * cl
      px = nx
      py = ny - 1
      ball.push([px, py, pz, r])
      const c = COLOURS[i % COLOURS.length]
      tint.push([c[0], c[1], c[2], 0])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cam: [aspect * (0.5 + 0.18 * wide), 0.5 + 0.1 * (1 - wide), zoom, inputs.controls.gloss ?? 1],
        ground: [1.0, 0.52, 0.34, 0],
        ball,
        tint,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

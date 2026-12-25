import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface WhirlSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here lives the spin. The sculpture is a spiral of
 * spheres round a vertical mast, brass beads threaded up the mast itself, and it has one angular speed. A drag takes hold of
 * it: while held it turns with the hand, and let go it keeps the speed of
 * the flick and runs down slowly through friction. The faster it turns the
 * further the spheres swing out, the top ones most, like a skirt; a sudden
 * change of speed makes the top lag behind and catch up, and the whole
 * column leans a little the way it was flicked. Left alone, a gentle motor
 * keeps it turning, and now and then it gives itself a push.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
/** Lacquered spheres on the outer spiral, then brass beads threaded on the mast. */
const OUTER = 32
const INNER = 16
const COLOURS: [number, number, number][] = [
  [0.78, 0.74, 0.67],
  [0.74, 0.03, 0.17],
  [0.012, 0.06, 0.52],
  [0.78, 0.74, 0.67],
  [0.3, 0.52, 0.015],
  [0.012, 0.06, 0.52],
]

const BRASS: [number, number, number] = [0.95, 0.66, 0.3]

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createWhirl(setup: EffectSetup, src: WhirlSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  const edges = smoothEdges(setup)
  let angle = 0
  let omega = 1.2
  let lag = 0
  let lagV = 0
  let lean = 0
  let leanV = 0
  let flare = 0
  let open = 0
  let openY = 0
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
    const zoom = Math.min(1.0, aspect * 1.72)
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
    const wantFlare = smooth(1.1, 7.5, Math.abs(omega))
    flare += (wantFlare - flare) * (1 - Math.exp(-dt * 3))

    // The hand near it opens the turns level with it, before it is touched.
    const cx = aspect * (0.5 + 0.18 * wide)
    const reach = live ? smooth(0.62 * zoom, 0.25 * zoom, Math.abs(mx - cx)) : 0
    open += (reach - open) * (1 - Math.exp(-dt * 7))
    const handY = (0.5 + 0.1 * (1 - wide) - inputs.mouse[1]) / zoom / 0.45
    openY += (handY - 0.02 - openY) * (1 - Math.exp(-dt * 10))

    const ball: [number, number, number, number][] = []
    const tint: [number, number, number, number][] = []
    const cl = Math.cos(lean)
    const sl = Math.sin(lean)
    for (let i = 0; i < OUTER + INNER; i++) {
      const bead = i >= OUTER
      const j = bead ? i - OUTER : i
      const u = j / ((bead ? INNER : OUTER) - 1)
      const r = bead ? [0.058, 0.04, 0.05, 0.036][j % 4] * (1.12 - 0.4 * u) : 0.116 - 0.060 * u
      const y = bead ? -0.84 + 1.66 * (u - 0.12 * u * u) / 0.88 : -0.795 + 1.6 * Math.pow(u, 0.88)
      const swell = Math.sin(Math.min(1, u * 1.15) * Math.PI)
      const R = bead ? 0 : 0.4 - 0.17 * u + 0.05 * swell + flare * (0.06 + 0.42 * u * u) + open * 0.13 * Math.exp(-((y - openY) ** 2) / 0.05)
      const th = bead ? 0 : j * (0.58 + 0.04 * u) + angle + lag * u * u
      const lift = flare * 0.10 * u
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
      const c = bead ? BRASS : COLOURS[i % COLOURS.length]
      tint.push([c[0], c[1], c[2], bead ? 1 : 0])
    }

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        cam: [aspect * (0.5 + 0.18 * wide), 0.5 + 0.1 * (1 - wide), zoom, inputs.controls.gloss ?? 1],
        ground: [0.86, 0.17, 0.085, lean],
        ball,
        tint,
      },
    })
    frame.pass(edges.flat, fx)
    edges.draw(frame, tgt)
  }

  return { render, resize: edges.resize, dispose: edges.dispose }
}

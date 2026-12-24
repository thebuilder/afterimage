import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface InkSources {
  readonly flow: Wgsl
  readonly divergence: Wgsl
  readonly pressure: Wgsl
  readonly project: Wgsl
  readonly dye: Wgsl
  readonly present: Wgsl
}

/** Long edge of the water grid. Eddies are a few cells wide, so this also sets their size. */
const WATER_EDGE = 320
/** Long edge of the ink grid. Finer than the water, because threads are what you see. */
const DYE_EDGE = 1180
/** Pressure steps per frame. Each frame starts from the last answer, so few are enough. */
const JACOBI = 16
/** Seconds between drops when nobody is touching the tank. */
const DRIP = 2.6

interface Drop {
  at: [number, number]
  vel: [number, number]
  ink: [number, number, number]
  r: number
}
const NONE: Drop = { at: [0, 0], vel: [0, 0], ink: [0, 0, 0], r: 0 }

const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 3.7) * 43758.5453
  return x - Math.floor(x)
}

/** The three bottles, in the order the drops use them. */
const BOTTLES: ReadonlyArray<[number, number, number]> = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]

export function createInk(setup: EffectSetup, src: InkSources): EffectInstance {
  const { gpu, target, quality } = setup

  const fit = (w: number, h: number, edge: number): [number, number] => {
    const scale = Math.min(quality, edge / Math.max(w, h, 1))
    return [Math.max(8, Math.round(w * scale)), Math.max(8, Math.round(h * scale))]
  }
  const [vw, vh] = fit(target.size[0], target.size[1], WATER_EDGE)
  const [dw, dh] = fit(target.size[0], target.size[1], DYE_EDGE)

  // Velocity is signed and ink runs past 1, so 8 bits cannot hold either.
  const vel = pingPong(gpu, vw, vh, { format: "rgba16float" })
  const pressure = pingPong(gpu, vw, vh, { format: "rgba16float" })
  const div = makeTarget(gpu, { size: [vw, vh], format: "rgba16float" })
  const dye = pingPong(gpu, dw, dh, { format: "rgba16float" })
  const linear = sampler(gpu, {
    minFilter: "linear",
    magFilter: "linear",
    addressModeU: "clamp-to-edge",
    addressModeV: "clamp-to-edge",
  })

  const flow = effect(gpu, src.flow, { set: { samp: linear } })
  const divergence = effect(gpu, src.divergence)
  // A pair: the two directions of the ping-pong read different textures, and an
  // effect keeps only the last binding it was given in a frame.
  const solve = [effect(gpu, src.pressure), effect(gpu, src.pressure)]
  const project = effect(gpu, src.project)
  const carry = effect(gpu, src.dye, { set: { samp: linear } })
  const present = effect(gpu, src.present, { set: { samp: linear } })

  let lastDims: readonly [number, number] = [vw, vh]
  let last: [number, number] | null = null
  let gesture = -1
  let hv: [number, number] = [0, 0]
  let bottle = 0
  /** Drops fall on their own clock, and wait while a hand is in the water. */
  let clock = DRIP * 0.86
  let count = 0

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(inputs.dt, 1 / 30)
    const pressed = inputs.pressed ?? false

    // The hand: its speed pushes the water, and moving through it leaves ink.
    if (inputs.gesture !== undefined && inputs.gesture !== gesture) {
      gesture = inputs.gesture
      last = null
      if (pressed) bottle = (bottle + 1) % 3
    }
    const from = last ?? [inputs.mouse[0], inputs.mouse[1]]
    const raw = [((inputs.mouse[0] - from[0]) * aspect) / Math.max(dt, 1e-3), (inputs.mouse[1] - from[1]) / Math.max(dt, 1e-3)]
    const k = 1 - Math.exp(-dt * 24)
    hv = [hv[0] + (raw[0] - hv[0]) * k, hv[1] + (raw[1] - hv[1]) * k]
    last = inputs.pointer > 0 ? [inputs.mouse[0], inputs.mouse[1]] : null
    const speed = Math.hypot(hv[0], hv[1])
    const cap = Math.min(1, 1.8 / Math.max(speed, 1e-3))

    const drops: Drop[] = []
    if (inputs.pointer > 0.4 && (speed > 0.03 || pressed)) {
      const strength = pressed ? 5 : 3 * Math.min(1, speed * 1.4)
      const ink = BOTTLES[bottle].map((v) => v * strength) as [number, number, number]
      // A fast hand covers ground between frames; lay the ink along the way.
      for (const f of [1, 0.5]) {
        drops.push({
          at: [from[0] + (inputs.mouse[0] - from[0]) * f, from[1] + (inputs.mouse[1] - from[1]) * f],
          vel: [hv[0] * cap * 0.9, hv[1] * cap * 0.9 + (pressed && speed < 0.05 ? 0.12 : 0)],
          ink,
          r: pressed ? 0.034 : 0.024,
        })
      }
    }

    clock += dt * (inputs.pointer > 0.05 ? 0.35 : 1)
    if (clock > DRIP) {
      clock -= DRIP
      count++
    }
    // Each drop is let go just under the surface, right of the middle, and goes
    // on streaming for a moment behind its own head.
    if (clock < 0.62 && count > 0) {
      const h = hash(count)
      const x = 0.40 + 0.46 * hash(count * 3.1 + 1)
      const f = 1 - clock / 0.62
      drops.push({
        at: [x + Math.sin(clock * 9 + h * 6) * 0.004, 0.035 + 0.05 * h],
        vel: [(h - 0.5) * 0.16, 0.34 * f + 0.10],
        ink: BOTTLES[(count + bottle) % 3].map((v) => v * (2.6 + 3.4 * f)) as [number, number, number],
        r: 0.020 + 0.020 * h * f,
      })
    }
    while (drops.length < 4) drops.push(NONE)
    const list = drops.slice(0, 4)

    flow.set({
      vel: vel.read.color,
      dye: dye.read.color,
      flow: {
        texel: vel.read.texelSize,
        aspect,
        dt,
        time: inputs.time,
        swirl: inputs.controls.swirl ?? 1,
        _a: 0,
        _b: 0,
        drops: list,
      },
    })
    frame.pass(vel.write, flow)
    vel.swap()

    divergence.set({ vel: vel.read.color })
    frame.pass(div, divergence)
    for (let i = 0; i < JACOBI; i++) {
      const fx = solve[i % 2]
      if (i < 2) fx.set({ pressure: pressure.read.color, div: div.color })
      frame.pass(pressure.write, fx)
      pressure.swap()
    }
    project.set({ vel: vel.read.color, pressure: pressure.read.color })
    frame.pass(vel.write, project)
    vel.swap()

    carry.set({
      dye: dye.read.color,
      vel: vel.read.color,
      carry: { aspect, dt, fade: inputs.controls.dissipation ?? 0.5, time: inputs.time, drops: list },
    })
    frame.pass(dye.write, carry)
    dye.swap()

    present.set({
      dye: dye.read.color,
      present: { texel: dye.read.texelSize, aspect, time: inputs.time, depth: inputs.controls.dye ?? 1, _pad: 0, res: tgt.size },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const water = fit(width, height, WATER_EDGE)
      // The grids are capped, so many surface sizes land on the same one, and
      // reallocating for those would empty the tank for nothing.
      if (water[0] === lastDims[0] && water[1] === lastDims[1]) return
      lastDims = water
      for (const t of [vel.read, vel.write, pressure.read, pressure.write, div]) t.resize(water)
      const ink = fit(width, height, DYE_EDGE)
      dye.read.resize(ink)
      dye.write.resize(ink)
    },
    dispose() {
      release(vel.read, vel.write, pressure.read, pressure.write, div, dye.read, dye.write)
    },
  }
}

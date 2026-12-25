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
const DRIP = 1.9
/** The opening: a handful of drops close together, so the tank is never seen empty. */
const OPENING = [0, 0, 0.1, 0.3, 0.6, 0.9]
/** Sources the shaders take per frame: two from the hand, the rest falling. */
const DROPS = 6
/** How long one drop goes on streaming behind its own head. */
const POUR = 1.15
/** The opening jets run on longer, so they fold into one full cloud. */
const FIRST_POUR = 2.3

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
  let clock = 0
  let count = 0
  const falling: { age: number; n: number }[] = []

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
          r: pressed ? 0.030 : 0.017,
        })
      }
    }

    clock += dt * (count >= OPENING.length && inputs.pointer > 0.05 ? 0.35 : 1)
    const due =
      count < OPENING.length
        ? OPENING[count]
        : OPENING[OPENING.length - 1] + DRIP * (count - OPENING.length + 1)
    if (clock >= due) falling.push({ age: 0, n: ++count })
    // Each drop is let go just under the surface, right of the middle, and goes
    // on streaming for a moment behind its own head.
    for (const d of falling) {
      const h = hash(d.n)
      // Spread by the golden ratio, so two in a row never land together.
      const spread = (d.n * 0.618 + 0.22) % 1
      let x = 0.34 + 0.56 * spread
      let y = 0.04 + 0.05 * h
      const first = d.n <= OPENING.length
      const life = first ? FIRST_POUR : POUR
      const f = 1 - d.age / life
      let vx = (h - 0.5) * 0.7
      let vy = 0.46 * f + 0.14
      if (first) {
        // The first few go in as jets round one middle, all turning the same
        // way, so the three inks are folded together within a second.
        const a = d.n * 2.4 + 0.5
        const reach = 0.15 + 0.10 * h
        x = 0.62 + (Math.cos(a) * reach) / Math.max(aspect, 0.75)
        y = 0.40 + Math.sin(a) * reach
        vx = (-Math.sin(a) * 0.62 - Math.cos(a) * 0.36) * (0.35 + 0.65 * f)
        vy = (Math.cos(a) * 0.62 - Math.sin(a) * 0.36) * (0.35 + 0.65 * f)
      }
      drops.push({
        at: [x + Math.sin(d.age * 9 + h * 6) * 0.004, y],
        vel: [vx, vy],
        ink: BOTTLES[(d.n + bottle) % 3].map((v) => v * (2.6 + 4.2 * f)) as [number, number, number],
        r: 0.030 + (0.026 + 0.022 * h) * f + (first ? 0.008 : 0),
      })
      d.age += dt
    }
    while (falling.length > 0 && falling[0].age > (falling[0].n <= OPENING.length ? FIRST_POUR : POUR)) falling.shift()
    while (drops.length < DROPS) drops.push(NONE)
    const list = drops.slice(0, DROPS)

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
      carry: { aspect, dt, fade: inputs.controls.dissipation ?? 0.35, time: inputs.time, drops: list },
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

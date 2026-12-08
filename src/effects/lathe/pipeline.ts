import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface LatheSources {
  readonly scene: Wgsl
}

/**
 * One pass. Here live the profile and the tool. The vessel is 32 radii up
 * its height, each on a spring toward a target. Pressing and dragging is the
 * cutting tool: the distance from the spindle to the pointer becomes the
 * radius at the pointer's height, brushed into the neighbouring samples, so
 * drawing down the side of the screen draws the vessel's silhouette and the
 * lathe turns it into a body. What you cut stays. Left alone, a new vessel
 * is turned every few seconds.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const N = 32
const RMIN = 0.035
const RMAX = 0.46
const TILT = 0.3

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

const clampR = (r: number) => Math.min(RMAX, Math.max(RMIN, r))

function soften(a: number[], passes: number) {
  for (let p = 0; p < passes; p++) {
    const b = a.slice()
    for (let i = 0; i < N; i++) {
      const l = b[Math.max(0, i - 1)]
      const r = b[Math.min(N - 1, i + 1)]
      a[i] = 0.25 * l + 0.5 * b[i] + 0.25 * r
    }
  }
}

export function createLathe(setup: EffectSetup, src: LatheSources): EffectInstance {
  const fx = effect(setup.gpu, src.scene)
  let seed = 4242
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  // A vessel: a foot, a body of one or two bellies, a neck and a lip.
  function design(): number[] {
    const foot = 0.1 + 0.08 * rnd()
    const bumps: [number, number, number][] = []
    const n = rnd() < 0.45 ? 2 : 1
    for (let i = 0; i < n; i++) {
      const c = n === 1 ? 0.3 + 0.35 * rnd() : i === 0 ? 0.22 + 0.15 * rnd() : 0.62 + 0.15 * rnd()
      bumps.push([c, 0.12 + 0.12 * rnd(), 0.16 + 0.2 * rnd()])
    }
    const neck = 0.05 + 0.07 * rnd()
    const lip = 0.04 + 0.16 * rnd()
    const out: number[] = []
    for (let i = 0; i < N; i++) {
      const y = i / (N - 1)
      let r = neck + (foot - neck) * (1 - smooth(0, 0.25, y))
      for (const [c, w, a] of bumps) r += a * Math.exp(-(((y - c) / w) ** 2))
      r += lip * smooth(0.82, 1, y)
      out.push(clampR(r))
    }
    soften(out, 2)
    return out
  }

  const target = design()
  const cur = target.slice()
  const vel = new Array<number>(N).fill(0)
  let spin = 0
  let presence = 0
  let cutting = 0
  let nextDesign = 6
  let lastCut = -99
  let lastY: number | null = null
  let toolH = 0.5
  let tx = 0
  let ty = 0.5

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const t = inputs.time
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const live = inputs.pointer > 0.05
    const pressed = (inputs.pressed ?? false) && live
    const wide = smooth(0.9, 1.4, aspect)

    // Where the lathe stands: right of centre on a wide screen, high in the
    // middle of a tall one.
    const ax = aspect * (0.5 + 0.17 * wide)
    const cy = 0.62 - 0.1 * wide
    const s = Math.min(0.6, 0.95 * aspect)

    const mx = inputs.mouse[0] * aspect
    const my = 1 - inputs.mouse[1]
    const k = 1 - Math.exp(-dt * 20)
    tx += (mx - tx) * k
    ty += (my - ty) * k
    const hy = 0.5 + (my - cy) / (s * Math.cos(TILT))
    const reach = live && hy > -0.05 && hy < 1.05 && Math.abs(mx - ax) / s < RMAX + 0.15 ? 1 : 0

    // Cutting: brush the radius at the pointer's height into the profile,
    // filling the heights between this frame and the last so a fast stroke
    // leaves no gaps.
    if (pressed && hy > -0.1 && hy < 1.1) {
      const r = clampR(Math.abs(mx - ax) / s)
      const from = lastY ?? hy
      const steps = Math.max(1, Math.ceil(Math.abs(hy - from) * N * 2))
      for (let j = 1; j <= steps; j++) {
        const y = from + ((hy - from) * j) / steps
        const f = Math.min(1, Math.max(0, y)) * (N - 1)
        for (let i = Math.floor(f) - 2; i <= Math.ceil(f) + 2; i++) {
          if (i < 0 || i >= N) continue
          const w = Math.exp(-(((i - f) / 1.1) ** 2))
          target[i] += (r - target[i]) * w * 0.6
        }
      }
      lastY = hy
      lastCut = t
      toolH = Math.min(1, Math.max(0, hy))
    } else {
      if (lastY !== null) soften(target, 1)
      lastY = null
    }

    // Left alone, the lathe turns a new vessel now and then.
    if (t > nextDesign) {
      if (t - lastCut > 14) {
        const d = design()
        for (let i = 0; i < N; i++) target[i] = d[i]
      }
      nextDesign = t + 6.5
    }

    // The wall follows its target on springs: quick under the tool, slow
    // and graceful when a new vessel is turned.
    const STEPS = 4
    const h = dt / STEPS
    const kk = pressed ? 160 : 9
    const cc = pressed ? 22 : 5.2
    for (let st = 0; st < STEPS; st++) {
      for (let i = 0; i < N; i++) {
        vel[i] += (kk * (target[i] - cur[i]) - cc * vel[i]) * h
        cur[i] += vel[i] * h
      }
    }
    // Keep the wall's slope gentle enough to march safely.
    for (let i = 0; i < N; i++) cur[i] = clampR(cur[i])

    presence += ((live ? 1 : 0) - presence) * (1 - Math.exp(-dt * 5))
    cutting += ((pressed ? 1 : 0) - cutting) * (1 - Math.exp(-dt * (pressed ? 14 : 5)))
    spin += dt * (0.45 + 1.4 * cutting) * (inputs.controls.spin ?? 1)

    const prof: [number, number, number, number][] = []
    for (let i = 0; i < N; i += 4) prof.push([cur[i], cur[i + 1], cur[i + 2], cur[i + 3]])

    fx.set({
      view: {
        res: tgt.size,
        aspect,
        time: t,
        frame: [ax, cy, s, TILT],
        look: [spin, inputs.controls.glow ?? 1, presence, cutting],
        tool: [tx, ty, toolH, reach],
        prof,
      },
    })
    frame.pass(tgt, fx)
  }

  return { render }
}

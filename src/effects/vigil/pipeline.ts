import { effect } from "vgpu"
import type { Frame, Target } from "vgpu"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

/**
 * One pass. Every candle lives here: a flame on its own underdamped spring,
 * how bright it burns, how disturbed it is and how much it smokes. The
 * pointer's movement is air, felt by the flames it passes; a quick pass puts
 * them out. Holding lights whatever stands near the hand, and flames left
 * dark are lit again from their neighbours after a while.
 */
type V2 = [number, number]

const ROWS = 5
const COLS = 15
const COUNT = ROWS * COLS
/** The same measures the shader draws with. */
const SPACING = 0.3
const RADIUS = 0.105

interface Row {
  y: number
  scale: number
  x: number
  blur: number
}

const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 3.7) * 43758.5453
  return s - Math.floor(s)
}

export function createVigil(setup: EffectSetup, wgsl: Wgsl): EffectInstance {
  const { gpu, target } = setup
  const rowData: [number, number, number, number][] = Array.from({ length: ROWS }, () => [0, 1, 0, 0])
  const candleData: [number, number, number, number][] = Array.from({ length: COUNT }, () => [0, 0, 0, 0])
  const fx = effect(gpu, wgsl, {
    set: { params: { res: target.size, time: 0, warmth: 0.5, rows: rowData, candles: candleData } },
  })

  const lean = new Float32Array(COUNT)
  const vel = new Float32Array(COUNT)
  const bright = new Float32Array(COUNT)
  const flicker = new Float32Array(COUNT)
  const smoke = new Float32Array(COUNT)
  /** 1 while burning, 0 once blown out. */
  const lit = new Uint8Array(COUNT)
  /** Seconds a candle has stood dark. */
  const dark = new Float32Array(COUNT)
  let started = false
  let prev: V2 | null = null
  let lastGesture = 0
  let pan = 0
  let hold = 0

  /** Candles nobody has lit yet: they keep the corner behind the title quiet. */
  const waiting = (row: number, col: number, narrow: boolean) => {
    const off = col - (COLS >> 1)
    if (narrow) return (row === 0 && hash(col + 9) < 0.6) || (row === 1 && hash(col) < 0.2)
    if (row === 0) return off < -1 || hash(col + 40) < 0.15
    if (row === 1) return off < -2 || (off < 1 && hash(col) < 0.3)
    return hash(row * 31 + col) < 0.07
  }

  return {
    render(frame: Frame, tgt: Target, inputs: FrameInputs) {
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
      const narrow = aspect < 0.9
      const breath = inputs.controls.breath ?? 1
      const zoom = Math.min(1, Math.max(0.62, aspect * 1.05))
      const live = inputs.pointer > 0.05

      // Tiers climb away from you; the third is in focus. The eye drifts a
      // little with the hand, so near tiers slide over far ones.
      pan += ((live ? inputs.mouse[0] - 0.5 : 0.12 * Math.sin(t * 0.17)) - pan) * (1 - Math.exp(-dt * 3))
      const rows: Row[] = []
      for (let r = 0; r < ROWS; r++) {
        const scale = 1.3 / (1 + r * 0.3)
        const rise = narrow ? 0.12 : 0
        rows.push({
          y: 0.46 - 1.08 * Math.pow(scale / 1.3, 0.92) + rise * (r / ROWS) - (narrow ? 0.10 : 0),
          scale,
          x: -pan * 0.10 * scale + (r % 2 ? 0.5 : 0) * SPACING * scale + (narrow ? 0 : 0.03),
          blur: [0.0075, 0.0012, 0, 0.0014, 0.0028][r] ?? 0,
        })
      }

      const hand: V2 = [((inputs.mouse[0] - 0.5) * aspect) / zoom, (0.5 - inputs.mouse[1]) / zoom]
      const gesture = inputs.gesture ?? 0
      const jump = !prev || gesture !== lastGesture || Math.hypot(hand[0] - prev[0], hand[1] - prev[1]) > 0.35
      const v: V2 = live && !jump && prev ? [(hand[0] - prev[0]) / dt, (hand[1] - prev[1]) / dt] : [0, 0]
      prev = hand
      lastGesture = gesture
      const speed = Math.hypot(v[0], v[1])
      const pressed = Boolean(inputs.pressed) && live
      hold = pressed ? Math.min(1, hold + dt * 3) : Math.max(0, hold - dt * 2)

      // Every so often a door opens somewhere and a draft crosses the stand.
      const phase = t % 11
      const draftAt = -1.6 + phase * 1.5
      const draftWay = Math.floor(t / 11) % 2 === 0 ? 1 : -1

      for (let r = 0; r < ROWS; r++) {
        const row = rows[r]
        if (!row) continue
        rowData[r] = [row.y, row.scale, row.x, row.blur]
        const R = RADIUS * row.scale
        for (let c = 0; c < COLS; c++) {
          const i = r * COLS + c
          const seed = hash(i + 1)
          if (!started) {
            lit[i] = waiting(r, c, narrow) ? 0 : 1
            bright[i] = lit[i] ? 1 : 0
            dark[i] = lit[i] ? 0 : -1e9
          }
          const x = row.x + (c - (COLS >> 1)) * SPACING * row.scale
          const y = row.y + R * 1.9
          const dist = Math.hypot(hand[0] - x, hand[1] - y)
          const reach = live ? 1 / (1 + (dist / 0.2) ** 4) : 0

          let wind = v[0] * reach * breath * 1.7
          wind += 0.10 * Math.sin(t * 0.8 + seed * 20) + 0.06 * Math.sin(t * 2.1 + seed * 50)
          wind += draftWay * 0.75 * Math.exp(-(((x * draftWay - draftAt) / 0.3) ** 2))

          // Nearer flames sway wider and slower than far ones seem to.
          const stiff = 46 + 26 * seed
          vel[i] = (vel[i] ?? 0) + (15 * wind - stiff * (lean[i] ?? 0) - 4.4 * (vel[i] ?? 0)) * dt
          lean[i] = Math.max(-1.5, Math.min(1.5, (lean[i] ?? 0) + (vel[i] ?? 0) * dt))

          const air = speed * reach * breath
          if (lit[i] && air > 0.95 && hold < 0.2) {
            lit[i] = 0
            dark[i] = 0
            smoke[i] = 1
          }
          if (!lit[i]) {
            dark[i] = (dark[i] ?? 0) + dt
            const left = c > 0 && lit[i - 1]
            const right = c < COLS - 1 && lit[i + 1]
            // A neighbour's flame leans over and shares its light.
            if ((dark[i] ?? 0) > 3.5 + seed * 5 && (left || right || (dark[i] ?? 0) > 12)) lit[i] = 1
            if (hold > 0.15 && reach > 0.32) lit[i] = 1
            if (lit[i]) flicker[i] = 1
          }

          flicker[i] = Math.max((flicker[i] ?? 0) * Math.exp(-dt * 2.4), Math.min(1.2, Math.abs(wind) * 0.42))
          const want = lit[i] ? 1 - Math.min(0.6, Math.max(0, air - 0.5) * 0.5) + 0.85 * hold * reach : 0
          const b = bright[i] ?? 0
          bright[i] = b + (want - b) * (1 - Math.exp(-dt * (want < b ? 12 : 3.4)))
          smoke[i] = Math.max(0, (smoke[i] ?? 0) * Math.exp(-dt * 0.42) - (lit[i] ? dt * 0.8 : dt * 0.02))
          candleData[i] = [lean[i] ?? 0, bright[i] ?? 0, flicker[i] ?? 0, smoke[i] ?? 0]
        }
      }
      started = true

      fx.set({ params: { time: t, warmth: inputs.controls.warmth ?? 0.5, rows: rowData, candles: candleData } })
      frame.pass(tgt, fx)
    },
    resize(width, height) {
      fx.set({ params: { res: [width, height] } })
    },
  }
}

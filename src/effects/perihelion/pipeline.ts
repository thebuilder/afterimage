import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface PerihelionSources {
  readonly draw: Wgsl
  readonly sky: Wgsl
  readonly present: Wgsl
}

/**
 * Two passes over a long exposure plate, and a sky painted once. Here live the masses and the
 * comets. Three masses drift very slowly; up to twelve comets fall round
 * them under plain inverse-square gravity, stepped many times a frame, and
 * each frame's flight becomes a segment of light on the plate. A comet
 * that strikes a mass flares and is gone; one that flies off the chart is
 * let go. The hand is a slingshot: press, pull back and the band and the
 * dotted path of the throw appear; let go and the comet flies from where
 * you pressed, faster the further you pulled. Left alone, comets are
 * thrown in from the edges every few seconds.
 * Board units: x runs 0..aspect, y runs 0..1 up the screen.
 */
const MAX = 12
const SUB = 12
const G = 0.018
const SOFT = 0.012
const PULL = 2.4
const PATH = 40

type V4 = [number, number, number, number]

interface Comet {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  hue: number
  alive: boolean
  /** Its last few places, newest last. */
  track: [number, number][]
}

const PAL: [number, number, number][] = [
  [0.35, 0.8, 1.0],
  [1.0, 0.42, 0.7],
  [1.0, 0.74, 0.35],
  [0.6, 1.0, 0.7],
  [0.72, 0.55, 1.0],
]

const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

export function createPerihelion(setup: EffectSetup, src: PerihelionSources): EffectInstance {
  const { gpu, target, quality } = setup
  const dims = (w: number, h: number): [number, number] => {
    const s = 0.75 * Math.min(1, quality)
    return [Math.max(8, Math.round(w * s)), Math.max(8, Math.round(h * s))]
  }
  const [w0, h0] = dims(target.size[0], target.size[1])
  const plate = pingPong(gpu, w0, h0, { format: "rgba16float" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const draw = effect(gpu, src.draw)
  const sky = effect(gpu, src.sky)
  const night = makeTarget(gpu, { size: [w0, h0], format: "rgba16float" })
  let painted = false
  const present = effect(gpu, src.present, { set: { samp: linear } })
  let lastDims: readonly [number, number] = [w0, h0]

  const comets: Comet[] = []
  let hue = 0
  let nextAuto = 0.05
  let anchor: [number, number] | null = null
  let wasPressed = false
  let lastThrow = -99
  let seed = 9001
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  function masses(t: number, aspect: number): V4[] {
    const wide = smooth(0.9, 1.4, aspect)
    const u = Math.min(1, aspect)
    const at = (wx: number, wy: number, tx: number, ty: number): [number, number] => [
      aspect * (tx + (wx - tx) * wide),
      ty + (wy - ty) * wide,
    ]
    const drift = (i: number) => [0.02 * Math.sin(t * 0.05 + i * 2.1), 0.02 * Math.cos(t * 0.043 + i * 1.7)]
    const spots: [[number, number], number][] = [
      [at(0.62, 0.55, 0.5, 0.66), 1.0],
      [at(0.82, 0.34, 0.24, 0.48), 0.55],
      [at(0.8, 0.76, 0.76, 0.42), 0.4],
    ]
    return spots.map(([[x, y], m], i) => {
      const d = drift(i)
      return [x + d[0], y + d[1], m, [0.056, 0.037, 0.026][i] * (0.55 + 0.45 * u)] as V4
    })
  }

  // Acceleration at a point, and whether it is inside a mass.
  function accel(x: number, y: number, ms: V4[], scale: number): [number, number, boolean] {
    let ax = 0
    let ay = 0
    let hit = false
    for (const m of ms) {
      const dx = m[0] - x
      const dy = m[1] - y
      const r2 = dx * dx + dy * dy
      if (r2 < m[3] * m[3] * 0.8) hit = true
      const f = (G * scale * m[2]) / Math.pow(r2 + SOFT * SOFT, 1.5)
      ax += dx * f
      ay += dy * f
    }
    return [ax, ay, hit]
  }

  function launch(x: number, y: number, vx: number, vy: number) {
    let c = comets.find((k) => !k.alive)
    if (!c) {
      if (comets.length < MAX) {
        c = { x, y, vx, vy, age: 0, hue: 0, alive: true, track: [] }
        comets.push(c)
      } else {
        // Reuse the oldest.
        c = comets.reduce((a, b) => (a.age > b.age ? a : b))
      }
    }
    Object.assign(c, { x, y, vx, vy, age: 0, hue: hue++ % PAL.length, alive: true, track: [] })
  }

  return {
    render(frame: Frame, tgt: Target, inputs: FrameInputs) {
      const t = inputs.time
      const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
      const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
      const pressed = inputs.pressed ?? false
      const ms = masses(t, aspect)
      const scale = (inputs.controls.gravity ?? 1) * (0.5 + 0.5 * Math.min(1, aspect))
      const mx = inputs.mouse[0] * aspect
      const my = 1 - inputs.mouse[1]

      // The slingshot.
      if (pressed && !wasPressed) anchor = [mx, my]
      let aiming = 0
      let vx = 0
      let vy = 0
      if (anchor) {
        vx = (anchor[0] - mx) * PULL
        vy = (anchor[1] - my) * PULL
        aiming = Math.min(1, Math.hypot(vx, vy) / 0.05)
      }
      if (!pressed && wasPressed && anchor) {
        if (aiming > 0.3) {
          launch(anchor[0], anchor[1], vx, vy)
          lastThrow = t
        }
        anchor = null
      }
      wasPressed = pressed

      // By itself: a throw from an edge every few seconds, roughly across the
      // nearest mass so it bends round it.
      if (t > nextAuto) {
        const m = ms[Math.floor(rnd() * 2)]
        const ang = rnd() * Math.PI * 2
        const r = 0.2 + 0.12 * rnd()
        const sx = m[0] + Math.cos(ang) * r
        const sy = m[1] + Math.sin(ang) * r
        const v = Math.sqrt((G * scale * m[2]) / r) * (0.85 + 0.45 * rnd())
        const dir = rnd() < 0.7 ? 1 : -1
        launch(sx, sy, -Math.sin(ang) * v * dir, Math.cos(ang) * v * dir)
        nextAuto = t + (t < 3 ? 0.7 : t - lastThrow < 15 ? 7 : 2.6 + 1.5 * rnd())
      }

      // Fly every comet and collect its stretch of this frame as light.
      const seg: V4[] = []
      const col: V4[] = []
      const cut: V4[] = []
      const h = dt / SUB
      const bright = 0.9 * (inputs.controls.exposure ?? 1)
      for (const c of comets) {
        if (!c.alive) continue
        const track = c.track
        if (!track.length) track.push([c.x, c.y])
        let hit = false
        for (let s = 0; s < SUB && !hit; s++) {
          // Velocity Verlet: positions and speeds stay true round a close pass.
          const [ax, ay] = accel(c.x, c.y, ms, scale)
          c.x += c.vx * h + 0.5 * ax * h * h
          c.y += c.vy * h + 0.5 * ay * h * h
          const [bx, by, inside] = accel(c.x, c.y, ms, scale)
          c.vx += 0.5 * (ax + bx) * h
          c.vy += 0.5 * (ay + by) * h
          hit = inside
        }
        c.age += dt
        const p = PAL[c.hue]
        // Fades in over its first moments and out at the end of its life.
        const life = smooth(0, 0.9, c.age) * (1 - smooth(22, 26, c.age))
        const k = bright * life * 0.42
        const line = 0.0026 * (0.45 + 0.55 * Math.min(1, aspect))
        // Drawn one frame behind: only once the next stretch is known can the
        // joint between two of them be mitred.
        track.push([c.x, c.y])
        if (track.length > 4) track.shift()
        const run = (i: number): [number, number] => {
          const a = track[Math.max(0, i - 1)]
          const b = track[Math.min(track.length - 1, Math.max(1, i))]
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
        }
        const lay = (i: number) => {
          const d0 = run(i - 1)
          const d1 = run(i)
          const d2 = run(i + 1)
          seg.push([...track[i - 1], ...track[i]])
          col.push([p[0] * k, p[1] * k, p[2] * k, line])
          cut.push([d0[0] + d1[0], d0[1] + d1[1], d1[0] + d2[0], d1[1] + d2[1]])
        }
        if (track.length > 2) lay(track.length - 2)
        if (hit) {
          // A flare where it strikes.
          lay(track.length - 1)
          seg.push([c.x, c.y, c.x, c.y])
          col.push([p[0] * 2.5, p[1] * 2.5, p[2] * 2.5, 0.02])
          cut.push([0, 0, 0, 0])
          c.alive = false
        }
        if (c.age > 26 || c.x < -0.6 || c.x > aspect + 0.6 || c.y < -0.6 || c.y > 1.6) c.alive = false
      }
      while (seg.length < 16) {
        seg.push([0, 0, 0, 0])
        col.push([0, 0, 0, 0])
        cut.push([0, 0, 0, 0])
      }

      draw.set({
        plate: plate.read.color,
        draw: { res: tgt.size, aspect, fade: Math.exp(-dt / (8 * (inputs.controls.exposure ?? 1))), seg: seg.slice(0, 16), col: col.slice(0, 16), cut: cut.slice(0, 16) },
      })
      frame.pass(plate.write, draw)
      plate.swap()

      // The predicted path of the throw being aimed.
      const path: V4[] = []
      if (anchor) {
        let px = anchor[0]
        let py = anchor[1]
        let pvx = vx
        let pvy = vy
        const ph = 1 / 60
        const pts: [number, number][] = []
        for (let i = 0; i < PATH && pts.length < 40; i++) {
          for (let s = 0; s < 4; s++) {
            const [ax, ay, inside] = accel(px, py, ms, scale)
            pvx += ax * ph
            pvy += ay * ph
            px += pvx * ph
            py += pvy * ph
            if (inside) i = PATH
          }
          pts.push([px, py])
        }
        while (pts.length < 40) pts.push([-9, -9])
        for (let i = 0; i < 40; i += 2) path.push([pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]])
      } else for (let i = 0; i < 20; i++) path.push([-9, -9, -9, -9])

      const head: V4[] = []
      for (let i = 0; i < MAX; i++) {
        const c = comets[i]
        head.push(c && c.alive ? [c.x, c.y, smooth(0, 0.3, c.age) * (1 - smooth(22, 26, c.age)), c.hue] : [0, 0, 0, 0])
      }

      if (!painted) {
        painted = true
        sky.set({ sky: { sun: [ms[0][0], ms[0][1]], aspect, _p: 0 } })
        frame.pass(night, sky)
      }

      present.set({
        plate: plate.read.color,
        sky: night.color,
        view: {
          res: tgt.size,
          aspect,
          time: t,
          aim: anchor ? [anchor[0], anchor[1], mx, my] : [0, 0, 0, 0],
          aimOn: [anchor ? aiming : 0, 1, 0, 0],
          mass: ms,
          head,
          path,
        },
      })
      frame.pass(tgt, present)
    },
    resize(width, height) {
      const [w, h] = dims(width, height)
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      plate.read.resize([w, h])
      plate.write.resize([w, h])
      night.resize([w, h])
      painted = false
    },
    dispose() {
      release(plate.read, plate.write, night)
    },
  }
}

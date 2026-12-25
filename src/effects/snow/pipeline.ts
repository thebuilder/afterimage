import { effect, pingPong, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { smoothEdges } from "../edges.ts"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface SnowSources {
  readonly snow: Wgsl
  readonly shade: Wgsl
  readonly scene: Wgsl
}

/**
 * Three passes: the snow on the table, the tree's shadow, then the picture.
 * The fingertip, the camera and the weather are worked out here. Press and
 * drag to write: the fingertip digs a trench through the snow and heaps what
 * it moves along both sides. Snow keeps falling, so every mark slowly fills
 * back in. Left alone, an unseen finger draws a heart now and then.
 * Table units are metres: x to the right, z toward the viewer, y up.
 */
type V2 = [number, number]
type V4 = [number, number, number, number]

/** The snow grid, over the part of the table the camera can see (AREA in table.wgsl). */
const GRID: [number, number] = [1500, 900]
const AREA: V4 = [-1.15, -0.8, 2.3, 1.38]
/** Fingertip radius, metres. */
const TIP = 0.0155
const FLAKES = 48

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

function heart(k: number, c: V2, s: number): V2 {
  // The classic heart curve, from the dip at the top round and back.
  const t = k * Math.PI * 2
  const x = 16 * Math.sin(t) ** 3
  const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)
  return [c[0] + (x / 32) * s, c[1] - (y / 32) * s * 1.12]
}

type V3 = [number, number, number]

interface Limb {
  a: V3
  b: V3
  ra: number
  rb: number
}

/**
 * A bare deciduous tree, in its own units (it stands 1 tall at the origin):
 * a leaning trunk that forks into limbs, each forking again five times down
 * to twigs. 63 segments.
 */
function growTree(): Limb[] {
  const out: Limb[] = []
  let seed = 3
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const norm = (v: V3): V3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1
    return [v[0] / l, v[1] / l, v[2] / l]
  }
  function branch(a: V3, dir: V3, len: number, r: number, depth: number) {
    const b: V3 = [a[0] + dir[0] * len, a[1] + dir[1] * len, a[2] + dir[2] * len]
    out.push({ a, b, ra: r, rb: r * 0.72 })
    if (depth >= 5) return
    const kids = 2
    const spin = rnd() * Math.PI * 2
    for (let k = 0; k < kids; k++) {
      // Spread away from the parent, around it, and a little upward.
      const ang = spin + k * Math.PI + (rnd() - 0.5) * 0.8
      const spread = 0.7 + rnd() * 0.45
      const side: V3 = [Math.cos(ang), Math.sin(ang), 0]
      const d = norm([dir[0] + side[0] * spread, dir[1] + side[1] * spread, dir[2] + 0.05])
      // Start part way up the parent for the outer forks, so limbs do not all leave one point.
      const at = k === 0 ? b : [a[0] + (b[0] - a[0]) * 0.8, a[1] + (b[1] - a[1]) * 0.8, a[2] + (b[2] - a[2]) * 0.8] as V3
      branch(at, d, len * (0.66 + rnd() * 0.14), r * 0.62, depth + 1)
    }
  }
  branch([0, 0, 0], norm([0.08, -0.05, 1]), 0.42, 0.045, 0)
  return out
}

const TREE = growTree()

const add = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

/** The winterberry sprig, in its own frame: twigs as a.xz, b.xz, berries as x, height, z, radius. */
const TWIGS: V4[] = [
  [-0.125, 0.035, -0.03, 0.006],
  [-0.03, 0.006, 0.055, -0.012],
  [0.055, -0.012, 0.13, -0.05],
  [-0.055, 0.013, -0.02, -0.042],
  [0.005, -0.002, 0.05, 0.036],
  [0.055, -0.012, 0.075, -0.062],
  [0.09, -0.03, 0.135, -0.016],
  [-0.09, 0.024, -0.07, 0.056],
]
const BERRIES: V4[] = [
  [-0.02, 0.0085, -0.05, 0.0118],
  [-0.001, 0.0061, -0.04, 0.0084],
  [-0.036, 0.0046, -0.034, 0.0064],
  [0.052, 0.0095, 0.045, 0.0132],
  [0.034, 0.0053, 0.052, 0.0073],
  [0.069, 0.0066, 0.034, 0.0092],
  [0.077, 0.0086, -0.072, 0.0119],
  [0.095, 0.0052, -0.063, 0.0073],
  [0.138, 0.0087, -0.056, 0.0121],
  [0.142, 0.0073, -0.014, 0.0101],
  [0.125, 0.0045, -0.032, 0.0063],
  [-0.068, 0.0076, 0.064, 0.0105],
]

interface Flake {
  /** Across the view, -1..1 at its depth, and up it. */
  x: number
  y: number
  z: number
  phase: number
}

export function createSnow(setup: EffectSetup, src: SnowSources): EffectInstance {
  const { gpu, quality } = setup
  const k0 = Math.min(1, Math.max(0.6, quality))
  const size: [number, number] = [Math.round(GRID[0] * k0), Math.round(GRID[1] * k0)]
  const state = pingPong(gpu, size[0], size[1], { format: "rgba16float" })
  const dim = makeTarget(gpu, { size: [384, 230], format: "rgba16float" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const snowFx = effect(gpu, src.snow)
  const shadeFx = effect(gpu, src.shade)
  const scene = effect(gpu, src.scene, { set: { samp: linear } })
  const edges = smoothEdges(setup)

  let needInit = true
  let tip: V2 = [0, 0]
  let prevTip: V2 | null = null
  let hover = 0
  let lastActive = -100
  let heartAt = 0.4
  const flakes: Flake[] = []
  const born = (i: number, top: boolean): Flake => {
    const n = i * 7.31 + Math.random() * 100
    return { x: hash(n * 1.7) * 2.2 - 1.1, y: top ? 1.15 : hash(n * 2.3) * 2.2 - 1.1, z: 0.35 + 1.9 * hash(n * 3.1), phase: hash(n * 5.3) * 6.28 }
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const t = inputs.time
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    if (live || pressed) lastActive = t

    // Standing at the table, looking down its length into the garden.
    const wide = smooth(0.8, 1.3, aspect)
    const eye: V3 = [0, 0.56 + 0.08 * (1 - wide), 0.76]
    const pitch = 0.385 + 0.06 * (1 - wide)
    const tan = 0.40 + 0.05 * (1 - wide)
    const w: V3 = [0, -Math.sin(pitch), -Math.cos(pitch)]
    const right: V3 = [1, 0, 0]
    const up = cross(right, w)
    const reach = (sx: number, sy: number, y = 0.03): V2 => {
      const d = add(add(w, right, sx * tan * aspect), up, sy * tan)
      const k = d[1] < -0.02 ? (y - eye[1]) / d[1] : 99
      return [eye[0] + d[0] * k, eye[2] + d[2] * k]
    }
    const hand = reach(inputs.mouse[0] * 2 - 1, 1 - inputs.mouse[1] * 2)
    const heartC = wide > 0.5 ? reach(0.24, -0.36) : reach(0, -0.20)
    const heartS = wide > 0.5 ? 0.27 : 0.21

    // Where the fingertip is, and whether it is in the snow.
    let touching = false
    let want: V2 = tip
    if (pressed) {
      touching = true
      want = hand
      heartAt = Math.max(heartAt, t + 40)
    } else if (t >= heartAt && t - lastActive > 5) {
      const k = (t - heartAt) / 2.6
      if (k <= 1) {
        want = heart(k, heartC, heartS)
        touching = k > 0
      } else {
        heartAt = t + 75
      }
    } else if (live) {
      want = hand
    }
    if (!touching || !prevTip) tip = want
    else tip = [tip[0] + (want[0] - tip[0]) * 0.6, tip[1] + (want[1] - tip[1]) * 0.6]
    hover += ((live && !pressed ? 1 : 0) - hover) * (1 - Math.exp(-dt * 8))

    const a: V2 = touching && prevTip ? prevTip : tip
    const radius = TIP * (inputs.controls.tip ?? 1)
    snowFx.set({
      state: state.read.color,
      dig: {
        seg: [a[0], a[1], tip[0], tip[1]],
        radius,
        touching: touching ? 1 : 0,
        init: needInit ? 1 : 0,
        // Snow falling: marks fill back in over a minute or two.
        refill: 1 - Math.exp(-dt / 45),
      },
    })
    needInit = false
    frame.pass(state.write, snowFx)
    state.swap()
    prevTip = touching ? tip : null

    // Flakes come down slowly, swinging as they go; near ones cross faster.
    const count = Math.round(FLAKES * Math.min(1, inputs.controls.snowfall ?? 1))
    while (flakes.length < count) flakes.push(born(flakes.length, false))
    flakes.length = Math.min(flakes.length, count)
    const flakeU: V4[] = []
    for (let i = 0; i < FLAKES; i++) {
      const f = flakes[i]
      if (!f) {
        flakeU.push([0, 0, 0, 0])
        continue
      }
      f.y -= (dt * (0.20 + 0.08 * hash(i * 9.1))) / f.z
      f.x += (dt * (0.035 + 0.05 * Math.sin(t * 0.8 + f.phase))) / f.z
      if (f.y < -1.15) flakes[i] = born(i, true)
      if (f.x > 1.15) f.x -= 2.3
      // Sharpest at the middle of the table, wide and faint close to the eye.
      const blur = Math.abs(1 / f.z - 1) * 0.0062
      const r = 0.0021 / f.z + blur
      flakeU.push([(f.x * 0.5 + 0.5) * aspect, f.y * 0.5 + 0.5, r, Math.min(0.95, (0.0030 / f.z / r) ** 1.4 * 0.95)])
    }

    // A low winter sun behind the garden, to the right; the control lifts it.
    const elev = 0.27 + (inputs.controls.sun ?? 0.3) * 0.5
    const az = 0.52
    const sun: V3 = [Math.sin(az) * Math.cos(elev), Math.sin(elev), -Math.cos(az) * Math.cos(elev)]

    // The tree stands behind the table toward the sun, placed so its crown's
    // shadow lands over the left of the snow, and sways a little with height.
    const H = 1.25
    const lx = sun[0] / sun[1]
    const lz = sun[2] / sun[1]
    const crown = wide > 0.5 ? reach(-0.42, -0.35) : reach(-0.3, -0.45)
    const foot: V2 = [crown[0] + lx * H * 0.82, crown[1] + lz * H * 0.82]
    const wind = Math.sin(t * 0.45) * 0.6 + Math.sin(t * 1.2 + 1) * 0.25 + Math.sin(t * 2.9) * 0.08
    const cast = (v: V3): V2 => {
      const y = v[2] * H
      const sw = wind * 0.014 * v[2] * v[2]
      return [foot[0] + v[0] * H * 1.15 + sw - lx * y, foot[1] + v[1] * H * 1.15 + sw * 0.4 - lz * y]
    }
    const seg: V4[] = []
    const segW: V4[] = []
    for (const limb of TREE) {
      const p = cast(limb.a)
      const q = cast(limb.b)
      seg.push([p[0], p[1], q[0], q[1]])
      // The sun is half a degree wide, so the blur grows with height.
      segW.push([limb.ra * H * 0.9, limb.rb * H * 0.9, 0.004 + limb.a[2] * H * 0.011, 0.004 + limb.b[2] * H * 0.011])
    }
    while (seg.length < 64) {
      seg.push([0, 0, 0, 0])
      segW.push([0, 0, 0, 0])
    }
    shadeFx.set({ shade: { seg, segW } })
    frame.pass(dim, shadeFx)

    // The sprig lies to the right, the leaves where the wind left them.
    const at = wide > 0.5 ? reach(0.66, 0.02) : reach(0.22, 0.12)
    const turn = -0.35
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const grow = 1.75 * wide + 1.25 * (1 - wide)
    const place = (x: number, z: number): V2 => [at[0] + grow * (c * x + s * z), at[1] + grow * (-s * x + c * z)]
    const l0 = wide > 0.5 ? reach(-0.26, 0.10) : reach(-0.55, -0.02)
    const l1 = wide > 0.5 ? reach(0.80, -0.74) : reach(0.55, -0.66)

    scene.set({
      state: state.read.color,
      shade: dim.color,
      view: {
        eye: [...eye, (2 * tan) / tgt.size[1]],
        u: [...right, tan * aspect],
        v: [...up, tan],
        w: [...w, t],
        sun: [...sun, 3.1],
        finger: [hand[0], hand[1], radius, hover],
        res: tgt.size,
        fine: AREA[2] / size[0],
        _p: 0,
        sprig: [at[0], at[1], 0.16 * grow, 0],
        flake: flakeU,
        leaf: [
          [l0[0], l0[1], 0.7, 0.046],
          [l1[0], l1[1], -1.2, 0.046],
        ],
        berry: BERRIES.map(([x, y, z, r]): V4 => {
          const p = place(x, z)
          return [p[0], 0.036 + y * grow * 0.8, p[1], r * grow]
        }),
        twig: TWIGS.map((g): V4 => [...place(g[0], g[1]), ...place(g[2], g[3])]),
      },
    })
    frame.pass(edges.flat, scene)
    edges.draw(frame, tgt)
  }

  return {
    render,
    resize: edges.resize,
    dispose() {
      edges.dispose()
      release(state.read, state.write, dim)
    },
  }
}

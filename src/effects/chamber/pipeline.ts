import { effect, pingPong, sampler } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "../release.ts"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

export interface ChamberSources {
  readonly vapour: Wgsl
  readonly present: Wgsl
}

/**
 * Two passes: the vapour, then the picture. The particles are worked out
 * here, as the paths they take, and handed to the vapour to condense on.
 *
 * Background radiation never stops: cosmic muons cross the layer as faint,
 * dotted straight lines, long where they come in shallow; electrons knocked loose wander in
 * thin wiggling threads, bending in the magnet's field and winding tighter
 * as they slow; now and then a radon atom decays and fires a short, thick
 * alpha track. The pointer holds a weak alpha source, which sprays short
 * thick tracks from where it is. Pressing turns the magnet up, so the
 * electrons curl into spirals, and the rare positron curls the other way.
 */
type V2 = [number, number]

interface Track {
  segs: number[] // x0, y0, x1, y1 per segment
  hw: number
  ions: number
  dotted: number
  seed: number
  born: number
}

const MAX_EDGE = 1400
/** The plate, in the vapour texture's units: x across, y away from you. */
const PW = 1.6
type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}
const smooth = (e0: number, e1: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return k * k * (3 - 2 * k)
}

interface Camera {
  eye: V3
  look: V3
  focal: number
  shift: [number, number]
}

/**
 * Looking down into the tank from the front. Wide screens set it right of
 * centre and leave the left for the headline; tall ones step back and set
 * it in the lower half.
 */
function camera(aspect: number): Camera {
  const wide = smooth(1.0, 1.6, aspect)
  const tall = 1 - smooth(0.6, 1.0, aspect)
  const pitch = 0.78 + 0.3 * tall
  const yaw = -0.12 * wide
  const dist = 2.95 + 0.65 * tall
  const look: V3 = [0.02, 0.0, 0.02]
  const eye: V3 = [look[0] + dist * Math.sin(yaw) * Math.cos(pitch), look[1] + dist * Math.sin(pitch), look[2] + dist * Math.cos(yaw) * Math.cos(pitch)]
  const focal = Math.min(1.9, Math.max(0.95, aspect * 1.15))
  return { eye, look, focal, shift: [-0.14 * wide, 0.12 * tall] }
}

/** Where the pointer's ray meets the vapour layer, in plate units. */
function onPlate(cam: Camera, aspect: number, m: readonly [number, number]): [number, number] | null {
  const ww = norm(sub(cam.look, cam.eye))
  const uu = norm(cross(ww, [0, 1, 0]))
  const vv = cross(uu, ww)
  const sx = (m[0] - 0.5) * aspect + cam.shift[0]
  const sy = 0.5 - m[1] + cam.shift[1]
  const rd = norm([0, 1, 2].map((i) => sx * uu[i] + sy * vv[i] + cam.focal * ww[i]) as V3)
  if (rd[1] >= -1e-4) return null
  const k = (0.03 - cam.eye[1]) / rd[1]
  const x = cam.eye[0] + rd[0] * k
  const z = cam.eye[2] + rd[2] * k
  if (Math.abs(x) > 0.8 || Math.abs(z) > 0.5) return null
  return [x + 0.8, 0.5 - z]
}
const MAX_SEGS = 128
/** How long a track takes to condense, in seconds. */
const CONDENSE = 0.12

export function createChamber(setup: EffectSetup, src: ChamberSources): EffectInstance {
  const { gpu, target, quality } = setup

  // The vapour lives on the plate, so its grid has the plate's shape
  // whatever the screen; only its detail follows the screen's size.
  const dims = (w: number, h: number): [number, number] => {
    const edge = Math.min(MAX_EDGE, Math.max(w, h, 1) * quality)
    return [Math.max(8, Math.round(edge)), Math.max(8, Math.round(edge / PW))]
  }
  const [w0, h0] = dims(target.size[0], target.size[1])
  const state = pingPong(gpu, w0, h0, { format: "rgba16float" })
  const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const sim = effect(gpu, src.vapour, { set: { samp: linear } })
  const present = effect(gpu, src.present, { set: { samp: linear } })
  let lastDims: readonly [number, number] = [w0, h0]
  let needInit = true

  let seed = 12345
  const rnd = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const gauss = () => {
    const u = Math.max(1e-6, rnd())
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd())
  }

  let tracks: Track[] = []
  let field = 0.35
  let glint = 0
  let sourceAt: V2 = [-9, -9]
  let sourceDue = 0

  function add(segs: number[], hw: number, ions: number, dotted: number, t: number) {
    tracks.push({ segs, hw, ions, dotted, seed: rnd() * 100, born: t })
  }

  /** A straight track with a little sideways drift, in n pieces. */
  function straight(a: V2, ang: number, len: number, n: number, kink: number): number[] {
    const out: number[] = []
    let x = a[0]
    let y = a[1]
    let th = ang
    for (let i = 0; i < n; i++) {
      // Heavy particles scatter most at the end of their range.
      th += gauss() * kink * Math.pow((i + 1) / n, 3)
      const s = len / n
      const nx = x + Math.cos(th) * s
      const ny = y + Math.sin(th) * s
      out.push(x, y, nx, ny)
      x = nx
      y = ny
    }
    return out
  }

  /**
   * A muon. They arrive from the sky at every angle, so seen from above some
   * cross the layer in a long shallow line and others steeply in a short one.
   */
  function muon(t: number) {
    const ang = rnd() * Math.PI * 2
    const len = 0.12 + Math.pow(rnd(), 1.6) * 1.1
    const c: V2 = [rnd() * PW, rnd()]
    const a: V2 = [c[0] - (Math.cos(ang) * len) / 2, c[1] - (Math.sin(ang) * len) / 2]
    add(straight(a, ang, len, 1, 0), 0.0016, 2.6, 1, t)
    // Sometimes it knocks an electron loose on the way: a delta ray.
    if (rnd() < 0.35) {
      const k = 0.15 + rnd() * 0.7
      electron(t, [a[0] + Math.cos(ang) * len * k, a[1] + Math.sin(ang) * len * k], 0.02 + rnd() * 0.04, ang + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd()))
    }
  }

  /** An electron: bent by the field, kicked about, spiralling in as it slows. */
  function electron(t: number, at: V2, p0: number, ang: number, charge = -1) {
    const segs: number[] = []
    const range = p0 * (2.5 + rnd() * 2.5)
    let x = at[0]
    let y = at[1]
    let th = ang
    let s = 0
    // Short steps where the path will wind tightly, so a spiral stays round.
    const ds = Math.max(0.003, Math.min(0.02, (0.2 * p0) / Math.max(field, 0.2)))
    while (s < range * 0.94 && segs.length < 4 * 48) {
      const p = Math.max(0.004, p0 * (1 - s / range))
      th += (charge * field * ds) / p + gauss() * Math.sqrt(ds) * (0.035 / p)
      const nx = x + Math.cos(th) * ds
      const ny = y + Math.sin(th) * ds
      segs.push(x, y, nx, ny)
      x = nx
      y = ny
      s += ds
    }
    add(segs, 0.0018, 2.6, 0.5, t)
  }

  function alpha(t: number, at: V2, ang: number) {
    const len = 0.09 + rnd() * 0.07
    add(straight(at, ang, len, 3, 0.12), 0.0036, 5, 0, t)
  }

  function render(frame: Frame, tgt: Target, inputs: FrameInputs) {
    const aspect = tgt.size[0] / Math.max(tgt.size[1], 1)
    const dt = Math.min(Math.max(inputs.dt, 1 / 240), 1 / 20)
    const t = inputs.time
    const live = inputs.pointer > 0.05
    const pressed = inputs.pressed ?? false
    const activity = inputs.controls.activity ?? 1
    const cam = camera(aspect)
    const hand = live ? onPlate(cam, aspect, inputs.mouse) : null

    // The magnet eases up while pressed and back down when let go.
    const base = inputs.controls.field ?? 0.15
    const wantField = pressed ? Math.max(1.8, base * 3) : base
    field += (wantField - field) * (1 - Math.exp(-dt * (pressed ? 4 : 2)))

    // Background radiation, as Poisson arrivals; busier for the first
    // seconds so the chamber is never empty when it comes on screen.
    const warm = 1 + 3 * Math.max(0, 1 - t / 2)
    const rate = (r: number) => rnd() < r * activity * warm * dt
    if (rate(1.2)) muon(t)
    if (rate(3.5)) {
      const charge = rnd() < 0.1 ? 1 : -1
      electron(t, [rnd() * PW, rnd()], 0.03 + rnd() * 0.12, rnd() * Math.PI * 2, charge)
    }
    if (rate(1.0)) alpha(t, [rnd() * PW, rnd()], rnd() * Math.PI * 2)

    // The source in your hand.
    glint += ((hand ? 1 : 0) - glint) * (1 - Math.exp(-dt * 6))
    if (hand) {
      sourceAt = hand
      if (t >= sourceDue) {
        alpha(t, hand, rnd() * Math.PI * 2)
        if (rnd() < 0.25) alpha(t, hand, rnd() * Math.PI * 2)
        sourceDue = t + (0.12 + rnd() * 0.4) / Math.max(0.2, activity)
      }
    }

    // Hand every track still condensing to the vapour.
    const seg: [number, number, number, number][] = []
    const prm: [number, number, number, number][] = []
    for (const tr of tracks) {
      const share = Math.min(dt, CONDENSE - (t - tr.born)) / CONDENSE
      if (share <= 0) continue
      for (let i = 0; i < tr.segs.length && seg.length < MAX_SEGS; i += 4) {
        seg.push([tr.segs[i], tr.segs[i + 1], tr.segs[i + 2], tr.segs[i + 3]])
        prm.push([tr.hw, tr.ions * share, tr.seed + i, tr.dotted])
      }
    }
    tracks = tracks.filter((tr) => t - tr.born < CONDENSE)
    const count = seg.length
    while (seg.length < MAX_SEGS) {
      seg.push([0, 0, 0, 0])
      prm.push([0, 0, 0, 0])
    }

    sim.set({
      state: state.read.color,
      sim: { aspect: PW, dt, init: needInit ? 1 : 0, count, time: t, _p0: 0, _p1: 0, _p2: 0, seg, prm },
    })
    needInit = false
    frame.pass(state.write, sim)
    state.swap()

    present.set({
      state: state.read.color,
      view: {
        res: tgt.size,
        aspect,
        time: t,
        eye: [cam.eye[0], cam.eye[1], cam.eye[2], cam.focal],
        look: [cam.look[0], cam.look[1], cam.look[2], Math.min(1, Math.max(0, (field - base) / 1.5))],
        shift: [cam.shift[0], cam.shift[1], 1, 1],
        source: [sourceAt[0], sourceAt[1], glint, 0],
      },
    })
    frame.pass(tgt, present)
  }

  return {
    render,
    resize(width, height) {
      const [w, h] = dims(width, height)
      if (w === lastDims[0] && h === lastDims[1]) return
      lastDims = [w, h]
      state.read.resize([w, h])
      state.write.resize([w, h])
      needInit = true
    },
    dispose() {
      release(state.read, state.write)
    },
  }
}

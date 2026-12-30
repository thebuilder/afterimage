import { breathe } from "@/lib/breathe"

const RATE = 32000
const TAU = Math.PI * 2
type Random = () => number
type Samples = Float32Array<ArrayBuffer>

const level = (out: Samples, peak: number) => {
  let most = 1e-6
  for (const v of out) most = Math.max(most, Math.abs(v))
  const fade = RATE * 0.01
  for (let i = 0; i < out.length; i++) out[i] *= (peak / most) * Math.min(1, (out.length - 1 - i) / fade)
  return out
}
const blank = (seconds: number): Samples => new Float32Array(Math.floor(RATE * seconds))

/** A knock: a millisecond of noise that makes a few stiff things ring. Every partial holds its pitch and dies. */
function struck(random: Random, seconds: number, noise: number, soft: number, modes: readonly (readonly [hz: number, loud: number, die: number])[]) {
  const out = blank(seconds)
  let low = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    low += (random() * 2 - 1 - low) * soft
    out[i] = low * noise * Math.exp(-t * 420) * Math.min(1, t / 0.0004)
  }
  for (const [hz, loud, die] of modes) {
    const w = (TAU * hz * (1 + (random() - 0.5) * 0.012)) / RATE, p = random() * TAU
    for (let i = 0; i < out.length; i++) out[i] += Math.sin(w * i + p) * loud * Math.exp((-i / RATE) * die) * Math.min(1, i / 30)
  }
  return level(out, 0.9)
}

/** A coil pulls its plunger home: the thump of the cabinet and the clack of the stop. */
const coil = (r: Random) => struck(r, 0.22, 2.4, 0.5, [[92, 0.9, 32], [171, 0.7, 40], [438, 0.35, 70], [1240, 0.22, 110], [2310, 0.12, 150]])
const letGo = (r: Random) => struck(r, 0.12, 1.4, 0.35, [[150, 0.5, 60], [620, 0.22, 90]])
/** Steel ball on wood, on rubber, on wire. */
const wood = (r: Random) => struck(r, 0.14, 1.6, 0.4, [[330, 0.5, 60], [810, 0.3, 90], [1720, 0.12, 130]])
const rubber = (r: Random) => struck(r, 0.12, 0.9, 0.16, [[128, 0.8, 48], [240, 0.35, 60]])
const steel = (r: Random) => struck(r, 0.3, 1.2, 0.7, [[2130, 0.3, 26], [3370, 0.22, 34], [5480, 0.1, 50]])
/** Struck chime bars, as in the old machines: the note, its odd partial, the felt on the hammer. */
const bar = (hz: number) => (r: Random) => struck(r, 1.0, 0.7, 0.3, [[hz, 1, 5.2], [hz * 2.756, 0.32, 13], [hz * 5.404, 0.12, 28], [110, 0.35, 45]])
/** Tilt: one flat buzz, over at once. */
function buzz(random: Random) {
  const out = blank(0.55)
  let low = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE, tooth = Math.sin(TAU * 98 * t) > 0 ? 1 : -1
    low += (tooth * (0.8 + 0.2 * random()) - low) * 0.12
    out[i] = low * Math.min(1, t / 0.004) * Math.min(1, (0.55 - t) / 0.05)
  }
  return level(out, 0.55)
}
/** A steel ball rolling on lacquered wood, for ever: the end is laid over the start. */
function rolling(random: Random) {
  const n = RATE * 2, over = RATE / 4, long = new Float32Array(n + over)
  let a = 0, b = 0, c = 0
  for (let i = 0; i < long.length; i++) {
    const w = random() * 2 - 1
    a += (w - a) * 0.09
    b += (a - b) * 0.012
    c += (random() - 0.5 - c) * 0.0015
    long[i] = (a - b) * (0.7 + c * 9) + w * 0.012
  }
  const out: Samples = new Float32Array(n)
  let most = 0
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, i / over)
    out[i] = long[i] * Math.sqrt(k) + (i < over ? long[n + i] * Math.sqrt(1 - k) : 0)
    most = Math.max(most, Math.abs(out[i]))
  }
  for (let i = 0; i < n; i++) out[i] *= 0.8 / most
  return out
}

/** Made in code, silent until a press, faded out when frames stop. */
export async function createTiltSound(random: Random) {
  const voices = {
    flip: coil, drop: letGo, wood, rubber, steel, buzz, roll: rolling,
    // A bright sixth chord, one bar for each thing that scores.
    c: bar(523.25), e: bar(659.26), g: bar(783.99), a: bar(880), high: bar(1046.5),
  }
  type Kind = keyof typeof voices
  const kinds = Object.keys(voices) as Kind[]
  const raw = {} as Record<Kind, Samples[]>
  for (const k of kinds) {
    raw[k] = []
    for (let i = 0; i < (k === "roll" || k === "buzz" || k.length < 2 || k === "high" ? 1 : 3); i++) {
      raw[k].push(voices[k](random))
      await breathe()
    }
  }
  const ready = {} as Record<Kind, AudioBuffer[]>
  let ctx: AudioContext | null = null
  let out: GainNode | null = null
  let rumble: GainNode | null = null
  let side: StereoPannerNode | null = null
  let dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      const c = (ctx = new AudioContext({ latencyHint: "interactive" }))
      for (const k of kinds)
        ready[k] = raw[k].map((samples) => {
          const b = c.createBuffer(1, samples.length, RATE)
          b.copyToChannel(samples, 0)
          return b
        })
      out = c.createGain()
      out.gain.value = 0
      const press = c.createDynamicsCompressor()
      out.connect(press).connect(c.destination)
      rumble = c.createGain()
      rumble.gain.value = 0
      side = c.createStereoPanner()
      const s = c.createBufferSource()
      s.buffer = ready.roll[0]
      s.loop = true
      s.connect(rumble).connect(side).connect(out)
      s.start()
    }
    if (ctx.state === "suspended") void ctx.resume()
  }
  return {
    wake,
    update(volume: number, speed: number, pan: number) {
      if (volume > 0.001) wake()
      if (!ctx || !out || !rumble || !side) return
      const now = ctx.currentTime, v = volume * volume * 1.2
      out.gain.cancelScheduledValues(now)
      out.gain.setTargetAtTime(v, now, out.gain.value < v ? 0.002 : 0.03)
      if (volume > 0.001) out.gain.setTargetAtTime(0, now + 0.3, 0.1)
      rumble.gain.setTargetAtTime(Math.min(1, speed / 260) * 0.26, now, 0.03)
      side.pan.setTargetAtTime(Math.max(-0.6, Math.min(0.6, pan)), now, 0.05)
    },
    play(kind: Exclude<Kind, "roll">, loud: number, pan = 0, wait = 0) {
      if (!ctx || !out || loud < 0.02) return
      const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(), bank = ready[kind]
      s.buffer = bank[Math.floor(Math.random() * bank.length)]
      // Chimes stay in tune; knocks are never twice the same.
      s.playbackRate.value = bank.length > 1 ? 0.94 + Math.random() * 0.12 : 1
      g.gain.value = loud
      p.pan.value = Math.max(-0.6, Math.min(0.6, pan))
      s.connect(g).connect(p).connect(out)
      s.onended = () => p.disconnect()
      s.start(ctx.currentTime + wait)
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

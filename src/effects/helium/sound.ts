import { breathe } from "@/lib/breathe"

const RATE = 32000
type Random = () => number
type Samples = Float32Array<ArrayBuffer>

const level = (out: Samples, peak: number) => {
  let most = 1e-6
  for (const v of out) most = Math.max(most, Math.abs(v))
  const fade = RATE * 0.01
  for (let i = 0; i < out.length; i++) out[i] *= (peak / most) * Math.min(1, (out.length - 1 - i) / fade)
  return out
}

/** Foil giving: a scatter of tiny dry snaps, each a millisecond of noise. No notes, nothing that glides. */
function crinkle(random: Random, seconds: number, many: number) {
  const out: Samples = new Float32Array(Math.floor(RATE * seconds))
  for (let k = 0; k < many; k++) {
    const at = Math.floor(random() * (out.length - RATE * 0.02)), loud = random() ** 3 * 0.9 + 0.08, d = 0.0004 + random() * 0.0016, soft = 0.35 + random() * 0.5
    let low = 0, last = 0
    for (let i = 0; i < RATE * 0.012; i++) {
      low += (random() * 2 - 1 - low) * soft
      const v = low - last * 0.6
      last = low
      out[at + i] += v * loud * Math.min(1, i / 5) * Math.exp(-i / RATE / d)
    }
  }
  return level(out, 0.9)
}

/** Gas through a small nozzle. A loop, so its end is laid over its start. */
function hiss(random: Random) {
  const n = RATE * 2, over = RATE / 4
  const long = new Float32Array(n + over)
  let a = 0, b = 0
  for (let i = 0; i < long.length; i++) {
    const w = random() * 2 - 1
    a += (w - a) * 0.75
    b += (a - b) * 0.22
    long[i] = a - b * 0.9
  }
  const out: Samples = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const k = Math.min(1, i / over)
    out[i] = long[i] * Math.sqrt(k) + (i < over ? long[n + i] * Math.sqrt(1 - k) : 0)
  }
  let most = 0
  for (const v of out) most = Math.max(most, Math.abs(v))
  for (let i = 0; i < n; i++) out[i] *= 0.8 / most
  return out
}

/** Two full balloons meeting: a soft hollow pat with a rustle on it. */
function pat(random: Random) {
  const out: Samples = new Float32Array(Math.floor(RATE * 0.4))
  let low = 0, band = 0
  const w = (2 * Math.PI * (165 + random() * 40)) / RATE
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    low += w * band
    band += w * ((random() * 2 - 1) * Math.exp(-t * 60) - low - 0.55 * band)
    out[i] = band * 6 * Math.min(1, t / 0.004) * Math.exp(-t * 14)
  }
  const dry = crinkle(random, 0.4, 14)
  level(out, 0.8)
  for (let i = 0; i < out.length; i++) out[i] += dry[i] * 0.16 * Math.exp((-i / RATE) * 9)
  return level(out, 0.9)
}

/** The net letting go, and a thousand scraps of foil on the way down. */
function shower(random: Random) {
  const out = crinkle(random, 4.2, 900)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    out[i] *= Math.min(1, t / 0.5) * Math.exp(-Math.max(0, t - 1.2) * 1.1)
  }
  return level(out, 0.7)
}

/** Made in code, silent until a press, faded out when frames stop. */
export async function createHeliumSound(random: Random) {
  const make = async (n: number, voice: (r: Random) => Samples) => {
    const all: Samples[] = []
    for (let i = 0; i < n; i++) {
      all.push(voice(random))
      await breathe()
    }
    return all
  }
  const raw = { crinkle: await make(6, (r) => crinkle(r, 0.22, 11)), pat: await make(3, pat), shower: await make(1, shower), hiss: await make(1, hiss) }
  type Kind = keyof typeof raw
  const ready = {} as Record<Kind, AudioBuffer[]>
  let ctx: AudioContext | null = null
  let out: GainNode | null = null
  let gas: GainNode | null = null
  let side: StereoPannerNode | null = null
  let dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      const c = (ctx = new AudioContext({ latencyHint: "interactive" }))
      for (const k of Object.keys(raw) as Kind[])
        ready[k] = raw[k].map((samples) => {
          const b = c.createBuffer(1, samples.length, RATE)
          b.copyToChannel(samples, 0)
          return b
        })
      out = c.createGain()
      out.gain.value = 0
      out.connect(c.destination)
      gas = c.createGain()
      gas.gain.value = 0
      side = c.createStereoPanner()
      const s = c.createBufferSource()
      s.buffer = ready.hiss[0]
      s.loop = true
      s.connect(gas).connect(side).connect(out)
      s.start()
    }
    if (ctx.state === "suspended") void ctx.resume()
  }
  return {
    wake,
    update(volume: number, filling: number, pan: number) {
      if (volume > 0.001) wake()
      if (!ctx || !out || !gas || !side) return
      const now = ctx.currentTime, v = volume * volume
      out.gain.cancelScheduledValues(now)
      out.gain.setTargetAtTime(v, now, out.gain.value < v ? 0.002 : 0.03)
      if (volume > 0.001) out.gain.setTargetAtTime(0, now + 0.3, 0.1)
      gas.gain.setTargetAtTime(filling * 0.4, now, 0.035)
      side.pan.setTargetAtTime(Math.max(-0.6, Math.min(0.6, pan)), now, 0.05)
    },
    play(kind: "crinkle" | "pat" | "shower", loud: number, pan: number) {
      if (!ctx || !out) return
      const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner()
      s.buffer = ready[kind][Math.floor(Math.random() * ready[kind].length)]
      s.playbackRate.value = 0.85 + Math.random() * 0.3
      g.gain.value = loud
      p.pan.value = Math.max(-0.6, Math.min(0.6, pan))
      s.connect(g).connect(p).connect(out)
      s.onended = () => p.disconnect()
      s.start()
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

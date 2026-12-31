import { breathe } from "@/lib/breathe"

/**
 * Powder, over water. Every sound is noise under a fixed filter: nothing in here
 * has a pitch, so nothing can glide and turn into a laser.
 */
const RATE = 32000
type Random = () => number
type Kind = "boom" | "lift" | "crackle" | "air"

const level = (out: Float32Array<ArrayBuffer>, peak: number) => {
  let most = 1e-6
  for (const v of out) most = Math.max(most, Math.abs(v))
  const fade = Math.min(out.length, RATE * 0.05)
  for (let i = 0; i < out.length; i++) out[i] *= (peak / most) * Math.min(1, (out.length - 1 - i) / fade)
  return out
}
/** Two gentle low-passes in a row, the second one's output. */
const dull = (k: number) => {
  let a = 0, b = 0
  return (v: number) => {
    a += (v - a) * k
    b += (a - b) * k
    return b
  }
}
function boom(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 1.9)), deep = dull(0.017), chest = dull(0.05), crack = dull(0.42), roll = dull(0.0007)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE, w = random() * 2 - 1, up = Math.min(1, t / 0.004)
    // The rumble comes back off the hill unevenly.
    const uneven = 0.75 + Math.max(-0.6, Math.min(0.9, roll(random() * 2 - 1) * 60))
    out[i] = up * (deep(w) * 11 * (Math.exp(-t * 5.5) + 0.16 * uneven * Math.exp(-t * 1.9)) + chest(w) * 3.4 * Math.exp(-t * 15) + crack(w) * 0.55 * Math.exp(-t * 60))
  }
  return level(out, 0.95)
}
function lift(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 0.55)), deep = dull(0.03), hiss = dull(0.3)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE, w = random() * 2 - 1
    out[i] = Math.min(1, t / 0.003) * (deep(w) * 6 * Math.exp(-t * 22) + hiss(w) * 0.13 * Math.min(1, t / 0.05) * Math.exp(-t * 7))
  }
  return level(out, 0.7)
}
function crackle(random: Random) {
  const n = Math.floor(RATE * 2.2), out = new Float32Array(n)
  for (let k = 0; k < 240; k++) {
    const t = 0.04 + Math.pow(random(), 0.9) * 2.0, start = Math.floor(t * RATE), loud = (0.12 + random() ** 4) * Math.min(1, t * 4) * (1 - t / 2.3), len = Math.floor(RATE * (0.002 + random() * 0.006)), soft = dull(0.35 + random() * 0.4)
    for (let i = 0; i < len && start + i < n; i++) out[start + i] += soft(random() * 2 - 1) * loud * Math.exp((-i / len) * 5)
  }
  return level(out, 0.6)
}
/** The bay answering: a scatter of echoes that thins out, the same colour all the way. */
function air(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 2.4)), soft = dull(0.16)
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    out[i] = soft(random() < 0.05 + 0.5 * Math.min(1, t * 2) ? random() * 2 - 1 : 0) * Math.min(1, t / 0.03) * Math.exp(-t * 2.6)
  }
  return level(out, 0.5)
}

export async function createSaluteSound(random: Random) {
  const make = async (n: number, voice: (r: Random) => Float32Array<ArrayBuffer>) => {
    const all: Float32Array<ArrayBuffer>[] = []
    for (let i = 0; i < n; i++) {
      all.push(voice(random))
      await breathe()
    }
    return all
  }
  const raw: Record<Kind, Float32Array<ArrayBuffer>[]> = { boom: await make(4, boom), lift: await make(3, lift), crackle: await make(2, crackle), air: await make(2, air) }
  const ready = {} as Record<Kind, AudioBuffer[]>
  let ctx: AudioContext | null = null, out: GainNode | null = null, dry: AudioNode | null = null, wet: ConvolverNode | null = null, dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      const c = (ctx = new AudioContext({ latencyHint: "interactive" }))
      for (const k of ["boom", "lift", "crackle"] as const)
        ready[k] = raw[k].map((samples) => {
          const b = c.createBuffer(1, samples.length, RATE)
          b.copyToChannel(samples, 0)
          return b
        })
      out = c.createGain()
      out.gain.value = 0
      const hold = c.createDynamicsCompressor()
      hold.threshold.value = -14
      hold.ratio.value = 7
      hold.attack.value = 0.003
      hold.release.value = 0.25
      hold.connect(out).connect(c.destination)
      // A convolver only takes the context's own rate.
      const step = RATE / c.sampleRate, wash = c.createBuffer(2, Math.floor((raw.air[0].length - 1) / step), c.sampleRate)
      raw.air.forEach((samples, ear) => {
        const to = wash.getChannelData(ear)
        for (let i = 0; i < to.length; i++) {
          const at = i * step, j = Math.floor(at)
          to[i] = samples[j] + (samples[j + 1] - samples[j]) * (at - j)
        }
      })
      wet = c.createConvolver()
      wet.buffer = wash
      const much = c.createGain()
      much.gain.value = 0.5
      wet.connect(much).connect(hold)
      dry = hold
    }
    if (ctx.state === "suspended") void ctx.resume()
  }
  return {
    wake,
    update(volume: number) {
      if (volume > 0.001) wake()
      if (!ctx || !out) return
      const now = ctx.currentTime, v = volume * volume * 1.5
      out.gain.cancelScheduledValues(now)
      out.gain.setTargetAtTime(v, now, out.gain.value < v ? 0.002 : 0.03)
      if (volume > 0.001) out.gain.setTargetAtTime(0, now + 0.35, 0.12)
    },
    play(kind: "boom" | "lift" | "crackle", loud: number, pan: number, delay = 0) {
      if (!ctx || !dry || !wet || loud < 0.02) return
      const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(), send = ctx.createGain(), bank = ready[kind]
      s.buffer = bank[Math.floor(Math.random() * bank.length)]
      s.playbackRate.value = 0.86 + Math.random() * 0.28
      g.gain.value = loud
      p.pan.value = Math.max(-0.7, Math.min(0.7, pan))
      send.gain.value = kind === "lift" ? 0.25 : 0.6
      s.connect(g).connect(p).connect(dry)
      p.connect(send).connect(wet)
      s.start(ctx.currentTime + delay)
      s.onended = () => {
        p.disconnect()
        send.disconnect()
      }
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

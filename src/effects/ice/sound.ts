import { breathe } from "@/lib/breathe"
import { air, groan, RATE, snap, song, tick } from "./voices"

/**
 * Plays the breaking ice. Close by you hear the snap; from across the lake the
 * snap is lost and the song and the groan are left. Silent until a press, and
 * faded out when frames stop.
 */
export async function createIceSound(random: () => number) {
  const make = async (n: number, voice: (r: () => number) => Float32Array<ArrayBuffer>) => {
    const all: Float32Array<ArrayBuffer>[] = []
    for (let i = 0; i < n; i++) {
      all.push(voice(random))
      await breathe()
    }
    return all
  }
  const raw = { snap: await make(4, snap), tick: await make(7, tick), song: await make(3, song), groan: await make(2, groan), air: await make(2, air) }
  type Kind = keyof typeof raw
  let ctx: AudioContext | null = null
  let out: GainNode | null = null
  let far: ConvolverNode | null = null
  const ready = {} as Record<Kind, AudioBuffer[]>
  const last: Partial<Record<Kind, number>> = {}
  let dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      const c = new AudioContext({ latencyHint: "interactive" })
      ctx = c
      for (const k of Object.keys(raw) as Kind[]) {
        ready[k] = raw[k].map((samples) => {
          const b = c.createBuffer(1, samples.length, RATE)
          b.copyToChannel(samples, 0)
          return b
        })
      }
      out = c.createGain()
      out.gain.value = 0
      // Many breaks at once must not clip.
      const hold = c.createDynamicsCompressor()
      hold.threshold.value = -12
      hold.ratio.value = 6
      hold.attack.value = 0.002
      hold.release.value = 0.18
      hold.connect(out).connect(c.destination)
      // The open air, a little different in each ear. It goes through the volume too.
      // A convolver only takes the context's own rate, whatever that is here.
      const step = RATE / c.sampleRate
      const wash = c.createBuffer(2, Math.floor((raw.air[0].length - 1) / step), c.sampleRate)
      raw.air.forEach((samples, ear) => {
        const to = wash.getChannelData(ear)
        for (let i = 0; i < to.length; i++) {
          const at = i * step, j = Math.floor(at)
          to[i] = samples[j] + (samples[j + 1] - samples[j]) * (at - j)
        }
      })
      far = c.createConvolver()
      far.buffer = wash
      const wet = c.createGain()
      wet.gain.value = 0.5
      far.connect(wet).connect(hold)
      dry = hold
    }
    if (ctx.state === "suspended") void ctx.resume()
  }
  let dry: AudioNode | null = null

  /** One voice, never the same take twice running. */
  const play = (kind: Kind, loud: number, pan: number, o: { rate?: number; delay?: number; dull?: number; wet?: number } = {}) => {
    if (!ctx || !dry || !far || loud <= 0.001) return
    const takes = ready[kind]
    let i = Math.floor(Math.random() * takes.length)
    if (i === last[kind]) i = (i + 1) % takes.length
    last[kind] = i
    const s = ctx.createBufferSource()
    s.buffer = takes[i]
    s.playbackRate.value = o.rate ?? 1
    const soft = ctx.createBiquadFilter()
    soft.type = "lowpass"
    soft.Q.value = 0.3
    soft.frequency.value = o.dull ?? 14000
    const g = ctx.createGain()
    g.gain.value = loud
    const place = ctx.createStereoPanner()
    place.pan.value = Math.max(-0.7, Math.min(0.7, pan))
    const send = ctx.createGain()
    send.gain.value = o.wet ?? 0.5
    s.connect(soft).connect(g).connect(place)
    place.connect(dry)
    place.connect(send).connect(far)
    s.start(ctx.currentTime + (o.delay ?? 0))
    s.onended = () => {
      place.disconnect()
      send.disconnect()
    }
  }

  return {
    wake,
    update(volume: number) {
      if (volume > 0.001) wake()
      if (!ctx || !out) return
      const now = ctx.currentTime
      out.gain.cancelScheduledValues(now)
      out.gain.setTargetAtTime(volume * volume, now, 0.03)
      if (volume > 0.001) out.gain.setTargetAtTime(0, now + 0.3, 0.1)
    },
    /** kind 0: a break that crosses the lake, 1: a splinter close by. `away`: 0 at your feet, 1 across the lake. */
    crack(kind: 0 | 1, loud: number, away: number, pan: number) {
      if (kind) {
        play("tick", loud * 0.5, pan, { rate: 0.75 + Math.random() * 0.6, dull: 9000, wet: 0.35 })
        return
      }
      const near = 1 - away
      play("snap", loud * 1.35 * (0.15 + 0.85 * near * near), pan, { rate: 0.85 + Math.random() * 0.25, dull: 1800 + 9000 * near, wet: 0.45 + 0.4 * away })
      play("groan", loud * 0.36, pan * 0.5, { rate: 0.85 + Math.random() * 0.3, wet: 0.3 })
      // It comes back through the ice a moment later, from the side the crack ran to.
      play("song", loud * (0.17 + 0.13 * away), -pan * 0.6, { rate: 0.8 + Math.random() * 0.35, delay: 0.05 + 0.08 * away + Math.random() * 0.04, dull: 2600, wet: 0.9 })
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

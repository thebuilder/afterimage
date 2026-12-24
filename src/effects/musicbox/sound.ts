/**
 * A steel comb in a wooden box, made in code. A tooth is a bar held at one
 * end, so above its note it rings at 6.27 and 17.5 times the pitch, high and
 * brief: that is the glassy edge of a music box. Each tooth's tone is worked
 * out once, the first time it is plucked. Silent until a press on the scene or
 * the sound toggle, and it fades by itself when frames stop.
 */
export interface CombSound {
  wake(): void
  update(volume: number): void
  pluck(pitch: number, gain: number, pan: number): void
  dispose(): void
}

export function createCombSound(): CombSound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let input: GainNode | null = null
  let level = 0
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const tones = new Map<number, AudioBuffer>()

  function build(c: AudioContext) {
    master = c.createGain()
    master.gain.value = 0
    master.connect(c.destination)
    input = c.createGain()
    // The box: two broad wooden resonances under the steel.
    const low = c.createBiquadFilter()
    low.type = "peaking"
    low.frequency.value = 330
    low.Q.value = 1.1
    low.gain.value = 4
    const mid = c.createBiquadFilter()
    mid.type = "peaking"
    mid.frequency.value = 1150
    mid.Q.value = 0.9
    mid.gain.value = 2.5
    input.connect(low).connect(mid).connect(master)
    // And a quiet room round it.
    const n = Math.round(c.sampleRate * 1.7)
    const ir = c.createBuffer(2, n, c.sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch)
      let lp = 0
      for (let i = 0; i < n; i++) {
        const t = i / c.sampleRate
        lp += (rnd() * 2 - 1 - lp) * (0.55 - 0.25 * Math.min(1, t))
        d[i] = lp * Math.exp(-t / 0.38) * Math.min(1, t / 0.004)
      }
    }
    const room = c.createConvolver()
    room.buffer = ir
    const wet = c.createGain()
    wet.gain.value = 0.28
    mid.connect(room).connect(wet).connect(master)
  }

  function tone(pitch: number) {
    const had = tones.get(pitch)
    if (had || !ctx) return had
    const sr = ctx.sampleRate
    const f = 261.63 * Math.pow(2, pitch / 12) * (1 + (rnd() - 0.5) * 0.0016)
    const ring = 1.5 * Math.pow(2, -pitch / 26)
    const n = Math.round(sr * Math.min(3.2, ring * 4.2))
    const b = ctx.createBuffer(1, n, sr)
    const d = b.getChannelData(0)
    const w = (2 * Math.PI * f) / sr
    const top = sr * 0.45
    for (let i = 0; i < n; i++) {
      const t = i / sr
      let v = Math.sin(w * i) * (0.72 * Math.exp(-t / ring) + 0.28 * Math.exp(-t / (ring * 0.25)))
      v += Math.sin(2.003 * w * i) * 0.06 * Math.exp(-t / (ring * 0.4))
      if (f * 6.267 < top) v += Math.sin(6.267 * w * i) * 0.16 * Math.exp(-t / (ring * 0.09))
      if (f * 17.55 < top) v += Math.sin(17.55 * w * i) * 0.05 * Math.exp(-t / 0.018)
      if (t < 0.006) v += (rnd() * 2 - 1) * 0.10 * Math.exp(-t / 0.0012)
      d[i] = v * Math.min(1, t / 0.0006) * Math.min(1, (n - i) / (sr * 0.05))
    }
    tones.set(pitch, b)
    return b
  }

  return {
    wake() {
      if (!ctx) {
        try {
          ctx = new AudioContext()
        } catch {
          return
        }
        build(ctx)
      }
      if (ctx.state === "suspended") void ctx.resume()
    },
    update(volume) {
      if (!ctx || !master) return
      level += (volume * volume - level) * 0.2
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(level * 0.8, ctx.currentTime, 0.03)
      // If frames stop, the last value set here decays to silence on its own.
      master.gain.setTargetAtTime(0, ctx.currentTime + 0.25, 0.3)
    },
    pluck(pitch, gain, pan) {
      if (!ctx || !input || level < 1e-4) return
      const b = tone(pitch)
      if (!b) return
      const s = ctx.createBufferSource()
      s.buffer = b
      const g = ctx.createGain()
      // Low teeth are heavier but the ear hears them less.
      g.gain.value = gain * 0.34 * (0.9 + rnd() * 0.2)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, pan))
      s.connect(g).connect(p).connect(input)
      s.start()
    },
    dispose() {
      if (ctx) void ctx.close()
      ctx = null
      master = null
      input = null
      tones.clear()
    },
  }
}

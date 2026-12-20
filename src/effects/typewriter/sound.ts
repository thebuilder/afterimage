/**
 * The typewriter's sounds, made in code: the clack of a type bar on the
 * platen (a sharp tick, a hollow body knock and a short metal ring, each
 * made fresh so no two strikes match), the soft tick of the escapement as
 * the carriage steps, the bell near the end of a line, and the long ratchet
 * of the carriage return. Silent until a press on the scene or the sound
 * toggle turned on. It fades out by itself when frames stop.
 */

export interface TypewriterSound {
  update(volume: number): void
  wake(): void
  strike(hard: number, pan: number): void
  bell(): void
  ret(): void
  dispose(): void
}

export function createTypewriterSound(): TypewriterSound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let level = 0
  let alive = 0
  let seed = 9
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

  const buffer = (len: number, fill: (i: number, sr: number) => number) => {
    if (!ctx) return null
    const sr = ctx.sampleRate
    const n = Math.round(sr * len)
    const b = ctx.createBuffer(1, n, sr)
    const d = b.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = fill(i, sr)
    return b
  }
  const play = (b: AudioBuffer | null, gain: number, pan: number) => {
    if (!ctx || !master || !b) return
    const s = ctx.createBufferSource()
    s.buffer = b
    const g = ctx.createGain()
    g.gain.value = gain
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, pan))
    s.connect(g).connect(p).connect(master)
    s.start()
  }

  return {
    wake() {
      if (!ctx) {
        try {
          ctx = new AudioContext()
        } catch {
          return
        }
        master = ctx.createGain()
        master.gain.value = 0
        master.connect(ctx.destination)
      }
      if (ctx.state === "suspended") void ctx.resume()
    },
    update(volume) {
      alive = 0.25
      if (!ctx || !master) return
      level += (volume * volume - level) * 0.2
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(level * 0.9, ctx.currentTime, 0.03)
      // If frames stop, the last value set here decays to silence on its own.
      master.gain.setTargetAtTime(0, ctx.currentTime + alive, 0.2)
    },
    strike(hard, pan) {
      const f1 = 2300 + rnd() * 900
      const f2 = 4100 + rnd() * 1300
      const body = 150 + rnd() * 50
      let lp = 0
      const b = buffer(0.09, (i, sr) => {
        const t = i / sr
        const n = rnd() * 2 - 1
        lp += (n - lp) * 0.35
        // The tick: a very short burst; the knock: the frame's hollow thud; the ring: slug and segment.
        const tick = n * Math.exp(-t / 0.0012)
        const knock = Math.sin(2 * Math.PI * body * t) * Math.exp(-t / 0.018) * 0.7
        const ring = (Math.sin(2 * Math.PI * f1 * t) * 0.5 + Math.sin(2 * Math.PI * f2 * t) * 0.3) * Math.exp(-t / 0.022) * 0.35
        const rattle = lp * Math.exp(-t / 0.03) * 0.25
        return (tick + knock + ring + rattle) * 0.6
      })
      play(b, 0.5 + hard * 0.5, pan)
    },
    bell() {
      const b = buffer(1.6, (i, sr) => {
        const t = i / sr
        const a = Math.min(1, t / 0.002)
        return a * (Math.sin(2 * Math.PI * 2093 * t) * Math.exp(-t / 0.55) * 0.5 + Math.sin(2 * Math.PI * 5440 * t) * Math.exp(-t / 0.18) * 0.25 + Math.sin(2 * Math.PI * 7930 * t) * Math.exp(-t / 0.07) * 0.12)
      })
      play(b, 0.45, 0.5)
    },
    ret() {
      // The ratchet: quick ticks speeding up as the carriage runs back, then the stop.
      let next = 0
      let gap = 0.018
      let lp = 0
      const b = buffer(0.45, (i, sr) => {
        const t = i / sr
        let v = 0
        if (t >= next && t < 0.36) {
          next += gap
          gap = Math.max(0.006, gap * 0.93)
        }
        const since = t - (next - gap)
        const n = rnd() * 2 - 1
        lp += (n - lp) * 0.2
        if (t < 0.36) v += n * Math.exp(-since / 0.0015) * 0.35 + lp * 0.08
        else v += Math.sin(2 * Math.PI * 170 * (t - 0.36)) * Math.exp(-(t - 0.36) / 0.02) * 0.6 + n * Math.exp(-(t - 0.36) / 0.002) * 0.4
        return v
      })
      play(b, 0.6, -0.3)
    },
    dispose() {
      if (ctx) void ctx.close()
      ctx = null
      master = null
    },
  }
}

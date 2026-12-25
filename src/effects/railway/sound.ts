/**
 * A small steam engine, made in code: a soft chuff four times a turn of the
 * driving wheels, wheels over rail joints, a two-note whistle and the clunk of
 * the points. Silent until a press on the scene or the sound toggle.
 */
export interface RailSound {
  wake(): void
  update(volume: number, speed: number): void
  chuff(hard: number, pan: number): void
  joint(pan: number): void
  whistle(): void
  points(): void
  dispose(): void
}

export function createRailSound(): RailSound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let air: AudioBuffer | null = null
  let roll: GainNode | null = null
  let level = 0
  const begin = (c: AudioContext) => {
    master = c.createGain()
    master.gain.value = 0
    master.connect(c.destination)
    const n = c.sampleRate * 2
    air = c.createBuffer(1, n, c.sampleRate)
    const d = air.getChannelData(0)
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
    const s = c.createBufferSource()
    s.buffer = air
    s.loop = true
    const f = c.createBiquadFilter()
    f.type = "bandpass"
    f.frequency.value = 420
    f.Q.value = 0.6
    roll = c.createGain()
    roll.gain.value = 0
    s.connect(f).connect(roll).connect(master)
    s.start()
  }
  /** A shaped breath of noise. */
  const breath = (freq: number, q: number, gain: number, rise: number, fall: number, pan: number) => {
    if (!ctx || !master || !air || level < 1e-4) return
    const t = ctx.currentTime
    const s = ctx.createBufferSource()
    s.buffer = air
    const f = ctx.createBiquadFilter()
    f.type = "bandpass"
    f.Q.value = q
    f.frequency.setValueAtTime(freq * 1.35, t)
    f.frequency.exponentialRampToValueAtTime(freq * 0.7, t + rise + fall)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(gain, t + rise)
    g.gain.exponentialRampToValueAtTime(0.0001, t + rise + fall)
    const p = ctx.createStereoPanner()
    p.pan.value = Math.max(-1, Math.min(1, pan))
    s.connect(f).connect(g).connect(p).connect(master)
    s.start(t, Math.random() * 1.5)
    s.stop(t + rise + fall + 0.05)
  }
  return {
    wake() {
      if (!ctx) {
        ctx = new AudioContext()
        begin(ctx)
      }
      void ctx.resume()
    },
    update(volume, speed) {
      level = volume
      if (!ctx || !master || !roll) return
      master.gain.setTargetAtTime(volume, ctx.currentTime, 0.05)
      // When frames stop, so does the sound.
      master.gain.setTargetAtTime(0, ctx.currentTime + 0.35, 0.12)
      roll.gain.setTargetAtTime(Math.min(0.05, speed * 0.012), ctx.currentTime, 0.1)
    },
    chuff: (hard, pan) => {
      breath(620, 0.7, 0.5 * hard, 0.012, 0.16, pan)
      breath(2400, 0.5, 0.12 * hard, 0.008, 0.1, pan)
    },
    joint: (pan) => breath(1500, 3, 0.07, 0.002, 0.03, pan),
    whistle() {
      if (!ctx || !master) return
      const t = ctx.currentTime
      const g = ctx.createGain()
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.06)
      g.gain.setValueAtTime(0.16, t + 0.42)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.75)
      g.connect(master)
      for (const [f, v] of [[784, 0.5], [932, 0.4], [1175, 0.3], [1568, 0.08]]) {
        const o = ctx.createOscillator()
        o.frequency.setValueAtTime(f * 0.94, t)
        o.frequency.exponentialRampToValueAtTime(f, t + 0.08)
        o.frequency.setValueAtTime(f, t + 0.45)
        o.frequency.exponentialRampToValueAtTime(f * 0.93, t + 0.75)
        const a = ctx.createGain()
        a.gain.value = v
        o.connect(a).connect(g)
        o.start(t)
        o.stop(t + 0.8)
      }
      breath(3000, 0.8, 0.1, 0.03, 0.6, 0)
    },
    points() {
      breath(900, 2, 0.5, 0.002, 0.05, 0)
      setTimeout(() => breath(500, 2, 0.4, 0.002, 0.07, 0), 70)
    },
    dispose() {
      if (ctx) void ctx.close()
      ctx = null
      master = null
      roll = null
    },
  }
}

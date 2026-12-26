/**
 * Glass on glass, made here rather than loaded. Every piece rings at a pitch
 * of its own, set by its size and drawn to one scale so that a handful falling
 * together sounds like a chime and not like a breakage. Silent until a press;
 * every frame keeps it alive a moment longer, so it fades when frames stop.
 */
const SCALE = [0, 2, 4, 7, 9]

export function createGlassSound() {
  let ctx: AudioContext | null = null
  let out: GainNode | null = null
  let dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "interactive" })
      out = ctx.createGain()
      out.gain.value = 0
      out.connect(ctx.destination)
      // A little of it comes back from down the tube.
      const back = ctx.createDelay(0.5)
      back.delayTime.value = 0.083
      const again = ctx.createGain()
      again.gain.value = 0.34
      const dull = ctx.createBiquadFilter()
      dull.type = "lowpass"
      dull.frequency.value = 4200
      out.connect(back).connect(dull).connect(again)
      again.connect(back)
      again.connect(ctx.destination)
    }
    if (ctx.state === "suspended") void ctx.resume()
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
    /** v: how fast they met; size: 0 the smallest piece, 1 the largest. */
    clink(v: number, size: number, pan: number) {
      if (!ctx || !out) return
      const now = ctx.currentTime + Math.random() * 0.03
      const loud = Math.min(1, v / 0.9)
      const note = Math.round((1 - size) * 9 + Math.random() * 2)
      const f = 1175 * 2 ** ((SCALE[note % 5] + 12 * Math.floor(note / 5)) / 12)
      const place = ctx.createStereoPanner()
      place.pan.value = Math.max(-0.7, Math.min(0.7, pan))
      place.connect(out)
      for (const [times, gain, ring] of [
        [1, 0.16, 0.34],
        [2.71, 0.07, 0.13],
        [5.18, 0.035, 0.05],
      ]) {
        if (f * times > 15000) continue
        const o = ctx.createOscillator()
        o.frequency.value = f * times * (0.997 + Math.random() * 0.006)
        const g = ctx.createGain()
        const peak = gain * (0.12 + 0.88 * loud) * (times > 1 ? 0.3 + 0.7 * loud : 1)
        g.gain.setValueAtTime(0, now)
        g.gain.linearRampToValueAtTime(peak, now + 0.0012)
        g.gain.exponentialRampToValueAtTime(1e-4, now + ring * (0.6 + size))
        o.connect(g).connect(place)
        o.start(now)
        o.stop(now + ring * (0.6 + size) + 0.02)
      }
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

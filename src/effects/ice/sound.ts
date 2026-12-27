/**
 * What a frozen lake sings. A sheet of ice carries high notes faster than low
 * ones, so a crack far off arrives as a note falling through seven octaves in
 * half a second. Made here, silent until a press, and faded out when frames
 * stop.
 */
function falling(ctx: AudioContext, seconds: number, top: number, quick: number) {
  const rate = ctx.sampleRate
  const buffer = ctx.createBuffer(1, Math.floor(seconds * rate), rate)
  const out = buffer.getChannelData(0)
  let phase = 0
  let low = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    // Arrival time goes with one over the root of the pitch.
    const f = top / (1 + t / quick) ** 2 + 46
    phase += (6.28318 * f) / rate
    const body = Math.sin(phase) + 0.35 * Math.sin(phase * 2.01 + 0.4) + 0.12 * Math.sin(phase * 3.02)
    low += ((Math.random() * 2 - 1) - low) * Math.min(1, f / 9000)
    const env = Math.min(1, t / 0.0015) * (Math.exp(-t * 6.5) + 0.25 * Math.exp(-t * 2.4)) * Math.min(1, (seconds - t) / 0.1)
    out[i] = (body * 0.5 + low * 1.1 * Math.exp(-t * 26)) * env * 0.5
  }
  return buffer
}

export function createIceSound() {
  let ctx: AudioContext | null = null
  let out: GainNode | null = null
  let far: AudioNode | null = null
  let notes: AudioBuffer[] = []
  let dead = false
  const wake = () => {
    if (dead || typeof AudioContext === "undefined") return
    if (!ctx) {
      ctx = new AudioContext({ latencyHint: "interactive" })
      out = ctx.createGain()
      out.gain.value = 0
      out.connect(ctx.destination)
      // The hills send it back, duller each time. All of it goes through the volume.
      const send = ctx.createGain()
      for (const [time, gain] of [[0.137, 0.42], [0.231, 0.34], [0.389, 0.36]]) {
        const d = ctx.createDelay(1)
        d.delayTime.value = time
        const g = ctx.createGain()
        g.gain.value = gain
        const f = ctx.createBiquadFilter()
        f.type = "lowpass"
        f.frequency.value = 1900
        send.connect(d).connect(f).connect(g)
        g.connect(d)
        g.connect(out)
      }
      far = send
      notes = [falling(ctx, 1.5, 9000, 0.042), falling(ctx, 1.3, 7200, 0.06), falling(ctx, 0.35, 11000, 0.012)]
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
    /** kind 0: the long note, 1: a small crack close by. `away`: 0 at your feet, 1 across the lake. */
    crack(kind: 0 | 1, loud: number, away: number, pan: number) {
      if (!ctx || !out || !far) return
      const s = ctx.createBufferSource()
      s.buffer = kind ? notes[2] : notes[Math.random() < 0.5 ? 0 : 1]
      s.playbackRate.value = (kind ? 0.8 + Math.random() * 0.9 : 0.72 + Math.random() * 0.5) * (1 - 0.15 * away)
      const g = ctx.createGain()
      g.gain.value = loud * (kind ? 0.3 : 0.75) * (1 - 0.55 * away)
      const place = ctx.createStereoPanner()
      place.pan.value = Math.max(-0.8, Math.min(0.8, pan))
      s.connect(g).connect(place)
      place.connect(out)
      place.connect(far)
      s.start()
      if (kind) return
      // The whole sheet giving under it.
      const o = ctx.createOscillator()
      const b = ctx.createGain()
      const now = ctx.currentTime
      o.frequency.setValueAtTime(74, now)
      o.frequency.exponentialRampToValueAtTime(38, now + 0.7)
      b.gain.setValueAtTime(0, now)
      b.gain.linearRampToValueAtTime(0.5 * loud * (1 - 0.7 * away), now + 0.012)
      b.gain.exponentialRampToValueAtTime(1e-4, now + 0.9)
      o.connect(b).connect(out)
      o.start(now)
      o.stop(now + 0.95)
    },
    dispose() {
      dead = true
      void ctx?.close()
      ctx = null
    },
  }
}

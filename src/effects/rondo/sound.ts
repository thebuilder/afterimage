/**
 * Rondo's voice: a soft plucked tone per lit cell, made fresh each time
 * from two detuned oscillators through a closing lowpass, with a dotted
 * eighth echo for space. Nothing plays until the first press on the scene
 * or until the page's sound toggle is turned on, and the page can mute it.
 * Every frame keeps it alive a moment longer, so it fades when frames stop.
 */
export interface RondoSound {
  update(volume: number): void
  pluck(ring: number, pan: number): void
  dispose(): void
}

// A minor pentatonic over two octaves, low in the middle ring, high outside.
const SCALE = [0, 3, 5, 7, 10, 12, 15, 17]
const ROOT = 50 // D3

export function createRondoSound(): RondoSound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let input: GainNode | null = null
  let level = 0
  let dead = false
  const nudge = () => {
    if (ctx && ctx.state === "suspended") void ctx.resume()
  }
  const EVENTS = ["pointerdown", "pointerup", "keydown"] as const
  if (typeof document !== "undefined") for (const ev of EVENTS) document.addEventListener(ev, nudge, true)

  function start(): boolean {
    if (ctx) return true
    if (dead || typeof AudioContext === "undefined") return false
    ctx = new AudioContext({ latencyHint: "interactive" })
    master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
    // Notes and their echo both leave through `master`, so silence takes the echo too.
    const dry = ctx.createGain()
    input = dry
    // The echo: a dotted eighth at a gentle tempo, fed back a little, darker
    // each time round.
    const delay = ctx.createDelay(1)
    delay.delayTime.value = 0.34
    const fb = ctx.createGain()
    fb.gain.value = 0.32
    const tone = ctx.createBiquadFilter()
    tone.type = "lowpass"
    tone.frequency.value = 2200
    const wet = ctx.createGain()
    wet.gain.value = 0.35
    dry.connect(master)
    dry.connect(delay)
    delay.connect(tone).connect(fb).connect(delay)
    tone.connect(wet).connect(master)
    return true
  }

  return {
    update(volume) {
      level = volume > 0.001 ? volume * volume * 0.5 : 0
      if (level > 0) start()
      if (!ctx || !master) return
      if (level > 0 && ctx.state === "suspended") void ctx.resume()
      const now = ctx.currentTime
      master.gain.cancelScheduledValues(now)
      master.gain.setTargetAtTime(level, now, 0.03)
      if (level > 0) master.gain.setTargetAtTime(0, now + 0.25, 0.08)
    },
    pluck(ring, pan) {
      if (!ctx || !input || level === 0) return
      const now = ctx.currentTime
      const f = 440 * Math.pow(2, (ROOT + SCALE[ring % SCALE.length] - 69) / 12)
      const out = ctx.createGain()
      out.gain.setValueAtTime(0, now)
      out.gain.linearRampToValueAtTime(0.28, now + 0.004)
      out.gain.exponentialRampToValueAtTime(0.001, now + 1.1)
      const lp = ctx.createBiquadFilter()
      lp.type = "lowpass"
      lp.Q.value = 0.7
      lp.frequency.setValueAtTime(Math.min(8000, f * 9), now)
      lp.frequency.exponentialRampToValueAtTime(Math.max(200, f * 1.5), now + 0.5)
      const p = ctx.createStereoPanner()
      p.pan.value = Math.max(-1, Math.min(1, pan * 0.7))
      out.connect(lp).connect(p).connect(input)
      for (const [type, detune] of [["triangle", -4], ["sawtooth", 5]] as const) {
        const o = ctx.createOscillator()
        o.type = type
        o.frequency.value = f
        o.detune.value = detune
        const g = ctx.createGain()
        g.gain.value = type === "triangle" ? 1 : 0.18
        o.connect(g).connect(out)
        o.start(now)
        o.stop(now + 1.2)
      }
    },
    dispose() {
      dead = true
      if (typeof document !== "undefined") for (const ev of EVENTS) document.removeEventListener(ev, nudge, true)
      void ctx?.close()
      ctx = null
    },
  }
}

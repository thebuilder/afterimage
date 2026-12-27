/**
 * The sounds of a lake breaking, worked out as plain samples. Ice snaps before
 * it sings: a crack is a run of tiny blows, each one a click of noise with a
 * few short dead notes in it. The song is what is left of it after travelling
 * through the sheet, which carries high notes faster than low ones.
 */
export const RATE = 32000

type Random = () => number

const level = (out: Float32Array<ArrayBuffer>, peak: number) => {
  let most = 1e-6
  for (const v of out) most = Math.max(most, Math.abs(v))
  // Eased to nothing at the end, so it never stops with a click.
  const fade = Math.min(out.length, RATE * 0.03)
  for (let i = 0; i < out.length; i++) out[i] *= (peak / most) * Math.min(1, (out.length - 1 - i) / fade)
  return out
}

/** One blow, added into `out`. Smaller ones are shorter and higher. */
function blow(out: Float32Array, at: number, loud: number, size: number, random: Random) {
  const start = Math.floor(at * RATE)
  const hiss = 0.0006 + 0.0022 * size
  const modes = Array.from({ length: 4 }, () => ({ w: (6.28318 * (700 + 900 * (1 - size) + random() ** 1.6 * 5200)) / RATE, p: random() * 6.28, d: 0.002 + random() * 0.007 * (0.4 + size), g: 0.15 + random() * 0.35 }))
  const n = Math.min(out.length - start, Math.floor(RATE * 0.07))
  let dull = 0
  for (let i = 0; i < n; i++) {
    const t = i / RATE
    const white = random() * 2 - 1
    dull += (white - dull) * 0.55
    let v = dull * 1.3 * Math.exp(-t / hiss) + dull * 0.16 * Math.exp(-t / (hiss * 7))
    for (const m of modes) v += Math.sin(m.w * i + m.p) * m.g * Math.exp(-t / m.d)
    out[start + i] += v * loud * Math.min(1, (i + 1) / 6)
  }
}

/** Ice giving way right here: the break, what breaks after it, and the knock of the sheet. */
export function snap(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 0.5))
  blow(out, 0, 1, 1, random)
  let t = 0.004 + random() * 0.006
  for (let i = 0; i < 15 && t < 0.38; i++) {
    blow(out, t, (0.12 + random() ** 2 * 0.6) * Math.exp(-t * 6), random() * 0.6, random)
    t += 0.004 + random() ** 2 * 0.05 + t * 0.12
  }
  let a = 0, b = 0
  for (let i = 0; i < out.length; i++) {
    const s = i / RATE
    a += (random() * 2 - 1 - a) * 0.055
    b += (a - b) * 0.055
    out[i] += b * 9 * Math.min(1, s / 0.002) * Math.exp(-s * 26)
  }
  return level(out, 0.9)
}

/** A splinter letting go. */
export function tick(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 0.16))
  let t = 0
  for (let i = 0; i < 2 + Math.floor(random() * 4); i++) {
    blow(out, t, i ? 0.2 + random() * 0.5 : 1, random() * 0.45, random)
    t += 0.006 + random() * 0.026
  }
  return level(out, 0.9)
}

/** The same break heard through the lake: many small arrivals, each falling, none of them a clean note. */
export function song(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 1.9))
  for (let k = 0; k < 9; k++) {
    const start = Math.floor(RATE * (k ? random() ** 1.4 * 0.34 : 0))
    const quick = 0.045 + random() * 0.09
    const top = 2600 + random() * 2200
    const loud = (k ? 0.25 + random() * 0.45 : 0.8) * Math.exp((-start / RATE) * 2.5)
    let phase = random() * 6.28, waver = 0
    for (let i = 0; i + start < out.length; i++) {
      const t = i / RATE
      waver += ((random() * 2 - 1) - waver) * 0.006
      const f = top / (1 + t / quick) ** 2 + 85
      // Roughened by every flaw on the way: the pitch is never held.
      phase += (6.28318 * f * (1 + waver * 1.6)) / RATE
      out[start + i] += Math.sin(phase) * loud * Math.min(1, t / 0.006) * Math.exp(-t * 5.2) * (0.55 + 4.5 * Math.abs(waver))
    }
  }
  return level(out, 0.8)
}

/** The whole sheet settling: a rumble, no note in it. */
export function groan(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 1.6))
  let a = 0, b = 0, c = 0, slow = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    a += (random() * 2 - 1 - a) * 0.030
    b += (a - b) * 0.030
    c += (b - c) * 0.0035
    slow += ((random() * 2 - 1) - slow) * 0.0012
    out[i] = (b - c) * (1 + 12 * Math.abs(slow)) * Math.min(1, t / 0.012) * (Math.exp(-t * 5) + 0.18 * Math.exp(-t * 1.8))
  }
  return level(out, 0.9)
}

/** Open air over ice and hills far off: a soft wash that darkens as it dies. */
export function air(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 2.2))
  let a = 0, b = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    const k = 0.05 + 0.40 * Math.exp(-t * 3.2)
    a += (random() * 2 - 1 - a) * k
    b += (a - b) * k
    // The hills answer once, in a long breath, on top of the plain decay.
    out[i] = b * (Math.min(1, t / 0.03) * Math.exp(-t * 3.4) + 0.5 * Math.exp(-(((t - 0.52) / 0.16) ** 2)) * 0.45)
  }
  return level(out, 0.5)
}

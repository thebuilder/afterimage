/**
 * The sounds of a lake breaking, worked out as plain samples: a crack is a run
 * of tiny blows, each a click of noise with a knock in it. Nothing here glides.
 * Real lake ice does send falling notes, but over speakers they are lasers.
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
  const modes = Array.from({ length: 4 }, () => ({ w: (6.28318 * (380 + 700 * (1 - size) + random() ** 1.6 * 2600)) / RATE, p: random() * 6.28, d: 0.0012 + random() * 0.0035 * (0.4 + size), g: 0.05 + random() * 0.12 }))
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
  // What follows comes at loose, uneven times. Close together with the gaps
  // widening, clicks fuse into a buzz that falls: that alone is a laser.
  const after = 3 + Math.floor(random() * 3)
  for (let i = 0; i < after; i++) blow(out, 0.028 + random() * 0.3, 0.10 + random() ** 2 * 0.32, random() * 0.6, random)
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
  for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
    blow(out, t, i ? 0.2 + random() * 0.5 : 1, random() * 0.45, random)
    t += 0.022 + random() * 0.04
  }
  return level(out, 0.9)
}

/** The whole sheet settling: a rumble, and the hollow of the water under it. Its pitch never moves. */
export function groan(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 1.5))
  // Broad resonances with noise in them, too wide to be heard as notes.
  const hollows = [[72, 2.2, 1], [148, 3, 0.8], [263, 3.5, 0.55], [410, 3.5, 0.3]].map(([f, q, g]) => ({ w: 2 * Math.sin((3.14159 * f * (0.9 + random() * 0.2)) / RATE), q: 1 / q, g, low: 0, band: 0 }))
  let slow = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    const white = random() * 2 - 1
    slow += (white - slow) * 0.0012
    let v = 0
    for (const h of hollows) {
      h.low += h.w * h.band
      h.band += h.w * (white - h.low - h.q * h.band)
      v += h.band * h.g
    }
    out[i] = v * (1 + 12 * Math.abs(slow)) * Math.min(1, t / 0.008) * (Math.exp(-t * 6) + 0.12 * Math.exp(-t * 2.2))
  }
  return level(out, 0.9)
}

/** Open air over ice: a soft short wash. It keeps its colour as it dies, since one that darkens makes every click fall like a shot. */
export function air(random: Random) {
  const out = new Float32Array(Math.floor(RATE * 1.3))
  let a = 0, b = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    a += (random() * 2 - 1 - a) * 0.16
    b += (a - b) * 0.16
    out[i] = b * Math.min(1, t / 0.012) * Math.exp(-t * 5.5)
  }
  return level(out, 0.5)
}

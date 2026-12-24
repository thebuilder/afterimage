/**
 * "Stille Nacht" (Franz Xaver Gruber, 1818), arranged for a comb: the melody
 * with its octave, a bass note on each half bar and the chord rocking in
 * between. Time is counted in sixteenths, twelve to a bar, and the twelve bars
 * go exactly once round the cylinder.
 */
export const STEPS = 144

// Semitones above C4: length in sixteenths, note.
const MELODY: [number, number][][] = [
  [[3, 7], [1, 9], [2, 7], [6, 4]],
  [[3, 7], [1, 9], [2, 7], [6, 4]],
  [[4, 14], [2, 14], [6, 11]],
  [[4, 12], [2, 12], [6, 7]],
  [[4, 9], [2, 9], [3, 12], [1, 11], [2, 9]],
  [[3, 7], [1, 9], [2, 7], [6, 4]],
  [[4, 9], [2, 9], [3, 12], [1, 11], [2, 9]],
  [[3, 7], [1, 9], [2, 7], [6, 4]],
  [[4, 14], [2, 14], [3, 17], [1, 14], [2, 11]],
  [[6, 12], [6, 16]],
  [[3, 12], [1, 7], [2, 4], [3, 7], [1, 5], [2, 2]],
  [[12, 0]],
]
const C = [0, 4, 7]
const F = [5, 9, 12]
const G7 = [7, 11, 14, 17]
const HARMONY = [C, C, G7, C, F, C, F, C, G7, C, C, C]
const BASS = [-12, -12, -5, -12, -7, -12, -7, -12, -5, -12, -5, -12]

export interface Note {
  step: number
  tooth: number
  /** How hard: the melody sings over the rest. */
  hard: number
}

function arrange() {
  const raw: { step: number; pitch: number; hard: number }[] = []
  MELODY.forEach((bar, b) => {
    const at = b * 12
    let s = 0
    for (const [len, p] of bar) {
      raw.push({ step: at + s, pitch: p + 12, hard: 1 })
      if (len >= 2) raw.push({ step: at + s, pitch: p, hard: 0.45 })
      // A long note is kept ringing by a small echo above it.
      if (len >= 6) raw.push({ step: at + s + 3, pitch: p + 24, hard: 0.32 }, { step: at + s + 5, pitch: p + 12, hard: 0.35 })
      s += len
    }
    const chord = HARMONY[b]
    raw.push({ step: at, pitch: BASS[b], hard: 0.7 }, { step: at + 6, pitch: BASS[b] + 7, hard: 0.55 })
    ;[2, 4, 8, 10].forEach((k, i) => raw.push({ step: at + k, pitch: chord[(i + 1) % chord.length], hard: 0.4 }))
  })
  // The last bar runs up and away.
  ;[0, 4, 7, 12, 16, 19, 24].forEach((p, i) => raw.push({ step: 132 + 2 + i, pitch: p + 12, hard: 0.42 }))

  const uses = new Map<number, number>()
  const seen = new Set<string>()
  const list = raw.filter((n) => {
    const k = `${n.step}:${n.pitch}`
    if (seen.has(k)) return false
    seen.add(k)
    uses.set(n.pitch, (uses.get(n.pitch) ?? 0) + 1)
    return true
  })
  // Every pitch the tune needs, low to high, two teeth where one would be struck again too soon,
  // and the notes in between that other tunes use.
  const teeth: number[] = []
  for (let p = -12; p <= 41; p++) {
    const n = uses.get(p) ?? 0
    const scale = [0, 2, 4, 5, 7, 9, 11].includes(((p % 12) + 12) % 12)
    if (n > 0 || scale) teeth.push(p)
    if (n > 5) teeth.push(p)
    if (n > 13) teeth.push(p)
  }
  const turn = new Map<number, number>()
  const notes: Note[] = list
    .sort((a, b) => a.step - b.step)
    .map((n) => {
      const own = teeth.flatMap((p, i) => (p === n.pitch ? [i] : []))
      const k = turn.get(n.pitch) ?? 0
      turn.set(n.pitch, k + 1)
      return { step: n.step, tooth: own[k % own.length], hard: n.hard }
    })
  return { teeth, notes }
}

export const { teeth: TEETH, notes: NOTES } = arrange()

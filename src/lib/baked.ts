/**
 * Unpacks what a `*.bake.ts` module worked out at build time.
 * `scripts/lib/bake.mjs` packs it and explains how.
 */

/** What a bake returns, by name. */
export interface Bake {
  /** Floats are rounded to `bits`; a `Uint16Array` (half floats, say) is kept exactly. */
  readonly data: Float32Array | Uint16Array
  readonly bits?: number
  /** Numbers per point, when points sit next to each other. */
  readonly stride?: number
  /** Points per row, when they lie on a grid. */
  readonly row?: number
}

interface Packed {
  readonly exact: boolean
  readonly lo: number
  readonly step: number
  readonly stride: number
  readonly up: number
  readonly zip: string
}

async function open({ exact, lo, step, stride, up, zip }: Packed) {
  const raw = Uint8Array.from(atob(zip), (c) => c.charCodeAt(0))
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  const n = bytes.length / 2
  const whole = new Uint16Array(n)
  for (let i = 0; i < n; i++) {
    const z = bytes[i] | (bytes[n + i] << 8)
    let guess = i < stride ? 0 : whole[i - stride]
    if (up && i >= up) guess += whole[i - up] - (i < up + stride ? 0 : whole[i - up - stride])
    whole[i] = guess + ((z >> 1) ^ -(z & 1))
  }
  return exact ? whole : Float32Array.from(whole, (v) => lo + v * step)
}

// Imported by the modules the build writes, which fallow cannot see.
// fallow-ignore-next-line unused-export
export async function unpack(packed: Record<string, Packed>) {
  const names = Object.keys(packed)
  const arrays = await Promise.all(names.map((name) => open(packed[name])))
  return Object.fromEntries(names.map((name, i) => [name, arrays[i]]))
}

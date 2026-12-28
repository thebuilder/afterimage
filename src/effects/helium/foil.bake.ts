import type { Bake } from "@/lib/baked"
import { blow, cut, DIGITS } from "./foil"

/** Every numeral at every fill, with its triangles. */
export default function bake(): Record<string, Bake> {
  const out: Record<string, Bake> = {}
  for (const d of DIGITS) {
    const sheet = cut(d)
    const kept = blow(sheet)
    out[`index${d}`] = { data: sheet.index, stride: 3 }
    out[`flat${d}`] = { data: sheet.flat, bits: 14, stride: 3 }
    const all = new Float32Array(kept.length * sheet.n * 3)
    kept.forEach((k, i) => all.set(k, i * sheet.n * 3))
    out[`at${d}`] = { data: all, bits: 14, stride: 3 }
  }
  return out
}

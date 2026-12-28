// Sums worked out at build time, so that a phone only downloads the answer.
//
// `import load from "./x.bake.ts?baked"` runs the default export of `x.bake.ts`
// here, in node, and puts what it returns into the bundle, packed. The module
// itself never ships. Shared by the site's build and the headless scene
// bundles, so both show the same picture. `src/lib/baked.ts` unpacks it.
import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { gzipSync } from "node:zlib"
import { runnerImport } from "vite"
import { root } from "./registry.mjs"

/**
 * Numbers as whole steps of 1/2^bits of their range, each kept as how far it is
 * from a guess: its neighbours before it, above it, and minus the one between,
 * as if the three lay in a plane. What is left is small, and small packs well.
 */
function pack({ data, bits = 16, stride = 1, row = 0 }) {
  const exact = data instanceof Uint16Array
  let lo = 0
  let step = 1
  if (!exact) {
    let hi = -Infinity
    lo = Infinity
    for (const v of data) {
      if (!Number.isFinite(v)) throw new Error("a baked array holds something that is not a number")
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
    }
    step = (hi - lo) / (2 ** bits - 1) || 1
  }
  const n = data.length
  const bytes = new Uint8Array(n * 2)
  const whole = exact ? data : Uint16Array.from(data, (v) => Math.round((v - lo) / step))
  const up = row * stride
  for (let i = 0; i < n; i++) {
    const guess = up ? (whole[i - stride] ?? 0) + (whole[i - up] ?? 0) - (whole[i - up - stride] ?? 0) : (whole[i - stride] ?? 0)
    const d = ((whole[i] - guess) << 16) >> 16
    // Folded, so that small steps down are small numbers too. Low bytes first, then high ones.
    const z = ((d << 1) ^ (d >> 31)) & 0xffff
    bytes[i] = z & 255
    bytes[n + i] = z >> 8
  }
  return { exact, lo, step, stride, up, zip: gzipSync(bytes, { level: 9 }).toString("base64") }
}

/** @returns {import("vite").Plugin} */
export function bakePlugin() {
  return {
    name: "afterimage:bake",
    enforce: "pre",
    async load(id) {
      const [file, query] = id.split("?")
      if (query !== "baked") return null
      const { module, dependencies } = await runnerImport(file, {
        configFile: false,
        logLevel: "error",
        root,
        resolve: { alias: { "@": path.join(root, "src") } },
      })
      for (const d of dependencies) this.addWatchFile(path.resolve(root, d))
      // Some take many seconds, so an answer is kept for as long as nothing it was worked out from changes.
      const hash = createHash("sha256").update(readFileSync(import.meta.filename))
      for (const d of [file, ...dependencies].map((d) => path.resolve(root, d.split("?")[0])).sort()) hash.update(readFileSync(d))
      const kept = path.join(root, "node_modules/.cache/bake", `${hash.digest("hex")}.json`)
      let arrays
      try {
        arrays = JSON.parse(readFileSync(kept, "utf8"))
      } catch {
        arrays = Object.entries(module.default()).map(([name, a]) => [name, pack(a)])
        mkdirSync(path.dirname(kept), { recursive: true })
        writeFileSync(kept, JSON.stringify(arrays))
      }
      return `import { unpack } from "@/lib/baked"
export default () => unpack(${JSON.stringify(Object.fromEntries(arrays))})`
    },
  }
}

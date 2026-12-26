// The package does not export the original under any other name, and this file takes its name.
import { reflectSource as reflect } from "../../node_modules/@vgpu/wgsl/dist/runtime/reflect-source.js"

type Reflection = ReturnType<typeof reflect>

/** What is known about a shader: whether vgpu has to add a vertex stage, and its bindings with that in. */
interface Known {
  readonly fragmentOnly: boolean
  readonly json: string
}

// The dev server gives vgpu a copy of this file of its own, so the shaders are kept where both look.
const shelf = globalThis as { __afterimageShaders?: Map<string, Known> }
const built = (shelf.__afterimageShaders ??= new Map())

/** Called by every `.wgsl` module with what the build found out about it. See `reflectPlugin` in vite.config.ts. */
export function rememberShader(wgsl: string, fragmentOnly: boolean, json: string) {
  built.set(wgsl, { fragmentOnly, json })
}

const seen = new Map<string, Reflection>()
let asked = ""

const COMMENTS = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g

/**
 * vgpu reads each shader's bindings by parsing the whole source, twice for
 * every `effect()`: once only to ask whether it has a vertex stage, then again
 * with the fullscreen one in front. On the big shaders that is tens of
 * milliseconds in which the page stands still, and it starts over every time a
 * screen mounts. Vite puts this in the place of `@vgpu/wgsl/reflect-source`:
 * the build has done the parsing already, and what it has not seen, such as a
 * shader written in a `.ts` file, is parsed once.
 */
export function reflectSource(wgsl: string, path?: string): Reflection {
  const known = seen.get(wgsl)
  if (known) return known
  // `effect()` asks for the shader as written, and looks for a vertex stage and
  // nothing else. Right after, it asks for the same with one put in front.
  const inFull = asked !== "" && wgsl !== asked && wgsl.endsWith(asked)
  const found = built.get(inFull ? asked : wgsl)
  if (path === "effect.wgsl" && !inFull && (found?.fragmentOnly ?? !/@vertex\b/.test(wgsl.replace(COMMENTS, "")))) {
    asked = wgsl
    return { entryPoints: [] } as unknown as Reflection
  }
  const fresh = found && found.fragmentOnly === inFull ? (JSON.parse(found.json) as Reflection) : reflect(wgsl, path)
  seen.set(wgsl, fresh)
  return fresh
}

// The package does not export the original under any other name, and this file takes its name.
import { reflectSource as reflect } from "../../node_modules/@vgpu/wgsl/dist/runtime/reflect-source.js"

type Reflection = ReturnType<typeof reflect>

const seen = new Map<string, Reflection>()

const COMMENTS = /\/\/[^\n]*|\/\*[\s\S]*?\*\//g

/**
 * vgpu reads each shader's bindings by parsing the whole source, twice for
 * every `effect()`: once only to ask whether it has a vertex stage, then again
 * with the fullscreen one in front. On the big shaders that is tens of
 * milliseconds in which the page stands still, and it starts over every time a
 * screen mounts. Vite puts this in the place of `@vgpu/wgsl/reflect-source`:
 * the first question gets a quick answer, and the second is asked only once.
 */
export function reflectSource(wgsl: string, path?: string): Reflection {
  const known = seen.get(wgsl)
  if (known) return known
  // `effect()` asks under this name and looks for a vertex stage, nothing else.
  if (path === "effect.wgsl" && !/@vertex\b/.test(wgsl.replace(COMMENTS, ""))) {
    return { entryPoints: [] } as unknown as Reflection
  }
  const fresh = reflect(wgsl, path)
  seen.set(wgsl, fresh)
  return fresh
}

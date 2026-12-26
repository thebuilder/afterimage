import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { defineConfig, type Plugin } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { wgslVitePlugin } from "@vgpu/wgsl/loader-vite"
import { reflectSource } from "@vgpu/wgsl/reflect-source"
import { fullscreenSource } from "./node_modules/vgpu/dist/effect.js"
import { bakePlugin } from "./scripts/lib/bake.mjs"
import { parseEffects } from "./scripts/lib/registry.mjs"

/**
 * Absolute origin for the Open Graph tags.
 *
 * Crawlers resolve a relative og:image inconsistently, so the tags carry a
 * placeholder that is filled in here. Vercel exposes the production domain at
 * build time; set SITE_URL to override it anywhere else. With neither, the
 * placeholder collapses to nothing and the tags stay relative, which is right
 * for a local build that no crawler will see.
 *
 * The value lands inside HTML attributes, so it is parsed and reduced to
 * `url.origin`: that normalizes trailing slashes and paths away, and a valid
 * origin cannot contain a quote or an angle bracket, so a malformed or hostile
 * SITE_URL falls back to relative tags instead of emitting broken markup.
 */
function siteUrl(): string {
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL
  const candidate = process.env.SITE_URL || (vercel ? `https://${vercel}` : "")
  if (!candidate) return ""
  try {
    const url = new URL(candidate)
    if (url.protocol !== "http:" && url.protocol !== "https:") return ""
    return url.origin
  } catch {
    return ""
  }
}

/**
 * Social tags, one set per URL.
 *
 * The site is a single page app, but crawlers do not run it, so every effect
 * gets its own HTML file with its own title, description, canonical URL and
 * card: `/<id>` is `<id>.html`, which Vercel serves extensionless
 * (`cleanUrls`). `/` describes the site and carries the newest card. Cards
 * live at `public/og/<id>.jpg` (`npm run og`), and their URL carries a content
 * hash so a re-rendered card is a new URL that link previews fetch afresh.
 */
const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

const SITE_TITLE = "Afterimage | Live pictures you can touch"
const SITE_DESCRIPTION =
  "Interactive pictures drawn live in your browser, not played back as video. Drag them, hold them, or just move across them. A new one lands most days."

interface PageMeta {
  title: string
  description: string
  ogTitle: string
  ogDescription: string
  path: string
  image: string
  imageAlt: string
  /** The effect the page opens on. */
  id: string
}

function contentHash(file: string): string {
  const url = new URL(file, import.meta.url)
  return existsSync(url) ? createHash("sha1").update(readFileSync(url)).digest("hex").slice(0, 10) : "missing"
}

function cardUrl(id: string): string {
  return `/og/${id}.jpg?v=${contentHash(`./public/og/${id}.jpg`)}`
}

/** Archive pictures by effect id, for `thumbUrl()`: a redrawn one is a new URL too. */
const thumbs = Object.fromEntries(parseEffects().map((e) => [e.id, contentHash(`./public/thumb/${e.id}.webp`)]))

function pages(): { file: string; meta: PageMeta }[] {
  const effects = parseEffects()
  const out: { file: string; meta: PageMeta }[] = []
  effects.forEach((e, i) => {
    const number = String(i + 1).padStart(2, "0")
    const title = `${e.name} | Afterimage`
    const description = `No. ${number}. ${e.tagline}`
    const meta = {
      title,
      description,
      ogTitle: title,
      ogDescription: description,
      path: `/${e.id}`,
      id: e.id,
      image: cardUrl(e.id),
      imageAlt: `${e.name}, a live experiment on Afterimage.`,
    }
    out.push({ file: `${e.id}.html`, meta })
  })
  const newest = effects.at(-1)
  if (newest) {
    const card = out.find((p) => p.file === `${newest.id}.html`)!.meta
    const home = { ...card, title: SITE_TITLE, description: SITE_DESCRIPTION, path: "/" }
    out.push({ file: "index.html", meta: home })
  }
  return out
}

function fill(html: string, m: PageMeta): string {
  const url = `${siteUrl()}${m.path}`
  return html
    .replaceAll("__TITLE__", escapeAttr(m.title))
    .replaceAll("__DESCRIPTION__", escapeAttr(m.description))
    .replaceAll("__OG_TITLE__", escapeAttr(m.ogTitle))
    .replaceAll("__OG_DESCRIPTION__", escapeAttr(m.ogDescription))
    .replaceAll("__OG_ALT__", escapeAttr(m.imageAlt))
    .replaceAll("__THUMB__", escapeAttr(`/thumb/${m.id}.webp?v=${thumbs[m.id]}`))
    .replaceAll("__PAGE_URL__", escapeAttr(url))
    .replaceAll("__OG_IMAGE__", escapeAttr(`${siteUrl()}${m.image}`))
}

type Bundle = Parameters<Extract<Plugin["generateBundle"], (...args: never[]) => unknown>>[1]

/**
 * The code of a three.js scene arrives by `import()`, so by itself the browser
 * only hears of it once the app has loaded and started. The page that opens on
 * that scene asks for it up front instead, everything the main bundle has not got.
 */
function sceneLinks(bundle: Bundle, id: string): string {
  const chunks = Object.values(bundle).filter((c) => c.type === "chunk")
  const byName = new Map(chunks.map((c) => [c.fileName, c]))
  const scene = chunks.find((c) => c.facadeModuleId?.endsWith(`/src/effects/${id}/scene.ts`))
  const wanted = new Set<string>()
  const add = (file: string) => {
    const chunk = byName.get(file)
    if (!chunk || chunk.isEntry || wanted.has(file)) return
    wanted.add(file)
    chunk.imports.forEach(add)
  }
  if (scene) add(scene.fileName)
  return [...wanted].map((file) => `    <link rel="modulepreload" crossorigin href="/${file}" />\n`).join("")
}

const ogPlugin: Plugin = {
  name: "afterimage:og",
  enforce: "post",
  // In dev every URL gets the home page's tags; nothing crawls a dev server.
  transformIndexHtml: {
    order: "post",
    handler(html, ctx) {
      if (ctx.bundle) return html
      const home = pages().find((p) => p.file === "index.html")
      return home ? fill(html, home.meta) : html
    },
  },
  generateBundle(_, bundle) {
    const index = bundle["index.html"]
    if (!index || index.type !== "asset") return
    const template = String(index.source)
    for (const { file, meta } of pages()) {
      const html = fill(template, meta).replace("  </head>", `${sceneLinks(bundle, meta.id)}  </head>`)
      if (file === "index.html") index.source = html
      else this.emitFile({ type: "asset", fileName: file, source: html })
    }
  },
}

/**
 * Parse every shader at build time, so that the page does not have to.
 *
 * vgpu needs to know a shader's bindings before it can use it, and finds out by
 * parsing it in the browser: up to a tenth of a second of standing still for the
 * big ones. Here each `.wgsl` module hands over the answer along with its text.
 * `src/lib/reflect.ts` passes it on to vgpu.
 */
const reflectPlugin: Plugin = {
  name: "afterimage:reflect",
  transform(code, id) {
    if (!id.endsWith(".wgsl")) return null
    const literal = /^export default \{ version: 1, wgsl: (".*") \};$/s.exec(code)?.[1]
    if (!literal) this.error("the shader loader's output has changed, see reflectPlugin")
    const wgsl = JSON.parse(literal) as string
    const { entryPoints } = reflectSource(wgsl, id)
    // Only helpers, imported by other shaders.
    if (entryPoints.length === 0) return null
    const fragmentOnly = entryPoints.every((e) => e.stage === "fragment")
    // vgpu never looks at the lists of types; the bindings carry their own.
    const full = { ...reflectSource(fragmentOnly ? fullscreenSource(wgsl) : wgsl, id), aliases: [], structs: [], hostShareableLayouts: [] }
    const json = JSON.stringify(full)
    return {
      code: `import { rememberShader } from "@/lib/reflect"
const wgsl = ${literal}
rememberShader(wgsl, ${fragmentOnly}, ${JSON.stringify(json)})
export default { version: 1, wgsl }`,
      map: null,
    }
  },
}

export default defineConfig({
  // Shader comments are ~17% of the shipped bundle, so minify the WGSL.
  plugins: [ogPlugin, wgslVitePlugin({ minify: true }), reflectPlugin, bakePlugin(), react(), tailwindcss()],
  define: { __THUMBS__: JSON.stringify(thumbs) },
  // One port everywhere: launch.json, shots.sh and the README all assume it.
  server: { port: 5177, strictPort: true },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // vgpu parses every shader anew on each mount. Ours asks the build.
      "@vgpu/wgsl/reflect-source": fileURLToPath(new URL("./src/lib/reflect.ts", import.meta.url)),
    },
  },
})

// The three.js scenes, run headless in Chromium (WebGL through SwiftShader
// where there is no GPU). Shared by the share-card builder and
// `scripts/three-shot.mjs`. A three.js scene module knows nothing about vgpu,
// so it is bundled on its own and driven through the same inputs the stage
// gives it in the app.
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { build } from "vite"
import { root } from "./registry.mjs"

/** Every effect drawn by three.js, by id: the scene module's path. */
export const THREE_SCENES = {
  siesta: "src/effects/siesta/scene.ts",
  shoal: "src/effects/shoal/scene.ts",
  topple: "src/effects/topple/scene.ts",
  hanami: "src/effects/hanami/scene.ts",
  globe: "src/effects/globe/scene.ts",
  kite: "src/effects/kite/scene.ts",
  balloon: "src/effects/balloon/scene.ts",
  marbles: "src/effects/marbles/scene.ts",
  dyehouse: "src/effects/dyehouse/scene.ts",
  typewriter: "src/effects/typewriter/scene.ts",
  solstice: "src/effects/solstice/scene.ts",
  falls: "src/effects/falls/scene.ts",
  honey: "src/effects/honey/scene.ts",
  musicbox: "src/effects/musicbox/scene.ts",
  railway: "src/effects/railway/scene.ts",
}

async function bundle(id) {
  const dir = path.join(root, "out", "three")
  mkdirSync(dir, { recursive: true })
  const entry = path.join(dir, `${id}-entry.ts`)
  writeFileSync(entry, `import create from ${JSON.stringify(path.join(root, THREE_SCENES[id]))}\n;(window as any).__create = create\n`)
  const out = await build({
    configFile: false,
    logLevel: "silent",
    root,
    resolve: { alias: { "@": path.join(root, "src") } },
    build: {
      write: false,
      minify: false,
      lib: { entry, formats: ["iife"], name: "scene", fileName: () => "scene.js" },
    },
  })
  const res = Array.isArray(out) ? out[0] : out
  return res.output[0].code
}

/**
 * Opens a page holding the scene at `width` x `height` CSS pixels (device
 * scale 1). Returns `step(frames)`, which renders a list of frames, each
 * `{ time, dt, mouse, pointer, pressed, controls }`, in one go, and the page.
 */
export async function openThreeScene(browser, id, width, height) {
  const code = await bundle(id)
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") errors.push(m.text())
  })
  page.on("pageerror", (e) => errors.push(String(e)))
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#000"><canvas id="c" style="display:block;width:${width}px;height:${height}px"></canvas></body></html>`)
  await page.addScriptTag({ content: code })
  await page.evaluate(() => {
    const canvas = document.getElementById("c")
    window.__scene = window.__create(canvas)
  })
  const step = (frames) =>
    page.evaluate(
      ({ frames, width, height }) => {
        const t0 = performance.now()
        for (const f of frames) window.__scene.render(f, width, height)
        return performance.now() - t0
      },
      { frames, width, height }
    )
  return { page, step, errors }
}

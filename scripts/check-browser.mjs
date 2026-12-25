// Mounts every effect in real Chromium WebGPU, one page each, and fails on any
// error the browser raises. The headless renderers read the shaders from disk;
// only this path runs them through the build, which renames what it likes.
// It also fails an effect that compiles shaders in the middle of a frame, which
// draws the right picture and freezes the page for as long as it takes.
//   npm run check:browser               all of them
//   npm run check:browser -- lattice koi --shots=out/browser --secs=6 --size=390x844
import { mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { createServer } from "vite"
import { parseEffects, root } from "./lib/registry.mjs"

// Playwright may be a project dependency or a global install; take either.
const { chromium } = createRequire(path.join(root, "package.json"))("playwright")
// Both the canvas and WebGPU have to go through SwiftShader's Vulkan. Without the
// last three flags the device is lost on the first frame.
const FLAGS = ["--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-webgpu-adapter=swiftshader", "--use-vulkan=swiftshader", "--enable-features=Vulkan", "--use-angle=vulkan"]

const args = process.argv.slice(2)
const opt = (key, fallback) => args.find((a) => a.startsWith(`--${key}=`))?.slice(key.length + 3) ?? fallback
const wanted = args.filter((a) => !a.startsWith("--"))
const [width, height] = opt("size", "480x300").split("x").map(Number)
const secs = Number(opt("secs", "1.5"))
const shots = opt("shots", "")
const jobs = Number(opt("jobs", "3"))
if (shots) mkdirSync(shots, { recursive: true })

const server = await createServer({ root, logLevel: "error", server: { port: 5188, strictPort: false } })
await server.listen()
const base = server.resolvedUrls.local[0]

/**
 * Runs in the page: put one effect on a canvas through the site's own stage,
 * then read its last frame back off the GPU. The compositor shows nothing here,
 * so a screenshot would only ever be blank.
 */
async function mount([id, seconds]) {
  const { configure } = GPUCanvasContext.prototype
  GPUCanvasContext.prototype.configure = function (config) {
    return configure.call(this, { ...config, usage: (config.usage ?? GPUTextureUsage.RENDER_ATTACHMENT) | GPUTextureUsage.COPY_SRC })
  }
  // Shaders have to be ready before the frame that uses them: `rehearse` sees to
  // that for vgpu, `compileAhead` for three.js. `build` in the bridge draws the first
  // frame of a three.js scene and `tick` in the stage all the others.
  let late = 0
  Error.stackTraceLimit = 80
  const { createRenderPipeline } = GPUDevice.prototype
  GPUDevice.prototype.createRenderPipeline = function (descriptor) {
    late++
    return createRenderPipeline.call(this, descriptor)
  }
  const { linkProgram } = WebGL2RenderingContext.prototype
  WebGL2RenderingContext.prototype.linkProgram = function (program) {
    const { stack } = new Error()
    if (stack.includes("renderBufferDirect") && /\bat (build|tick) /.test(stack)) late++
    linkProgram.call(this, program)
  }
  const canvas = document.querySelector("canvas")
  const { mountStage } = await import("/src/lib/stage.ts")
  const { acquireGpu } = await import("/src/lib/gpu.ts")
  const { EFFECTS } = await import("/src/effects/index.ts")
  let failed = false
  const stage = await mountStage(canvas, EFFECTS.find((e) => e.id === id), {
    maxDpr: 1,
    // Slow on purpose: a software GPU handed 60 a second only builds a queue.
    fps: 5,
    onFail: () => {
      failed = true
    },
  })
  if (!stage) return { problem: "no WebGPU device" }
  stage.setActive(true)
  const until = performance.now() + 90_000
  while (!stage.drawn && !failed && performance.now() < until) await new Promise((r) => setTimeout(r, 50))
  await new Promise((r) => setTimeout(r, seconds * 1000))
  if (failed) return { problem: "threw while drawing" }
  if (!stage.drawn) return { problem: "never drew a frame" }
  if (late) return { problem: `${late} shaders compiled in the middle of a frame` }

  // The canvas texture is only alive in the task that drew it.
  const device = (await acquireGpu()).gpu.gpu
  const { width, height } = canvas
  const row = Math.ceil((width * 4) / 256) * 256
  const buffer = device.createBuffer({ size: row * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ })
  const { submit } = device.queue
  await new Promise((resolve) => {
    device.queue.submit = function (list) {
      submit.call(this, list)
      delete device.queue.submit
      queueMicrotask(() => {
        const encoder = device.createCommandEncoder()
        encoder.copyTextureToBuffer({ texture: canvas.getContext("webgpu").getCurrentTexture() }, { buffer, bytesPerRow: row }, [width, height])
        submit.call(device.queue, [encoder.finish()])
        resolve()
      })
    }
  })
  await buffer.mapAsync(GPUMapMode.READ)
  stage.setActive(false)
  const raw = new Uint8Array(buffer.getMappedRange())
  const swap = navigator.gpu.getPreferredCanvasFormat() === "bgra8unorm"
  const picture = new ImageData(width, height)
  let low = 255
  let high = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = y * row + x * 4
      const to = (y * width + x) * 4
      picture.data[to] = raw[from + (swap ? 2 : 0)]
      picture.data[to + 1] = raw[from + 1]
      picture.data[to + 2] = raw[from + (swap ? 0 : 2)]
      picture.data[to + 3] = 255
      low = Math.min(low, raw[from + 1])
      high = Math.max(high, raw[from + 1])
    }
  const out = new OffscreenCanvas(width, height)
  out.getContext("2d").putImageData(picture, 0, 0)
  const bytes = new Uint8Array(await (await out.convertToBlob({ type: "image/png" })).arrayBuffer())
  let text = ""
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { problem: high - low < 12 ? `blank frame (${low} to ${high})` : "", png: btoa(text) }
}

async function check(id) {
  const browser = await chromium.launch({ args: FLAGS })
  const problems = []
  try {
    const page = await browser.newPage({ viewport: { width, height } })
    const note = (text) => problems.push(text.split("\n")[0].slice(0, 300))
    page.on("pageerror", (e) => note(String(e)))
    page.on("console", async (m) => {
      if (m.type() !== "error") return
      note(m.text())
      for (const a of m.args()) {
        const cause = await a.evaluate((e) => (e?.cause ? String(e.cause.message ?? e.cause) : "")).catch(() => "")
        if (cause) problems.push(`  ${cause.slice(0, 600)}`)
      }
    })
    await page.route("**/mount.html", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: '<body style="margin:0;background:#f0f"><canvas style="display:block;width:100vw;height:100vh"></canvas>',
      })
    )
    await page.goto(`${base}mount.html`)
    const { problem, png } = await page.evaluate(mount, [id, secs])
    if (problem) note(problem)
    if (shots && png) writeFileSync(path.join(shots, `${id}.png`), Buffer.from(png, "base64"))
  } catch (err) {
    problems.push(String(err).split("\n")[0].slice(0, 400))
  } finally {
    await browser.close()
  }
  return problems
}

const queue = wanted.length ? wanted : parseEffects().map((e) => e.id)
let failing = 0
const total = queue.length
await Promise.all(
  Array.from({ length: Math.min(jobs, total) }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const problems = await check(id)
      if (problems.length) failing++
      console.log(problems.length ? `FAIL ${id}\n  ${[...new Set(problems)].join("\n  ")}` : `ok   ${id}`)
    }
  })
)
await server.close()
console.log(`${total} effects mounted, ${failing} failing`)
process.exit(failing ? 1 : 0)

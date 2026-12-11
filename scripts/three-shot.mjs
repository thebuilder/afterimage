#!/usr/bin/env node
// Renders a three.js scene headless and writes PNGs, for looking at it without
// a browser tab: `node scripts/three-shot.mjs siesta --w=1440 --h=900 --t=6`.
// `--set=key=value` overrides a control; `--tilt=y0,y1` drags the pointer
// vertically from y0 to y1 (0..1) over the last second before the shot.
import path from "node:path"
import { mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { openThreeScene } from "./lib/three-scenes.mjs"
import { root } from "./lib/registry.mjs"

const args = Object.fromEntries(
  process.argv.slice(3).map((a) => {
    const [k, ...v] = a.replace(/^--/, "").split("=")
    return [k, v.join("=")]
  })
)
const id = process.argv[2]
const W = Number(args.w ?? 1440)
const H = Number(args.h ?? 900)
const T = Number(args.t ?? 6)
const controls = {}
for (const s of process.argv.slice(3).filter((a) => a.startsWith("--set="))) {
  const [k, v] = s.slice(6).split("=")
  controls[k] = Number(v)
}
const drag = args.tilt ? args.tilt.split(",").map(Number) : null

const chromium = createRequire(path.join(root, "package.json"))("playwright").chromium
const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] })
const { page, step, errors } = await openThreeScene(browser, id, W, H)
const frames = []
const dt = 1 / 20
for (let t = dt; t <= T + 1e-6; t += dt) {
  const f = { time: t, dt, mouse: [0.5, 0.45], pointer: 0, pressed: false, gesture: 0, controls }
  if (drag && t > T - 1) {
    const k = Math.min(1, (t - (T - 1)) / 0.8)
    f.mouse = [0.5, drag[0] + (drag[1] - drag[0]) * k]
    f.pointer = 1
    f.pressed = true
  }
  frames.push(f)
}
// Warm-up frames in one go, then one timed frame.
await step(frames.slice(0, -1))
const ms = await step(frames.slice(-1))
mkdirSync(path.join(root, "out"), { recursive: true })
const file = path.join(root, "out", `${id}-${W}x${H}-t${T}${args.tag ? "-" + args.tag : ""}.png`)
await page.locator("canvas").screenshot({ path: file })
console.log(`${file}  last frame ${ms.toFixed(1)} ms (software renderer)`)
if (errors.length) console.log("console:\n" + [...new Set(errors)].slice(0, 20).join("\n"))
await browser.close()

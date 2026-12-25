#!/usr/bin/env node
// Checks the invariants `src/effects/index.ts` holds by convention and nothing
// enforced. Each one has teeth: a bad `source` ships a public 404 on the site,
// and a control key that no `Params` member matches becomes a knob that
// silently does nothing, because the fullscreen adapter falls back to the
// declared default.
//
// Usage: node scripts/check-registry.mjs [path/to/index.ts]
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { parseEffects, paramsMembers, root, wgslImports } from "./lib/registry.mjs"

const MIN_ENTRIES = 15
const REQUIRED_PARAMS = ["res", "mouse", "time"]
// The original thirteen effects predate the one-a-day run and carry no date.
// Everything after them is a daily drop and must say which day it went live.
const UNDATED = 13
// The summary is everything the page says about an effect, on a small card over
// the picture: one sentence on what it is, one on what your hand does. Anything
// more belongs in docs/effects/<id>.md, which visitors never see.
const MAX_SUMMARY = 150
// The six answers worked out before building, in docs/effects/<id>.md.
const RATIONALE = [
  "The idea",
  "In the first three seconds",
  "What the pointer does",
  "Where a headline would sit",
  "Its nearest neighbour",
  "What could ruin it",
]

const arg = process.argv[2]
const sourcePath = arg ? path.resolve(arg) : undefined
const label = arg ?? "src/effects/index.ts"

const effects = parseEffects(sourcePath)
const imports = wgslImports(sourcePath)
const problems = []

// 1. A parser that quietly stops matching would otherwise report a clean run.
if (effects.length < MIN_ENTRIES) {
  problems.push(
    `${label}: only ${effects.length} entries parsed, expected at least ${MIN_ENTRIES} — the registry shape probably drifted from the parser`
  )
}

// 2. Ids are the URL scheme, so they must be unique.
const seen = new Set()
for (const e of effects) {
  if (seen.has(e.id)) problems.push(`${e.id} (line ${e.line}): duplicate id`)
  seen.add(e.id)
  if (!/^[a-z0-9-]+$/.test(e.id)) problems.push(`${e.id} (line ${e.line}): id is not kebab-case`)
}

let lastDate = ""
for (const [index, e] of effects.entries()) {
  const at = `${e.id} (line ${e.line})`

  // 3a. Daily drops carry a real date, and the registry stays in publish order,
  // because an effect's number is its position and `/` opens the last one.
  if (e.published !== null || index >= UNDATED) {
    const d = e.published ?? ""
    const valid = /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
    if (!valid) {
      problems.push(`${at}: published "${d}" is missing or not a YYYY-MM-DD date`)
    } else {
      if (d < lastDate) problems.push(`${at}: published ${d} is earlier than the entry before it (${lastDate})`)
      lastDate = d
    }
  }

  // 3b. Every effect has its case written down, all six answers.
  if (!arg) {
    const notes = `docs/effects/${e.id}.md`
    const file = path.join(root, notes)
    const text = existsSync(file) ? readFileSync(file, "utf8") : ""
    const missing = RATIONALE.filter((q) => !text.includes(`- **${q}.** `))
    if (missing.length) problems.push(`${at}: ${notes} is missing ${missing.join(", ")}`)
  }

  // 3c. Two short sentences, not an essay.
  if (!e.summary) problems.push(`${at}: empty or missing summary`)
  else if (e.summary.length > MAX_SUMMARY) {
    problems.push(`${at}: summary is ${e.summary.length} characters, keep it to ${MAX_SUMMARY}`)
  }

  // 3. Shape of the entry and of every control.
  if (!e.category) problems.push(`${at}: empty or missing category`)
  if (e.controls.length < 1 || e.controls.length > 3) {
    problems.push(`${at}: ${e.controls.length} controls, expected 1-3`)
  }
  for (const c of e.controls) {
    if (!(c.min < c.max)) problems.push(`${at}: control "${c.key}" has min ${c.min} >= max ${c.max}`)
    if (!(c.step > 0)) problems.push(`${at}: control "${c.key}" has step ${c.step}, expected > 0`)
    if (c.value < c.min || c.value > c.max) {
      problems.push(`${at}: control "${c.key}" default ${c.value} outside [${c.min}, ${c.max}]`)
    }
  }

  // 4. `source` is published as a live GitHub link.
  if (!e.source) {
    problems.push(`${at}: missing source`)
  } else if (!existsSync(path.join(root, e.source))) {
    problems.push(`${at}: source "${e.source}" does not exist on disk`)
  }

  // 5. Single-pass control keys have to name a Params member, or the knob is dead.
  if (!e.wgslIdent) continue
  const shader = imports.get(e.wgslIdent)
  if (!shader) {
    problems.push(`${at}: wgsl ident "${e.wgslIdent}" has no matching import`)
    continue
  }
  const shaderPath = path.join(root, shader)
  if (!existsSync(shaderPath)) {
    problems.push(`${at}: shader "${shader}" does not exist on disk`)
    continue
  }
  const members = paramsMembers(readFileSync(shaderPath, "utf8"))
  if (!members) {
    problems.push(`${at}: ${shader} declares no "struct Params" block`)
    continue
  }
  for (const name of REQUIRED_PARAMS) {
    if (!members.has(name)) problems.push(`${at}: ${shader} Params is missing "${name}"`)
  }
  for (const c of e.controls) {
    const type = members.get(c.key)
    if (!type) {
      problems.push(`${at}: control "${c.key}" has no matching member in ${shader} Params`)
    } else if (type !== "f32") {
      problems.push(`${at}: control "${c.key}" is ${type} in ${shader} Params, expected f32`)
    }
  }
}

// 6. Every effect page links its own social card, and `/` links the newest.
// `npm run og` renders the newest; a drop without its card fails here.
if (!arg) {
  for (const e of effects) {
    if (!existsSync(path.join(root, "public/og", `${e.id}.jpg`))) {
      problems.push(`public/og/${e.id}.jpg is missing, run \`npm run og -- ${e.id}\``)
    }
    if (!existsSync(path.join(root, "public/thumb", `${e.id}.webp`))) {
      problems.push(`public/thumb/${e.id}.webp is missing, run \`npm run og -- ${e.id}\``)
    }
  }
}

if (problems.length > 0) {
  for (const p of problems) console.error(p)
  console.error(`${effects.length} effects checked, ${problems.length} problems`)
  process.exit(1)
}
console.log(`${effects.length} effects checked, 0 problems`)

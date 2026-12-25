import type { Effect, Draw, Frame, Gpu, Surface, Target, TargetSignature } from "vgpu"
import type { FrameInputs, HeroEffect } from "@/effects/types"
import { breathe } from "./breathe"

/** What has been compiled on each device. Its pipelines are kept, so once is enough. */
const known = new WeakMap<Gpu, Set<string>>()

type Drawable = Pick<Effect | Draw, "compile">
type PassTarget = Target | { readonly target?: Target }
type PassBody = Drawable | ((pass: { target: unknown; draw: (what: Drawable) => void }) => void)

/** Idle, idle again (many effects seed on their first frame), then a hand on it. */
const TAKES: ReadonlyArray<Pick<FrameInputs, "pointer" | "pressed">> = [
  { pointer: 0, pressed: false },
  { pointer: 0, pressed: false },
  { pointer: 1, pressed: true },
]

/**
 * Compile an effect's pipelines before its first frame.
 *
 * vgpu builds a pipeline the first time something is drawn with it, and that
 * build holds up the GPU: every other canvas stops for as long as it takes.
 * Built ahead it happens on a thread of its own. But only the effect knows
 * which passes it draws, so a stand-in of it plays a few frames to a frame
 * that draws nothing and notes every shader it is handed. The stand-in is then
 * thrown away, so the real one still starts from its first frame.
 */
export async function rehearse(gpu: Gpu, surf: Surface, effect: HeroEffect, quality: number): Promise<void> {
  let done = known.get(gpu)
  if (!done) known.set(gpu, (done = new Set()))
  if (done.has(effect.id)) return

  const screen: TargetSignature = { colors: [surf.format] }
  if (effect.create.compile) {
    await effect.create.compile(gpu, screen)
    done.add(effect.id)
    return
  }

  const compiling: Promise<unknown>[] = []
  const note = (what: Drawable, to: Target | undefined) => {
    compiling.push(what.compile(to && to !== surf ? to : screen))
  }
  const frame = {
    pass(to: PassTarget, body: PassBody) {
      const target = "colors" in to ? to : to.target
      if (typeof body === "function") body({ target, draw: (what) => note(what, target) })
      else note(body, target)
    },
  } as unknown as Frame

  await breathe()
  const standIn = effect.create({ gpu, target: surf, quality })
  const controls = Object.fromEntries(effect.controls.map((c) => [c.key, c.value]))
  try {
    TAKES.forEach((take, i) => {
      // Nothing may sound before a real press.
      if (take.pressed && effect.sound) return
      standIn.render(frame, surf, { time: i / 60, dt: 1 / 60, mouse: [0.5, 0.45], gesture: i, controls, ...take })
    })
    await Promise.all(compiling)
    done.add(effect.id)
  } catch {
    // The real first frame runs into the same thing, and reports it.
    await Promise.allSettled(compiling)
  } finally {
    standIn.dispose?.()
  }
}

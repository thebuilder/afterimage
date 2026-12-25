import { effect, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { SMOOTH } from "./fullscreen.ts"
import { release } from "./release.ts"
import type { EffectSetup } from "./types"

/**
 * A last pass that smooths edges the shader could not filter itself, such as
 * silhouettes found by ray marching. Draw the scene into `flat`, then call
 * `draw` with the real target. Forward `resize` and `dispose`.
 */
export function smoothEdges({ gpu, target }: Pick<EffectSetup, "gpu" | "target">) {
  const flat = makeTarget(gpu, { size: [target.size[0], target.size[1]], format: "rgba8unorm" })
  const samp = sampler(gpu, { minFilter: "linear", magFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" })
  const fx = effect(gpu, SMOOTH, { set: { samp } })
  return {
    flat,
    draw(frame: Frame, out: Target) {
      fx.set({ src: flat.color })
      frame.pass(out, fx)
    },
    resize: (width: number, height: number) => flat.resize([width, height]),
    dispose: () => release(flat),
  }
}

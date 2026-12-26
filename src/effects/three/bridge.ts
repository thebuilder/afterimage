import { effect, sampler } from "vgpu"
import type { Frame, Gpu, Target, TargetSignature } from "vgpu"
import { begin } from "@/lib/breathe"
import type { EffectInstance, EffectSetup, FrameInputs, Wgsl } from "../types"

/**
 * What a three.js scene module hands back. It owns a WebGL canvas and draws
 * one finished, display-ready frame (tone-mapped, sRGB encoded) per call.
 * It knows nothing about vgpu, so the same module also runs in a plain page
 * for the share card and for headless checks.
 */
export interface ThreeScene {
  render(inputs: FrameInputs, width: number, height: number): void
  dispose(): void
  /** Compile shaders and upload ahead of the first frame, without blocking. See `compileAhead`. */
  prepare(width: number, height: number): Promise<void>
}

/** Async so that the building can stop for breath: see lib/breathe.ts. */
type ThreeSceneFactory = (canvas: HTMLCanvasElement) => ThreeScene | Promise<ThreeScene>

/**
 * A three.js scene as a hero effect.
 *
 * Every effect on the page draws through the stage's one WebGPU device and
 * its canvas, and a canvas holds one context. So a three.js scene draws on a
 * canvas of its own that never enters the page, and each frame is copied
 * into a texture on the shared device and drawn to the effect's canvas. The
 * stage, the pointer, the fps cap, the DPR cap, pausing and the Archive's
 * transitions then all work unchanged.
 *
 * three.js is loaded on demand: the module arrives with the first frame that
 * needs it, so it costs nothing until a three.js scene is on screen. Until
 * then the canvas shows the effect's accent colour.
 */
export function threeEffect(load: () => Promise<ThreeSceneFactory>, blit: Wgsl, accent: readonly [number, number, number]) {
  // One download per page, shared by every mount and started as early as
  // anyone asks (`preload`), not when the first frame wants it.
  let module: Promise<ThreeSceneFactory> | null = null
  const fetchModule = () => (module ??= load())

  const create = ({ gpu, target, watched = () => true }: EffectSetup): EffectInstance => {
    const device = (gpu as unknown as { gpu: GPUDevice }).gpu
    const glCanvas = document.createElement("canvas")
    let scene: ThreeScene | null = null
    // Set once the shaders are built and one frame has been drawn. Until
    // then the stage keeps showing the placeholder and never waits on a
    // compile, so a neighbour scrolled into view arrives drawn.
    let ready = false
    let disposed = false
    let failed = false

    const build = async () => {
      const factory = await fetchModule()
      await begin({ watched, dropped: () => disposed })
      if (disposed) return
      const s = await factory(glCanvas)
      if (disposed) {
        s.dispose()
        return
      }
      scene = s
      const w = Math.max(1, target.size[0])
      const h = Math.max(1, target.size[1])
      await s.prepare(w, h)
      if (disposed) return
      // A first frame right away, whether or not this screen is rendering
      // yet: it uploads geometry and draws the shadow maps off the clock.
      s.render({ time: 0, dt: 0, mouse: [0.5, 0.5], pointer: 0, pressed: false, gesture: 0, controls: {} }, w, h)
      device.queue.copyExternalImageToTexture({ source: glCanvas }, { texture: ensureTexture(w, h) }, [w, h])
      ready = true
    }
    build().catch((err: unknown) => {
      if (disposed) return
      failed = true
      console.error("three scene failed to load", err)
    })

    const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })
    const fx = effect(gpu, blit, { set: { samp: linear } })
    let tex: GPUTexture | null = null
    let texSize: readonly [number, number] = [0, 0]

    const ensureTexture = (w: number, h: number) => {
      if (tex && texSize[0] === w && texSize[1] === h) return tex
      tex?.destroy()
      tex = device.createTexture({
        size: [w, h],
        format: "rgba8unorm",
        // TEXTURE_BINDING | COPY_DST | RENDER_ATTACHMENT: copyExternalImageToTexture needs the last two.
        usage: 0x04 | 0x02 | 0x10,
        label: "three-frame",
      })
      texSize = [w, h]
      // Accent until the first real frame lands.
      const encoder = device.createCommandEncoder()
      const [r, g, b] = accent
      encoder.beginRenderPass({ colorAttachments: [{ view: tex.createView(), loadOp: "clear", storeOp: "store", clearValue: { r, g, b, a: 1 } }] }).end()
      device.queue.submit([encoder.finish()])
      fx.set({ frameTex: tex })
      return tex
    }

    ensureTexture(Math.max(1, target.size[0]), Math.max(1, target.size[1]))

    return {
      // A failed scene never gets better, so nobody should wait for it.
      get settled() {
        return ready || failed
      },
      render(frame: Frame, tgt: Target, inputs: FrameInputs) {
        const w = Math.max(1, tgt.size[0])
        const h = Math.max(1, tgt.size[1])
        const t = ensureTexture(w, h)
        if (scene && ready && !failed) {
          try {
            scene.render(inputs, w, h)
            // Queue work runs in call order, so this copy lands before the
            // frame below is submitted and samples it.
            device.queue.copyExternalImageToTexture({ source: glCanvas }, { texture: t }, [w, h])
          } catch (err) {
            failed = true
            console.error("three scene failed", err)
          }
        }
        frame.pass(tgt, fx)
      },
      dispose() {
        disposed = true
        scene?.dispose()
        scene = null
        // Give the memory back now, not whenever the canvas is collected.
        glCanvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext()
        tex?.destroy()
        tex = null
      },
    }
  }
  return Object.assign(create, {
    preload: () => void fetchModule().catch(() => {}),
    compile: (gpu: Gpu, signature: TargetSignature) => effect(gpu, blit).compile(signature),
  })
}

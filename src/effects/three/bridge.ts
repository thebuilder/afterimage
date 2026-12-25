import { effect, sampler } from "vgpu"
import type { Frame, Target } from "vgpu"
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
  /** Optional: compile shaders and upload ahead of the first frame, without blocking. */
  prepare?(): Promise<void>
}

type ThreeSceneFactory = (canvas: HTMLCanvasElement) => ThreeScene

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
  // anyone asks (see preloadThree), not when the first frame wants it.
  let module: Promise<ThreeSceneFactory> | null = null
  const fetchModule = () => (module ??= load())

  const create = ({ gpu, target }: EffectSetup): EffectInstance => {
    const device = (gpu as unknown as { gpu: GPUDevice }).gpu
    const glCanvas = document.createElement("canvas")
    let scene: ThreeScene | null = null
    // Set once the shaders are built and one frame has been drawn. Until
    // then the stage keeps showing the placeholder and never waits on a
    // compile, so a neighbour scrolled into view arrives drawn.
    let ready = false
    let disposed = false
    let failed = false

    fetchModule()
      .then(async (factory) => {
        if (disposed) return
        const s = factory(glCanvas)
        scene = s
        await s.prepare?.()
        if (disposed) return
        // A first frame right away, whether or not this screen is rendering
        // yet: it uploads textures and draws the shadow maps off the clock.
        const w = Math.max(1, target.size[0])
        const h = Math.max(1, target.size[1])
        s.render({ time: 0, dt: 0, mouse: [0.5, 0.5], pointer: 0, pressed: false, gesture: 0, controls: {} } as unknown as FrameInputs, w, h)
        device.queue.copyExternalImageToTexture({ source: glCanvas }, { texture: ensureTexture(w, h) }, [w, h])
        ready = true
      })
      .catch((err: unknown) => {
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
      const px = new Uint8Array(w * h * 4)
      const [r, g, b] = accent.map((c) => Math.round(c * 255))
      for (let i = 0; i < px.length; i += 4) {
        px[i] = r
        px[i + 1] = g
        px[i + 2] = b
        px[i + 3] = 255
      }
      device.queue.writeTexture({ texture: tex }, px, { bytesPerRow: w * 4 }, [w, h])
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
        tex?.destroy()
        tex = null
      },
    }
  }
  return Object.assign(create, { preload: () => void fetchModule().catch(() => {}) })
}

/** Start fetching a three.js effect's code before its screen mounts. A no-op for other effects. */
export function preloadThree(create: unknown) {
  ;(create as { preload?: () => void }).preload?.()
}

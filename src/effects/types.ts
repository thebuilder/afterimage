import type { Frame, Gpu, ShaderSource, Target, TargetSignature } from "vgpu"

/** One pointer that is down. Same space as `mouse`. */
export interface Finger {
  /** Never used twice. */
  readonly id: number
  readonly x: number
  readonly y: number
}

/** Everything a hero effect is given on each frame. */
export interface FrameInputs {
  /** Seconds since the effect started. */
  readonly time: number
  /** Seconds since the previous frame, clamped so a tab-switch cannot explode a sim. */
  readonly dt: number
  /** Pointer in 0..1 target space, top-origin, smoothed. */
  readonly mouse: readonly [number, number]
  /** 0..1: how recently the pointer moved over this canvas. Decays to 0 when idle. */
  readonly pointer: number
  /**
   * Counts pointer gestures: it goes up when the pointer leaves the canvas or
   * a new press begins. An effect that draws strokes between frames uses it so
   * it never joins the end of one gesture to the start of the next. Optional
   * because headless harnesses have no pointer.
   */
  readonly gesture?: number
  /**
   * True while a mouse button, finger or pen is down on this canvas. The
   * canvas captures the pointer on press, so it stays true while a drag
   * crosses the interface or leaves the window. Optional because headless
   * harnesses have no pointer.
   */
  readonly pressed?: boolean
  /**
   * Every finger, pen or mouse button on this canvas, from the very frame after
   * it came down. `pressed` waits to see whether a touch is a swipe through the
   * feed, and knows one pointer only; an effect that is tapped like a key cannot
   * afford either. A tap shorter than a frame is still in here for one frame. A
   * touch that turns out to be a swipe simply goes away.
   */
  readonly fingers?: readonly Finger[]
  /**
   * Current value of every control the effect declared, keyed by `Control.key`.
   * For a single-pass effect the key is also the WGSL `Params` member name.
   */
  readonly controls: Readonly<Record<string, number>>
}

/** A live instance of an effect, bound to one target. */
export interface EffectInstance {
  /** Encode this effect's work for one frame. */
  render(frame: Frame, target: Target, inputs: FrameInputs): void
  /** Called after the target changes size. */
  resize?(width: number, height: number): void
  dispose?(): void
  /** False while frames are only a stand-in, such as a scene still loading. Absent means always real. */
  readonly settled?: boolean
}

/** WGSL as Vite's loader hands it over, or as a plain string. */
export type Wgsl = string | ShaderSource

export interface EffectSetup {
  readonly gpu: Gpu
  readonly target: Target
  /** Scale factor for internal buffers relative to the target. */
  readonly quality: number
  /** Whether this screen is in view right now. A long build goes first if it is. */
  readonly watched?: () => boolean
}

/**
 * One knob on an effect.
 *
 * `key` is the contract: `fullscreen()` writes the value into the `Params`
 * member of the same name, so a control named `swell` needs a `swell: f32` in
 * the shader's uniform block. Multi-pass effects read theirs off
 * `inputs.controls` and decide what to do with them.
 */
export interface Control {
  readonly key: string
  readonly label: string
  readonly min: number
  readonly max: number
  readonly step: number
  /** Starting value, and the one the gallery tiles run at. */
  readonly value: number
}

interface EffectFactory {
  (setup: EffectSetup): EffectInstance
  /**
   * Compile what the frames need for a canvas of this kind, without blocking.
   * Only for an effect that is too much to build twice (`threeEffect`): the
   * stage finds out by itself what any other draws. See lib/rehearse.ts.
   */
  compile?(gpu: Gpu, signature: TargetSignature): Promise<unknown>
  /** Start downloading what the effect needs. */
  preload?(): void
}

export interface HeroEffect {
  readonly id: string
  readonly name: string
  /** A plain word for what you are looking at. Not a technique. */
  readonly category: string
  /** One sentence about the image, shown in the hero and on the card. */
  readonly tagline: string
  /** Two short sentences, all the page says about it: what it is, and what your hand does. */
  readonly summary: string
  /** How it is built, in a few words each. The Archive search matches on them. */
  readonly techniques: readonly string[]
  /** Repo-relative path to the shader or pipeline, linked from Info. */
  readonly source: string
  readonly accent: string
  /**
   * The day this effect went live, `YYYY-MM-DD`. Shown next to its number.
   * The original thirteen predate the one-a-day run and leave it out; every effect
   * added since carries one, and `check:registry` holds new entries to it.
   */
  readonly published?: string
  /** The knobs this effect exposes. One to three; more than that is a control panel, not a hero. */
  readonly controls: readonly Control[]
  /**
   * Device pixel ratio ceiling for this effect, below the page's 1.5. For an
   * effect that is heavy per pixel and soft to look at (marches, wide blurs),
   * where a full retina buffer costs far more than it shows.
   */
  readonly maxDpr?: number
  /**
   * `"drag"` for an effect whose interaction is pressing and dragging in any
   * direction (painting, grabbing a corner, winding). On touch, the canvas
   * then keeps every drag for itself instead of leaving vertical ones to the
   * feed, and a quick vertical flick still moves to the next screen. Leave it
   * out for hover effects: there a vertical swipe simply scrolls.
   */
  readonly touch?: "drag"
  /**
   * The effect makes sound. The page then shows a sound toggle while it is on
   * screen and passes `muted` (0 or 1) in its controls. Sound may only start
   * after a press on the scene or turning the toggle on, never by itself.
   */
  readonly sound?: true
  readonly create: EffectFactory
}

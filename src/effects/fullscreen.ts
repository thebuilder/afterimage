import { effect, sampler, target as makeTarget } from "vgpu"
import type { Frame, Target } from "vgpu"
import { release } from "./release.ts"
import type { Control, EffectInstance, EffectSetup, FrameInputs, Wgsl } from "./types"

/**
 * The whole of the scaled path's second pass: sample the offscreen render at
 * whatever size it was drawn and stretch it over the surface. Linear filtering
 * does the interpolation, so this is one texture read per output pixel.
 */
const BLIT = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  return textureSampleLevel(src, samp, uv, 0.0);
}
`

/**
 * The same stretch with an edge filter in it. A shader that marches a surface
 * finds hit or miss per pixel, so its outlines are stairs; this blends along
 * any strong edge it meets and leaves flat areas and fine texture alone.
 */
export const SMOOTH = `
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.299, 0.587, 0.114)); }
fn at(uv: vec2f) -> vec3f { return textureSampleLevel(src, samp, uv, 0.0).rgb; }
@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let px = 1.0 / vec2f(textureDimensions(src));
  let m = at(uv);
  let nw = luma(at(uv + vec2f(-0.5, -0.5) * px));
  let ne = luma(at(uv + vec2f(0.5, -0.5) * px));
  let sw = luma(at(uv + vec2f(-0.5, 0.5) * px));
  let se = luma(at(uv + vec2f(0.5, 0.5) * px));
  let lm = luma(m);
  let lo = min(lm, min(min(nw, ne), min(sw, se)));
  let hi = max(lm, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.03, hi * 0.10)) { return vec4f(m, 1.0); }
  var dir = vec2f((sw + se) - (nw + ne), (nw + sw) - (ne + se));
  let least = min(abs(dir.x), abs(dir.y)) + max((nw + ne + sw + se) * 0.03, 0.008);
  dir = clamp(dir / least, vec2f(-5.0), vec2f(5.0)) * px;
  let a = 0.5 * (at(uv - dir / 6.0) + at(uv + dir / 6.0));
  let b = a * 0.5 + 0.25 * (at(uv - dir * 0.5) + at(uv + dir * 0.5));
  let lb = luma(b);
  return vec4f(select(b, a, lb < lo || lb > hi), 1.0);
}
`

/** Seconds since the last press before there has been one. */
const NEVER = 1000

/**
 * The pointer with a little weight. The raw pointer arrives in jumps (a touch
 * lands anywhere, a mouse reports whole pixels), so every single-pass effect
 * gets it eased, fast enough to still feel attached to the hand.
 *
 * A shader that wants more than a position declares either of these members in
 * its `Params` and it is filled in; one that does not is unaffected.
 *
 * - `hand: vec4f`: hover 0..1, press 0..1, and the velocity in frames per second.
 * - `tap: vec4f`: where the last press landed, its age in seconds, and how many
 *   presses there have been.
 * - `tapBefore: vec4f`: the same for the press before that one, so a wave that
 *   is still running is not cut off by the next.
 */
function follow(source: Wgsl) {
  const text = typeof source === "string" ? source : source.wgsl
  const wantsHand = /\bhand\s*:\s*vec4/.test(text)
  const wantsTap = /\btap\s*:\s*vec4/.test(text)
  const wantsBefore = /\btapBefore\s*:\s*vec4/.test(text)
  let first = true
  let was = false
  let [x, y, vx, vy, hover, press, age, taps] = [0.5, 0.45, 0, 0, 0, 0, NEVER, 0]
  let at: readonly [number, number] = [0.5, 0.45]
  let before = [0.5, 0.45, NEVER, 0]

  const initial = {
    ...(wantsHand ? { hand: [0, 0, 0, 0] } : {}),
    ...(wantsTap ? { tap: [0.5, 0.45, NEVER, 0] } : {}),
    ...(wantsBefore ? { tapBefore: before } : {}),
  }
  const step = ({ mouse, dt, pointer, pressed = false }: FrameInputs) => {
    const ease = (rate: number) => 1 - Math.exp(-dt * rate)
    const [px, py] = [x, y]
    const k = first ? 1 : ease(14)
    x += (mouse[0] - x) * k
    y += (mouse[1] - y) * k
    if (!first && dt > 0) {
      vx += ((x - px) / dt - vx) * ease(10)
      vy += ((y - py) / dt - vy) * ease(10)
    }
    hover += ((pointer > 0 || pressed ? 1 : 0) - hover) * ease(pointer > 0 || pressed ? 7 : 1.6)
    press += ((pressed ? 1 : 0) - press) * ease(pressed ? 12 : 4)
    age = Math.min(NEVER, age + dt)
    before = [before[0], before[1], Math.min(NEVER, before[2] + dt), before[3]]
    if (pressed && !was) {
      before = [at[0], at[1], age, taps]
      age = 0
      taps++
      at = [mouse[0], mouse[1]]
    }
    was = pressed
    first = false
    return {
      mouse: [x, y],
      ...(wantsHand ? { hand: [hover, press, vx, vy] } : {}),
      ...(wantsTap ? { tap: [at[0], at[1], age, taps] } : {}),
      ...(wantsBefore ? { tapBefore: before } : {}),
    }
  }
  return { initial, step }
}

/**
 * The common case: one fragment shader over the whole target.
 *
 * Every single-pass shader in this set declares the same uniform block, so they
 * share one adapter instead of one wrapper each.
 *
 * ```wgsl
 * struct Params { res: vec2f, mouse: vec2f, time: f32, ...one f32 per control }
 * ```
 *
 * Every declared control becomes a `Params` member of the same name, so adding a
 * knob is one line in the registry and one `f32` in the shader.
 *
 * `quality` below 1 renders into a smaller offscreen target and stretches it
 * over the surface. A gallery tile is displayed at thumbnail size, so paying for
 * every one of its pixels buys nothing an upscale does not.
 *
 * `renderScale` is the same lever held by the effect rather than the caller: an
 * effect that costs far more per pixel than the rest can ask to be drawn small
 * everywhere, the hero included. `smooth` puts an edge filter in the stretch,
 * for marched shapes with hard outlines.
 */
export function fullscreen(source: Wgsl, controls: readonly Control[] = [], renderScale = 1, smooth = false) {
  const defaults: Record<string, number> = {}
  for (const c of controls) defaults[c.key] = c.value

  return ({ gpu, target, quality }: EffectSetup): EffectInstance => {
    const q = Math.min(1, quality * renderScale)
    const pointer = follow(source)
    const fx = effect(gpu, source, {
      set: {
        params: {
          res: target.size,
          mouse: [0.5, 0.45],
          time: 0,
          ...pointer.initial,
          ...defaults,
        },
      },
    })

    // Only the values that actually change every frame are written here;
    // `res` belongs to the resize path, where it changes once per resize.
    const writeFrame = (inputs: FrameInputs) => {
      const next: Record<string, unknown> = {
        ...pointer.step(inputs),
        time: inputs.time,
      }
      for (const c of controls) next[c.key] = inputs.controls[c.key] ?? c.value
      fx.set({ params: next })
    }

    // Branch once, at create time. The hero and the headless harness both run at
    // quality 1 and take the direct path: no offscreen target, no second pass,
    // no per-frame conditional to decide that. An effect with a `renderScale`
    // below 1, or `smooth`, takes the offscreen path everywhere instead.
    if (q >= 0.999 && !smooth) {
      return {
        render(frame: Frame, tgt: Target, inputs: FrameInputs) {
          writeFrame(inputs)
          frame.pass(tgt, fx)
        },
        resize(width, height) {
          fx.set({ params: { res: [width, height] } })
        },
      }
    }

    const dims = (w: number, h: number): [number, number] => [
      Math.max(2, Math.round(w * q)),
      Math.max(2, Math.round(h * q)),
    ]
    const [w0, h0] = dims(target.size[0], target.size[1])

    const offscreen = makeTarget(gpu, { size: [w0, h0] })
    const linear = sampler(gpu, { minFilter: "linear", magFilter: "linear" })
    const blit = effect(gpu, smooth ? SMOOTH : BLIT, { set: { samp: linear } })

    // The shader's idea of the frame is the offscreen one: `res` drives aspect
    // correction and pixel-space maths, and the surface size would skew both.
    fx.set({ params: { res: [w0, h0] } })

    let lastDims: readonly [number, number] = [w0, h0]

    return {
      render(frame: Frame, tgt: Target, inputs: FrameInputs) {
        writeFrame(inputs)
        frame.pass(offscreen, fx)
        // Re-bound every frame: a resize replaces the underlying texture.
        blit.set({ src: offscreen.color })
        frame.pass(tgt, blit)
      },
      resize(width, height) {
        const [w, h] = dims(width, height)
        // Rounding means many surface sizes land on the same scaled size, and
        // reallocating the target for those costs a texture and buys nothing.
        if (w === lastDims[0] && h === lastDims[1]) return
        lastDims = [w, h]
        offscreen.resize([w, h])
        fx.set({ params: { res: [w, h] } })
      },
      dispose() {
        release(offscreen)
      },
    }
  }
}

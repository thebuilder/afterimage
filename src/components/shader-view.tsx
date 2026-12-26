"use client"

import { useEffect, useRef, useState } from "react"

import { cn } from "@/lib/utils"
import type { HeroEffect } from "@/effects/types"
import { mountStage, releaseCanvas, type StageHandle } from "@/lib/stage"

/**
 * How much of a screen has to show before it draws. Never zero: the screens
 * above and below touch the edge of the view, and an observer calls touching
 * intersecting. They would go on drawing, and sounding, at the cost of the one
 * being looked at.
 */
const SHOWING = 0.01

interface ShaderViewProps extends React.ComponentProps<"div"> {
  effect: HeroEffect
  /** Internal render scale relative to the CSS box. */
  quality?: number
  maxDpr?: number
  /** Frame cap. 0 means uncapped. */
  fps?: number
  controls?: Readonly<Record<string, number>>
  /** Master switch from the page: paused, or not the effect on screen. */
  enabled?: boolean
  /** Whether it may be heard. Off as soon as the feed moves on, while it can still be seen leaving. */
  audible?: boolean
  onFps?: (fps: number) => void
  /** Called once, when the effect's first frame is on the canvas, or when there will never be one. */
  onReady?: () => void
  /** How far outside the viewport counts as visible. */
  rootMargin?: string
}

/**
 * A canvas bound to one effect.
 *
 * Rendering is gated on intersection: a screen scrolled out of view stops
 * encoding entirely rather than drawing into a canvas nobody is looking at. The
 * first few frames are drawn regardless, so it arrives with a picture on it.
 */
export function ShaderView({
  effect,
  quality = 1,
  maxDpr = 2,
  fps = 0,
  controls,
  enabled = true,
  audible = true,
  onFps,
  onReady,
  rootMargin = "160px",
  className,
  ...props
}: ShaderViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const handleRef = useRef<StageHandle | null>(null)
  // `null` means "not yet observed". An observed `false` is a different value, so
  // the observer's first callback always changes state and the gate effect runs.
  const [visible, setVisible] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)
  // The desired state, readable by the async mount once the device resolves.
  const latest = useRef({ effect, controls, active: false, audible })

  // Mount once. Swapping effects later goes through setEffect so the surface,
  // and every pipeline the gpu has already compiled, survive the change.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let disposed = false
    mountStage(canvas, effect, { quality, maxDpr, fps, onFail: () => setFailed(true) })
      .then((handle) => {
        if (!handle) {
          // A null handle also means "this mount was superseded", which is the
          // normal StrictMode path. Only report a failure when nothing replaced us.
          if (!disposed) setFailed(true)
          return
        }
        if (disposed) {
          handle.dispose()
          return
        }
        handleRef.current = handle
        // Everything set while the device was still being acquired landed on a
        // null handle and was dropped. Replay the latest desired state now.
        handle.setEffect(latest.current.effect)
        if (latest.current.controls) handle.setControls(latest.current.controls)
        handle.setAudible(latest.current.audible)
        handle.setActive(latest.current.active)
        handle.prime()
      })
      .catch((err) => {
        console.error(`[shader-view:${effect.id}]`, err)
        setFailed(true)
      })
    return () => {
      disposed = true
      releaseCanvas(canvas)
      handleRef.current = null
    }
  }, [])

  useEffect(() => {
    latest.current.effect = effect
    handleRef.current?.setEffect(effect)
  }, [effect])

  useEffect(() => {
    latest.current.controls = controls
    if (controls) handleRef.current?.setControls(controls)
  }, [controls])

  useEffect(() => {
    latest.current.audible = audible
    handleRef.current?.setAudible(audible)
  }, [audible])

  useEffect(() => {
    latest.current.active = (visible ?? false) && enabled
    handleRef.current?.setActive(latest.current.active)
  }, [visible, enabled])

  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setVisible(entry.intersectionRatio >= SHOWING), {
      rootMargin,
      threshold: SHOWING,
    })
    io.observe(el)
    return () => io.disconnect()
  }, [rootMargin])

  // Watch for the first frame. The handle can arrive late, so poll per frame;
  // one more frame after the draw lets the browser present it.
  const readyRef = useRef(onReady)
  useEffect(() => {
    readyRef.current = onReady
  })
  useEffect(() => {
    if (failed) {
      readyRef.current?.()
      return
    }
    let id = 0
    let drawnAt = -1
    const check = () => {
      const handle = handleRef.current
      if (handle?.drawn && drawnAt < 0) drawnAt = 0
      else if (drawnAt >= 0) {
        readyRef.current?.()
        return
      }
      id = requestAnimationFrame(check)
    }
    id = requestAnimationFrame(check)
    return () => cancelAnimationFrame(id)
  }, [failed])

  useEffect(() => {
    if (!onFps) return
    const id = window.setInterval(() => {
      const handle = handleRef.current
      if (handle) onFps(handle.fps)
    }, 500)
    return () => window.clearInterval(id)
  }, [onFps])

  return (
    <div className={cn("relative isolate overflow-hidden bg-bg", className)} {...props}>
      <canvas
        aria-label={`${effect.name} shader`}
        className="block size-full"
        ref={canvasRef}
        role="img"
      />
      {failed ? (
        <div className="meta absolute inset-0 grid place-items-center bg-bg/90 p-4 text-center text-alert">
          WebGPU unavailable
        </div>
      ) : null}
    </div>
  )
}

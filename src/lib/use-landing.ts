import { useEffect, type RefObject } from "react"
import { prefersReducedMotion } from "@/lib/utils"

/** No scroll event for this long means the feed has stopped. */
const STILL_MS = 160
/** Fingers can rest on a trackpad mid-scroll, and nothing reports them. */
const WHEEL_STILL_MS = 600
/** How long a correction gets to start moving before a firmer one. */
const RETRY_MS = 500
/** Heights in fractions of a pixel never line up exactly. */
const ALIGNED_PX = 1.5

/**
 * The feed always comes to rest on a screen.
 *
 * Scroll snapping promises that, but only for scrolls the browser finishes
 * itself. A touch that lands during a scripted scroll stops it where it is, and
 * on an effect that keeps its touches nothing starts it again. So:
 *
 * - While the feed is between screens it carries `data-moving`. The canvases
 *   then give touches back to the browser (index.css) and the stage ignores
 *   them, so a new swipe takes over the scroll like in any other feed.
 * - If it stops off a screen with no finger down, it is sent to the nearest.
 * - If its height changes at rest, it stays on the screen it was on.
 */
export function useLanding(feed: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = feed.current
    if (!el) return
    let timer = 0
    let fingers = 0
    let stillMs = STILL_MS
    let seen = el.scrollTop
    let tries = 0
    let landed: Element | undefined

    const offsetOf = (screen: Element) => screen.getBoundingClientRect().top - el.getBoundingClientRect().top
    const arm = (ms = stillMs) => {
      window.clearTimeout(timer)
      timer = window.setTimeout(check, ms)
    }
    const check = () => {
      // Lifting the finger arms this again.
      if (fingers > 0) return
      // A busy page can run this timer before the scroll events it is waiting for.
      if (el.scrollTop !== seen) {
        seen = el.scrollTop
        arm()
        return
      }
      const near = [...el.children].reduce((a, b) => (Math.abs(offsetOf(b)) < Math.abs(offsetOf(a)) ? b : a))
      const off = offsetOf(near)
      if (Math.abs(off) > ALIGNED_PX && tries < 3) {
        const smooth = tries === 0 && !prefersReducedMotion()
        tries++
        el.scrollTo({ top: el.scrollTop + off, behavior: smooth ? "smooth" : "instant" })
        arm(RETRY_MS)
        return
      }
      tries = 0
      landed = near
      delete el.dataset.moving
    }

    const onScroll = () => {
      seen = el.scrollTop
      el.dataset.moving = ""
      arm()
    }
    const onWheel = () => {
      stillMs = WHEEL_STILL_MS
    }
    const onTouch = (ev: TouchEvent) => {
      stillMs = STILL_MS
      tries = 0
      fingers = ev.touches.length
      if (fingers === 0) arm()
    }
    const resized = new ResizeObserver(() => {
      if (landed && !("moving" in el.dataset)) landed.scrollIntoView({ behavior: "instant" })
      arm()
    })

    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("wheel", onWheel, { passive: true })
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) el.addEventListener(type, onTouch, { passive: true })
    resized.observe(el)
    return () => {
      window.clearTimeout(timer)
      resized.disconnect()
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("wheel", onWheel)
      for (const type of ["touchstart", "touchend", "touchcancel"] as const) el.removeEventListener(type, onTouch)
    }
  }, [feed])
}

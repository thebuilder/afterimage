import { useEffect, type RefObject } from "react"

/**
 * iPhones have no fullscreen for a page. iPads do, but there a swipe down leaves
 * it, and swiping is what fullscreen is for. Both get the page's own half only.
 */
const isAppleTouch = () => navigator.vendor.startsWith("Apple") && navigator.maxTouchPoints > 1

/**
 * Keeps drags on the feed from the browser while `on`. The CSS already stops the
 * scrolling, but Chrome still counts a quick drag as a flick, and for seconds
 * after one it takes a tap to be stopping it: the first tap on close did nothing.
 */
export function useHeld(on: boolean, feed: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = feed.current
    if (!on || !el) return
    const keep = (ev: TouchEvent) => {
      if (ev.cancelable) ev.preventDefault()
    }
    el.addEventListener("touchmove", keep, { passive: false })
    return () => el.removeEventListener("touchmove", keep)
  }, [on, feed])
}

/**
 * Takes the browser's own bars away while `on`, where the browser can do that.
 * `onLeave` is called when the visitor leaves by the browser's way out: Escape,
 * or Back on Android.
 */
export function useFullscreen(on: boolean, onLeave: () => void) {
  useEffect(() => {
    if (!on || !document.fullscreenEnabled || isAppleTouch()) return
    let over = false
    const leave = () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
    }
    const onChange = () => {
      if (!document.fullscreenElement) onLeave()
    }
    document.addEventListener("fullscreenchange", onChange)
    document.documentElement
      .requestFullscreen({ navigationUI: "hide" })
      // Closed again before the browser got there.
      .then(() => over && leave())
      // Refused: the interface is hidden and the feed held all the same.
      .catch(() => {})
    return () => {
      over = true
      document.removeEventListener("fullscreenchange", onChange)
      leave()
    }
  }, [on, onLeave])
}

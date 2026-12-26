import { useCallback, useEffect, useRef, useState, type RefObject } from "react"

/** Scroll events this far apart mean the feed has come to rest. */
const STILL_MS = 160
/** A screen has to stay in view this long to be built, so a dash through the feed builds none. */
const STAY_MS = 120
/** How many screens hold an effect at once. Each 3D scene is 50 to 180MB of graphics memory. */
const MOST = 4
/** How many screens past those are warmed. */
const WARM = 4

/** The screens to have ready, soonest needed first: this one, the next two, the one before. */
const wanted = (active: number, heading: number, count: number) =>
  [active, active + heading, active + 2 * heading, active - heading].slice(0, MOST).filter((i) => i >= 0 && i < count)

/**
 * Which screens of the feed hold a live effect.
 *
 * Building an effect takes the GPU, and some of the page's time, wherever it
 * is done, and a 3D scene can need seconds of both on a phone. So it is done
 * well before anyone gets there. The screen in view comes first and gets the
 * machine to itself. Then the next two in the direction of travel and the one
 * behind, one at a time, starting as soon as the feed is at rest. When those
 * stand, the ones further along are warmed. What is left behind goes only when
 * its place is needed, so turning round finds it still there.
 */
export function useMounted({
  active,
  count,
  feed,
  drawn,
  held,
  warm,
}: {
  active: number
  count: number
  feed: RefObject<HTMLElement | null>
  /** Screens that have drawn, or never will. */
  drawn: ReadonlySet<number>
  /** Change nothing for now: something else has the page's attention. */
  held: boolean
  /** Prepare a screen that is still too far off to hold an effect. */
  warm: (index: number) => Promise<void>
}): readonly [ReadonlySet<number>, (index: number) => void] {
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([active]))
  const [still, setStill] = useState(true)
  const mount = useCallback((i: number) => setMounted((m) => (m.has(i) ? m : new Set([...m, i]))), [])

  useEffect(() => {
    const el = feed.current
    if (!el) return
    let timer = 0
    const onScroll = () => {
      setStill(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setStill(true), STILL_MS)
    }
    el.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.clearTimeout(timer)
      el.removeEventListener("scroll", onScroll)
    }
  }, [feed])

  // Older is down, and down is where most people go.
  const heading = useRef(1)
  const before = useRef(active)
  useEffect(() => {
    if (active !== before.current) heading.current = active > before.current ? 1 : -1
    before.current = active
  }, [active])

  const here = mounted.has(active)
  useEffect(() => {
    if (here) return
    const timer = window.setTimeout(() => mount(active), STAY_MS)
    return () => window.clearTimeout(timer)
  }, [here, active, mount])

  useEffect(() => {
    if (!still || held || !here) return
    const want = wanted(active, heading.current, count)
    const inReach = (i: number) => Math.abs(i - active) <= 2
    const next = want.find((i) => !mounted.has(i))
    const isBusy = want.some((i) => mounted.has(i) && !drawn.has(i))
    const add = isBusy ? undefined : next
    const keep = [...mounted].filter((i) => want.includes(i) || (inReach(i) && add === undefined))
    if (add !== undefined) keep.push(add)
    if (add !== undefined || keep.length < mounted.size) {
      const timer = window.setTimeout(() => setMounted(new Set(keep)))
      return () => window.clearTimeout(timer)
    }
    if (isBusy) return
    let over = false
    const warmOn = async () => {
      for (let n = 3; n < 3 + WARM && !over; n++) {
        const i = active + n * heading.current
        if (i >= 0 && i < count) await warm(i)
      }
    }
    warmOn().catch(() => {})
    return () => {
      over = true
    }
  }, [still, held, here, active, mounted, drawn, count, warm])

  return [mounted, mount]
}

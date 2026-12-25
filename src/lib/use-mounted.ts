import { useCallback, useEffect, useRef, useState, type RefObject } from "react"

/** Scroll events this far apart mean the feed has come to rest. */
const STILL_MS = 160
/** A screen has to stay in view this long to be built, so a dash through the feed builds none. */
const STAY_MS = 120
/** After everything has settled, wait this long before starting on a neighbour. */
const LULL_MS = 250

/**
 * Which screens of the feed hold a live effect.
 *
 * Building an effect takes the GPU, and some of the page's time, wherever it
 * is done. So it is done when nobody can feel it: the screen in view comes
 * first and gets the machine to itself, and its neighbours follow one at a
 * time, the next one along first, while the feed is at rest. Screens left
 * behind are taken down at rest too.
 */
export function useMounted({
  active,
  count,
  feed,
  drawn,
  held,
}: {
  active: number
  count: number
  feed: RefObject<HTMLElement | null>
  /** Screens that have drawn, or never will. */
  drawn: ReadonlySet<number>
  /** Change nothing for now: something else has the page's attention. */
  held: boolean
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
    const isNear = (i: number) => Math.abs(i - active) <= 1
    const busy = [...mounted].some((i) => isNear(i) && !drawn.has(i))
    const next = [active + heading.current, active - heading.current].find((i) => i >= 0 && i < count && !mounted.has(i))
    const left = [...mounted].some((i) => !isNear(i))
    if (!left && (busy || next === undefined)) return
    const timer = window.setTimeout(() => {
      const keep = [...mounted].filter(isNear)
      setMounted(new Set(busy || next === undefined ? keep : [...keep, next]))
    }, LULL_MS)
    return () => window.clearTimeout(timer)
  }, [still, held, here, active, mounted, drawn, count])

  return [mounted, mount]
}

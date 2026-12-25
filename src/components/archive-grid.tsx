import type * as React from "react"
import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react"

import type { Point } from "@/archive/space"
import { wallFor } from "@/archive/shared"
import type { Rect, Wall, WallItem } from "@/archive/wall"
import type { HeroEffect } from "@/effects/types"
import { thumbUrl } from "@/lib/thumb"

/**
 * The Archive as a wall of pictures you stand in the middle of: rows of tiles
 * that wrap around you and roll away over a horizon, each one lighting the
 * fluted wall behind it.
 *
 * The scroll is the browser's own, in a transparent scroller laid over one
 * WebGL canvas (see src/archive/wall.ts), so touch, wheel, keyboard and
 * momentum all behave as they do on any page. The tiles are real links too:
 * while the wall is at rest each link sits exactly over its picture, so right
 * click, long press, Tab and screen readers find them. Nothing is drawn, and
 * no element is moved, unless something is happening.
 */

export interface GridItem {
  readonly effect: HeroEffect
  /** Position in the feed, which is what opening it navigates to. */
  readonly index: number
  readonly href: string
}

export interface GridHandle {
  /** Move the selection from the keyboard, by tiles and by rows. */
  move: (across: number, down: number) => void
  /** Bring the selected tile forward and open it. */
  open: () => void
  /** Fly the screen they came from back out to `screen`, then call `done`. False if it cannot. */
  leave: (position: number, screen: Rect, done: () => void) => boolean
  /** Put the page's own picture over a tile, for its screen to grow out of. False if it is out of view. */
  present: (position: number) => boolean
}

/** Sharpness steps down for good if this device cannot keep up. */
let ceiling = 2

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function ArchiveGrid({
  all,
  items,
  initial,
  arriving,
  photo,
  screen,
  onOpen,
  onHome,
  onIntent,
  onSelect,
  ref,
}: {
  /** Every tile there is, whatever the search says. */
  all: readonly WallItem[]
  items: readonly GridItem[]
  /** The tile to start on: the screen the Archive was opened from. */
  initial: number
  /** The page is morphing that screen into its tile. */
  arriving: boolean
  /** That screen's last live frame, and where it filled the page. Its tile starts out there. */
  photo: HTMLCanvasElement | null
  screen: Rect | null
  /** They chose the screen they came from. */
  onHome: () => void
  onOpen: (index: number) => void
  /** Someone is about to open this one, so its code can start downloading. */
  onIntent: (index: number) => void
  onSelect: (position: number) => void
  ref: React.Ref<GridHandle>
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const spacer = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const links = useRef<Array<HTMLAnchorElement | null>>([])
  const wall = useRef<Wall | null>(null)
  const [flat] = useState(() => wallFor(all) === null)
  const [selected, setSelected] = useState(initial)

  // Everything the loop reads. None of it is worth a render.
  const live = useRef({
    raf: 0,
    last: 0,
    scroll: 0,
    pointer: null as Point | null,
    pressed: -1,
    selected: initial,
    lit: -1,
    ringed: false,
    opening: false,
    slow: 0,
    /** The visitor has scrolled, so the tile they came from is no longer the subject. */
    travelled: false,
    /** When the words below last followed the scroll. */
    told: 0,
    resting: false,
  })

  const latest = useRef({ items, onOpen, onHome, onIntent, onSelect })
  useLayoutEffect(() => {
    latest.current = { items, onOpen, onHome, onIntent, onSelect }
  })

  const select = useCallback((slot: number) => {
    const s = live.current
    if (slot < 0 || slot === s.selected) return
    s.selected = slot
    setSelected(slot)
    latest.current.onSelect(slot)
  }, [])

  /** Lay every link over its picture. Only at rest, so a scroll never writes to the page. */
  const layLinks = useCallback(() => {
    const w = wall.current
    if (!w) return
    links.current.forEach((a, i) => {
      if (!a || i >= latest.current.items.length) return
      const r = w.flat(i)
      a.style.transform = `translate(${r.left.toFixed(1)}px,${r.top.toFixed(1)}px)`
      a.style.width = `${r.width.toFixed(1)}px`
      a.style.height = `${(r.height + w.grid.label).toFixed(1)}px`
    })
  }, [])

  const tick = useCallback(
    function tick(now: number) {
      const s = live.current
      const w = wall.current
      const el = scroller.current
      if (!w || !el || !w.canvas.isConnected) {
        s.raf = 0
        return
      }
      // A frame's own time can be a little before a tick made by hand.
      const gap = s.last ? Math.max(0, now - s.last) : 16
      const dt = Math.min(gap, 50) / 1000
      s.last = now
      s.scroll = el.scrollTop

      // Three dozen slow frames in a row is the device, not a hiccup.
      s.slow = gap > 24 && gap < 200 ? s.slow + 1 : Math.max(0, s.slow - 2)
      if (s.slow > 36 && ceiling > 1.25) {
        ceiling = ceiling > 1.5 ? 1.5 : 1.25
        s.slow = 0
        w.sharpen(Math.min(window.devicePixelRatio, ceiling))
      }

      // What the hand is on: a press, then the pointer, then the keyboard.
      const hovered = s.pointer && !w.rushing ? w.pick(s.pointer[0], s.pointer[1]) : -1
      const lit = s.pressed >= 0 ? s.pressed : s.ringed ? s.selected : hovered
      if (lit !== s.lit) {
        s.lit = lit
        select(lit)
      }
      // With nothing under the hand, the words below follow what is in the middle.
      // Each change is a render, so a fast scroll tells it now and then, and a
      // phone, which has no words below, only once it slows down.
      const words = window.innerWidth >= 640 && now - s.told > 160
      if (lit < 0 && s.travelled && (!w.rushing || words)) {
        s.told = now
        select(w.middle)
      }
      const busy = w.frame(dt, {
        scroll: s.scroll,
        pointer: s.pointer,
        lit,
        ringed: s.ringed,
        still: reducedMotion(),
      })

      if (busy) {
        s.resting = false
        s.raf = requestAnimationFrame(tick)
      } else {
        s.raf = 0
        s.last = 0
        if (!s.resting) layLinks()
        s.resting = true
      }
    },
    [select, layLinks]
  )

  const kick = useCallback(() => {
    if (!live.current.raf) live.current.raf = requestAnimationFrame(tick)
  }, [tick])

  /**
   * The card holds one tile's picture. A new one is a new element: changing the
   * source of the old one leaves its last picture up until the next arrives.
   */
  const picture = useCallback((slot: number) => {
    const el = card.current
    const id = latest.current.items[slot]?.effect.id
    if (!el || !id || el.dataset.id === id) return
    el.dataset.id = id
    const img = new Image()
    img.alt = ""
    img.decoding = "sync"
    img.className = "size-full object-cover object-[85%_50%]"
    img.src = thumbUrl(id)
    el.replaceChildren(img)
  }, [])

  /** Put the page's own picture exactly over a tile, for the morph to start or end on. */
  const showCard = useCallback((slot: number) => {
    const w = wall.current
    const el = card.current
    const item = latest.current.items[slot]
    const r = w?.rect(slot)
    if (!el || !item || !r) return
    picture(slot)
    el.style.left = `${r.left}px`
    el.style.top = `${r.top}px`
    el.style.width = `${r.width}px`
    el.style.height = `${r.height}px`
    el.style.background = `color-mix(in srgb, ${item.effect.accent} 10%, var(--color-bg))`
    el.style.viewTransitionName = "archive-card"
    el.style.visibility = "visible"
  }, [picture])

  const hideCard = useCallback(() => {
    if (!card.current || live.current.opening) return
    card.current.style.visibility = "hidden"
    card.current.style.viewTransitionName = ""
  }, [])

  const open = useCallback(
    (slot: number) => {
      const s = live.current
      const item = latest.current.items[slot]
      if (!item || s.opening || wall.current?.flying) return
      if (wall.current?.carries(slot)) {
        latest.current.onHome()
        return
      }
      select(slot)
      s.opening = true
      s.pressed = -1
      picture(slot)
      const go = () => {
        const w = wall.current
        const el = card.current
        if (!w || !el) return
        showCard(slot)
        // The tile comes forward and flattens at once, on the compositor, so
        // building the live effect behind it cannot make the movement stutter.
        if (!reducedMotion()) {
          el.style.left = "0"
          el.style.top = "0"
          el.animate(w.lift(slot, 1.14), { duration: 600, fill: "forwards" })
          w.canvas.animate([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: "forwards" })
        }
        latest.current.onOpen(item.index)
      }
      // Its picture is all but always decoded by now; never wait long to find out.
      const img = card.current?.querySelector("img")
      if (!img || img.complete) go()
      else void Promise.race([img.decode().catch(() => {}), new Promise((r) => window.setTimeout(r, 150))]).then(go)
    },
    [select, showCard, picture]
  )

  // Hang the wall, and take it down again.
  useLayoutEffect(() => {
    const el = scroller.current
    const host = stage.current
    if (!el || !host) return
    const w = wallFor(all)
    if (!w) return
    w.wake = kick
    wall.current = w
    w.canvas.className = "absolute inset-0 size-full"
    host.prepend(w.canvas)
    w.show(latest.current.items.map((i) => i.effect.id))

    let hung = false
    const size = () => {
      if (el.clientHeight === 0) return
      const keep = hung ? live.current.selected : initial
      w.resize(el.clientWidth, el.clientHeight, Math.min(window.devicePixelRatio, ceiling))
      if (spacer.current) spacer.current.style.height = `${w.length}px`
      el.scrollTop = w.scrollTo(keep)
      live.current.scroll = el.scrollTop
      if (!hung) {
        hung = true
        w.jump(el.scrollTop)
        if (reducedMotion()) w.settle()
        else w.enter(initial)
        if (photo && screen) {
          w.carry(initial, photo)
          w.fly(screen, true)
        } else if (arriving) showCard(initial)
        window.setTimeout(hideCard, 800)
      }
      // Now, not next frame: a view transition into the Archive photographs this.
      tick(performance.now())
      layLinks()
    }
    // The dialog around this is shown by its own layout effect, right after
    // this one, so the first look has to wait for that.
    queueMicrotask(size)
    let first = true
    const ro = new ResizeObserver(() => {
      if (first && hung) first = false
      else size()
    })
    ro.observe(el)
    const s = live.current
    return () => {
      ro.disconnect()
      cancelAnimationFrame(s.raf)
      s.raf = 0
      // Undo the dimming before it leaves: an element off the page forgets to.
      for (const a of w.canvas.getAnimations()) a.cancel()
      w.canvas.remove()
      w.rest()
      wall.current = null
    }
    // One wall per visit: App remounts the Archive each time it opens.
  }, [])

  // A search: the tiles that match fly to their new places, from the top.
  const before = useRef(items)
  useLayoutEffect(() => {
    const w = wall.current
    if (!w || before.current === items) return
    before.current = items
    w.show(items.map((i) => i.effect.id))
    if (reducedMotion()) w.settle()
    if (spacer.current) spacer.current.style.height = `${w.length}px`
    if (scroller.current) scroller.current.scrollTop = 0
    w.jump(0)
    const s = live.current
    s.selected = -1
    s.travelled = false
    s.ringed = items.length > 0 && items.length < all.length
    s.resting = false
    select(0)
    kick()
  }, [items, all, kick, select])

  useImperativeHandle(
    ref,
    () => ({
      move: (across, down) => {
        const w = wall.current
        const s = live.current
        const count = latest.current.items.length
        if (!w || count === 0) return
        // The first press only shows where you are.
        const next = s.ringed ? s.selected + across + down * w.grid.columns : s.selected
        s.ringed = true
        select(Math.max(0, Math.min(count - 1, next)))
        const top = w.scrollTo(s.selected)
        if (Math.abs(top - s.scroll) > w.space.height * 0.18)
          scroller.current?.scrollTo({ top, behavior: reducedMotion() ? "instant" : "smooth" })
        kick()
      },
      open: () => open(live.current.selected),
      leave: (position, to, done) => {
        const w = wall.current
        const slot = latest.current.items.findIndex((i) => i.index === position)
        if (!w || live.current.opening || !w.carries(slot) || !w.inView(slot)) return false
        w.fly(to, false, done)
        kick()
        return true
      },
      present: (position) => {
        const slot = latest.current.items.findIndex((i) => i.index === position)
        if (slot < 0 || !wall.current?.inView(slot)) return false
        showCard(slot)
        return true
      },
    }),
    [kick, open, select, showCard]
  )

  // Hovering for a moment, or landing on one with the keys, is reason enough to
  // fetch its code. The effect itself is not built until it is opened.
  useEffect(() => {
    const id = window.setTimeout(() => {
      const item = latest.current.items[selected]
      if (item) latest.current.onIntent(item.index)
      if (!live.current.opening && card.current?.style.visibility !== "visible") picture(selected)
    }, 120)
    return () => window.clearTimeout(id)
  }, [selected, picture])

  const at = (ev: React.PointerEvent | React.MouseEvent): Point => {
    const r = ev.currentTarget.getBoundingClientRect()
    return [ev.clientX - r.left, ev.clientY - r.top]
  }

  if (flat) return <FlatGrid items={items} onOpen={onOpen} />

  return (
    <div className="absolute inset-0 overflow-hidden" ref={stage}>
      <div
        className="absolute inset-0 touch-pan-y overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        onClick={(ev) => {
          // A click made with the keyboard names its own link.
          if (ev.detail === 0) return
          if (ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
          ev.preventDefault()
          const [x, y] = at(ev)
          open(wall.current?.pick(x, y) ?? -1)
        }}
        onPointerCancel={() => {
          live.current.pressed = -1
          kick()
        }}
        onPointerDown={(ev) => {
          const [x, y] = at(ev)
          const slot = wall.current?.pick(x, y) ?? -1
          live.current.ringed = false
          live.current.pressed = slot
          picture(slot)
          const item = latest.current.items[slot]
          if (item) latest.current.onIntent(item.index)
          kick()
        }}
        onPointerLeave={() => {
          live.current.pointer = null
          live.current.pressed = -1
          kick()
        }}
        onPointerMove={(ev) => {
          if (ev.pointerType === "touch") return
          live.current.pointer = at(ev)
          live.current.ringed = false
          kick()
        }}
        onPointerUp={() => {
          live.current.pressed = -1
          kick()
        }}
        onScroll={(ev) => {
          if (Math.abs(ev.currentTarget.scrollTop - live.current.scroll) > 1) live.current.travelled = true
          kick()
        }}
        ref={scroller}
      >
        <div className="relative" ref={spacer}>
          <ol>
            {items.map((item, i) => (
              <li key={item.effect.id}>
                <a
                  aria-label={item.effect.name}
                  className="absolute top-0 left-0 outline-none [-webkit-tap-highlight-color:transparent]"
                  draggable={false}
                  href={item.href}
                  onClick={(ev) => {
                    if (ev.detail !== 0) return
                    ev.preventDefault()
                    open(i)
                  }}
                  onFocus={(ev) => {
                    if (!ev.currentTarget.matches(":focus-visible")) return
                    live.current.ringed = true
                    select(i)
                    kick()
                  }}
                  ref={(el) => {
                    links.current[i] = el
                  }}
                  tabIndex={i === selected ? 0 : -1}
                />
              </li>
            ))}
          </ol>
        </div>
      </div>
      <div
        aria-hidden
        className="pointer-events-none invisible absolute origin-top-left overflow-hidden rounded-[5px]"
        ref={card}
      />
    </div>
  )
}

/** Without WebGL the Archive is still an archive: the same links, laid flat. */
function FlatGrid({ items, onOpen }: { items: readonly GridItem[]; onOpen: (index: number) => void }) {
  return (
    <ol className="absolute inset-0 grid auto-rows-min grid-cols-2 gap-4 overflow-y-auto px-4 pt-24 pb-40 sm:grid-cols-4 sm:px-6">
      {items.map((item) => (
        <li key={item.effect.id}>
          <a
            href={item.href}
            onClick={(ev) => {
              if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return
              ev.preventDefault()
              onOpen(item.index)
            }}
          >
            <img
              alt=""
              className="aspect-[1.6] w-full rounded-[5px] object-cover"
              decoding="async"
              loading="lazy"
              src={thumbUrl(item.effect.id)}
            />
            <span className="mt-1.5 block truncate text-sm">{item.effect.name}</span>
          </a>
        </li>
      ))}
    </ol>
  )
}

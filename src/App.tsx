import type * as React from "react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider"

import { wallFor, warmArchive } from "@/archive/shared"
import type { Rect } from "@/archive/wall"
import { ArchiveGrid, type GridHandle, type GridItem } from "@/components/archive-grid"
import { ShaderView } from "@/components/shader-view"
import { EFFECTS } from "@/effects"
import type { HeroEffect } from "@/effects/types"
import { acquireGpu, onGpuLost, type GpuStatus } from "@/lib/gpu"
import { photograph, warmEffect } from "@/lib/stage"
import { thumbUrl } from "@/lib/thumb"
import { useFullscreen, useHeld } from "@/lib/use-fullscreen"
import { useLanding } from "@/lib/use-landing"
import { useMounted } from "@/lib/use-mounted"
import { cn, prefersReducedMotion } from "@/lib/utils"

const REPO = "https://github.com/thebuilder/afterimage"
const BASE_TITLE = "Afterimage | Live pictures you can touch"

/**
 * The registry is in publish order, so an effect's number is its position.
 * The feed runs the other way: newest at the top, older as you scroll down.
 */
const FEED: readonly HeroEffect[] = [...EFFECTS].reverse()

const numberOf = (e: HeroEffect) => String(EFFECTS.indexOf(e) + 1).padStart(2, "0")

/** `2026-11-03` → `3 Nov 2026`, parsed as UTC so no timezone moves the day. */
const formatDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  })

/**
 * The route is one screen of the feed. `/` is the top, the newest effect, and
 * `/ink` is Ink. The newest effect also answers at its own `/<id>`, which is
 * the link to share: `/` moves on tomorrow, `/<id>` does not.
 */
function indexFromLocation(): number {
  const [id] = window.location.pathname.split("/").filter(Boolean)
  return Math.max(0, FEED.findIndex((e) => e.id === id))
}

const pathFor = (index: number) => (index === 0 ? "/" : `/${FEED[index].id}`)

/** A click the browser should keep: new tab, new window, anything but a plain primary press. */
const isModifiedClick = (ev: React.MouseEvent) =>
  ev.button !== 0 || [ev.metaKey, ev.ctrlKey, ev.shiftKey, ev.altKey].some(Boolean)

/** The name an Archive tile and its screen share across a view transition. */
const CARD_TRANSITION = "archive-card"

/** About how long the feed takes to scroll to a screen it was sent to. */
const STEP_MS = 600

/** Resolve once `done()` holds, checked every 16ms, or after `ms` regardless. */
const until = (done: () => boolean, ms: number) =>
  new Promise<void>((resolve) => {
    const t0 = performance.now()
    const check = () => {
      if (done() || performance.now() - t0 > ms) resolve()
      else window.setTimeout(check, 16)
    }
    check()
  })

/** Where a screen of the feed sits in the window. */
const frameOf = (el: HTMLElement): Rect => {
  const { left, top, width, height } = el.getBoundingClientRect()
  return { left, top, width, height }
}

/**
 * The interface over a screen, copied into the Archive so that it can fade
 * there: the real one is underneath and goes, or comes, all at once.
 */
const fadeCopies = (host: HTMLElement | null, parts: ReadonlyArray<Element | null>, coming: boolean) => {
  if (!host) return
  host.replaceChildren(...parts.flatMap((el) => (el ? [el.cloneNode(true)] : [])))
  const [from, to] = coming ? [0, 1] : [1, 0]
  host.animate([{ opacity: from }, { opacity: to }], {
    duration: coming ? 350 : 220,
    delay: coming ? 400 : 0,
    fill: "both",
    easing: "ease-out",
  })
}

/** Everything that can be done for a screen well before it is reached. */
const warm = async (index: number) => {
  new Image().src = thumbUrl(FEED[index].id)
  await warmEffect(FEED[index])
}

const canTransition = () =>
  typeof document.startViewTransition === "function" && !prefersReducedMotion()


export default function App() {
  const [status, setStatus] = useState<GpuStatus>({ state: "idle" })
  const [initial] = useState(indexFromLocation)
  const [active, setActive] = useState(initial)
  // Control values are kept per effect, so scrolling away and back does not
  // reset the knobs, and every effect starts from its own declared defaults.
  const [tweaks, setTweaks] = useState<Record<string, Record<string, number>>>({})
  const [muted, setMuted] = useState(false)
  const [running, setRunning] = useState(true)
  // Fullscreen is the picture alone: no interface, and a feed that holds still,
  // so that every touch is the effect's.
  const [full, setFull] = useState(false)
  const byKeyboard = useRef(false)
  const fullButton = useRef<HTMLButtonElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  // The one small card over the picture. They share a corner, so one at a time.
  const [panel, setPanel] = useState<"tune" | "info" | null>(null)
  const togglePanel = useCallback((p: "tune" | "info") => setPanel((v) => (v === p ? null : p)), [])
  const [archiveOpen, setArchiveOpen] = useState(false)
  // Each visit to the Archive is a fresh sheet: empty search, at the current effect.
  const [archiveVisit, setArchiveVisit] = useState(0)
  // Screens whose canvas holds a picture. The ref is the same set, for code that waits.
  const [drawn, setDrawn] = useState<ReadonlySet<number>>(new Set<number>())
  const drawnNow = useRef(drawn)
  const onDrawn = useCallback((i: number, yes: boolean) => {
    if (drawnNow.current.has(i) === yes) return
    const next = new Set(drawnNow.current)
    if (yes) next.add(i)
    else next.delete(i)
    drawnNow.current = next
    setDrawn(next)
  }, [])
  // What the Archive was opened over: its last live frame, and where it was.
  const [left, setLeft] = useState<{ photo: HTMLCanvasElement; screen: Rect } | null>(null)
  const copies = useRef<HTMLDivElement>(null)
  const chromeRef = useRef<HTMLDivElement>(null)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [scrolled, setScrolled] = useState(initial !== 0)

  const feedRef = useRef<HTMLElement>(null)
  const sections = useRef<Array<HTMLElement | null>>([])

  const effect = FEED[active]

  useLanding(feedRef)

  const enterFull = useCallback(() => {
    byKeyboard.current = fullButton.current?.matches(":focus-visible") ?? false
    setPanel(null)
    setFull(true)
  }, [])
  const leaveFull = useCallback(() => setFull(false), [])
  useFullscreen(full, leaveFull)
  useHeld(full, feedRef)
  // The button that opened it is out of reach meanwhile, so whoever pressed it
  // by keyboard is taken to the one that closes it, and back.
  useEffect(() => {
    if (byKeyboard.current) (full ? closeButton : fullButton).current?.focus()
  }, [full])

  // Building effects while someone is browsing is what made the Archive stutter,
  // so while it is open only the one they choose is built, by `mount`.
  const [mounted, mount] = useMounted({ active, count: FEED.length, feed: feedRef, drawn, held: archiveOpen, warm })

  // A three.js screen needs its code downloaded before it can draw. Start that
  // for the screen we open on alongside the GPU, and for its neighbours once
  // this one is up.
  const up = drawn.has(active)
  useEffect(() => {
    for (const i of up ? [active + 1, active + 2, active - 1] : [active]) FEED[i]?.create.preload?.()
  }, [active, up])

  useEffect(() => {
    acquireGpu().then(setStatus)
  }, [])

  // A driver reset or a GPU switch kills the canvas. Nothing here can repair
  // that, so the page stops claiming to be live and asks for a reload.
  useEffect(() => onGpuLost(setStatus), [])

  // Reduced motion: render for a couple of seconds so the screen is not black,
  // then freeze. A WebGPU canvas keeps its last presented frame.
  useEffect(() => {
    if (!prefersReducedMotion()) return
    const id = window.setTimeout(() => setRunning(false), 2600)
    return () => window.clearTimeout(id)
  }, [])

  // Land on the screen the URL names, without animating there.
  useEffect(() => {
    sections.current[initial]?.scrollIntoView({ behavior: "instant" })
  }, [initial])

  // Whichever screen is mostly in view is the active one.
  useEffect(() => {
    const root = feedRef.current
    if (!root) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          const i = Number((entry.target as HTMLElement).dataset.index)
          setActive(i)
          if (i !== 0) setScrolled(true)
        }
      },
      { root, threshold: 0.6 }
    )
    for (const el of sections.current) if (el) io.observe(el)
    return () => io.disconnect()
  }, [])

  // The address bar follows the feed. Scrolling replaces rather than pushes:
  // twenty screens of scrolling should not be twenty presses of Back.
  useEffect(() => {
    const path = pathFor(active)
    if (window.location.pathname !== path) window.history.replaceState(null, "", path)
    document.title = active === 0 ? BASE_TITLE : `${effect.name} | Afterimage`
  }, [active, effect.name])

  // Where the feed was last sent, and when.
  const sent = useRef({ to: initial, at: Number.NEGATIVE_INFINITY })
  const goTo = useCallback((index: number, smooth = true) => {
    const i = Math.max(0, Math.min(FEED.length - 1, index))
    sent.current = { to: i, at: performance.now() }
    sections.current[i]?.scrollIntoView({
      behavior: smooth && !prefersReducedMotion() ? "smooth" : "instant",
    })
  }, [])

  /** One screen on or back. Pressed again on the way there, it counts from where the feed is going. */
  const step = useCallback(
    (by: 1 | -1) => goTo((performance.now() - sent.current.at < STEP_MS ? sent.current.to : active) + by),
    [active, goTo]
  )

  /** What lies over the picture on the current screen: its title and the controls. */
  const overlay = useCallback(
    () => [sections.current[active]?.querySelector("[data-title]") ?? null, chromeRef.current],
    [active]
  )

  /**
   * Into the Archive. The wall takes over the live screen's last frame and
   * shrinks that into its tile, so there is never another picture to swap to.
   * If the frame cannot be had, a view transition blends into the tile's own
   * picture instead, and with reduced motion it just cuts.
   */
  const openArchive = useCallback(() => {
    setArchiveVisit((v) => v + 1)
    const section = sections.current[active]
    const canvas = section?.querySelector("canvas")
    const photo = canvas && !prefersReducedMotion() && wallFor(WALL_ITEMS) ? photograph(canvas) : null
    if (section && photo) {
      // At once: the feed has to stop on the very frame that was copied.
      flushSync(() => {
        setLeft({ photo, screen: frameOf(section) })
        setArchiveOpen(true)
      })
      fadeCopies(copies.current, overlay(), false)
      return
    }
    setLeft(null)
    if (!canTransition() || !section) {
      setArchiveOpen(true)
      return
    }
    section.style.viewTransitionName = CARD_TRANSITION
    const t = document.startViewTransition(() => {
      section.style.viewTransitionName = ""
      flushSync(() => setArchiveOpen(true))
    })
    t.finished.finally(() => {
      section.style.viewTransitionName = ""
    })
  }, [active, overlay])

  const openFromArchive = useCallback(
    (index: number) => {
      const land = () => {
        flushSync(() => {
          setArchiveOpen(false)
          setActive(index)
        })
        goTo(index, false)
      }
      // Its screen mounts behind the sheet and draws a frame, so the tile
      // morphs straight into the live picture rather than into a still of it.
      mount(index)
      if (!canTransition()) {
        land()
        return
      }
      // The new picture is the live canvas, so it needs a frame first. The tile
      // is already coming forward while that happens. Rendering pauses inside a
      // view transition's update, so the wait has to come before it starts.
      void until(() => drawnNow.current.has(index), 900).then(() => {
        const section = sections.current[index]
        // Not drawn by now is a heavy scene on a slow phone. Go anyway: a blur
        // of its picture stands in, and it fades up from that.
        document
          .startViewTransition(() => {
            land()
            if (section) section.style.viewTransitionName = CARD_TRANSITION
          })
          .finished.finally(() => {
            if (section) section.style.viewTransitionName = ""
          })
      })
    },
    [goTo, mount]
  )

  /** The way back out: the same tile grows until it is the screen again. */
  const leaveArchive = useCallback(
    (grid: GridHandle | null) => {
      const section = sections.current[active]
      const flown = section && grid?.leave(active, frameOf(section), () => flushSync(() => setArchiveOpen(false)))
      if (!flown) return false
      fadeCopies(copies.current, overlay(), true)
      return true
    },
    [active, overlay]
  )

  /** Closing goes back to the screen you came from, out of its tile if that is in view. */
  const closeArchive = useCallback(
    (fromTile: boolean) => {
      const section = sections.current[active]
      if (!canTransition() || !section) {
        setArchiveOpen(false)
        return
      }
      document
        .startViewTransition(() => {
          flushSync(() => setArchiveOpen(false))
          if (fromTile) section.style.viewTransitionName = CARD_TRANSITION
        })
        .finished.finally(() => {
          section.style.viewTransitionName = ""
        })
    },
    [active]
  )

  const controls = useMemo(() => {
    const base: Record<string, number> = {}
    for (const c of effect.controls) base[c.key] = c.value
    if (effect.sound) base.muted = muted ? 1 : 0
    return { ...base, ...(tweaks[effect.id] ?? {}) }
  }, [effect, tweaks, muted])

  const setControl = useCallback(
    (id: string, key: string, value: number) =>
      setTweaks((prev) => ({ ...prev, [id]: { ...(prev[id] ?? {}), [key]: value } })),
    []
  )

  const modalOpen = archiveOpen || aboutOpen

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return
      // A dialog owns the keyboard while it is open; Escape closes it natively.
      if (modalOpen) return
      const target = ev.target as HTMLElement | null
      // Sliders keep their own keys.
      if (target?.closest("input, textarea, select")) return
      const key = ev.key.toLowerCase()
      const by = ev.key === "ArrowDown" || key === "j" ? 1 : ev.key === "ArrowUp" || key === "k" ? -1 : 0
      if (by) {
        ev.preventDefault()
        // Held down, a key goes one screen at a time.
        if (ev.repeat) goTo(active + by)
        else step(by)
      } else if (ev.key === " " && !target?.closest("button, a")) {
        ev.preventDefault()
        setRunning((r) => !r)
      } else if (key === "m") setMuted((v) => !v)
      else if (key === "f") {
        if (full) leaveFull()
        else if (!ev.repeat) enterFull()
      } else if (full) {
        // Only where the browser is not in fullscreen itself; there Escape is its own.
        if (ev.key === "Escape") leaveFull()
      } else if (key === "t") togglePanel("tune")
      else if (key === "i") togglePanel("info")
      else if (key === "a" || ev.key === "/") {
        ev.preventDefault()
        openArchive()
      }
      else if (ev.key === "?") setAboutOpen(true)
      else if (ev.key === "Escape") setPanel(null)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [active, enterFull, full, goTo, leaveFull, modalOpen, openArchive, step, togglePanel])

  if (status.state === "unsupported") return <Unsupported reason={status.reason} />

  return (
    <>
      <main
        aria-label="Experiments, newest first"
        // A drag on the feed steers the effect; it should never select the title.
        className="feed select-none"
        data-held={full ? "" : undefined}
        ref={feedRef}
      >
        {FEED.map((e, i) => (
          <Screen
            active={i === active}
            controls={i === active ? controls : undefined}
            effect={e}
            index={i}
            key={e.id}
            // Only the screen in view and a few round it hold a canvas, so a
            // year of daily effects never means a year of GPU surfaces.
            live={mounted.has(i)}
            near={Math.abs(i - active) <= 2}
            onDrawn={onDrawn}
            ref={(el) => {
              sections.current[i] = el
            }}
            // The Archive covers the whole screen, so the feed rests under it.
            running={running && !archiveOpen}
            showCopy={!full}
            yieldCopy={panel !== null}
          />
        ))}
      </main>

      {/* ── Chrome: thin edges over the picture ─────────────────────────── */}
      <div
        ref={chromeRef}
        className={cn(
          "pointer-events-none fixed inset-0 z-10 select-none transition-opacity duration-300",
          full ? "opacity-0" : "opacity-100"
        )}
        inert={full}
      >
        <header className="flex items-start justify-between gap-4 p-4 sm:p-6">
          <a
            className="pointer-events-auto flex h-10 items-center gap-2.5 rounded-full border border-line bg-glass pr-4 pl-3.5 backdrop-blur-md"
            href="/"
            onClick={(ev) => {
              if (isModifiedClick(ev)) return
              ev.preventDefault()
              goTo(0)
            }}
          >
            <Mark />
            <span className="font-medium text-sm tracking-tight">Afterimage</span>
          </a>
          <nav className="pointer-events-auto flex items-center gap-1 max-[24rem]:gap-0 rounded-full border border-line bg-glass p-1 backdrop-blur-md">
            <TextButton
              onClick={openArchive}
              onFocus={() => warmArchive(WALL_ITEMS, active)}
              onPointerEnter={() => warmArchive(WALL_ITEMS, active)}
            >
              Archive <span className="text-fg/45">{FEED.length}</span>
            </TextButton>
            <TextButton onClick={() => setAboutOpen(true)}>About</TextButton>
          </nav>
        </header>

        <Rail active={active} onGo={goTo} />

        <div className="absolute inset-x-4 bottom-4 flex flex-col items-end gap-2 sm:inset-x-6 sm:bottom-6">
          {panel === "info" ? <InfoPanel effect={effect} /> : null}
          {panel === "tune" ? (
            <TunePanel
              controls={controls}
              effect={effect}
              onChange={(key, value) => setControl(effect.id, key, value)}
              onReset={() => setTweaks((prev) => ({ ...prev, [effect.id]: {} }))}
            />
          ) : null}
          {/* On a phone the two stand in the corners, the arrows by the left thumb. */}
          <div className="flex w-full justify-between gap-2 sm:justify-end">
            <Arrows active={active} nudge={!scrolled} onStep={step} />
            <div className="pointer-events-auto flex items-center gap-1 max-[24rem]:gap-0 rounded-full border border-line bg-glass p-1 backdrop-blur-md">
              <PillButton
                aria-expanded={panel === "tune"}
                onClick={() => togglePanel("tune")}
                pressed={panel === "tune"}
              >
                Tune
              </PillButton>
              <PillButton
                aria-expanded={panel === "info"}
                onClick={() => togglePanel("info")}
                pressed={panel === "info"}
              >
                Info
              </PillButton>
              {effect.sound ? (
                <PillButton
                  aria-label={muted ? "Sound off" : "Sound on"}
                  aria-pressed={!muted}
                  onClick={() => setMuted((v) => !v)}
                  title={muted ? "Sound off (M)" : "Sound on (M)"}
                >
                  {muted ? <MutedIcon /> : <SoundIcon />}
                </PillButton>
              ) : null}
              <PillButton
                aria-label={running ? "Pause" : "Play"}
                onClick={() => setRunning((r) => !r)}
              >
                {running ? <PauseIcon /> : <PlayIcon />}
              </PillButton>
              <PillButton aria-label="Fullscreen" onClick={enterFull} ref={fullButton} title="Fullscreen (F)">
                <FullscreenIcon />
              </PillButton>
            </div>
          </div>
        </div>      </div>

      {full ? (
        <button
          aria-label="Close fullscreen"
          className="settle fixed top-4 right-4 z-20 grid size-11 place-items-center rounded-full border border-line text-fg backdrop-blur-md sm:top-6 sm:right-6"
          onClick={leaveFull}
          ref={closeButton}
          title="Close fullscreen (F)"
          type="button"
        >
          <CloseIcon />
        </button>
      ) : null}

      <ArchiveSheet
        active={active}
        copies={copies}
        key={archiveVisit}
        left={left}
        onLeave={leaveArchive}
        onClose={closeArchive}
        onGo={openFromArchive}
        open={archiveOpen}
      />
      <About onClose={() => setAboutOpen(false)} open={aboutOpen} />

      {status.state === "lost" ? (
        <div className="meta fixed inset-x-0 top-0 z-30 bg-alert px-4 py-2 text-center text-bg">
          GPU connection lost.{" "}
          <button className="underline" onClick={() => window.location.reload()} type="button">
            Reload
          </button>
        </div>
      ) : null}
    </>
  )
}

/* ── One screen of the feed ───────────────────────────────────────────── */

function Screen({
  effect,
  index,
  onDrawn,
  active,
  live,
  near,
  running,
  controls,
  showCopy,
  yieldCopy,
  ref,
}: {
  effect: HeroEffect
  index: number
  active: boolean
  /** Holds a canvas. */
  live: boolean
  /** In view, or not far from it. */
  near: boolean
  running: boolean
  controls: Readonly<Record<string, number>> | undefined
  showCopy: boolean
  /** A card is open. On a narrow screen it would cut through the title, so the title steps aside. */
  yieldCopy: boolean
  /** Reports whether this screen's canvas holds a drawn frame. */
  onDrawn: (index: number, drawn: boolean) => void
  ref: React.Ref<HTMLElement>
}) {
  // A canvas that goes away takes its frame with it.
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!live) onDrawn(index, false)
  }, [live, index, onDrawn])
  if (!live && ready) setReady(false)

  return (
    <section
      aria-label={effect.name}
      className="relative h-dvh snap-start snap-always overflow-hidden"
      data-index={index}
      ref={ref}
    >
      {live ? (
        <ShaderView
          audible={active}
          className="absolute inset-0 size-full"
          controls={controls}
          effect={effect}
          // Neighbours run too, but only while some of them is on screen: the
          // view's own observer stops them the moment they are fully off.
          enabled={running}
          // 60 is plenty for every effect here. Uncapped, a 120 or 144Hz
          // display doubles the GPU load for nothing, and a GPU pinned at full
          // tilt is what makes some laptops hiss (coil whine).
          fps={60}
          maxDpr={effect.maxDpr ?? 1.5}
          onReady={() => {
            onDrawn(index, true)
            setReady(true)
          }}
          quality={1}
          rootMargin="0px"
        />
      ) : (
        // Far from view: a quiet stand-in in the effect's own colour.
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background: `radial-gradient(80% 60% at 60% 40%, color-mix(in srgb, ${effect.accent} 22%, transparent), transparent 70%)`,
          }}
        />
      )}

      {live || near ? (
        // A blur of its picture stands in until it has drawn. Fading out is for
        // whoever is watching; behind the Archive's transition it must be gone at once.
        // Contained, or that transition measures the blur spilling past the screen.
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 overflow-clip contain-strict",
            active && "transition-opacity duration-300",
            ready ? "opacity-0" : "opacity-100"
          )}
        >
          <img alt="" className="stand-in" src={thumbUrl(effect.id)} />
        </div>
      ) : null}

      {/* Only the name sits on the picture. The number, date, category and
          tagline live in the Archive and behind Info, so no gradient has to
          darken the frame to carry small type over it. */}
      <div
        className={cn(
          "pointer-events-none absolute inset-x-0 bottom-0 p-4 pb-20 transition-[opacity,translate] duration-700 ease-out-quint sm:p-6 sm:pb-24 lg:pb-6",
          showCopy && active ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0",
          yieldCopy && "max-lg:opacity-0"
        )}
        data-title
      >
        <h1 className="legible max-w-[14ch] font-medium text-display leading-display tracking-display [text-wrap:balance]">
          {effect.name}
        </h1>
      </div>
    </section>
  )
}

/* ── Navigation ───────────────────────────────────────────────────────── */

/**
 * One tick per effect down the right edge, newest at the top. The ticks share
 * a capped height, so the rail stays the same size as the run grows.
 */
function Rail({ active, onGo }: { active: number; onGo: (i: number) => void }) {
  return (
    <nav
      aria-label="Jump to an experiment"
      className="pointer-events-auto absolute top-1/2 right-0 hidden max-h-[56dvh] -translate-y-1/2 flex-col items-end pr-3 sm:flex sm:pr-5"
      style={{ height: `${FEED.length * 18}px` }}
    >
      {FEED.map((e, i) => {
        const current = i === active
        return (
          <button
            aria-current={current ? "true" : undefined}
            aria-label={`${numberOf(e)} ${e.name}`}
            className="group relative flex min-h-0 flex-1 items-center justify-end pl-4"
            key={e.id}
            onClick={() => onGo(i)}
            type="button"
          >
            <span className="legible meta pointer-events-none absolute right-full mr-1 whitespace-nowrap text-fg opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              {numberOf(e)} {e.name}
            </span>
            <span
              className={cn(
                // The halo keeps a one-pixel tick visible on a pale frame.
                "block h-px shadow-[0_0_3px_1px_rgb(0_0_0/0.55)] transition-all duration-300",
                current ? "w-6" : "w-2.5 bg-fg/55 group-hover:w-4 group-hover:bg-fg"
              )}
              style={current ? { background: e.accent } : undefined}
            />
          </button>
        )
      })}
    </nav>
  )
}

/**
 * One screen up or down, for whoever has not found out that the feed scrolls.
 * Until it has moved once, the way on dips now and then.
 */
function Arrows({ active, nudge, onStep }: { active: number; nudge: boolean; onStep: (by: 1 | -1) => void }) {
  return (
    <nav
      aria-label="Previous and next"
      className="pointer-events-auto flex items-center gap-1 max-[24rem]:gap-0 rounded-full border border-line bg-glass p-1 backdrop-blur-md"
    >
      {([-1, 1] as const).map((by) => {
        const next = by === 1
        // Not `disabled`, which would drop the keyboard's place on arriving at the end.
        const end = active === (next ? FEED.length - 1 : 0)
        return (
          <PillButton
            aria-disabled={end || undefined}
            aria-label={next ? "Next" : "Previous"}
            className={end ? "pointer-events-none opacity-35" : undefined}
            key={by}
            onClick={() => onStep(by)}
            title={next ? "Next (↓)" : "Previous (↑)"}
          >
            <svg
              aria-hidden
              className={cn("size-3.5", next && nudge && "nudge")}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.25"
              viewBox="0 0 14 14"
            >
              <path d={next ? "M7 1.5v11M2.5 8 7 12.5 11.5 8" : "M7 12.5v-11M2.5 6 7 1.5 11.5 6"} />
            </svg>
          </PillButton>
        )
      })}
    </nav>
  )
}

/* ── Info ─────────────────────────────────────────────────────────────── */

/** What this is and what your hand does to it, beside the picture so you can try it as you read. */
function InfoPanel({ effect }: { effect: HeroEffect }) {
  return (
    <section
      aria-label={`About ${effect.name}`}
      className="pointer-events-auto grid w-[min(20rem,calc(100vw-2rem))] gap-3 rounded-2xl border border-line bg-glass p-4 backdrop-blur-md"
    >
      <h2 className="-mb-1 font-medium text-2xl leading-none tracking-tight lg:hidden">{effect.name}</h2>
      <p className="text-base text-fg leading-snug">{effect.summary}</p>
      <p className="meta flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-dim">
        <span>
          <span className="tabular-nums">No. {numberOf(effect)}</span>
          {effect.published ? `, ${formatDate(effect.published)}` : ""}
        </span>
        <InlineLink href={`${REPO}/tree/main/${effect.source}`}>Source</InlineLink>
      </p>
    </section>
  )
}

/* ── Controls ─────────────────────────────────────────────────────────── */

function TunePanel({
  effect,
  controls,
  onChange,
  onReset,
}: {
  effect: HeroEffect
  controls: Readonly<Record<string, number>>
  onChange: (key: string, value: number) => void
  onReset: () => void
}) {
  return (
    <div className="pointer-events-auto grid w-[min(18rem,calc(100vw-2rem))] gap-3 rounded-2xl border border-line bg-glass p-4 backdrop-blur-md">
      {effect.controls.map((c) => {
        const value = controls[c.key]
        return (
          <Slider
            className="grid gap-1"
            key={c.key}
            max={c.max}
            min={c.min}
            onValueChange={(v) => onChange(c.key, v)}
            step={c.step}
            value={value}
          >
            <span className="meta flex justify-between text-dim">
              <span id={`tune-${c.key}`}>{c.label}</span>
              <span className="text-fg tabular-nums">{value.toFixed(c.step < 0.01 ? 3 : 2)}</span>
            </span>
            <SliderControl className="flex h-[18px] cursor-pointer items-center">
              <SliderTrack className="h-px w-full bg-line">
                <SliderIndicator className="bg-fg" />
                <SliderThumb
                  aria-labelledby={`tune-${c.key}`}
                  className="size-2.5 bg-fg outline-offset-2 has-[:focus-visible]:outline has-[:focus-visible]:outline-1 has-[:focus-visible]:outline-fg"
                />
              </SliderTrack>
            </SliderControl>
          </Slider>
        )
      })}
      <button
        className="meta justify-self-start text-faint transition-colors hover:text-fg"
        onClick={onReset}
        type="button"
      >
        Reset
      </button>
    </div>
  )
}

function PillButton({
  pressed,
  className,
  ...props
}: React.ComponentProps<"button"> & { pressed?: boolean }) {
  return (
    <button
      className={cn(
        "meta flex h-8 min-w-8 items-center justify-center rounded-full px-3 transition-colors max-[24rem]:px-2",
        pressed ? "bg-fg text-bg" : "text-fg/80 hover:bg-fg/10 hover:text-fg",
        className
      )}
      type="button"
      {...props}
    />
  )
}

function TextButton(props: React.ComponentProps<"button">) {
  return (
    <button
      className="meta flex h-8 items-center gap-1.5 rounded-full px-3 max-[24rem]:px-2 text-fg/80 transition-colors hover:bg-fg/10 hover:text-fg"
      type="button"
      {...props}
    />
  )
}

/* ── Sheets ───────────────────────────────────────────────────────────── */

/**
 * A native modal <dialog>: focus trapping, Escape and the top layer for free.
 * Clicking the empty sheet outside its content closes it too.
 */
function Sheet({
  open,
  onClose,
  label,
  wide = false,
  children,
}: {
  open: boolean
  onClose: () => void
  label: string
  /** Edge to edge, on solid ground, instead of a reading column over the blurred picture. */
  wide?: boolean
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  // A layout effect, so a view transition's flushSync sees the dialog open or shut.
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal()
      // React handles autoFocus itself on mount, before the dialog opens, and
      // showModal then moves focus to the first button. Ask again afterwards.
      d.querySelector<HTMLElement>("[data-autofocus]")?.focus()
    }
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      aria-label={label}
      className={cn("sheet", wide && "animate-none! bg-bg backdrop-blur-none")}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose()
      }}
      // Escape goes the way the Close button goes, with its transition.
      onCancel={(ev) => {
        ev.preventDefault()
        onClose()
      }}
      onClose={() => {
        if (open) onClose()
      }}
      ref={ref}
    >
      {open ? (
        <div className={cn("relative mx-auto flex h-full flex-col", !wide && "max-w-5xl")}>
          <button
            className={cn(
              "absolute top-4 right-4 z-10 h-11 rounded-full border border-line bg-bg px-4 text-dim text-sm transition-colors hover:border-fg/40 hover:text-fg sm:top-6 sm:right-6",
              wide && "over-wall"
            )}
            onClick={onClose}
            type="button"
          >
            Close
          </button>
          {children}
        </div>
      ) : null}
    </dialog>
  )
}

/** Everything a search can match an effect on: its words and its techniques. */
const haystack = (e: HeroEffect) =>
  [
    numberOf(e),
    e.name,
    e.category,
    e.tagline,
    e.published ?? "",
    ...e.techniques,
  ]
    .join(" ")
    .toLowerCase()

const HAYSTACKS = new Map(FEED.map((e) => [e, haystack(e)]))

const WALL_ITEMS = FEED.map((e) => ({ id: e.id, name: e.name, number: numberOf(e), accent: e.accent }))

const everything: readonly GridItem[] = FEED.map((e, i) => ({
  effect: e,
  index: i,
  href: pathFor(i),
}))

/** Fingers have no hover, and a focused search box would bring up the keyboard over the wall. */
const hasMouse = () => window.matchMedia("(hover: hover) and (pointer: fine)").matches

/** The arrows walk the wall. Left and right belong to the caret once there is text to edit. */
const STEPS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  PageUp: [0, -3],
  PageDown: [0, 3],
}

/**
 * Every experiment, newest first, on one curved wall (see ArchiveGrid). A
 * search over names, categories, taglines and techniques rehangs it: every word
 * typed has to match somewhere, so "fluid pointer" narrows rather than widens.
 * The arrow keys walk the wall from the search box, and Enter opens the tile
 * they are on.
 */
function ArchiveSheet({
  open,
  left,
  copies,
  onLeave,
  onClose,
  onGo,
  active,
}: {
  open: boolean
  /** The live frame the Archive was opened over, and where it was on the page. */
  left: { photo: HTMLCanvasElement; screen: Rect } | null
  /** Holds copies of the page's interface while it fades. */
  copies: React.Ref<HTMLDivElement>
  /** Fly back to that screen, if the wall still holds it. */
  onLeave: (grid: GridHandle | null) => boolean
  /** Whether the current effect's own tile is standing by to be grown out of. */
  onClose: (fromTile: boolean) => void
  onGo: (i: number) => void
  active: number
}) {
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(active)
  const grid = useRef<GridHandle>(null)

  const results = useMemo<readonly GridItem[]>(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return everything
    return everything.filter(({ effect }) => {
      const hay = HAYSTACKS.get(effect) ?? ""
      return words.every((w) => hay.includes(w))
    })
  }, [query])

  const current = results[Math.min(selected, results.length - 1)]?.effect

  const leaving = useRef(false)
  const over = useRef<HTMLDivElement>(null)
  const close = () => {
    if (leaving.current) return
    if (onLeave(grid.current)) {
      leaving.current = true
      const sheet = over.current?.closest("dialog")
      for (const el of sheet?.querySelectorAll(".over-wall") ?? [])
        el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" })
    } else onClose(grid.current?.present(active) ?? false)
  }

  return (
    <Sheet label="Archive" onClose={close} open={open} wide>
      {/* The keys work wherever focus is, in the search box or on a tile. */}
      <div
        className="absolute inset-0"
        ref={over}
        onKeyDown={(ev) => {
          if (ev.metaKey || ev.ctrlKey || ev.altKey) return
          const step = STEPS[ev.key]
          if (ev.key === "Enter") {
            ev.preventDefault()
            grid.current?.open()
          } else if (step && !(query && step[0] !== 0)) {
            ev.preventDefault()
            grid.current?.move(...step)
          }
        }}
      >
        <ArchiveGrid
          all={WALL_ITEMS}
          arriving={canTransition()}
          initial={active}
          items={results}
          onHome={close}
          onIntent={(i) => FEED[i].create.preload?.()}
          onOpen={onGo}
          onSelect={setSelected}
          photo={left?.photo ?? null}
          ref={grid}
          screen={left?.screen ?? null}
        />

        <div aria-hidden className="over-wall pointer-events-none absolute inset-x-0 top-0 h-32 bg-linear-to-b from-bg/90 to-transparent" />
        <div className="over-wall pointer-events-none absolute inset-x-0 top-0 px-4 pt-4 pr-24 sm:px-6 sm:pt-6 sm:pr-28">
          <label className="pointer-events-auto flex max-w-md items-center gap-3 h-11 rounded-full border border-line bg-bg/85 pr-4 pl-4 backdrop-blur-xl focus-within:border-fg/50">
            <span className="sr-only">Search the archive</span>
            <svg aria-hidden className="size-4 shrink-0 text-faint" fill="none" stroke="currentColor" viewBox="0 0 16 16">
              <circle cx="7" cy="7" r="5" />
              <path d="m11 11 4 4" />
            </svg>
            <input
              autoComplete="off"
              // Focused when the sheet opens, so typing searches at once.
              data-autofocus={hasMouse() ? "" : undefined}
              className="w-full bg-transparent text-base outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
              onChange={(ev) => setQuery(ev.target.value)}
              placeholder={hasMouse() ? "Search by name, mood or technique" : "Name or mood"}
              spellCheck={false}
              type="search"
              value={query}
            />
            {query ? (
              <button className="meta shrink-0 translate-y-px text-dim leading-none hover:text-fg" onClick={() => setQuery("")} type="button">
                Clear
              </button>
            ) : null}
            <span className="meta shrink-0 translate-y-px text-faint leading-none tabular-nums">
              {results.length}/{FEED.length}
            </span>
          </label>
        </div>

        {current ? (
          // Fingers get the names under the tiles; there is no hover to describe.
          <div className="over-wall pointer-events-none absolute inset-x-0 bottom-0 hidden items-end justify-between gap-6 bg-linear-to-t from-bg from-20% via-bg/90 via-55% to-transparent px-6 pt-20 pb-6 [@media(hover:hover)]:flex">
            <p className="min-w-0 max-w-3xl" key={current.id}>
              <span className="block font-medium text-3xl leading-none tracking-tight">{current.name}</span>
              <span className="mt-2 line-clamp-1 block text-dim text-sm">{current.tagline}</span>
            </p>
            <p className="meta shrink-0 text-right text-faint">
              <span style={{ color: current.accent }}>No. {numberOf(current)}</span>
              {"  ·  "}
              {current.published ? formatDate(current.published) : current.category}
            </p>
          </div>
        ) : (
          <p className="absolute inset-x-0 top-1/2 px-6 text-center text-dim">
            Nothing matches “{query}”.{" "}
            <button className="text-fg underline underline-offset-4" onClick={() => setQuery("")} type="button">
              Clear the search
            </button>
          </p>
        )}
        <div aria-hidden className="pointer-events-none absolute inset-0" inert ref={copies} />
      </div>
    </Sheet>
  )
}

function InlineLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      className="text-fg underline decoration-line underline-offset-4 transition-colors hover:decoration-fg"
      href={href}
      rel="noreferrer"
      target="_blank"
    >
      {children}
    </a>
  )
}

const KEYS: ReadonlyArray<readonly [string, string]> = [
  ["Next / previous", "↓ ↑  or  J K"],
  ["Info", "I"],
  ["Tune", "T"],
  ["Sound on / off", "M"],
  ["Archive and search", "A  or  /"],
  ["Pause", "Space"],
  ["Fullscreen", "F"],
  ["This page", "?"],
]

function About({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Keys for a keyboard, the flick for fingers.
  const mouse = hasMouse()
  return (
    <Sheet label="About Afterimage" onClose={onClose} open={open}>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-7 pb-16 sm:px-6 sm:pt-9">
        <p className="text-dim text-sm">About</p>
        <h2 className="mt-4 max-w-3xl text-balance font-medium text-4xl tracking-tighter sm:text-6xl">
          Live pictures you can touch.
        </h2>
        <p className="mt-6 max-w-2xl text-dim text-lg leading-relaxed">
          Drag them, hold them, or just move across them. Each one is drawn live in your browser,
          not played back as video, and a few make sound once you press. A new one lands most
          days, and all {FEED.length} are in the Archive.
        </p>
        {mouse ? null : (
          <p className="mt-4 max-w-2xl text-dim leading-relaxed">
            A quick flick up or down moves to the next picture. Fullscreen holds the page still, so
            every touch goes to the picture.
          </p>
        )}
        <p className="mt-4 max-w-2xl text-dim leading-relaxed">
          Made by <InlineLink href="https://thebuilder.dk">thebuilder</InlineLink> with{" "}
          <InlineLink href="https://vgpu.sh">vgpu</InlineLink> and{" "}
          <InlineLink href="https://threejs.org">three.js</InlineLink>. The code is{" "}
          <InlineLink href={REPO}>on GitHub</InlineLink>, with{" "}
          <InlineLink href={`${REPO}/tree/main/docs/effects`}>notes on every picture</InlineLink>.
        </p>

        {mouse ? (
          <>
            <h3 className="mt-14 font-medium text-base">Keyboard</h3>
            <dl className="mt-3 grid max-w-md">
              {KEYS.map(([label, keys]) => (
                <div className="flex justify-between border-line border-t py-2.5 text-sm" key={label}>
                  <dt className="text-dim">{label}</dt>
                  <dd className="text-fg">{keys}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : null}
      </div>
    </Sheet>
  )
}

/* ── Small pieces ─────────────────────────────────────────────────────── */

/** The mark: a lit square and the faint ghost it leaves behind. */
function Mark() {
  return (
    <span aria-hidden className="relative block size-3.5">
      <span className="absolute right-0 bottom-0 size-2.5 bg-fg/30" />
      <span className="absolute top-0 left-0 size-2.5 bg-fg" />
    </span>
  )
}

const PauseIcon = () => (
  <svg aria-hidden className="size-3" fill="currentColor" viewBox="0 0 12 12">
    <rect height="10" width="3" x="2" y="1" />
    <rect height="10" width="3" x="7" y="1" />
  </svg>
)

const PlayIcon = () => (
  <svg aria-hidden className="size-3" fill="currentColor" viewBox="0 0 12 12">
    <path d="M2.5 1v10l8.5-5z" />
  </svg>
)

const SoundIcon = () => (
  <svg aria-hidden className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 14 14">
    <path d="M1.5 5h2.5l3.5-3v10l-3.5-3H1.5z" fill="currentColor" stroke="none" />
    <path d="M9.5 4.5a3.5 3.5 0 0 1 0 5M11 2.5a6 6 0 0 1 0 9" />
  </svg>
)

const MutedIcon = () => (
  <svg aria-hidden className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 14 14">
    <path d="M1.5 5h2.5l3.5-3v10l-3.5-3H1.5z" fill="currentColor" stroke="none" />
    <path d="M9.5 5l3.5 4M13 5l-3.5 4" />
  </svg>
)

const FullscreenIcon = () => (
  <svg aria-hidden className="size-3.5" fill="none" stroke="currentColor" viewBox="0 0 14 14">
    <path d="M1 1h4M1 1v4M13 1H9M13 1v4M1 13h4M1 13V9M13 13H9M13 13V9" />
  </svg>
)

const CloseIcon = () => (
  <svg aria-hidden className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.25" viewBox="0 0 14 14">
    <path d="M1.5 1.5l11 11M12.5 1.5l-11 11" />
  </svg>
)

function Unsupported({ reason }: { reason: string }) {
  return (
    <div className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-lg">
        <p className="meta text-alert">Device check failed</p>
        <h1 className="mt-4 font-medium text-4xl tracking-tighter">This needs WebGPU</h1>
        <p className="mt-4 text-dim leading-relaxed">
          Everything here is rendered live on the GPU. Chrome or Edge 113+, or Safari 26, on a
          machine with a supported GPU will run it.
        </p>
        <pre className="mt-6 overflow-x-auto border border-line p-3 font-mono text-alert text-xs">
          {reason}
        </pre>
      </div>
    </div>
  )
}

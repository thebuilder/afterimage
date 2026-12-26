/**
 * Long work in short slices.
 *
 * Building a scene takes hundreds of milliseconds of plain JavaScript, and
 * while it runs nothing else on the page can: no frame, no scroll, no tap. So
 * the builders call `await breathe()` between their steps and inside their
 * longest loops. It costs nothing until a slice is used up; then it hands the
 * page back for a moment.
 */

/** A piece of work, and whether somebody is looking at the screen it is for. */
interface Job {
  readonly watched: () => boolean
  /** No longer wanted. It is not woken again, and ends where it stands. */
  readonly dropped: () => boolean
}

/** A slice when nothing on screen is moving. Long enough to get on, short enough for a tap. */
const IDLE_SLICE_MS = 10
/** What a frame gives up at the least, when its effect has used it all. */
const LEAST_MS = 4
/** Kept back at the end of a frame, since no step ends exactly on time. */
const SPARE_MS = 3

let until = 0
let current: Job | null = null
let drawing: () => boolean = () => false

/**
 * Told by the stage how to see whether an effect is on screen and moving. If
 * one is, background work gets what each frame has left after drawing, instead
 * of every moment it can get.
 */
export function yieldToFrames(isDrawing: () => boolean) {
  drawing = isDrawing
}

interface Waiting {
  readonly job: Job | null
  readonly go: () => void
}
const queue: Waiting[] = []
let pumping = false

const { port1, port2 } = new MessageChannel()
port1.onmessage = () => pump()

/** One builder at a time, and first the one somebody is waiting for. */
function pump() {
  // The last turn is over. Kept, its job would be taken for that of whoever asks
  // next, and when that screen is let go their work would be dropped with it.
  current = null
  if (performance.now() >= until) {
    pumping = false
    schedule()
    return
  }
  for (let i = queue.length - 1; i >= 0; i--) if (queue[i].job?.dropped()) queue.splice(i, 1)
  const watched = queue.findIndex((w) => w.job?.watched())
  const [next] = queue.splice(Math.max(0, watched), 1)
  if (!next) {
    pumping = false
    return
  }
  current = next.job
  next.go()
  // After whatever that sets off, without the 4ms floor of a timer.
  port2.postMessage(0)
}

const USUAL_MS = 1000 / 60
/** How long a frame lasts here: 16ms, 8 on a fast display, 33 on a phone saving power. */
let frameMs = USUAL_MS
let lastFrame = 0
let slowFrames = 0

function clock(now: number) {
  const passed = now - lastFrame
  lastFrame = now
  if (passed > 4 && passed < 25) {
    slowFrames = 0
    frameMs = Math.min(USUAL_MS, frameMs + (passed - frameMs) * 0.2)
  } else if (passed >= 25 && passed < 40 && ++slowFrames >= 12) {
    // Not one frame that came late: this is the pace here.
    frameMs = USUAL_MS * 2
  }
}

function schedule() {
  if (pumping || queue.length === 0) return
  pumping = true
  let begun = false
  const open = (end: number) => {
    if (begun) return
    begun = true
    until = Math.max(end, performance.now() + LEAST_MS)
    port2.postMessage(0)
  }
  if (!drawing()) {
    open(performance.now() + IDLE_SLICE_MS)
    return
  }
  requestAnimationFrame((now) => {
    clock(now)
    open(now + frameMs - SPARE_MS)
  })
  // A hidden tab has no frames to wait for.
  window.setTimeout(() => open(0), 60)
}

const turn = (job: Job | null) =>
  new Promise<void>((resolve) => {
    queue.push({ job, go: resolve })
    schedule()
  })

/** Let the page have a turn, if this slice of work has gone on long enough. */
export function breathe(): Promise<void> | undefined {
  return performance.now() < until ? undefined : turn(current)
}

/** A turn for work that is no screen's own, whatever else is being built. It always comes. */
export const ownTurn = (): Promise<void> => turn(null)

/** Everything the caller does from here on, across its awaits, is part of `job`. */
export function begin(job: Job): Promise<void> {
  frameMs = USUAL_MS
  slowFrames = 0
  return turn(job)
}

/** Wait for something other than `breathe()` without losing track of whose work this is. */
export async function meanwhile<T>(wait: Promise<T>): Promise<T> {
  const job = current
  const result = await wait
  await turn(job)
  return result
}

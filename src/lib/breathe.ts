/**
 * Long work in short slices.
 *
 * Building a scene takes hundreds of milliseconds of plain JavaScript, and
 * while it runs nothing else on the page can: no frame, no scroll, no tap. So
 * the builders call `await breathe()` between their steps and inside their
 * longest loops. It costs nothing until a slice is used up; then it hands the
 * page back for a moment.
 */

/** How long work may hold the page before it has to let go. */
const SLICE_MS = 6

let began = 0
let drawing: () => boolean = () => false

/**
 * Told by the stage how to see whether an effect is on screen and moving. If
 * one is, background work takes one slice a frame, right after the frame is
 * drawn, instead of every moment it can get.
 */
export function yieldToFrames(isDrawing: () => boolean) {
  drawing = isDrawing
}

const { port1, port2 } = new MessageChannel()
const waiting: Array<() => void> = []
port1.onmessage = () => waiting.shift()?.()

/** After whatever the browser has queued, without the 4ms floor of a timer. */
const next = (then: () => void) => {
  waiting.push(then)
  port2.postMessage(0)
}

const turn = () =>
  new Promise<void>((resolve) => {
    let done = false
    const go = () => {
      if (done) return
      done = true
      began = performance.now()
      resolve()
    }
    if (!drawing()) {
      next(go)
      return
    }
    requestAnimationFrame(() => next(go))
    // A hidden tab has no frames to wait for.
    window.setTimeout(go, 60)
  })

/** Let the page have a turn, if this slice of work has gone on long enough. */
export function breathe(): Promise<void> | undefined {
  return performance.now() - began < SLICE_MS ? undefined : turn()
}

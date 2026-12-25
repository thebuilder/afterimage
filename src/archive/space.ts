/**
 * The space the Archive hangs in, as plain maths shared by the layout, the
 * hit test and (rewritten in GLSL) the wall's vertex shader.
 *
 * The grid is laid out flat, in CSS pixels, and then bent: sideways it wraps
 * around the viewer like the inside of a drum, and up and down it rolls away
 * over a horizon. A point on the flat wall is (x, y, z): right and up from the
 * middle of the view, and out of the wall towards the viewer.
 */

export interface Space {
  readonly width: number
  readonly height: number
  /** How far back the eye stands. */
  readonly eye: number
  /** Radius of the wrap around the viewer. */
  readonly wrap: number
  /** Radius of the roll over the horizon. */
  readonly roll: number
}

/** What the hand and the scroll do to the view, frame by frame. */
export interface View {
  /** Where the eye has leaned to, in pixels. */
  eyeX: number
  eyeY: number
  /** How far it has stepped back. */
  back: number
  /** The wall tipping with the scroll, in radians. */
  lean: number
}

export interface Grid {
  readonly columns: number
  /** One picture. */
  readonly tileW: number
  readonly tileH: number
  /** The line of type under it. */
  readonly label: number
  readonly pitchX: number
  readonly pitchY: number
}

export type Point = readonly [number, number]

/** Past this much roll a row is over the horizon. */
export const HORIZON = 1.1

export const REST: View = { eyeX: 0, eyeY: 0, back: 0, lean: 0 }

export function project(s: Space, v: View, x: number, y: number, z: number): Point {
  const a = x / s.wrap
  const r = s.wrap - z
  const qx = r * Math.sin(a)
  const qz = s.wrap - r * Math.cos(a)
  const b = Math.max(-1.5, Math.min(1.5, y / s.roll))
  const t = s.roll + qz
  const ry = t * Math.sin(b)
  const rz = t * Math.cos(b) - s.roll
  const c = Math.cos(v.lean)
  const n = Math.sin(v.lean)
  const wy = ry * c - rz * n
  const wz = ry * n + rz * c
  const w = Math.max(0.05, (s.eye + v.back - wz) / s.eye)
  // To CSS pixels from the top left.
  return [s.width / 2 + v.eyeX + (qx - v.eyeX) / w, s.height / 2 - (v.eyeY + (wy - v.eyeY) / w)]
}

export function spaceFor(width: number, height: number): Space {
  const narrow = width < 640
  return {
    width,
    height,
    eye: narrow ? 720 : Math.max(900, width * 0.72),
    wrap: narrow ? 520 : Math.max(820, width * 0.66),
    roll: height * (narrow ? 1.12 : 1.04),
  }
}

/** As many columns as read well. A handful of tiles gets fewer, larger ones. */
function columnsFor(width: number, count: number): number {
  if (width < 640) return 2
  const most = width < 900 ? 3 : width < 1280 ? 4 : width < 2000 ? 5 : 6
  return count <= 6 ? 3 : count <= 8 ? Math.min(4, most) : most
}

/** The grid for this many tiles, sized so the outer ones just meet the margins. */
export function gridFor(s: Space, count: number): Grid {
  const { width } = s
  const columns = columnsFor(width, count)
  const margin = width < 640 ? 14 : 34
  // The bend pushes the edges outwards, so find the flat width that lands there.
  let lo = 0
  let hi = width
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (project(s, REST, mid, 0, 0)[0] > width - margin) hi = mid
    else lo = mid
  }
  const narrow = width < 640
  const label = 30
  const gap = narrow ? 24 : 36
  const shape = narrow ? 1.32 : 1.6
  const fill = narrow ? 0.92 : 0.87
  const widest = ((2 * lo) / (columns - 1 + fill)) * fill
  // One or two rows are shown whole, clear of the search box and the caption.
  const rows = Math.ceil(count / columns)
  const tallest = rows > 0 && rows <= 2 ? (s.height * 0.52) / rows - label - gap : Infinity
  const tileW = Math.min(widest, Math.max(120, tallest) * shape)
  const tileH = tileW / shape
  return { columns, tileW, tileH, label, pitchX: tileW / fill, pitchY: tileH + label + gap }
}

/**
 * The CSS transform that lays a flat `w` by `h` box exactly over a quad, given
 * from its top left corner clockwise. The box transforms about its top left.
 */
export function laidOver(w: number, h: number, q: readonly Point[]): string {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q
  const dx = x0 - x1 + x2 - x3
  const dy = y0 - y1 + y2 - y3
  const d = (x1 - x2) * (y3 - y2) - (x3 - x2) * (y1 - y2)
  const g = (dx * (y3 - y2) - (x3 - x2) * dy) / d
  const k = ((x1 - x2) * dy - dx * (y1 - y2)) / d
  const column = (x: number, y: number, p: number, size: number) => [(x - x0 + p * x) / size, (y - y0 + p * y) / size, 0, p / size]
  const m = [...column(x1, y1, g, w), ...column(x3, y3, k, h), 0, 0, 1, 0, x0, y0, 0, 1]
  return `matrix3d(${m.map((v) => v.toFixed(7)).join(",")})`
}

/**
 * A step across a tile that hangs at depth `z`, as a step on the flat wall. The
 * bend squeezes what stands off it sideways and stretches it upwards; this
 * takes that back out, so a tile that comes forward keeps its shape.
 */
export const unbent = (s: Space, z: number): Point => [s.wrap / (s.wrap - z), s.roll / (s.roll + z)]

/** Is the point inside the convex quad? Either winding. */
export function inQuad(px: number, py: number, q: readonly Point[]): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = q[i]
    const [bx, by] = q[(i + 1) % 4]
    const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax)
    if (cross === 0) continue
    if (sign !== 0 && Math.sign(cross) !== sign) return false
    sign = Math.sign(cross)
  }
  return true
}

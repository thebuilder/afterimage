/**
 * The playfield, in centimetres: x to the right, y up the table, from the
 * drain. Everything that is built and everything the ball can hit comes from
 * here, so what you see is what it bounces off.
 */
export const BALL = 1.5
export const FIELD = { left: -25, right: 25, lane: 29.6, top: 107 } as const
/** Where a ball waits for the plunger, and how far that can be pulled. */
export const REST = 18, PULL = 6.5
/** The arch at the top is one circle, from the plunger lane round to the left wall. */
export const ARCH = { x: (FIELD.left + FIELD.lane) / 2, y: 78, r: (FIELD.lane - FIELD.left) / 2 } as const

export type Vec = readonly [number, number]
export type Stuff = "wood" | "steel" | "rubber"
export interface Wall {
  a: Vec
  b: Vec
  /** Half its thickness. */
  r: number
  stuff: Stuff
  /** What it is part of, if hitting it does something. */
  part?: string
  /** Lets the ball by one way: only stops what moves against (nx, ny). */
  gate?: Vec
}
export interface Post {
  at: Vec
  r: number
  stuff: Stuff
  part?: string
}

/** Flippers: where they turn, how long, and the two angles they lie at, for the left one. */
export const FLIP = { x: 9.65, y: 15.5, len: 8.0, r0: 1.35, r1: 0.8, down: -0.50, up: 0.52 } as const

export const SLINGS = [
  [[-16.6, 32.5], [-16.6, 23.6], [-11.6, 21.9]],
  [[16.6, 32.5], [16.6, 23.6], [11.6, 21.9]],
] as const satisfies readonly (readonly [Vec, Vec, Vec])[]

/** A slice of orange, one of lime and one of lemon, or whatever they paint on them. */
export const BUMPERS = [
  { x: -9.6, y: 71.5, r: 3.7 },
  { x: 8.2, y: 73.5, r: 3.7 },
  { x: -0.2, y: 60.0, r: 3.7 },
] as const

/** Ice lollies that drop when they are hit. Along the left wall, facing right and a little down. */
export const LOLLIES = [0, 1, 2, 3].map((i) => ({ x: -21.2 + i * 0.55, y: 57.5 - i * 4.0, w: 3.3 }))
/** Which way the bank faces. */
export const LOLLY_TURN = Math.atan2(0.55, 4.0)

/** Cherries on the right: small round targets that stay up. */
export const CHERRIES = [
  { x: 21.3, y: 45.6 },
  { x: 20.9, y: 41.0 },
] as const

/** Five short guides at the top make four lanes: T, I, L, T. */
export const LANES = { y0: 86.5, y1: 92.5, x: [-8.6, -4.0, 0.6, 5.2, 9.8] } as const
export const LETTERS = [-6.3, -1.7, 2.9, 7.5].map((x) => ({ x, y: 89.5 }))

/**
 * Rails from the outlanes to the flippers, one each side. They run out level
 * with the top of the flipper's round end and almost touching it, so a ball
 * rolls from one to the other. A hair lower and it stops against the rubber.
 */
export const INLANE = (() => {
  const x = 21.0, y = 20.5, r = 0.16
  const over = FLIP.r0 - r + 0.04, clear = FLIP.r0 + r + 0.06
  const dx = x - FLIP.x, dy = y - FLIP.y, far = Math.hypot(dx, dy)
  const turn = Math.atan2(dy, dx) - Math.asin(over / far)
  const along = Math.sqrt(far * far - over * over) - Math.sqrt(clear * clear - over * over)
  return { x, top: 31.0, y, r, end: [x - Math.cos(turn) * along, y - Math.sin(turn) * along] as Vec, slope: Math.tan(turn) }
})()

const mirror = (p: Vec): Vec => [-p[0], p[1]]

export function layout() {
  const walls: Wall[] = []
  const posts: Post[] = []
  const wall = (a: Vec, b: Vec, r: number, stuff: Stuff, part?: string, gate?: Vec) => walls.push({ a, b, r, stuff, part, gate })
  // Cabinet, and the lane the plunger shoots up.
  wall([FIELD.left, 16], [FIELD.left, ARCH.y], 0.2, "wood")
  wall([FIELD.lane, 0], [FIELD.lane, ARCH.y], 0.2, "wood")
  wall([FIELD.right, 4], [FIELD.right, 76], 0.35, "wood")
  // The floor of the outlanes, down to the drain.
  wall([FIELD.left, 16], [-7.5, 5.5], 0.3, "wood")
  wall([FIELD.right, 16], [7.5, 5.5], 0.3, "wood")
  for (const s of [-1, 1]) {
    const m = (p: Vec): Vec => (s < 0 ? mirror(p) : p)
    wall(m([INLANE.x, INLANE.top]), m([INLANE.x, INLANE.y]), INLANE.r, "steel")
    wall(m([INLANE.x, INLANE.y]), m(INLANE.end), INLANE.r, "steel")
    posts.push({ at: m([INLANE.x, INLANE.top + 0.3]), r: 0.5, stuff: "rubber" })
  }
  SLINGS.forEach((t, k) => {
    const part = `sling${k}`
    const r = 0.7
    // Only the long side kicks.
    wall(t[0], t[2], r, "rubber", part)
    wall(t[0], t[1], r, "rubber")
    wall(t[1], t[2], r, "rubber")
  })
  BUMPERS.forEach((b, i) => posts.push({ at: [b.x, b.y], r: b.r, stuff: "rubber", part: `bumper${i}` }))
  CHERRIES.forEach((c, i) => posts.push({ at: [c.x, c.y], r: 1.7, stuff: "rubber", part: `cherry${i}` }))
  LANES.x.forEach((x) => wall([x, LANES.y0], [x, LANES.y1], 0.42, "steel"))
  // Steel that brings a ball from the arch back towards the middle.
  wall([25, 76], [19.2, 66.5], 0.16, "steel")
  wall([19.2, 66.5], [22.6, 55.0], 0.16, "steel")
  wall([22.6, 55.0], [22.35, 47.6], 0.16, "steel")
  wall([22.3, 39.3], [25, 36.0], 0.16, "steel")
  posts.push({ at: [19.0, 66.3], r: 0.8, stuff: "rubber" })
  // The bank of lollies stands in a frame.
  wall([-25, 66], [-22.6, 60.8], 0.16, "steel")
  posts.push({ at: [-22.2, 60.4], r: 0.8, stuff: "rubber" })
  posts.push({ at: [-18.9, 42.4], r: 0.8, stuff: "rubber" })
  wall([-19.0, 42.0], [-25, 37.5], 0.16, "steel")
  // Behind them, once they are down.
  wall([-23.2, 60], [-20.9, 40.8], 0.3, "wood")
  // A ball that is out of the plunger lane stays out.
  wall([FIELD.right + 0.3, 78.5], [FIELD.lane, 82.5], 0.1, "steel", "gate", [-0.65, 0.76])
  // Loose posts where a real table has them.
  posts.push({ at: [-15.2, 81.5], r: 0.8, stuff: "rubber" }, { at: [16.4, 82.0], r: 0.8, stuff: "rubber" })
  return { walls, posts }
}

/** The way up: a chute on the right that turns into wire, crosses over and lets the ball down on the left. */
export const RAMP = {
  /** The mouth, and which way a ball has to be going. */
  mouth: [14.2, 50.0] as Vec,
  half: 2.6,
  dir: [0.10, 0.995] as Vec,
  /** x, y and height of the middle of the ball. */
  path: [
    [14.2, 50.0, 1.5],
    [14.7, 55.0, 2.2],
    [15.2, 61.0, 5.0],
    [15.4, 68.0, 8.4],
    [14.6, 76.0, 11.2],
    [10.8, 83.5, 12.4],
    [3.0, 87.6, 12.7],
    [-7.0, 87.0, 12.4],
    [-15.6, 81.5, 11.6],
    [-20.0, 72.5, 10.4],
    [-21.4, 62.0, 9.0],
    [-21.2, 51.0, 7.7],
    [-19.9, 43.0, 6.5],
    [-18.8, 37.6, 5.2],
    [-18.85, 34.6, 4.4],
  ] as readonly (readonly [number, number, number])[],
} as const

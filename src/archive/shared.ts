import { Wall, type WallItem } from "./wall"

/** One wall for the whole visit: a second look at the Archive starts warm. */
let shared: Wall | null = null

/** The wall, built on first use. Null where there is no WebGL. */
export function wallFor(all: readonly WallItem[]): Wall | null {
  if (shared && !shared.lost) return shared
  try {
    shared = new Wall(all)
  } catch (err) {
    console.error(err)
    shared = null
  }
  return shared
}

/** Get the wall ready while the hand is still on its way to the button. */
export function warmArchive(all: readonly WallItem[], from: number) {
  wallFor(all)?.warm(from)
}

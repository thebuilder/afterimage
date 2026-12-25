/** A hash of every picture in public/thumb, by effect id. Filled in by vite.config.ts. */
declare const __THUMBS__: Readonly<Record<string, string>>

/**
 * The Archive's picture of an effect.
 *
 * Browsers keep these for a week, so the address carries the picture's own hash:
 * redraw one and everybody gets the new one on their next visit.
 */
export function thumbUrl(id: string): string {
  return `/thumb/${id}.webp?v=${__THUMBS__[id] ?? "new"}`
}

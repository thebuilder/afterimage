/** Join class names, dropping the falsy ones. */
export const cn = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(" ")

export const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches

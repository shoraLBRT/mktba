/**
 * Reduced motion for scripted scrolling (R-16, #140). CSS animations and transitions are cut in
 * `index.css`; a scroll a script starts asks here, so a reader with `prefers-reduced-motion: reduce`
 * jumps instead of gliding.
 */
export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** `behavior` for `scrollTo` / `scrollIntoView`: smooth unless the reader asked for less motion. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? 'auto' : 'smooth');

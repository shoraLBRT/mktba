/**
 * Where the reader is on the page, without reading a position in a scroll frame (#365).
 *
 * Reading `scrollY`, `scrollHeight` or a rect from a scroll handler or an animation frame makes the
 * browser bring its styles and layout up to date at that moment. An `IntersectionObserver` gets the
 * same answers after the browser's own layout, at no extra cost. The page's body (margin 0, so it
 * spans the document) is watched against a 1px band just outside the viewport.
 */

/**
 * A 1px band `offset + 1` pixels above the viewport: the body reaches into it once the page is
 * scrolled more than `offset` pixels down.
 */
export const scrolledPastMargin = (viewportHeight: number, offset = 0): string =>
  `${offset + 2}px 0px ${-(viewportHeight + offset + 1)}px 0px`;

/** A 1px band 2px below the viewport: the body reaches into it until the reader is within 2px of the end. */
export const beforePageEndMargin = (viewportHeight: number): string => `${-(viewportHeight + 2)}px 0px 3px 0px`;

/**
 * Tells `onChange` whether the page's body reaches into the band that `marginFor` gives for the
 * viewport's height, now and whenever that changes; the band is set up again when the height does.
 * Returns the function that stops watching.
 */
export const watchPageBody = (
  marginFor: (viewportHeight: number) => string,
  onChange: (intersecting: boolean) => void,
): (() => void) => {
  let observer: IntersectionObserver | null = null;
  let observedHeight = -1;
  const observe = () => {
    if (window.innerHeight === observedHeight) return;
    observedHeight = window.innerHeight;
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => onChange(entries[entries.length - 1].isIntersecting), {
      rootMargin: marginFor(observedHeight),
    });
    observer.observe(document.body);
  };

  observe();
  window.addEventListener('resize', observe, { passive: true });
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', observe);
  };
};

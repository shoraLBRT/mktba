import { useEffect, type RefObject } from 'react';

/** The shares of the text, in percent, a reader is counted for passing (N-02, #96). */
export const SCROLL_DEPTHS = [25, 50, 75, 100] as const;

/**
 * How far above the viewport the observed band reaches: the part of the text the reader has
 * scrolled past is inside it, however long the article.
 */
const BAND_ABOVE_VIEWPORT = 10_000_000;

/** A ratio a hair under a threshold still counts: the browser's ratio is not always exact. */
const RATIO_TOLERANCE = 0.001;

/** The band from far above the viewport down to its bottom edge. */
export const SCROLL_DEPTH_ROOT_MARGIN = `${BAND_ABOVE_VIEWPORT}px 0px 0px 0px`;

/**
 * Calls `onDepth` once for each of {@link SCROLL_DEPTHS} the bottom of the window passes in the
 * text element, in order (a jump to the end reports every depth before it). A new `onDepth`
 * starts counting again, so pass one memoized on the article id. `enabled: false` measures nothing.
 *
 * The text is watched by an `IntersectionObserver` against {@link SCROLL_DEPTH_ROOT_MARGIN}, so the
 * share of the text inside the band is the share passed. A scroll frame reads no position, which
 * would force a style recalculation (#365).
 */
export const useScrollDepth = (
  textRef: RefObject<Element | null>,
  enabled: boolean,
  onDepth: (depth: number) => void,
): void => {
  useEffect(() => {
    const target = textRef.current;
    if (!enabled || !target || typeof IntersectionObserver === 'undefined') return;

    let reached = 0;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry.isIntersecting) return;
        const passed = (entry.intersectionRatio + RATIO_TOLERANCE) * 100;
        for (const depth of SCROLL_DEPTHS) {
          if (depth > reached && passed >= depth) {
            reached = depth;
            onDepth(depth);
          }
        }
        if (reached === 100) observer.disconnect();
      },
      { rootMargin: SCROLL_DEPTH_ROOT_MARGIN, threshold: SCROLL_DEPTHS.map((depth) => depth / 100) },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [textRef, enabled, onDepth]);
};

/**
 * Calls `onShown` with the id of each paragraph marked `data-paragraph-id` inside the container
 * the first time it comes into view. Observing starts again only when `paragraphKey` or `onShown`
 * changes — pass the ids of the paragraphs and a callback memoized on the article — so a change of
 * mazhab or opinion reports nothing twice. An empty `paragraphKey` observes nothing.
 */
export const useOpinionImpressions = (
  containerRef: RefObject<Element | null>,
  paragraphKey: string,
  onShown: (paragraphId: number) => void,
): void => {
  useEffect(() => {
    const container = containerRef.current;
    if (!paragraphKey || !container || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        onShown(Number((entry.target as HTMLElement).dataset.paragraphId));
      }
    });
    container.querySelectorAll('[data-paragraph-id]').forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [containerRef, paragraphKey, onShown]);
};

/**
 * Calls `onFollow` with the path of a link clicked inside the element when it leads to another
 * page of this site: another origin, and the anchors of the page itself, are not counted.
 */
export const useInternalLinkClicks = (
  rootRef: RefObject<Element | null>,
  enabled: boolean,
  onFollow: (path: string) => void,
): void => {
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;

    const handleClick = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!(link instanceof HTMLAnchorElement)) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      onFollow(url.pathname);
    };
    root.addEventListener('click', handleClick);
    return () => root.removeEventListener('click', handleClick);
  }, [rootRef, enabled, onFollow]);
};

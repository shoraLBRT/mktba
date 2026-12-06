import { useCallback, useEffect, useRef, useState } from 'react';
import { beforePageEndMargin, scrolledPastMargin, watchPageBody } from '../../shared/pageScroll';

/** A section counts as current once its top has passed this many pixels from the viewport's top. */
const ACTIVATION_LINE = 120;

/**
 * How far above the viewport the observed band reaches: a section scrolled far past the line is
 * still inside it, so a fast jump changes its state like a slow scroll does.
 */
const BAND_ABOVE_VIEWPORT = 10_000_000;

export type SectionState = {
  id: string;
  /** Whether the section's top has passed the activation line. */
  passed: boolean;
};

/**
 * The section the reader is in: the last one whose top has passed the activation line, or the
 * first one above the fold. At the end of the page the sections that can no longer reach the line
 * are all on screen: the one the reader asked for (`preferredId`) wins, otherwise the last.
 */
export const pickActiveSection = (
  sections: SectionState[],
  atPageEnd: boolean,
  preferredId: string | null = null,
): string | null => {
  if (sections.length === 0) return null;

  if (atPageEnd) {
    const unreachable = sections.filter((section) => !section.passed);
    if (unreachable.some((section) => section.id === preferredId)) return preferredId;
    return sections[sections.length - 1].id;
  }

  const passed = sections.filter((section) => section.passed);
  return (passed[passed.length - 1] ?? sections[0]).id;
};

/**
 * The root margin of a band from far above the viewport down to the activation line: a section
 * intersects it exactly while its top has passed the line.
 */
export const activationBandMargin = (viewportHeight: number): string =>
  `${BAND_ABOVE_VIEWPORT}px 0px ${-Math.max(0, viewportHeight - ACTIVATION_LINE)}px 0px`;

/**
 * Follows the page scroll and names the current section among the elements with the given ids.
 * `select` marks a section the reader jumped to, which matters at the end of the page (see
 * {@link pickActiveSection}).
 *
 * Everything comes from `IntersectionObserver`s, which the browser runs after its own layout: which
 * sections have passed the line, and whether the page is scrolled and at its end
 * (`shared/pageScroll.ts`). A scroll frame reads no position, so it never forces a style
 * recalculation (#365).
 */
export const useActiveSection = (ids: string[]): { activeId: string | null; select: (id: string) => void } => {
  const [activeId, setActiveId] = useState<string | null>(ids[0] ?? null);
  const preferredRef = useRef<string | null>(null);
  const key = ids.join('\n');

  useEffect(() => {
    const sectionIds = key.length > 0 ? key.split('\n') : [];
    if (sectionIds.length === 0 || typeof IntersectionObserver === 'undefined') return;

    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    const passed = new Set<string>();
    let observed = false;
    let scrolled = false;
    let beforeEnd = true;

    let frame = 0;
    const update = () => {
      frame = 0;
      if (!observed) return;
      const atPageEnd = scrolled && !beforeEnd;
      if (!atPageEnd) preferredRef.current = null;
      const sections = elements.map((element) => ({ id: element.id, passed: passed.has(element.id) }));
      setActiveId(pickActiveSection(sections, atPageEnd, preferredRef.current));
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };

    let sectionObserver: IntersectionObserver | null = null;
    // The band ends at the activation line, which moves with the viewport's height.
    let observedHeight = -1;
    const observeSections = () => {
      if (window.innerHeight === observedHeight) return;
      observedHeight = window.innerHeight;
      sectionObserver?.disconnect();
      sectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) passed.add(entry.target.id);
            else passed.delete(entry.target.id);
          }
          observed = true;
          schedule();
        },
        { rootMargin: activationBandMargin(observedHeight) },
      );
      elements.forEach((element) => sectionObserver?.observe(element));
    };

    observeSections();
    window.addEventListener('resize', observeSections, { passive: true });
    const stopWatchingTop = watchPageBody(scrolledPastMargin, (intersecting) => {
      scrolled = intersecting;
      schedule();
    });
    const stopWatchingEnd = watchPageBody(beforePageEndMargin, (intersecting) => {
      beforeEnd = intersecting;
      schedule();
    });
    return () => {
      sectionObserver?.disconnect();
      window.removeEventListener('resize', observeSections);
      stopWatchingTop();
      stopWatchingEnd();
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, [key]);

  const select = useCallback((id: string) => {
    preferredRef.current = id;
    setActiveId(id);
  }, []);

  return { activeId: activeId !== null && ids.includes(activeId) ? activeId : ids[0] ?? null, select };
};

const MIRRORED: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' };

/**
 * The key a widget laid out left to right would see (WAI-ARIA, I-09a #295): on a right-to-left page
 * the left and right arrows swap, so "next tab" and "into the node" are on the left. Every other key
 * passes through. The tab lists (`tabKeys.ts`) and the navigation tree read their arrows through it.
 */
export const logicalArrowKey = (key: string, direction: 'ltr' | 'rtl' | string = 'ltr') =>
  direction === 'rtl' ? (MIRRORED[key] ?? key) : key;

/**
 * The layout direction of an element: the `dir` of its nearest ancestor that has one (`<html>` gets
 * it from `DIRECTIONS[language]` in `root.tsx`).
 */
export const directionOf = (element: Element): string =>
  element.closest('[dir]')?.getAttribute('dir') ?? 'ltr';

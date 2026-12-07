/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Read from disk: Vitest does not load CSS, and `?raw` of a stylesheet comes back empty.
const themeCss = readFileSync(resolve(process.cwd(), 'src/styles/theme.css'), 'utf8');

// The dark theme (R-16, #140): both dark blocks of `theme.css` are the same. In both themes
// (R-17, #141) every text/background pair the UI draws meets WCAG AA (4.5:1 for normal text), and
// the keyboard focus indicator stands out from every page background (3:1, WCAG 1.4.11).

const blockAfter = (selector: string): string => {
  const start = themeCss.indexOf(`${selector} {`);
  expect(start, `${selector} is in theme.css`).toBeGreaterThanOrEqual(0);
  return themeCss.slice(start, themeCss.indexOf('}', start));
};

const tokensOf = (block: string): Map<string, string> =>
  new Map([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim()]));

const light = tokensOf(blockAfter(':root'));
const systemDark = tokensOf(blockAfter(":root:not([data-theme='light'])"));
const chosenDark = tokensOf(blockAfter(":root[data-theme='dark']"));

const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (fg: string, bg: string): number => {
  const [lighter, darker] = [luminance(fg), luminance(bg)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

const SCHOOLS = ['hanafi', 'maliki', 'shafii', 'hanbali', 'neutral'];
const PAGE_BACKGROUNDS = ['page-bg', 'page-panel', 'surface', 'surface-muted'];

/** [text, background] token pairs (without `--color-`) the UI draws in both themes. */
const PAIRS: Array<[string, string]> = [
  ...['ink-strong', 'ink-default', 'ink-muted', 'ink-subtle', 'brand-forest'].flatMap((ink) =>
    PAGE_BACKGROUNDS.map((bg): [string, string] => [ink, bg]),
  ),
  ['brand-forest', 'brand-forest-soft'],
  ['brand-forest', 'brand-forest-tint'],
  // The letter of an avatar without a picture.
  ['brand-forest', 'border-soft'],
  ['ink-default', 'brand-forest-soft'],
  ['ink-muted', 'brand-forest-soft'],
  ['ink-subtle', 'brand-forest-soft'],
  ['on-brand', 'brand-forest'],
  ['on-brand', 'brand-forest-strong'],
  ['on-brand-muted', 'brand-forest'],
  ['ink-default', 'search-mark'],
  ['ink-muted', 'search-mark'],
  ['ink-strong', 'search-mark'],
  ['brand-forest', 'search-mark'],
  ...SCHOOLS.flatMap((school): Array<[string, string]> => [
    ['ink-default', `mazhab-${school}-bg`],
    ['ink-strong', `mazhab-${school}-bg`],
    ['ink-muted', `mazhab-${school}-bg`],
    ['ink-subtle', `mazhab-${school}-bg`],
    [`mazhab-${school}-accent`, `mazhab-${school}-bg`],
    [`mazhab-${school}-accent`, `mazhab-${school}-accent-soft`],
    [`mazhab-${school}-accent`, 'surface'],
    ['surface', `mazhab-${school}-accent`],
  ]),
];

/**
 * Pairs of Tailwind's red/amber/emerald/sky shades. The light theme keeps Tailwind's own values
 * (oklch, not tokens of `theme.css`), which the axe scans of `e2e/a11y.spec.ts` check on the pages;
 * the dark theme remaps them to tokens.
 */
const DARK_ONLY_PAIRS: Array<[string, string]> = [
  ...['400', '500', '600', '700', '800', '900'].flatMap((shade): Array<[string, string]> => [
    [`red-${shade}`, 'surface'],
    [`red-${shade}`, 'red-50'],
  ]),
  ['on-brand', 'red-600'],
  ['on-brand', 'red-700'],
  ...['700', '800', '900'].flatMap((shade): Array<[string, string]> => [
    [`amber-${shade}`, 'surface'],
    [`amber-${shade}`, 'amber-50'],
    [`amber-${shade}`, 'amber-100'],
    [`emerald-${shade}`, 'surface'],
    [`emerald-${shade}`, 'emerald-50'],
  ]),
  ['amber-900', 'amber-200'],
  ['sky-800', 'sky-50'],
];

describe('dark theme tokens', () => {
  it('given the system and the chosen dark theme, then both blocks set the same tokens', () => {
    expect(systemDark.size).toBeGreaterThan(30);
    expect(Object.fromEntries(chosenDark)).toEqual(Object.fromEntries(systemDark));
  });
});

const THEMES: Array<[string, Map<string, string>, Array<[string, string]>]> = [
  ['light', light, PAIRS],
  ['dark', systemDark, [...PAIRS, ...DARK_ONLY_PAIRS]],
];

describe.each(THEMES)('%s theme contrast', (_name, tokens, pairs) => {
  const ratio = (fg: string, bg: string) => {
    const fgValue = tokens.get(`color-${fg}`);
    const bgValue = tokens.get(`color-${bg}`);
    expect(fgValue, fg).toMatch(/^#[0-9a-f]{6}$/);
    expect(bgValue, bg).toMatch(/^#[0-9a-f]{6}$/);
    return contrast(fgValue!, bgValue!);
  };

  it.each(pairs)('given %s on %s, then the contrast meets WCAG AA', (fg, bg) => {
    expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each([...PAGE_BACKGROUNDS, 'brand-forest-soft'])('given the focus ring on %s, then it stands out at 3:1', (bg) => {
    expect(ratio('focus-ring', bg)).toBeGreaterThanOrEqual(3);
  });
});

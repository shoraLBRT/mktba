import type { Element, ElementContent, Root, RootContent } from 'hast';
import { scriptureMarker, type ScriptureKind } from './scriptureQuote';

/** The visible name of each kind, in the reader's language; without it the block shows its source only. */
export type ScriptureLabels = Record<ScriptureKind, string>;

const isBlank = (node: ElementContent) => node.type === 'text' && !node.value.trim();

/** The kind of a blockquote whose first paragraph starts with a marker, and that paragraph's rest — the reference. */
const scriptureOf = (quote: Element): { kind: ScriptureKind; reference: ElementContent[]; body: ElementContent[] } | null => {
  const children = quote.children.filter((child) => !isBlank(child));
  const [first, ...body] = children;
  if (first?.type !== 'element' || first.tagName !== 'p') return null;
  const [head, ...rest] = first.children;
  if (head?.type !== 'text') return null;
  const marker = scriptureMarker(head.value);
  if (!marker) return null;
  const headRest = head.value.slice(marker.length).trimStart();
  const reference = headRest ? [{ ...head, value: headRest }, ...rest] : rest;
  const lastText = reference[reference.length - 1];
  if (lastText?.type === 'text') {
    reference[reference.length - 1] = { ...lastText, value: lastText.value.trimEnd() };
  }
  return { kind: marker.kind, reference: reference.filter((node) => !(node.type === 'text' && !node.value)), body };
};

const element = (tagName: string, className: string | null, children: ElementContent[]): Element => ({
  type: 'element',
  tagName,
  properties: className ? { className: [className] } : {},
  children,
});

function transform(parent: Root | Element, labels: ScriptureLabels | undefined) {
  parent.children = parent.children.map((child): RootContent => {
    if (child.type !== 'element') return child;
    const scripture = child.tagName === 'blockquote' ? scriptureOf(child) : null;
    if (!scripture) {
      transform(child, labels);
      return child;
    }
    const caption: ElementContent[] = [];
    if (labels) caption.push(element('span', 'scripture-kind', [{ type: 'text', value: labels[scripture.kind] }]));
    if (scripture.reference.length) caption.push(element('cite', null, scripture.reference));
    const figure = element('figure', 'scripture', [
      element('blockquote', null, scripture.body),
      ...(caption.length ? [element('figcaption', null, caption)] : []),
    ]);
    figure.properties.dataKind = scripture.kind;
    return figure;
  }) as typeof parent.children;
}

/**
 * An ayah or hadith block (E-08, #144; the format is in `scriptureQuote.ts`): a blockquote starting
 * with `[!ayah]` / `[!hadith]` becomes
 * `<figure class="scripture" data-kind><blockquote>Arabic, translation</blockquote><figcaption><span class="scripture-kind">Аят</span><cite>source</cite></figcaption></figure>`.
 * Runs before `rehypeArabic`, which gives the Arabic paragraph its `lang="ar" dir="rtl"`. Everything
 * stays hast text and elements — no raw HTML plugin — so nothing in the block can become markup.
 */
export const rehypeScripture = (options?: { labels?: ScriptureLabels }) => (tree: Root) => transform(tree, options?.labels);

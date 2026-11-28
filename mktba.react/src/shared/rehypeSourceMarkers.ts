import type { Element, Root } from 'hast';

/** One footnote marker: `[number]` linking to the source's entry in «Источники». */
export type SourceMarker = {
  /** The visible text, such as `[1]`. */
  text: string;
  /** The entry's anchor, such as `#source-7`. */
  href: string;
  /** The link's accessible name: the source's number, name and places. */
  label: string;
};

const markerGroup = (markers: SourceMarker[]): Element => ({
  type: 'element',
  tagName: 'sup',
  properties: { className: ['source-refs'] },
  children: markers.map<Element>((marker) => ({
    type: 'element',
    tagName: 'a',
    properties: { href: marker.href, ariaLabel: marker.label, className: ['source-ref'] },
    children: [{ type: 'text', value: marker.text }],
  })),
});

/**
 * Footnote markers of the sources an opinion cites (E-09, #145): `[1][2]` at the end of its text,
 * each a link to the source's entry in the article's «Источники» block. They go at the end of the
 * last paragraph; when the text ends with another block (a list, a table, an ayah) they get a
 * paragraph of their own. The markers come from the article's data, not from the Markdown, and are
 * hast text — nothing the author typed becomes markup.
 */
export const rehypeSourceMarkers = (options?: { markers?: SourceMarker[] }) => (tree: Root) => {
  const markers = options?.markers ?? [];
  if (markers.length === 0) {
    return;
  }
  const group = markerGroup(markers);
  const last = [...tree.children].reverse().find((child) => child.type === 'element');
  if (last?.type === 'element' && last.tagName === 'p') {
    last.children.push(group);
    return;
  }
  tree.children.push({ type: 'element', tagName: 'p', properties: { className: ['source-refs-line'] }, children: [group] });
};

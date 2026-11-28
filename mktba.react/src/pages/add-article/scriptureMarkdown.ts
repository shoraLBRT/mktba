import type { Blockquote, Paragraph, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import { isArabicOnly } from '../../shared/arabicText';
import { scriptureMarker, scriptureMarkerText, type ScriptureKind } from '../../shared/scriptureQuote';

/**
 * An ayah or hadith block as its dialog edits it (E-08, #144). The stored format is the marked
 * blockquote of `shared/scriptureQuote.ts`; in the rich-text editor it is a raw Markdown block.
 */
export type ScriptureData = {
  kind: ScriptureKind;
  /** Plain text; paragraphs are separated by a blank line. */
  arabic: string;
  /** Inline Markdown; paragraphs are separated by a blank line. */
  translation: string;
  /** Inline Markdown on one line: «Коран, 112:1», «аль-Бухари, 1». */
  reference: string;
};

export const emptyScripture = (kind: ScriptureKind = 'ayah'): ScriptureData => ({ kind, arabic: '', translation: '', reference: '' });

/** Paragraphs of a text: split on blank lines, each on one line. */
const paragraphs = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/** Arabic is plain text: every ASCII punctuation Markdown could read is backslash-escaped. */
const escapePlain = (text: string) => text.replace(/[\\`*_{}[\]()<>#+\-.!|~&]/g, '\\$&');

/** The marked blockquote of `data`: the marker and the reference, then the Arabic and the translation paragraphs. */
export const scriptureToMarkdown = ({ kind, arabic, translation, reference }: ScriptureData): string => {
  const head = [scriptureMarkerText(kind), reference.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' ');
  const body = [...paragraphs(arabic).map(escapePlain), ...paragraphs(translation)];
  return [head, ...body].map((line) => `> ${line}`).join('\n>\n');
};

const plainText = (node: RootContent): string => {
  if ('value' in node && typeof node.value === 'string') return node.value;
  if ('children' in node) return (node.children as RootContent[]).map(plainText).join('');
  return '';
};

/** A paragraph's source on one line, the quote's `>` of its continuation lines dropped. */
const sourceOf = (markdown: string, node: RootContent) => {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  return start === undefined || end === undefined ? '' : markdown.slice(start, end).replace(/\n[ \t]*>?[ \t]?/g, ' ').trim();
};

/** The ayah or hadith block of a blockquote node, or null when it is a plain quote (or holds more than paragraphs). */
export const scriptureOfQuote = (quote: Blockquote, markdown: string): ScriptureData | null => {
  const [head, ...body] = quote.children;
  if (head?.type !== 'paragraph' || body.some((child) => child.type !== 'paragraph')) return null;
  const marker = scriptureMarker(plainText(head));
  if (!marker) return null;
  const headSource = sourceOf(markdown, head);
  const sourceMarker = scriptureMarker(headSource);
  const reference = sourceMarker ? headSource.slice(sourceMarker.length).trim() : '';
  const texts = (body as Paragraph[]).map((paragraph) => ({ plain: plainText(paragraph).replace(/\s+/g, ' ').trim(), node: paragraph }));
  const arabicCount = texts.findIndex((text) => !isArabicOnly(text.plain));
  const split = arabicCount === -1 ? texts.length : arabicCount;
  return {
    kind: marker.kind,
    reference,
    arabic: texts.slice(0, split).map((text) => text.plain).join('\n\n'),
    translation: texts.slice(split).map((text) => sourceOf(markdown, text.node)).join('\n\n'),
  };
};

/** The block `markdown` is when it is exactly one ayah or hadith block, else null. */
export const parseScriptureMarkdown = (markdown: string): ScriptureData | null => {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const [only] = tree.children;
  return tree.children.length === 1 && only.type === 'blockquote' ? scriptureOfQuote(only, markdown) : null;
};

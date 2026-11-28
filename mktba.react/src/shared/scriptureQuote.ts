/**
 * Ayah and hadith blocks (E-08, #144). The stored format is a Markdown blockquote whose first
 * paragraph is a marker, `[!ayah]` or `[!hadith]`, followed on the same line by the reference to the
 * source; the next paragraphs are the Arabic text and then the translation:
 *
 * ```markdown
 * > [!ayah] Коран, 112:1
 * >
 * > قُلْ هُوَ اللَّهُ أَحَدٌ
 * >
 * > Перевод.
 * ```
 *
 * Any Markdown renderer shows it as a quote with the marker as text, so it degrades to a readable
 * quote; this site's reader turns it into a figure (`rehypeScripture`). The editor keeps it as a raw
 * Markdown block and changes it through its dialog (`scriptureMarkdown.ts`).
 */
export const SCRIPTURE_KINDS = ['ayah', 'hadith'] as const;

export type ScriptureKind = (typeof SCRIPTURE_KINDS)[number];

/** The marker at the start of a paragraph's text (also escaped, `\[!ayah]`, as the rich-text editor writes it). */
const MARKER = /^\s*\\?\[!(ayah|hadith)\\?\](?=\s|$)/i;

/** The kind and the length of the marker a paragraph's text (or source) starts with, or null. */
export const scriptureMarker = (text: string): { kind: ScriptureKind; length: number } | null => {
  const match = MARKER.exec(text);
  return match ? { kind: match[1].toLowerCase() as ScriptureKind, length: match[0].length } : null;
};

/** The marker of a kind, as it is written. */
export const scriptureMarkerText = (kind: ScriptureKind) => `[!${kind}]`;

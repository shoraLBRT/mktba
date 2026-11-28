import type { AlignType, Table } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

/**
 * A table of the article's text as the table dialog edits it (E-07, #143). The stored format stays
 * a GFM table in the Markdown, which the reader renders as it always has; in the rich-text editor
 * it is a raw Markdown block, and the dialog is how it is made and changed without typing pipes.
 */
export type TableData = {
  /** The first row is the header. Every row has one cell per column; a cell is inline Markdown. */
  rows: string[][];
  /** Each column's alignment from the delimiter row, kept as it was. */
  align: AlignType[];
};

/** A new table: a header and two rows of three columns. */
export const emptyTable = (): TableData => ({
  rows: Array.from({ length: 3 }, () => ['', '', '']),
  align: [null, null, null],
});

const DELIMITER: Record<NonNullable<AlignType> | 'none', string> = {
  none: '---',
  left: ':---',
  center: ':---:',
  right: '---:',
};

/** A cell's text on one line, a pipe escaped so it cannot end the cell. */
const cellMarkdown = (text: string) =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\\?\|/g, '\\|');

/** The GFM table of `table`: `| a | b |`, the delimiter row, then the body rows. */
export const tableToMarkdown = ({ rows, align }: TableData): string => {
  const columns = Math.max(1, ...rows.map((row) => row.length));
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  const cellsOf = (row: string[]) => Array.from({ length: columns }, (_, index) => cellMarkdown(row[index] ?? ''));
  const [header = [], ...body] = rows;
  return [
    line(cellsOf(header)),
    line(Array.from({ length: columns }, (_, index) => DELIMITER[align[index] ?? 'none'])),
    ...body.map((row) => line(cellsOf(row))),
  ].join('\n');
};

/** The table `markdown` is when it is exactly one GFM table, else null. A cell's `\|` reads as `|`. */
export const parseTableMarkdown = (markdown: string): TableData | null => {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  if (tree.children.length !== 1 || tree.children[0].type !== 'table') {
    return null;
  }
  const table = tree.children[0] as Table;
  const columns = table.children[0]?.children.length ?? 0;
  const rows = table.children.map((row) =>
    Array.from({ length: columns }, (_, index) => {
      const content = row.children[index]?.children ?? [];
      const start = content[0]?.position?.start.offset;
      const end = content[content.length - 1]?.position?.end.offset;
      return start === undefined || end === undefined ? '' : markdown.slice(start, end).replace(/\\\|/g, '|');
    }),
  );
  return { rows, align: Array.from({ length: columns }, (_, index) => table.align?.[index] ?? null) };
};

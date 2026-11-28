import { describe, expect, it } from 'vitest';
import { emptyTable, parseTableMarkdown, tableToMarkdown } from './tableMarkdown';

describe('tableToMarkdown', () => {
  it('given a header and rows, when written, then it is a GFM table with a delimiter row', () => {
    expect(tableToMarkdown({ rows: [['Мазхаб', 'Мнение'], ['Ханафи', '**Да**']], align: [null, 'center'] })).toBe(
      '| Мазхаб | Мнение |\n| --- | :---: |\n| Ханафи | **Да** |',
    );
  });

  it('given a pipe or a line break in a cell, when written, then the cell stays one cell on one line', () => {
    expect(tableToMarkdown({ rows: [['a|b'], ['c\nd \\| e']], align: [null] })).toBe('| a\\|b |\n| --- |\n| c d \\| e |');
  });

  it('given a new table, when written, then empty cells still make a table', () => {
    expect(parseTableMarkdown(tableToMarkdown(emptyTable()))).toEqual(emptyTable());
  });
});

describe('parseTableMarkdown', () => {
  it('given a table, when read, then cells keep their Markdown, a short row is filled and alignment is kept', () => {
    expect(parseTableMarkdown('| a | *b* |\n| :-- | --: |\n| `x\\|y` |')).toEqual({
      rows: [['a', '*b*'], ['`x|y`', '']],
      align: ['left', 'right'],
    });
  });

  it('given a written table, when read back, then it is the same table', () => {
    const table = { rows: [['Q', 'A|B'], ['1', '[ссылка](/x)']], align: [null, null] };

    expect(parseTableMarkdown(tableToMarkdown(table))).toEqual(table);
  });

  it('given something else, when read, then it is not a table', () => {
    expect(parseTableMarkdown('[^1]: сноска')).toBeNull();
    expect(parseTableMarkdown('| a |\n| - |\n\nтекст')).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { parseScriptureMarkdown, scriptureToMarkdown, type ScriptureData } from './scriptureMarkdown';

// Placeholder text only: the religious content of the articles is the owner's.
const ayah: ScriptureData = { kind: 'ayah', arabic: 'نص عربي', translation: 'Перевод *для* теста', reference: 'Коран, 1:1' };

describe('scriptureMarkdown (E-08)', () => {
  it('given an ayah, when written, then it is a blockquote with the marker and reference first', () => {
    expect(scriptureToMarkdown(ayah)).toBe('> [!ayah] Коран, 1:1\n>\n> نص عربي\n>\n> Перевод *для* теста');
  });

  it('given a block, when written and read back, then the same block comes back', () => {
    const hadith: ScriptureData = { kind: 'hadith', arabic: 'نص أول\n\nنص ثان', translation: 'Один\n\nДва', reference: '' };

    expect(parseScriptureMarkdown(scriptureToMarkdown(ayah))).toEqual(ayah);
    expect(parseScriptureMarkdown(scriptureToMarkdown(hadith))).toEqual(hadith);
  });

  it('given Markdown punctuation in the Arabic, when written and read back, then it stays plain text', () => {
    const block: ScriptureData = { ...ayah, arabic: 'نص *عربي* [١] <#>' };

    expect(scriptureToMarkdown(block)).toContain('نص \\*عربي\\* \\[١\\] \\<\\#\\>');
    expect(parseScriptureMarkdown(scriptureToMarkdown(block))?.arabic).toBe('نص *عربي* [١] <#>');
  });

  it('given a marker escaped by the rich-text editor, an upper-case one or a reference with a link, when read, then it is a block', () => {
    expect(parseScriptureMarkdown('> \\[!AYAH] [Коран](https://example.com), 1:1\n>\n> نص')).toEqual({
      kind: 'ayah',
      arabic: 'نص',
      translation: '',
      reference: '[Коран](https://example.com), 1:1',
    });
  });

  it('given a plain quote, a marker inside text or more than one block, when read, then it is no block', () => {
    expect(parseScriptureMarkdown('> Цитата')).toBeNull();
    expect(parseScriptureMarkdown('> Текст [!ayah]')).toBeNull();
    expect(parseScriptureMarkdown('> [!ayahs]')).toBeNull();
    expect(parseScriptureMarkdown('> [!ayah]\n\nДальше')).toBeNull();
    expect(parseScriptureMarkdown('> [!ayah]\n>\n> - список')).toBeNull();
  });
});

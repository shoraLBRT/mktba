import { act, fireEvent, render, screen } from '@testing-library/react';
import type { Editor } from '@tiptap/core';
import { describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../../localization/provider';
import { RichTextEditor, type RichTextHandle } from './RichTextEditor';

const renderEditor = (value: string) => {
  const onChange = vi.fn();
  const onRequestLink = vi.fn();
  let handle: RichTextHandle | null = null;
  const view = (current: string) => (
    <LocalizationProvider>
      <RichTextEditor
        value={current}
        onChange={onChange}
        onFocus={() => undefined}
        onRequestLink={onRequestLink}
        handleRef={(next) => {
          handle = next;
        }}
        disabled={false}
        placeholder="Текст"
      />
    </LocalizationProvider>
  );
  const { rerender } = render(view(value));
  const element = screen.getByRole('textbox', { name: 'Текст' }) as HTMLElement & { editor: Editor };
  return { element, onChange, onRequestLink, handle: () => handle!, rerender: (next: string) => rerender(view(next)) };
};

describe('RichTextEditor', () => {
  it('given a text with footnotes, when a footnote is added, then the next number is referenced and its definition goes last', () => {
    const { element, handle, onChange } = renderEditor('Текст[^1].\n\n[^1]: Первая.');

    act(() => {
      // After «Текст» (1–6) and the reference atom (6–7).
      element.editor.commands.setTextSelection(7);
      handle().format('footnote');
    });

    expect(onChange).toHaveBeenLastCalledWith('Текст[^1][^2].\n\n[^1]: Первая.\n\n[^2]: ');
  });

  it('given a new value from outside, when it arrives, then the editor shows it without reporting a change', () => {
    const { element, onChange, rerender } = renderEditor('Было');

    rerender('Стало **жирным**');

    expect(element.textContent).toBe('Стало жирным');
    expect(element.querySelector('strong')?.textContent).toBe('жирным');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('given a list button, when pressed, then the paragraph becomes a list item', () => {
    const { handle, onChange } = renderEditor('Пункт');

    act(() => {
      handle().format('bulletList');
    });

    expect(onChange).toHaveBeenLastCalledWith('- Пункт');
  });

  it('given Ctrl+K in the text, when pressed in any layout, then the page is asked for the link dialog', () => {
    const { element, onRequestLink } = renderEditor('Текст');

    fireEvent.keyDown(element, { key: 'л', code: 'KeyK', ctrlKey: true });

    expect(onRequestLink).toHaveBeenCalledTimes(1);
  });

  it('given an uploaded image, when inserted at the caret, then its Markdown is written as it is in a paragraph of its own', () => {
    const { element, handle, onChange } = renderEditor('До после');

    act(() => {
      element.editor.commands.setTextSelection(4);
      handle().insertImage('![Схема \\[1\\]](/files/abc.webp "Подпись")');
    });

    expect(onChange).toHaveBeenLastCalledWith('До \n\n![Схема \\[1\\]](/files/abc.webp "Подпись")\n\nпосле');
  });

  it('given an image selected in the text, when its caption is saved, then the image is replaced in place (E-07)', () => {
    const { element, handle, onChange } = renderEditor('![a](/a.webp)');

    act(() => {
      element.editor.commands.setNodeSelection(1);
    });
    expect(handle().selectedImage()).toEqual({ alt: 'a', url: '/a.webp', caption: '' });
    act(() => handle().insertImage('![a](/a.webp "Подпись")'));

    expect(onChange).toHaveBeenLastCalledWith('![a](/a.webp "Подпись")');
  });

  it('given the caret in text, when a table is inserted, then it is a raw block after the paragraph (E-07)', () => {
    const { element, handle, onChange } = renderEditor('Текст');

    act(() => {
      element.editor.commands.setTextSelection(2);
    });
    expect(handle().tableAtSelection()).toBeNull();
    act(() => handle().insertTable('| a |\n| --- |\n| 1 |'));

    expect(onChange).toHaveBeenLastCalledWith('Текст\n\n| a |\n| --- |\n| 1 |');
  });

  it('given the caret in a table, when the changed table is saved, then it replaces that table (E-07)', () => {
    const { element, handle, onChange } = renderEditor('До\n\n| a |\n| --- |\n| 1 |\n\nПосле');

    act(() => {
      element.editor.commands.setTextSelection(6);
    });
    expect(handle().tableAtSelection()).toEqual({ rows: [['a'], ['1']], align: [null] });
    act(() => handle().insertTable('| a | b |\n| --- | --- |\n| 1 | 2 |'));

    expect(onChange).toHaveBeenLastCalledWith('До\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nПосле');
  });

  it('given an ayah block in the text, when the caret is in it and it is saved, then it is read and replaced in place (E-08)', () => {
    const { element, handle, onChange } = renderEditor('До\n\n> [!ayah] Коран, 1:1\n>\n> نص\n\nПосле');

    expect(element.querySelector('blockquote')).toBeNull();
    act(() => {
      element.editor.commands.setTextSelection(6);
    });
    expect(handle().scriptureAtSelection()).toEqual({ kind: 'ayah', arabic: 'نص', translation: '', reference: 'Коран, 1:1' });
    act(() => handle().insertScripture('> [!hadith]\n>\n> نص'));

    expect(onChange).toHaveBeenLastCalledWith('До\n\n> [!hadith]\n>\n> نص\n\nПосле');
  });

  it('given the caret in text, when an ayah block is inserted, then it is a raw block after the paragraph (E-08)', () => {
    const { element, handle, onChange } = renderEditor('Текст');

    act(() => {
      element.editor.commands.setTextSelection(2);
    });
    expect(handle().scriptureAtSelection()).toBeNull();
    act(() => handle().insertScripture('> [!ayah]\n>\n> نص'));

    expect(onChange).toHaveBeenLastCalledWith('Текст\n\n> [!ayah]\n>\n> نص');
  });

  it('given an image file pasted without text, when pasted, then the page gets the file and the text is unchanged', () => {
    const onImageFile = vi.fn();
    const onChange = vi.fn();
    render(
      <LocalizationProvider>
        <RichTextEditor
          value="Текст"
          onChange={onChange}
          onFocus={() => undefined}
          onRequestLink={() => undefined}
          onImageFile={onImageFile}
          handleRef={() => undefined}
          disabled={false}
          placeholder="Текст"
        />
      </LocalizationProvider>,
    );
    const image = new File(['x'], 'shot.png', { type: 'image/png' });

    fireEvent.paste(screen.getByRole('textbox', { name: 'Текст' }), {
      clipboardData: { types: ['Files'], files: [image], getData: () => '' },
    });

    expect(onImageFile).toHaveBeenCalledWith(image);
    expect(onChange).not.toHaveBeenCalled();
  });
});

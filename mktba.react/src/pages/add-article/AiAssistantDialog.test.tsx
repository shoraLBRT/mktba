import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { AiAssistantDialog, type AiStreamFn, type AiTarget } from './AiAssistantDialog';

const targets: AiTarget[] = [
  { blockId: 'b1', localId: null, content: 'Первый абзац' },
  { blockId: 'b2', localId: 'v1', content: 'Второй абзац' },
  { blockId: 'b3', localId: null, content: 'Третий' },
];

/** Bolds the first word, except the third text, which it leaves as it is. */
const fakeStream: AiStreamFn = async (text, { onText }) => {
  const styled = text === 'Третий' ? text : text.replace(/^(\S+)/, '**$1**');
  onText(styled.slice(0, 4));
  onText(styled);
  return styled;
};

const renderDialog = (stream: AiStreamFn, onApply = vi.fn(), onClose = vi.fn()) => {
  render(
    <LocalizationProvider>
      <AiAssistantDialog targets={targets} onApply={onApply} onClose={onClose} stream={stream} />
    </LocalizationProvider>,
  );
  return { onApply, onClose };
};

describe('AiAssistantDialog', () => {
  it('shows each change as a diff and applies only the accepted ones', async () => {
    const { onApply } = renderDialog(fakeStream);

    const first = await screen.findByRole('article', { name: 'Правка 1' });
    expect(first.querySelector('del')?.textContent).toBe('Первый');
    expect(first.querySelector('ins')?.textContent).toBe('**Первый**');
    // The third text did not change, so it is not offered.
    expect(screen.queryByRole('article', { name: 'Правка 3' })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: /Правка 2/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Применить (1)' }));

    expect(onApply).toHaveBeenCalledWith([
      { blockId: 'b1', localId: null, original: 'Первый абзац', styled: '**Первый** абзац' },
    ]);
  });

  it('streams the answer into the dialog while it arrives', async () => {
    let finish: (value: string) => void = () => {};
    const slowStream: AiStreamFn = (_text, { onText }) =>
      new Promise((resolve) => {
        onText('**Пер');
        finish = resolve;
      });
    renderDialog(slowStream);

    expect(await screen.findByText('**Пер')).toBeTruthy();
    expect(screen.getByText('Текст 1 из 3')).toBeTruthy();
    await act(async () => finish('**Первый** абзац'));
    expect(await screen.findByText('Текст 2 из 3')).toBeTruthy();
  });

  it('stops on request and offers what is already done', async () => {
    const stoppable: AiStreamFn = (text, options) =>
      text === 'Первый абзац'
        ? fakeStream(text, options)
        : new Promise((_resolve, reject) => {
            options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
          });
    renderDialog(stoppable);

    fireEvent.click(await screen.findByRole('button', { name: 'Остановить' }));

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Остановлено'));
    expect(screen.getByRole('article', { name: 'Правка 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Применить (1)' })).toBeTruthy();
  });

  it('says why the answer broke off and closes without changes', async () => {
    const failing: AiStreamFn = () => Promise.reject(new Error('Провайдер ИИ оборвал ответ'));
    const { onApply, onClose } = renderDialog(failing);

    expect(await screen.findByRole('alert')).toHaveProperty('textContent', expect.stringContaining('Провайдер ИИ оборвал ответ'));
    expect(screen.getByText('ИИ не предложил изменений.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Закрыть без изменений' }));

    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { searchSources } from '../../services/sourceService';
import type { SourceDto } from '../../shared/types/ApiTypes';
import { ScriptureDialog } from './ScriptureDialog';
import type { ScriptureData } from './scriptureMarkdown';

vi.mock('../../services/sourceService', () => ({ searchSources: vi.fn() }));

const quran: SourceDto = { id: 2, kind: 'Quran', title: 'Коран' };

const renderDialog = (initial: ScriptureData | null) => {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <ScriptureDialog initial={initial} onApply={onApply} onClose={onClose} />
      </LocalizationProvider>
    </QueryClientProvider>,
  );
  return { onApply, onClose };
};

describe('ScriptureDialog (E-08)', () => {
  it('given a new hadith, when filled and inserted, then its marked blockquote is applied without a citation', () => {
    const { onApply } = renderDialog(null);

    const arabic = screen.getByRole('textbox', { name: 'Арабский текст' });
    expect(arabic.getAttribute('lang')).toBe('ar');
    expect(arabic.getAttribute('dir')).toBe('rtl');
    fireEvent.click(screen.getByRole('radio', { name: 'Хадис' }));
    fireEvent.change(arabic, { target: { value: 'نص' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Перевод' }), { target: { value: 'Перевод' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Ссылка на источник' }), { target: { value: 'Сборник, № 1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вставить' }));

    expect(onApply).toHaveBeenCalledWith('> [!hadith] Сборник, № 1\n>\n> نص\n>\n> Перевод', null);
  });

  it('given no Arabic text, when inserted, then nothing is applied and the field says why', () => {
    const { onApply } = renderDialog(null);

    fireEvent.click(screen.getByRole('button', { name: 'Вставить' }));

    expect(onApply).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Введите арабский текст.');
    expect(screen.getByRole('textbox', { name: 'Арабский текст' }).getAttribute('aria-invalid')).toBe('true');
  });

  it('given an entry picked from the directory with a place, when saved, then it writes the reference and is the citation', async () => {
    vi.mocked(searchSources).mockResolvedValue([quran]);
    const { onApply } = renderDialog({ kind: 'ayah', arabic: 'نص', translation: '', reference: '' });

    expect(screen.getByRole('heading', { name: 'Изменить аят или хадис' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Найти источник в справочнике' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Коран' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Место в источнике' }), { target: { value: '1:1' } });

    expect((screen.getByRole('textbox', { name: 'Ссылка на источник' }) as HTMLInputElement).value).toBe('Коран, 1:1');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onApply).toHaveBeenCalledWith('> [!ayah] Коран, 1:1\n>\n> نص', expect.objectContaining({ source: quran, locator: '1:1' }));
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { createSource, deleteSource, searchSources, updateSource } from '../../services/sourceService';
import { ApiError } from '../../shared/api-client/apiError';
import type { SourceDto } from '../../shared/types/ApiTypes';
import AdminSourcesPage from './AdminSourcesPage';

vi.mock('../../services/sourceService', () => ({ searchSources: vi.fn(), updateSource: vi.fn(), deleteSource: vi.fn(), createSource: vi.fn() }));

const bukhari: SourceDto = { id: 1, kind: 'HadithCollection', title: 'Сахих', author: 'аль-Бухари' };
const quran: SourceDto = { id: 2, kind: 'Quran', title: 'Коран' };

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter>
          <AdminSourcesPage />
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(searchSources).mockReset();
  vi.mocked(updateSource).mockReset();
  vi.mocked(deleteSource).mockReset();
  vi.mocked(createSource).mockReset();
});

describe('AdminSourcesPage', () => {
  it('given the directory, when searched by text and kind, then the API is asked with both and the entries are listed', async () => {
    vi.mocked(searchSources).mockResolvedValue([bukhari, quran]);
    renderPage();

    expect(await screen.findByTestId('source-row-1')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Источники справочника' })).getAllByRole('listitem')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Поиск по названию или автору'), { target: { value: 'сахих' } });
    fireEvent.change(screen.getByLabelText('Вид источника'), { target: { value: 'HadithCollection' } });

    await waitFor(() => expect(searchSources).toHaveBeenLastCalledWith('сахих', 50, 'HadithCollection'));
  });

  it('given an edited entry, when saved, then the whole entry is sent and the change is confirmed', async () => {
    vi.mocked(searchSources).mockResolvedValue([bukhari]);
    vi.mocked(updateSource).mockResolvedValue({ ...bukhari, details: 'Бейрут, 2002' });
    renderPage();

    const row = await screen.findByTestId('source-row-1');
    const save = within(row).getByRole('button', { name: 'Сохранить' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(within(row).getByLabelText('Выходные данные'), { target: { value: 'Бейрут, 2002' } });
    fireEvent.click(save);

    await waitFor(() =>
      expect(updateSource).toHaveBeenCalledWith(1, { kind: 'HadithCollection', title: 'Сахих', author: 'аль-Бухари', details: 'Бейрут, 2002', url: '' }));
    expect(await screen.findByText('Источник сохранён: «Сахих».')).toBeTruthy();
  });

  it('given a cited entry, when deleted after confirming, then the refusal is shown', async () => {
    vi.mocked(searchSources).mockResolvedValue([bukhari]);
    vi.mocked(deleteSource).mockRejectedValue(new ApiError('На источник есть ссылки в статьях (3). Сначала уберите их.', 400, 'source_in_use'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();

    fireEvent.click(within(await screen.findByTestId('source-row-1')).getByRole('button', { name: 'Удалить' }));

    expect(confirm).toHaveBeenCalledWith('Удалить источник «Сахих» из справочника?');
    await waitFor(() => expect(deleteSource).toHaveBeenCalledWith(1));
    expect(await screen.findByText('На источник есть ссылки в статьях (3). Сначала уберите их.')).toBeTruthy();
  });
  it('given a new entry, when added on the page (A-05), then it is created and the form starts again empty', async () => {
    vi.mocked(searchSources).mockResolvedValue([]);
    vi.mocked(createSource).mockResolvedValue({ id: 3, kind: 'Book', title: 'Рияд ас-салихин', author: 'ан-Навави' });
    renderPage();

    const form = await screen.findByRole('form', { name: 'Новый источник' });
    fireEvent.change(within(form).getByLabelText('Название'), { target: { value: 'Рияд ас-салихин' } });
    fireEvent.change(within(form).getByLabelText('Автор'), { target: { value: 'ан-Навави' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Добавить' }));

    await waitFor(() =>
      expect(createSource).toHaveBeenCalledWith({ kind: 'Book', title: 'Рияд ас-салихин', author: 'ан-Навави', details: '', url: '' }));
    expect(await screen.findByText('Источник добавлен: «Рияд ас-салихин».')).toBeTruthy();
    expect((within(screen.getByRole('form', { name: 'Новый источник' })).getByLabelText('Название') as HTMLInputElement).value).toBe('');
  });
});

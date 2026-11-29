import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { createCustomSchool, deleteCustomSchool, getSchoolDirectory, updateCustomSchool } from '../../services/schoolService';
import { ApiError } from '../../shared/api-client/apiError';
import type { SchoolDirectoryEntryDto, SchoolDto } from '../../shared/types/ApiTypes';
import AdminSchoolsPage from './AdminSchoolsPage';

vi.mock('../../services/schoolService', () => ({
  getSchoolDirectory: vi.fn(),
  createCustomSchool: vi.fn(),
  updateCustomSchool: vi.fn(),
  deleteCustomSchool: vi.fn(),
}));

const hanafi: SchoolDto = { id: 1, slug: 'hanafi', name: 'Ханафитский мазхаб', shortName: 'Ханафи', isSystem: true, articleScopeId: null };
const taymiyya: SchoolDto = {
  id: 9,
  slug: 'scholar-1',
  name: 'Ибн Таймия',
  shortName: 'ИТ',
  isSystem: false,
  articleScopeId: 5,
  scholarName: 'Ибн Таймия',
  scholarYears: '661–728 гг. х.',
  description: null,
  scholarArticleId: 12,
  scholarArticle: { id: 12, slug: 'ibn-taymiya', title: 'Ибн Таймия', locale: 'ru' },
};
const directory: SchoolDirectoryEntryDto[] = [
  { school: hanafi, articleCount: 7 },
  { school: taymiyya, articleCount: 2 },
];

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter>
          <AdminSchoolsPage />
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(getSchoolDirectory).mockReset();
  vi.mocked(createCustomSchool).mockReset();
  vi.mocked(updateCustomSchool).mockReset();
  vi.mocked(deleteCustomSchool).mockReset();
});

describe('AdminSchoolsPage', () => {
  it('given the directory, when shown, then a system school is read-only and a scholar opinion is a form with its count', async () => {
    vi.mocked(getSchoolDirectory).mockResolvedValue(directory);
    renderPage();

    const system = await screen.findByTestId('school-row-1');
    expect(system.textContent).toContain('Каноническая школа · Статей: 7');
    expect(within(system).queryByRole('button')).toBeNull();
    const opinion = screen.getByTestId('school-row-9');
    expect(opinion.textContent).toContain('Статей: 2');
    expect(within(opinion).getByRole('link', { name: 'Статья об учёном: Ибн Таймия' }).getAttribute('href')).toBe('/ibn-taymiya');
    expect((within(opinion).getByLabelText('Годы жизни') as HTMLInputElement).value).toBe('661–728 гг. х.');
  });

  it('given an edited opinion, when saved, then every field is sent and the article about the scholar is kept', async () => {
    vi.mocked(getSchoolDirectory).mockResolvedValue(directory);
    vi.mocked(updateCustomSchool).mockResolvedValue({ ...taymiyya, description: 'Ханбалит' });
    renderPage();

    const row = await screen.findByTestId('school-row-9');
    fireEvent.change(within(row).getByLabelText('Примечание'), { target: { value: ' Ханбалит ' } });
    fireEvent.click(within(row).getByRole('button', { name: 'Сохранить' }));

    await waitFor(() =>
      expect(updateCustomSchool).toHaveBeenCalledWith(9, {
        name: 'Ибн Таймия',
        shortName: 'ИТ',
        scholarName: 'Ибн Таймия',
        scholarYears: '661–728 гг. х.',
        description: 'Ханбалит',
        scholarArticleId: 12,
      }));
    expect(await screen.findByText('Мнение учёного сохранено: «Ибн Таймия».')).toBeTruthy();
  });

  it('given a new opinion, when added, then it goes into the directory for no article', async () => {
    vi.mocked(getSchoolDirectory).mockResolvedValue([{ school: hanafi, articleCount: 0 }]);
    vi.mocked(createCustomSchool).mockResolvedValue({ ...taymiyya, id: 10, name: 'Аль-Албани' });
    renderPage();

    expect(await screen.findByText('Мнений учёных пока нет.')).toBeTruthy();
    const form = screen.getByRole('form', { name: 'Новое мнение учёного' });
    fireEvent.change(within(form).getByLabelText('Название'), { target: { value: 'Аль-Албани' } });
    fireEvent.change(within(form).getByLabelText('Короткое название (вкладка)'), { target: { value: 'Алб' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Добавить' }));

    await waitFor(() =>
      expect(createCustomSchool).toHaveBeenCalledWith({
        name: 'Аль-Албани',
        shortName: 'Алб',
        articleScopeId: null,
        scholarName: null,
        scholarYears: null,
        description: null,
      }));
    expect(await screen.findByText('Мнение учёного добавлено: «Аль-Албани».')).toBeTruthy();
  });

  it('given an opinion other articles use, when deleted after confirming, then the refusal is shown', async () => {
    vi.mocked(getSchoolDirectory).mockResolvedValue(directory);
    vi.mocked(deleteCustomSchool).mockRejectedValue(
      new ApiError('Это мнение учёного используют другие статьи (2). Сначала уберите его из их мнений.', 409, 'school_used_by_articles'));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();

    fireEvent.click(within(await screen.findByTestId('school-row-9')).getByRole('button', { name: 'Удалить' }));

    expect(confirm).toHaveBeenCalledWith('Удалить мнение учёного «Ибн Таймия» из справочника?');
    await waitFor(() => expect(deleteCustomSchool).toHaveBeenCalledWith(9));
    expect(await screen.findByText('Это мнение учёного используют другие статьи (2). Сначала уберите его из их мнений.')).toBeTruthy();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { downloadFile, exportContent, importContent } from '../../services/contentTransferService';
import type { ContentExportDto, ContentImportResultDto } from '../../shared/types/ApiTypes';
import AdminContentTransferPage from './AdminContentTransferPage';

vi.mock('../../services/contentTransferService', () => ({
  MAX_IMPORT_BYTES: 20 * 1024 * 1024,
  exportContent: vi.fn(),
  exportArticleMarkdown: vi.fn(),
  importContent: vi.fn(),
  downloadFile: vi.fn(),
}));

vi.mock('../../services/adminService', () => ({ getArticleList: vi.fn() }));

const file: ContentExportDto = {
  format: 'mktba-content',
  version: 1,
  exportedAt: '2026-11-29T00:00:00Z',
  schools: [],
  sources: [],
  articles: [],
};

const result = (overrides: Partial<ContentImportResultDto>): ContentImportResultDto => ({
  dryRun: true,
  mode: 'Skip',
  articles: 3,
  created: 2,
  skipped: 1,
  failed: 0,
  schoolsCreated: 0,
  schoolsReused: 1,
  sourcesCreated: 2,
  sourcesReused: 0,
  relatedLinks: 0,
  conflicts: [{ key: 1, locale: 'ru', slug: 'namaz', title: 'Намаз', reason: 'slug_taken', existingArticleId: 7 }],
  failures: [],
  ...overrides,
});

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter>
          <AdminContentTransferPage />
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

/** A picked file; jsdom's File may lack `text()`, so the content is given explicitly. */
const pick = (text: string) => {
  const picked = new File([text], 'export.json', { type: 'application/json' });
  Object.defineProperty(picked, 'text', { value: () => Promise.resolve(text) });
  fireEvent.change(screen.getByLabelText('Файл выгрузки (.json)'), { target: { files: [picked] } });
};

afterEach(() => {
  cleanup();
  vi.mocked(exportContent).mockReset();
  vi.mocked(importContent).mockReset();
  vi.mocked(downloadFile).mockReset();
  vi.restoreAllMocks();
});

describe('AdminContentTransferPage', () => {
  it('given the export button, when clicked, then saves the JSON file and says how many articles', async () => {
    vi.mocked(exportContent).mockResolvedValue({ ...file, articles: [] });
    renderPage();

    fireEvent.click(screen.getByRole('button', { name: 'Скачать весь контент (JSON)' }));

    await screen.findByText('Файл сохранён: статей — 0.');
    expect(downloadFile).toHaveBeenCalledWith(expect.stringMatching(/^mktba-content-\d{4}-\d{2}-\d{2}\.json$/), expect.any(String), 'application/json');
  });

  it('given an export file, when checked and then imported, then the import waits for the check and the confirmation', async () => {
    vi.mocked(importContent).mockImplementation(async (_content, mode, dryRun) => result({ dryRun, mode }));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderPage();

    const importButton = screen.getByRole('button', { name: 'Импортировать' });
    expect(importButton).toHaveProperty('disabled', true);
    pick(JSON.stringify(file));
    fireEvent.click(screen.getByLabelText('Создать копию под новым адресом'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Проверить файл' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Проверить файл' }));

    await screen.findByText('Что будет сделано');
    expect(importContent).toHaveBeenCalledWith(file, 'Copy', true);
    expect(screen.getByText('Создать: 2')).toBeTruthy();
    expect(screen.getByText(/занят статьёй сайта/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'открыть' }).getAttribute('href')).toBe('/admin/articles/7/edit');

    fireEvent.click(screen.getByRole('button', { name: 'Импортировать' }));
    await screen.findByText('Импорт завершён');
    expect(importContent).toHaveBeenLastCalledWith(file, 'Copy', false);
    expect(screen.getByText('Создано: 2')).toBeTruthy();
  });

  it('given a file that is not an export, when picked, then it is refused before anything is sent', async () => {
    renderPage();

    pick('{"articles": []}');

    await screen.findByText('Это не файл выгрузки mktba.');
    expect(screen.getByRole('button', { name: 'Проверить файл' })).toHaveProperty('disabled', true);
    expect(importContent).not.toHaveBeenCalled();
  });
});

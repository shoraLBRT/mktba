import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { getSiteSettings, updateSiteSettings } from '../../services/siteSettingsService';
import { ApiError } from '../../shared/api-client/apiError';
import type { SiteSettingsDto } from '../../shared/types/ApiTypes';
import AdminSiteSettingsPage from './AdminSiteSettingsPage';

vi.mock('../../services/siteSettingsService', () => ({
  SITE_SETTINGS_QUERY_KEY: ['admin', 'site-settings'],
  getSiteSettings: vi.fn(),
  updateSiteSettings: vi.fn(),
}));

// Fake values only: never a real counter or verification code.
const stored: SiteSettingsDto = {
  siteName: 'Тестовый сайт',
  descriptionRu: null,
  descriptionEn: null,
  metrikaCounterId: 12345678,
  yandexVerification: 'fake-yandex',
  googleVerification: null,
  closeFromIndexing: false,
  robotsDisallow: ['/private'],
};

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter>
          <AdminSiteSettingsPage />
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.mocked(getSiteSettings).mockReset();
  vi.mocked(updateSiteSettings).mockReset();
});

describe('AdminSiteSettingsPage', () => {
  it('given stored settings, when edited and saved, then sends plain values with blanks as defaults and confirms', async () => {
    vi.mocked(getSiteSettings).mockResolvedValue(stored);
    vi.mocked(updateSiteSettings).mockImplementation(async (settings) => settings);
    renderPage();

    const name = await screen.findByLabelText('Название сайта');
    expect((name as HTMLInputElement).value).toBe('Тестовый сайт');
    expect((screen.getByLabelText('Дополнительные запреты (Disallow)') as HTMLTextAreaElement).value).toBe('/private');

    fireEvent.change(name, { target: { value: '  ' } });
    fireEvent.change(screen.getByLabelText('Описание (английские страницы)'), { target: { value: 'A test site' } });
    fireEvent.change(screen.getByLabelText('Номер счётчика'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Дополнительные запреты (Disallow)'), { target: { value: '/private\n\n /drafts/* ' } });
    fireEvent.click(screen.getByRole('switch', { name: 'Закрыть весь сайт от индексации' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(updateSiteSettings).toHaveBeenCalledWith({
      ...stored,
      siteName: null,
      descriptionEn: 'A test site',
      metrikaCounterId: null,
      closeFromIndexing: true,
      robotsDisallow: ['/private', '/drafts/*'],
    }));
    expect(await screen.findByText(/Настройки сохранены/)).toBeTruthy();
  });

  it('given a refused value, when saved, then names the problem', async () => {
    vi.mocked(getSiteSettings).mockResolvedValue(stored);
    vi.mocked(updateSiteSettings).mockRejectedValue(new ApiError('Код подтверждения неверен', 400));
    renderPage();

    fireEvent.change(await screen.findByLabelText('Номер счётчика'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    await waitFor(() => expect(updateSiteSettings).toHaveBeenCalledWith(expect.objectContaining({ metrikaCounterId: -1 })));
    expect(await screen.findByText(/Не удалось сохранить настройки: Код подтверждения неверен/)).toBeTruthy();
  });
});

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { getSearchVisibility } from '../../services/adminService';
import type { SearchEngineVisibilityDto, SearchVisibilityDto } from '../../shared/types/ApiTypes';
import { SearchVisibilitySection } from './SearchVisibilitySection';

vi.mock('../../services/adminService', () => ({ getSearchVisibility: vi.fn() }));

const fetchVisibility = vi.mocked(getSearchVisibility);

const renderSection = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter>
          <SearchVisibilitySection />
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

const previous = { from: '2026-09-22', to: '2026-10-21', totals: { impressions: 500, clicks: 20, ctr: 0.04, position: 9 } };

const yandex: SearchEngineVisibilityDto = {
  engine: 'Yandex',
  connected: true,
  demo: false,
  lastImportedDay: '2026-11-18',
  importedAtUtc: '2026-11-20T04:00:00Z',
  totals: { impressions: 1000, clicks: 75, ctr: 0.075, position: 5.25 },
  previous,
  topQueries: [{ query: 'намаз в пути', impressions: 400, clicks: 30, ctr: 0.075, position: 3 }],
  topPages: [
    { path: '/namaz', articleId: 7, title: 'Намаз', impressions: 300, clicks: 25, ctr: 0.083, position: 2.5 },
    { path: '/', articleId: null, title: null, impressions: 200, clicks: 10, ctr: 0.05, position: 1.2 },
  ],
};

const google: SearchEngineVisibilityDto = {
  engine: 'Google',
  connected: false,
  demo: false,
  lastImportedDay: null,
  importedAtUtc: null,
  totals: { impressions: 0, clicks: 0, ctr: null, position: null },
  previous: { ...previous, totals: { impressions: 0, clicks: 0, ctr: null, position: null } },
  topQueries: [],
  topPages: [],
};

const visibility = (engines: SearchEngineVisibilityDto[]): SearchVisibilityDto => ({ days: 30, from: '2026-10-22', to: '2026-11-20', engines });

describe('SearchVisibilitySection', () => {
  beforeEach(() => {
    fetchVisibility.mockReset();
  });

  it('shows each engine with its totals, queries and pages linked to the article statistics', async () => {
    fetchVisibility.mockResolvedValue(visibility([yandex, google]));

    renderSection();

    const block = await screen.findByTestId('search-visibility-yandex');
    expect(fetchVisibility).toHaveBeenCalledWith({ days: 30 });
    expect(within(block).getByRole('heading', { name: 'Яндекс' })).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-totals-impressions')).getByText('1000')).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-totals-impressions')).getByText(/\+100%/)).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-totals-ctr')).getByText(/7,5/)).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-totals-position')).getByText('5,3')).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-status')).getByText(/Данные по/)).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-queries')).getByText('намаз в пути')).toBeTruthy();

    const pages = screen.getByTestId('search-visibility-yandex-pages');
    expect(within(pages).getByRole('link', { name: 'Намаз' }).getAttribute('href')).toBe('/namaz');
    expect(within(pages).getByRole('link', { name: 'Статистика' }).getAttribute('href'))
      .toBe('/admin/articles/7/analytics?from=2026-10-22&to=2026-11-20');
    expect(within(pages).getByRole('link', { name: '/' }).getAttribute('href')).toBe('/');
  });

  it('says which engine is not connected and which shows demo data', async () => {
    fetchVisibility.mockResolvedValue(visibility([{ ...yandex, demo: true }, google]));

    renderSection();

    const googleStatus = await screen.findByTestId('search-visibility-google-status');
    expect(within(googleStatus).getByText(/Не подключено/)).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-google')).getByText('За этот период запросов нет.')).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-yandex-status')).getByText(/Демо-данные/)).toBeTruthy();
    expect(within(screen.getByTestId('search-visibility-google-totals-ctr')).getByText('—')).toBeTruthy();
  });

  it('asks again for another period', async () => {
    fetchVisibility.mockResolvedValue(visibility([yandex, google]));

    renderSection();
    await screen.findByTestId('search-visibility-yandex');
    fireEvent.click(screen.getByRole('button', { name: '7 дн.' }));

    expect(fetchVisibility).toHaveBeenLastCalledWith({ days: 7 });
  });
});

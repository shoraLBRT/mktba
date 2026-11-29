import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PageHydration } from './pageHydration';
import { createServerQueryClient, dehydratePage } from './queryClient';

const loaderState = async () => {
  const server = createServerQueryClient();
  await server.prefetchQuery({ queryKey: ['recent'], queryFn: () => ['salat'] });
  return dehydratePage(server);
};

describe('page hydration (O-15)', () => {
  afterEach(() => vi.useRealTimers());

  it('dehydrates the same data the same way at any moment, so the page HTML and its ETag do not change', async () => {
    vi.useFakeTimers({ now: 1_000 });
    const first = await loaderState();
    vi.setSystemTime(90_000);
    const later = await loaderState();

    expect(JSON.stringify(later)).toBe(JSON.stringify(first));
    expect(first.queries[0].state.dataUpdatedAt).toBe(0);
  });

  it('hydrates the data as fetched now, so it stays fresh in the browser', async () => {
    const state = await loaderState();
    const browser = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });

    render(<QueryClientProvider client={browser}><PageHydration state={state}>page</PageHydration></QueryClientProvider>);

    const query = browser.getQueryCache().find({ queryKey: ['recent'] })!;
    expect(query.state.data).toEqual(['salat']);
    expect(Date.now() - query.state.dataUpdatedAt).toBeLessThan(5_000);
    expect(query.isStaleByTime(60_000)).toBe(false);
  });
});

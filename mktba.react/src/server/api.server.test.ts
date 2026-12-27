import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverApi } from './api.server';

const answer = (status: number, body: unknown = []) => new Response(JSON.stringify(body), { status });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('serverApi', () => {
  it('given pages rendered at the same moment, when each asks for the tree, then one request is sent and the next page asks again', async () => {
    const fetchMock = vi.fn(async () => answer(200));
    vi.stubGlobal('fetch', fetchMock);

    await Promise.all([serverApi.getNavigationTree('ru'), serverApi.getNavigationTree('ru')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await serverApi.getNavigationTree('ru');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([429, 500])('given the API answers %i, when a page asks, then the reader is told to come back (503)', async (status) => {
    vi.stubGlobal('fetch', vi.fn(async () => answer(status)));

    const thrown = await serverApi.getNavigationTree('en').catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Response);
    expect((thrown as Response).status).toBe(503);
    expect((thrown as Response).headers.get('Retry-After')).not.toBeNull();
  });

  it('given an address with U+0000, when an article is asked for, then it is not found without asking the API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(serverApi.getArticleContentBySlug('\0', 'ru')).rejects.toMatchObject({ status: 404 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

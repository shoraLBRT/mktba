import { expect, test } from '@playwright/test';
import { API_URL, publishArticle } from './helpers';

// HTTP caching (O-15, #157): public pages and API reads are revalidated by a weak ETag, a publish
// changes the next answer, and nothing signed in or private is stored.

test('a public page is revalidated by its ETag: 304 while unchanged, 200 with the article after a publish', async ({ request }) => {
  const first = await request.get('/');
  expect(first.status()).toBe(200);
  expect(first.headers()['cache-control']).toBe('public, no-cache');
  expect(first.headers()['vary']).toContain('Cookie');
  const etag = first.headers()['etag'];
  expect(etag).toMatch(/^W\/"/);

  const unchanged = await request.get('/', { headers: { 'If-None-Match': etag } });
  expect(unchanged.status()).toBe(304);

  const title = `Кеш главной ${Date.now()}`;
  await publishArticle(request, title, [{ order: 1, opinions: [{ content: 'Текст', isDefault: true, schoolIds: [] }] }]);

  const fresh = await request.get('/', { headers: { 'If-None-Match': etag } });
  expect(fresh.status()).toBe(200);
  expect(fresh.headers()['etag']).not.toBe(etag);
  expect(await fresh.text()).toContain(title);
});

test('the colour theme cookie gives the page another ETag', async ({ request }) => {
  const system = await request.get('/search');
  const dark = await request.get('/search', { headers: { Cookie: 'mktba.theme=dark' } });

  expect(await dark.text()).toContain('data-theme="dark"');
  expect(dark.headers()['etag']).not.toBe(system.headers()['etag']);
});

test('the admin, sign-in and missing pages are never stored', async ({ request }) => {
  for (const path of ['/admin', '/login', '/no-such-page-o15']) {
    const response = await request.get(path);

    expect(response.headers()['cache-control'], path).toBe('no-store');
    expect(response.headers()['etag'], path).toBeUndefined();
  }
});

test('an anonymous API read is revalidated by its ETag; a signed-in one is no-store', async ({ request }) => {
  const anonymous = await request.get(`${API_URL}/articles/recent`);
  expect(anonymous.headers()['cache-control']).toBe('public, no-cache');
  const etag = anonymous.headers()['etag'];
  expect((await request.get(`${API_URL}/articles/recent`, { headers: { 'If-None-Match': etag } })).status()).toBe(304);

  const { headers } = await publishArticle(request, `Кеш API ${Date.now()}`, [{ order: 1, opinions: [{ content: 'Текст', isDefault: true, schoolIds: [] }] }]);
  expect((await request.get(`${API_URL}/articles/recent`, { headers: { 'If-None-Match': etag } })).status()).toBe(200);

  const signedIn = await request.get(`${API_URL}/articles/recent`, { headers });
  expect(signedIn.headers()['cache-control']).toBe('no-store');
  expect(signedIn.headers()['etag']).toBeUndefined();
});

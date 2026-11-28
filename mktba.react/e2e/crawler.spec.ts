import { expect, test } from '@playwright/test';
import { adminCredentials } from './helpers';

// robots.txt and sitemap.xml are served by the SSR app (O-06, #57).

const API_URL = 'http://localhost:5172';

test('robots.txt bars the admin panel, folds tracking params and names the absolute sitemap', async ({ request }) => {
  const response = await request.get('/robots.txt');

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('text/plain');
  const robots = await response.text();
  expect(robots).toContain('Disallow: /admin');
  expect(robots).toMatch(/^Clean-param: mazhab&utm_source&.+ \/$/m);
  expect(robots).toMatch(/^Sitemap: https?:\/\/[^/]+\/sitemap\.xml$/m);
});

test('sitemap.xml lists a published article and leaves a draft out', async ({ request }) => {
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  expect(login.ok()).toBe(true);
  const { accessToken } = await login.json() as { accessToken: string };
  const draft = await request.post(`${API_URL}/articles/content`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: {
      title: `Черновик для карты сайта ${Date.now()}`,
      paragraphs: [{ order: 1, opinions: [{ content: 'Текст', isDefault: true, schoolIds: [] }] }],
    },
  });
  expect(draft.status()).toBe(201);
  const { slug: draftSlug } = await draft.json() as { slug: string };

  const response = await request.get('/sitemap.xml');

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toContain('application/xml');
  const xml = await response.text();
  expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"');
  expect(xml).toMatch(/<loc>https?:\/\/[^/]+\/salat<\/loc><lastmod>\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z<\/lastmod>/);
  expect(xml).not.toContain(`/${draftSlug}<`);
  // Every language's home page, the versions linked to each other (#110).
  expect(xml).toMatch(/<url><loc>https?:\/\/[^/]+\/en\/<\/loc><xhtml:link rel="alternate" hreflang="ru" href="https?:\/\/[^/]+\/"\/>/);
});

test('the home page carries the Yandex and Google verification tags from the server settings (O-12, #61)', async ({ request }) => {
  const html = await (await request.get('/')).text();

  expect(html).toContain('<meta name="yandex-verification" content="e2e-yandex-token"');
  expect(html).toContain('<meta name="google-site-verification" content="e2e-google-token"');
});

test('the IndexNow key file is a 404 while IndexNow is off in the API (O-12, #61)', async ({ request }) => {
  const response = await request.get('/indexnow-key.txt');

  expect(response.status()).toBe(404);
});

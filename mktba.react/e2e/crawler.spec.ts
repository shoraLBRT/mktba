import { expect, test } from '@playwright/test';
import { adminCredentials, publishArticle } from './helpers';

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

test('the Atom feed lists a published article, parses, and the page head links to it (O-14, #156)', async ({ page, request }) => {
  const title = `Статья для ленты ${Date.now()} & <друзья>`;
  const article = await publishArticle(request, title, [{ order: 1, opinions: [{ content: 'Текст для ленты', isDefault: true, schoolIds: [] }] }]);
  try {
    const response = await request.get('/feed.xml');

    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toBe('application/atom+xml; charset=utf-8');
    expect(response.headers()['cache-control']).toBe('public, max-age=3600');
    const xml = await response.text();
    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="ru">');
    expect(xml).toContain(`<title>${title.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')}</title>`);
    expect(xml).toMatch(new RegExp(`<link rel="alternate" type="text/html" href="https?://[^/]+/${article.slug}"/>`));

    // The browser's own XML parser reads it; the page head links to the feed.
    await page.goto('/');
    // A string, not a function: the e2e TypeScript config has no DOM types.
    const parsed = await page.evaluate<{ errors: number; titles: string[] }>(`(() => {
      const doc = new DOMParser().parseFromString(${JSON.stringify(xml)}, 'application/xml');
      return {
        errors: doc.getElementsByTagName('parsererror').length,
        titles: [...doc.getElementsByTagName('entry')].map((entry) => entry.getElementsByTagName('title')[0].textContent),
      };
    })()`);
    expect(parsed.errors).toBe(0);
    expect(parsed.titles).toContain(title);
    await expect(page.locator('head link[rel="alternate"][type="application/atom+xml"]')).toHaveAttribute('href', '/feed.xml');

    const english = await request.get('/en/feed.xml');
    expect(english.status()).toBe(200);
    const englishXml = await english.text();
    expect(englishXml).toContain('xml:lang="en"');
    expect(englishXml).not.toContain(`/${article.slug}"`);
  } finally {
    await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers });
  }
});

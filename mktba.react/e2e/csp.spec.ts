import { expect, test } from '@playwright/test';
import { declineAnalytics, gotoHydrated, logIn, watchCspViolations } from './helpers';

// The strict script CSP (X-06b, #267): every page gets a fresh nonce, React Router's scripts carry it,
// nothing on the public pages or in the admin is blocked, and Metrika still loads and sends hits.

const nonceOf = (policy: string | undefined) => policy?.match(/script-src 'nonce-([^']+)' 'strict-dynamic'/)?.[1];

test('a page gets a fresh nonce on every response, on all its scripts, and keeps its ETag', async ({ request }) => {
  const first = await request.get('/salat');
  const second = await request.get('/salat');
  const policy = first.headers()['content-security-policy'];
  const nonce = nonceOf(policy);
  expect(nonce).toBeTruthy();
  expect(nonceOf(second.headers()['content-security-policy'])).not.toBe(nonce);
  expect(policy).toContain("object-src 'none'");

  const html = await first.text();
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => !tag.includes('application/ld+json'));
  expect(scripts.length).toBeGreaterThan(0);
  for (const tag of scripts) expect(tag).toContain(`nonce="${nonce}"`);

  // The nonce is left out of the ETag, so the page revalidates; the 304 carries no CSP (the stored page keeps its own).
  expect(second.headers()['etag']).toBe(first.headers()['etag']);
  const revalidated = await request.get('/salat', { headers: { 'If-None-Match': first.headers()['etag'] } });
  expect(revalidated.status()).toBe(304);
  expect(revalidated.headers()['content-security-policy']).toBeUndefined();
});

test('the public pages hydrate and navigate with no CSP violations', async ({ page }) => {
  await declineAnalytics(page);
  const { expectNoCspViolations } = await watchCspViolations(page);

  for (const path of ['/', '/salat', '/search?q=салат', '/privacy', '/feedback', '/en/', '/login']) {
    await gotoHydrated(page, path);
    await page.waitForLoadState('networkidle');
  }
  // A client-side navigation, then a reload the browser revalidates (304 from its stored page).
  await gotoHydrated(page, '/');
  await page.getByRole('complementary').getByRole('link', { name: 'Салат', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await page.waitForLoadState('networkidle');

  expectNoCspViolations();
});

test('the admin works with no CSP violations', async ({ page }) => {
  await declineAnalytics(page);
  const { expectNoCspViolations } = await watchCspViolations(page);

  await logIn(page);
  for (const path of ['/admin/articles/tree', '/admin/site-settings', '/admin']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
  }

  expectNoCspViolations();
});

test('with consent, Metrika loads its code and sends hits under the CSP', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('mktba.consent', 'true'));
  const { expectNoCspViolations } = await watchCspViolations(page);
  const hits: string[] = [];

  // The counter number comes from the admin's settings or the build; here it is put into the server's
  // page, whose headers (and so the nonce) are kept. Metrika is faked: its tag.js loads a second script,
  // as the real one does, and that one sends a hit by fetch and one by a pixel.
  await page.route(/\/salat$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const response = await route.fetch();
    const html = (await response.text()).replace('<head>', '<head><meta name="mktba-metrika-counter" content="12345"/>');
    return route.fulfill({ response, body: html });
  });
  await page.route('https://mc.yandex.ru/**', async (route) => {
    const url = route.request().url();
    if (url.endsWith('/metrika/tag.js')) {
      return route.fulfill({
        contentType: 'text/javascript',
        body: "const s = document.createElement('script'); s.src = 'https://mc.yandex.ru/metrika/watch.js'; document.head.appendChild(s);",
      });
    }
    if (url.endsWith('/metrika/watch.js')) {
      return route.fulfill({
        contentType: 'text/javascript',
        body: "fetch('https://mc.yandex.ru/watch/12345?hit=fetch', { method: 'POST', mode: 'no-cors' }); new Image().src = 'https://mc.yandex.ru/watch/12345?hit=pixel';",
      });
    }
    hits.push(url);
    return route.fulfill({ status: 200, contentType: 'image/gif', body: '' });
  });

  await gotoHydrated(page, '/salat');
  await expect.poll(() => hits.length).toBeGreaterThanOrEqual(2);
  expect(hits.every((url) => url.startsWith('https://mc.yandex.ru/watch/12345'))).toBe(true);
  expect(await page.evaluate('typeof window.ym')).toBe('function');

  expectNoCspViolations();
});

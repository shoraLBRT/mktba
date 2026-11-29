import { describe, expect, it } from 'vitest';
import { applyHttpCaching, isPrivatePath, matchesEtag, NO_STORE, PAGE_CACHE_CONTROL, pagePath, weakEtag } from './httpCache.server';

const get = (path: string, headers: Record<string, string> = {}) => new Request(`https://mktba.test${path}`, { headers });
const page = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html', ...headers } });

describe('HTTP caching of pages (O-15)', () => {
  it('gives a public page a weak ETag, revalidation on every visit and Vary: Cookie', async () => {
    const response = await applyHttpCaching(get('/salat'), page('<html>Салат</html>'));

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(PAGE_CACHE_CONTROL);
    expect(response.headers.get('Vary')).toBe('Cookie');
    expect(response.headers.get('ETag')).toMatch(/^W\/"[A-Za-z0-9_-]{22}"$/);
    expect(await response.text()).toBe('<html>Салат</html>');
  });

  it('answers 304 without a body when If-None-Match matches, and 200 once the page changed', async () => {
    const etag = (await applyHttpCaching(get('/salat'), page('v1'))).headers.get('ETag')!;

    const same = await applyHttpCaching(get('/salat', { 'If-None-Match': etag }), page('v1'));
    expect(same.status).toBe(304);
    expect(same.headers.get('ETag')).toBe(etag);
    expect(await same.text()).toBe('');

    const changed = await applyHttpCaching(get('/salat', { 'If-None-Match': etag }), page('v2'));
    expect(changed.status).toBe(200);
    expect(changed.headers.get('ETag')).not.toBe(etag);
  });

  it('keeps the ETag of a page across CSP nonces, and sends no CSP with a 304 (X-06b)', async () => {
    const withNonce = (nonce: string) =>
      page(`<script nonce="${nonce}">hydrate()</script>`, 200, { 'Content-Security-Policy': `script-src 'nonce-${nonce}'` });
    const first = await applyHttpCaching(get('/salat'), withNonce('AAAA1111'), 'AAAA1111');
    const etag = first.headers.get('ETag')!;
    expect(await first.text()).toBe('<script nonce="AAAA1111">hydrate()</script>');

    const second = await applyHttpCaching(get('/salat'), withNonce('BBBB2222'), 'BBBB2222');
    expect(second.headers.get('ETag')).toBe(etag);
    expect(second.headers.get('Content-Security-Policy')).toBe("script-src 'nonce-BBBB2222'");

    const revalidated = await applyHttpCaching(get('/salat', { 'If-None-Match': etag }), withNonce('CCCC3333'), 'CCCC3333');
    expect(revalidated.status).toBe(304);
    expect(revalidated.headers.get('Content-Security-Policy')).toBeNull();

    const edited = await applyHttpCaching(get('/salat'), page('<script nonce="DDDD4444">hydrate(2)</script>'), 'DDDD4444');
    expect(edited.headers.get('ETag')).not.toBe(etag);
  });

  it('differs between the colour themes, which render a different <html>', async () => {
    expect(await weakEtag(new TextEncoder().encode('<html data-theme="dark">').buffer as ArrayBuffer)).not.toBe(
      await weakEtag(new TextEncoder().encode('<html>').buffer as ArrayBuffer),
    );
  });

  it.each(['/admin', '/admin/articles/5', '/login', '/register', '/confirm-email', '/reset-password', '/admin/articles.data'])(
    'never stores %s',
    async (path) => {
      const response = await applyHttpCaching(get(path), page('<html></html>'));

      expect(response.headers.get('Cache-Control')).toBe(NO_STORE);
      expect(response.headers.get('ETag')).toBeNull();
    },
  );

  it.each([404, 500, 503])('never stores a %i', async (status) => {
    const response = await applyHttpCaching(get('/no-such-page'), page('<html></html>', status));

    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe(NO_STORE);
  });

  it('never stores the answer to a form post', async () => {
    const response = await applyHttpCaching(new Request('https://mktba.test/feedback.data', { method: 'POST' }), page('[]'));

    expect(response.headers.get('Cache-Control')).toBe(NO_STORE);
  });

  it('keeps the Cache-Control a route set and leaves redirects alone', async () => {
    const own = await applyHttpCaching(get('/feed.xml'), page('<feed/>', 200, { 'Cache-Control': 'public, max-age=3600' }));
    expect(own.headers.get('Cache-Control')).toBe('public, max-age=3600');
    expect(own.headers.get('ETag')).toBeNull();

    const redirect = await applyHttpCaching(get('/article/salat'), new Response(null, { status: 301, headers: { Location: '/salat' } }));
    expect(redirect.headers.get('Cache-Control')).toBeNull();
  });

  it('reads the page a data request is for', () => {
    expect(pagePath('/salat.data')).toBe('/salat');
    expect(pagePath('/_root.data')).toBe('/');
    expect(isPrivatePath('/login.data')).toBe(true);
    expect(isPrivatePath('/administration')).toBe(false);
    expect(isPrivatePath('/en/salat')).toBe(false);
  });

  it('compares ETags weakly and accepts lists and *', () => {
    expect(matchesEtag('"abc"', 'W/"abc"')).toBe(true);
    expect(matchesEtag('W/"x", W/"abc"', 'W/"abc"')).toBe(true);
    expect(matchesEtag('*', 'W/"abc"')).toBe(true);
    expect(matchesEtag('W/"abd"', 'W/"abc"')).toBe(false);
    expect(matchesEtag(null, 'W/"abc"')).toBe(false);
  });
});

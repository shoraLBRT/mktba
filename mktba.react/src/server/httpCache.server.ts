import { CSP_HEADERS } from './securityHeaders.server';

/**
 * HTTP caching of the site's pages and `.data` requests (O-15, #157; defaults chosen by the agent, open
 * for the owner in #157), applied in `entry.server.tsx`. Resource routes (robots.txt, the sitemaps, the
 * feeds) set their own `Cache-Control` and keep it; hashed assets under `/assets/` are served by
 * `react-router-serve` as `public, max-age=31536000, immutable`.
 *
 * A public page that rendered with 200 gets a weak `ETag` — a hash of its bytes — and
 * `Cache-Control: public, no-cache` with `Vary: Cookie`: the browser keeps it but asks again on every
 * visit, and a matching `If-None-Match` is answered 304 without the body. Revalidating every time is the
 * invalidation "on publish": the hash changes as soon as a publish or an edit changes the page, so no
 * cache serves a page older than the last change, and there is no server-side copy to reset. The page
 * is the same for every reader except the colour theme (the `mktba.theme` cookie, `<html data-theme>`),
 * hence `Vary: Cookie`; the signed-in state never reaches the server render (the session lives in the
 * browser, `/admin/*` is client-only), and the cookie consent is in `localStorage`.
 *
 * A page carries a fresh CSP nonce on every response (X-06b, #267), so the hash is taken with the
 * nonce cut out ({@link etagBody}): the same page gets the same ETag on every request. A 304 carries no
 * CSP header: the browser keeps the headers of its stored page for the headers a 304 leaves out, and
 * its stored page's scripts carry the stored policy's nonce, not this response's.
 *
 * Sign-in, accounts and the admin ({@link PRIVATE_PATHS}), errors (4xx, 5xx) and non-GET requests get
 * `no-store` (unless a route set its own); redirects keep whatever they carry.
 */

export const PAGE_CACHE_CONTROL = 'public, no-cache';
export const NO_STORE = 'no-store';

/** Pages that are never stored: the admin, sign-in and the account pages (their links carry tokens). */
export const PRIVATE_PATHS = ['/admin', '/login', '/register', '/confirm-email', '/reset-password', '/article/new'] as const;

/** The page a `.data` request (a client-side navigation) is for: `/salat.data` → `/salat`, `/_root.data` → `/`. */
export const pagePath = (pathname: string): string => {
  if (pathname === '/_root.data') return '/';
  return pathname.endsWith('.data') ? pathname.slice(0, -'.data'.length) : pathname;
};

export const isPrivatePath = (pathname: string): boolean => {
  const path = pagePath(pathname);
  return PRIVATE_PATHS.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
};

/** Whether the response to `request` may be kept and revalidated: a GET of a public page, not yet given its own `Cache-Control`. */
export const isRevalidatable = (request: Request, headers: Headers): boolean =>
  request.method.toUpperCase() === 'GET' && !headers.has('Cache-Control') && !isPrivatePath(new URL(request.url).pathname);

/** A weak ETag of `body`: the first 16 bytes of its SHA-256, base64url. */
export const weakEtag = async (body: ArrayBuffer): Promise<string> => {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', body)).slice(0, 16);
  const base64 = btoa(String.fromCharCode(...hash)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `W/"${base64}"`;
};

/** The bytes the ETag of `body` is taken from: `body` without the response's CSP nonce. */
export const etagBody = (body: ArrayBuffer, nonce?: string): ArrayBuffer => {
  if (!nonce) return body;
  const text = new TextDecoder().decode(body);
  if (!text.includes(nonce)) return body;
  return new TextEncoder().encode(text.replaceAll(nonce, '')).buffer as ArrayBuffer;
};

/** Whether an `If-None-Match` header matches `etag` by the weak comparison (RFC 9110 §13.1.2). */
export const matchesEtag = (ifNoneMatch: string | null, etag: string): boolean => {
  if (!ifNoneMatch) return false;
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '');
  return ifNoneMatch.split(',').some((tag) => tag.trim() === '*' || opaque(tag) === opaque(etag));
};

/**
 * Sets the caching headers on the response to `request`, as above. A revalidatable 200 is read whole
 * (the bytes, without `nonce`, are hashed) and answered 304 when the request's `If-None-Match` matches.
 */
export const applyHttpCaching = async (request: Request, response: Response, nonce?: string): Promise<Response> => {
  const { status } = response;
  if (status >= 300 && status < 400) return response;
  const headers = new Headers(response.headers);
  if (status !== 200 || !isRevalidatable(request, headers)) {
    if (headers.has('Cache-Control')) return response;
    headers.set('Cache-Control', NO_STORE);
    return new Response(response.body, { status, statusText: response.statusText, headers });
  }

  const body = await response.arrayBuffer();
  const etag = await weakEtag(etagBody(body, nonce));
  headers.set('ETag', etag);
  headers.set('Cache-Control', PAGE_CACHE_CONTROL);
  headers.append('Vary', 'Cookie');
  if (matchesEtag(request.headers.get('If-None-Match'), etag)) {
    headers.delete('Content-Type');
    headers.delete('Content-Length');
    for (const name of CSP_HEADERS) headers.delete(name);
    return new Response(null, { status: 304, headers });
  }
  return new Response(body, { status, headers });
};

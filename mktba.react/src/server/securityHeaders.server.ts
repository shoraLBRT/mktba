import { API_BASE_URL } from '../config';

/**
 * Security headers of the site's responses (X-06, #160; strict script CSP X-06b, #267): pages and
 * `.data` requests (`entry.server.tsx`). The reverse proxy that terminates TLS (`deploy/Caddyfile`)
 * adds HSTS and nosniff to every response, static assets and resource routes (robots.txt, the sitemaps)
 * included; it sets no CSP, so this file is the only source of the site's policy.
 *
 * Every response restricts what cannot break the page: no plugins, no `<base>` from elsewhere, forms
 * only to this site, framing only by this site and by Yandex Metrika (its click and link maps show the
 * page in a frame on metrika.yandex.*). There is no `X-Frame-Options` (it cannot allow Metrika);
 * `frame-ancestors` replaces it.
 *
 * A page (an HTML response) also restricts scripts and where the page loads from: a fresh nonce per
 * response is on every script React Router renders (hydration, the streamed data, scroll
 * restoration); `'strict-dynamic'` lets those scripts load the rest — the route chunks and Metrika's
 * `tag.js`, which the consent-gated loader in `analytics/metrika.ts` inserts. `https:`, `'self'` and
 * `'unsafe-inline'` after it are ignored by every browser that knows `'strict-dynamic'`; they keep the
 * site working in older ones (Safari before 15.4). JSON-LD (`<script type="application/ld+json">`) is
 * a data block, not a script, and needs no nonce. Styles and fonts are not restricted.
 *
 * `CSP_REPORT_ONLY=true` (the site server's environment) sends the page restrictions as
 * `Content-Security-Policy-Report-Only` instead: the browser only reports violations in the console.
 * The default — enforced — was chosen by the agent and is open for the owner in #267.
 */

/** The origins that may frame the site: Yandex Metrika's click map, link map and Webvisor. */
export const METRIKA_FRAME_ANCESTORS = [
  'https://metrika.yandex.ru',
  'https://metrika.yandex.by',
  'https://metrika.yandex.kz',
  'https://metrika.yandex.com',
  'https://metrika.yandex.com.tr',
  'https://webvisor.com',
  'https://*.webvisor.com',
] as const;

/** The hosts Metrika's code sends hits to and Webvisor works through (the counter picks one by the visitor's region). */
export const METRIKA_HOSTS = [
  'mc.yandex.ru',
  'mc.yandex.com',
  'mc.yandex.by',
  'mc.yandex.kz',
  'mc.yandex.az',
  'mc.yandex.uz',
  'mc.yandex.md',
  'mc.yandex.com.tr',
  'mc.yandex.com.am',
  'mc.yandex.com.ge',
  'mc.webvisor.com',
  'mc.webvisor.org',
] as const;

/** The policy of every response; a page adds {@link pageDirectives}. */
export const SITE_CONTENT_SECURITY_POLICY = [
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  `frame-ancestors 'self' ${METRIKA_FRAME_ANCESTORS.join(' ')}`,
].join('; ');

const apiOrigin = (): string[] => {
  try {
    return [new URL(API_BASE_URL).origin];
  } catch {
    return [];
  }
};

const metrika = (scheme: string) => METRIKA_HOSTS.map((host) => `${scheme}://${host}`);

/**
 * The page restrictions for a response whose scripts carry `nonce`: scripts as above; connections to
 * this site, the API (`VITE_API_BASE_URL`) and Metrika; images from this site, the API's `/files/`,
 * `data:`/`blob:` (the editor's previews) and any `https:` host (an article may show an image from
 * elsewhere); frames from this site, `blob:` and Metrika (Webvisor).
 */
export const pageDirectives = (nonce: string): string[] => [
  `script-src 'nonce-${nonce}' 'strict-dynamic' 'self' https: 'unsafe-inline'`,
  ["connect-src 'self'", ...apiOrigin(), ...metrika('https'), ...metrika('wss')].join(' '),
  ["img-src 'self' data: blob: https:", ...apiOrigin()].join(' '),
  ["frame-src 'self' blob:", ...metrika('https')].join(' '),
];

/** Whether the page restrictions are only reported (`CSP_REPORT_ONLY=true`), not enforced. */
export const cspReportOnly = (): boolean => process.env.CSP_REPORT_ONLY?.trim().toLowerCase() === 'true';

/** A fresh nonce for one response: 16 random bytes, base64. */
export const createNonce = (): string => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

export const SITE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};

/** The CSP headers, by name; both are removed from a 304, see `httpCache.server.ts`. */
export const CSP_HEADERS = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'] as const;

/**
 * Adds the security headers to `headers`; a header a route set itself is kept. With `nonce` (a page),
 * the CSP also carries {@link pageDirectives}, enforced or report-only by {@link cspReportOnly}.
 */
export const applySecurityHeaders = (headers: Headers, nonce?: string): Headers => {
  for (const [name, value] of Object.entries(SITE_SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (CSP_HEADERS.some((name) => headers.has(name))) return headers;

  if (!nonce) {
    headers.set('Content-Security-Policy', SITE_CONTENT_SECURITY_POLICY);
  } else if (cspReportOnly()) {
    // frame-ancestors and the rest are ignored in a report-only policy, so they stay enforced.
    headers.set('Content-Security-Policy', SITE_CONTENT_SECURITY_POLICY);
    headers.set('Content-Security-Policy-Report-Only', pageDirectives(nonce).join('; '));
  } else {
    headers.set('Content-Security-Policy', [SITE_CONTENT_SECURITY_POLICY, ...pageDirectives(nonce)].join('; '));
  }
  return headers;
};

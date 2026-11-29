import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleDataRequest } from '../entry.server';
import { applySecurityHeaders, createNonce, pageDirectives, SITE_CONTENT_SECURITY_POLICY } from './securityHeaders.server';

const directive = (policy: string | null, name: string) => policy?.split('; ').find((d) => d.startsWith(`${name} `));

describe('applySecurityHeaders (X-06)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('adds the CSP, nosniff, the referrer and permissions policies', () => {
    const headers = applySecurityHeaders(new Headers({ 'Content-Type': 'text/html' }));

    expect(headers.get('Content-Security-Policy')).toBe(SITE_CONTENT_SECURITY_POLICY);
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('Permissions-Policy')).toContain('camera=()');
    expect(headers.get('Content-Type')).toBe('text/html');
  });

  it('blocks plugins, foreign <base> and forms, and framing except by this site and Metrika', () => {
    const directives = SITE_CONTENT_SECURITY_POLICY.split('; ');

    expect(directives).toContain("object-src 'none'");
    expect(directives).toContain("base-uri 'self'");
    expect(directives).toContain("form-action 'self'");
    expect(directives.find((d) => d.startsWith('frame-ancestors'))).toMatch(
      /^frame-ancestors 'self' https:\/\/metrika\.yandex\.ru /,
    );
  });

  it('gives a page a nonce-based script policy and limits connections and frames (X-06b)', () => {
    const policy = applySecurityHeaders(new Headers(), 'n0nce').get('Content-Security-Policy');

    expect(policy).toContain(SITE_CONTENT_SECURITY_POLICY);
    expect(directive(policy, 'script-src')).toMatch(/^script-src 'nonce-n0nce' 'strict-dynamic'/);
    expect(directive(policy, 'connect-src')).toMatch(/^connect-src 'self' http:\/\/localhost:5172 .*https:\/\/mc\.yandex\.ru .*wss:\/\/mc\.yandex\.ru/);
    expect(directive(policy, 'img-src')).toBe("img-src 'self' data: blob: https: http://localhost:5172");
    expect(directive(policy, 'frame-src')).toMatch(/^frame-src 'self' blob: .*https:\/\/mc\.yandex\.ru/);
    expect(policy).not.toMatch(/default-src|style-src/);
  });

  it('only reports the page policy with CSP_REPORT_ONLY=true, and keeps the rest enforced', () => {
    vi.stubEnv('CSP_REPORT_ONLY', 'true');
    const headers = applySecurityHeaders(new Headers(), 'n0nce');

    expect(headers.get('Content-Security-Policy')).toBe(SITE_CONTENT_SECURITY_POLICY);
    expect(headers.get('Content-Security-Policy-Report-Only')).toBe(pageDirectives('n0nce').join('; '));
  });

  it('makes a different, unguessable nonce every time', () => {
    const nonces = new Set(Array.from({ length: 50 }, createNonce));

    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it('keeps a header the route set itself', () => {
    const headers = applySecurityHeaders(new Headers({ 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'" }), 'n0nce');

    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(headers.get('Content-Security-Policy')).toBe("default-src 'none'");
  });

  it('is applied to data requests, without a script policy (they are not documents)', async () => {
    const response = await handleDataRequest(new Response('[]', { headers: { 'Content-Type': 'text/x-script' } }), {
      request: new Request('https://mktba.test/salat.data'),
    });

    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Content-Security-Policy')).toBe(SITE_CONTENT_SECURITY_POLICY);
  });
});

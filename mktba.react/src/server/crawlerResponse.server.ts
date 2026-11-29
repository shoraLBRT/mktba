import { ATOM_MIME_TYPE } from '../shared/feed';

/** How long crawlers, feed readers and proxies may reuse a sitemap, robots.txt or a feed, in seconds. */
export const CRAWLER_FILE_MAX_AGE = 3600;

const cacheControl = `public, max-age=${CRAWLER_FILE_MAX_AGE}`;

/** A sitemap file as the server sends it. */
export const xmlResponse = (xml: string): Response =>
  new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': cacheControl } });

/**
 * An Atom feed as the server sends it (O-14, #156). While the site is closed from indexing (A-08,
 * #149) it is still served to feed readers, with `X-Robots-Tag: noindex` so it is not indexed either.
 */
export const atomResponse = (xml: string, { noIndex = false }: { noIndex?: boolean } = {}): Response =>
  new Response(xml, {
    headers: {
      'Content-Type': `${ATOM_MIME_TYPE}; charset=utf-8`,
      'Cache-Control': cacheControl,
      ...(noIndex ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  });

/** robots.txt as the server sends it. */
export const textResponse = (text: string): Response =>
  new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': cacheControl } });

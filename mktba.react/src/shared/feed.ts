/**
 * The Atom feeds of new and updated articles (O-14, #156): one per served language, `/feed.xml` in
 * Russian and `/en/feed.xml` in English, built here and served by the resource route `routes/feed.ts`.
 * Every URL is made with {@link localizedPath} and {@link siteUrlFor}, as the sitemap's.
 */
import { localizedPath } from '../localization/language';
import { siteUrlFor } from './siteMeta';
import { escapeXml, w3cDateTime } from './sitemap';
import { articleHref } from './slug';
import type { ArticleFeedEntryDto } from './types/ApiTypes';

/** The feed's file name; a name with a dot is never an article slug, so no reserved slug is needed. */
export const FEED_FILE = 'feed.xml';

/** The MIME type of an Atom feed, in the page's `<link rel="alternate">` and the response. */
export const ATOM_MIME_TYPE = 'application/atom+xml';

/** Path of a language's feed: `/feed.xml`, `/en/feed.xml`. */
export const feedPath = (language: string): string => localizedPath(language, `/${FEED_FILE}`);

/** The feed's own metadata: the site's title, description and name in the feed's language. */
export type FeedMeta = { language: string; title: string; subtitle: string; siteName: string };

// Characters XML 1.0 does not allow at all, even escaped.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

const text = (value: string): string => escapeXml(value.replace(INVALID_XML_CHARACTERS, ''));

/**
 * The entry's id: a tag URI (RFC 4151) on the article id, so a changed slug or site address is not
 * read as a new article by a feed reader.
 */
export const feedEntryId = (siteUrl: string, articleId: number): string =>
  `tag:${new URL(siteUrl).hostname},2026:article/${articleId}`;

/**
 * The Atom document (RFC 4287): the feed's title, subtitle, self and site links, then one entry per
 * article in the API's order (latest change first) with its title, link, dates, credited people and
 * description. The feed's `updated` is its newest entry's, or `now` when it has none.
 */
export const atomFeedXml = (
  entries: readonly ArticleFeedEntryDto[],
  meta: FeedMeta,
  siteUrl: string,
  now: Date = new Date(),
): string => {
  const selfUrl = siteUrlFor(feedPath(meta.language), siteUrl);
  const homeUrl = siteUrlFor(localizedPath(meta.language, '/'), siteUrl);
  const dated = entries.map((entry) => ({
    entry,
    published: w3cDateTime(entry.publishedAt),
    updated: w3cDateTime(entry.updatedAt) ?? w3cDateTime(entry.publishedAt),
  }));
  const feedUpdated = dated.map(({ updated }) => updated).filter((value): value is string => value !== null).sort().at(-1)
    ?? w3cDateTime(now.toISOString())!;

  const entryXml = dated.map(({ entry, published, updated }) => {
    const url = siteUrlFor(localizedPath(meta.language, articleHref(entry.slug)), siteUrl);
    const lines = [
      `<title>${text(entry.title)}</title>`,
      `<link rel="alternate" type="text/html" href="${text(url)}"/>`,
      `<id>${text(feedEntryId(siteUrl, entry.id))}</id>`,
      published ? `<published>${published}</published>` : '',
      `<updated>${updated ?? feedUpdated}</updated>`,
      ...entry.authors.map((name) => `<author><name>${text(name)}</name></author>`),
      entry.summary?.trim() ? `<summary>${text(entry.summary.trim())}</summary>` : '',
    ];
    return `<entry>${lines.join('')}</entry>`;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="${text(meta.language)}">`,
    `<title>${text(meta.title)}</title>`,
    meta.subtitle.trim() ? `<subtitle>${text(meta.subtitle.trim())}</subtitle>` : '',
    `<link rel="self" type="${ATOM_MIME_TYPE}" href="${text(selfUrl)}"/>`,
    `<link rel="alternate" type="text/html" href="${text(homeUrl)}"/>`,
    `<id>${text(selfUrl)}</id>`,
    `<updated>${feedUpdated}</updated>`,
    // Atom wants an author on the feed when an entry has none: the site itself.
    `<author><name>${text(meta.siteName)}</name></author>`,
    ...entryXml,
    '</feed>',
  ].filter(Boolean).join('\n');
};

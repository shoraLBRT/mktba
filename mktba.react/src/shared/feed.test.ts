import { describe, expect, it } from 'vitest';
import { atomFeedXml, feedEntryId, feedPath } from './feed';
import type { ArticleFeedEntryDto } from './types/ApiTypes';

const SITE = 'https://mktba.example';
const META = { language: 'ru', title: 'mktba — исламская wiki', subtitle: 'мнения четырёх мазхабов', siteName: 'mktba' };

const entry = (overrides: Partial<ArticleFeedEntryDto> = {}): ArticleFeedEntryDto => ({
  id: 7,
  title: 'Намаз',
  slug: 'salat',
  summary: 'Описание',
  publishedAt: '2026-11-01T10:00:00',
  updatedAt: '2026-11-20T08:30:00.123',
  authors: ['Автор'],
  ...overrides,
});

const parse = (xml: string) => new DOMParser().parseFromString(xml, 'application/xml');

describe('feed', () => {
  it('given a language, when its feed path is made, then Russian has no prefix and English has /en', () => {
    expect(feedPath('ru')).toBe('/feed.xml');
    expect(feedPath('en')).toBe('/en/feed.xml');
  });

  it('given articles, when the feed is built, then it is well-formed Atom with the site and one entry per article', () => {
    const doc = parse(atomFeedXml([entry(), entry({ id: 8, slug: 'zakat', title: 'Закят', updatedAt: '2026-11-10T00:00:00Z', authors: [] })], META, SITE));

    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    const feed = doc.documentElement;
    expect(feed.namespaceURI).toBe('http://www.w3.org/2005/Atom');
    expect(feed.getAttribute('xml:lang')).toBe('ru');
    expect(feed.querySelector(':scope > title')?.textContent).toBe(META.title);
    expect(feed.querySelector(':scope > subtitle')?.textContent).toBe(META.subtitle);
    expect(feed.querySelector(':scope > link[rel="self"]')?.getAttribute('href')).toBe(`${SITE}/feed.xml`);
    expect(feed.querySelector(':scope > link[rel="alternate"]')?.getAttribute('href')).toBe(`${SITE}/`);
    expect(feed.querySelector(':scope > updated')?.textContent).toBe('2026-11-20T08:30:00Z');
    expect(feed.querySelector(':scope > author > name')?.textContent).toBe('mktba');

    const entries = doc.getElementsByTagName('entry');
    expect(entries).toHaveLength(2);
    const first = entries[0];
    expect(first.querySelector('title')?.textContent).toBe('Намаз');
    expect(first.querySelector('link')?.getAttribute('href')).toBe(`${SITE}/salat`);
    expect(first.querySelector('id')?.textContent).toBe('tag:mktba.example,2026:article/7');
    expect(first.querySelector('published')?.textContent).toBe('2026-11-01T10:00:00Z');
    expect(first.querySelector('updated')?.textContent).toBe('2026-11-20T08:30:00Z');
    expect(first.querySelector('author > name')?.textContent).toBe('Автор');
    expect(first.querySelector('summary')?.textContent).toBe('Описание');
    expect(entries[1].querySelector('author')).toBeNull();
  });

  it('given an English feed, when built, then the links carry /en', () => {
    const xml = atomFeedXml([entry()], { ...META, language: 'en' }, SITE);

    expect(xml).toContain(`<link rel="self" type="application/atom+xml" href="${SITE}/en/feed.xml"/>`);
    expect(xml).toContain(`href="${SITE}/en/salat"`);
    expect(xml).toContain('xml:lang="en"');
  });

  it('given markup and control characters in the texts, when built, then they are escaped or dropped and the XML still parses', () => {
    const xml = atomFeedXml(
      [entry({ title: 'A & B <script>', summary: 'x "y" \u0001z', authors: ["O'Brien <b>"], slug: 'a&b' })],
      { ...META, title: 'S & <T>' },
      SITE,
    );

    expect(xml).toContain('<title>A &amp; B &lt;script&gt;</title>');
    expect(xml).not.toContain('\u0001');
    expect(xml).not.toContain('<script>');
    const doc = parse(xml);
    expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
    expect(doc.querySelector('entry > summary')?.textContent).toBe('x "y" z');
    expect(doc.querySelector('entry > author > name')?.textContent).toBe("O'Brien <b>");
    expect(doc.querySelector('entry > link')?.getAttribute('href')).toBe(`${SITE}/a%26b`);
  });

  it('given no articles, when built, then the feed is dated now and has no entry; a blank summary or subtitle is left out', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const xml = atomFeedXml([], { ...META, subtitle: ' ' }, SITE, now);

    expect(xml).toContain('<updated>2026-11-29T12:00:00Z</updated>');
    expect(xml).not.toContain('<entry>');
    expect(xml).not.toContain('<subtitle>');
    expect(atomFeedXml([entry({ summary: null })], META, SITE)).not.toContain('<summary>');
  });

  it('given a site address with a port, when the entry id is made, then it is a tag URI on the host name', () => {
    expect(feedEntryId('http://localhost:5173', 3)).toBe('tag:localhost,2026:article/3');
  });
});

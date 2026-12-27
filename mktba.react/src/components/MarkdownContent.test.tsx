import { cleanup, render } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalizationProvider } from '../localization/provider';
import { sameMarkdownProps } from '../shared/sameMarkdownProps';
import MarkdownContent from './MarkdownContent';

afterEach(cleanup);

describe('MarkdownContent re-renders', () => {
  const anchors = () => [{ id: 'vudu', text: 'Вуду', linkLabel: 'Ссылка на раздел' }];
  const markers = () => [{ text: '[1]', href: '#source-1', label: 'Источник 1' }];

  it('given new arrays with the same anchors and markers, when compared, then the text is not rendered again', () => {
    expect(sameMarkdownProps(
      { content: 'text', headingAnchors: anchors(), sourceMarkers: markers() },
      { content: 'text', headingAnchors: anchors(), sourceMarkers: markers() },
    )).toBe(true);
    expect(sameMarkdownProps({ content: 'text', headingAnchors: [] }, { content: 'text' })).toBe(true);
  });

  it('given another text, anchor or marker, when compared, then the text is rendered again', () => {
    const base = { content: 'text', headingAnchors: anchors(), sourceMarkers: markers() };

    expect(sameMarkdownProps(base, { ...base, content: 'other' })).toBe(false);
    expect(sameMarkdownProps(base, { ...base, headingAnchors: [{ ...anchors()[0], id: 'vudu-2' }] })).toBe(false);
    expect(sameMarkdownProps(base, { ...base, headingAnchors: undefined })).toBe(false);
    expect(sameMarkdownProps(base, { ...base, sourceMarkers: [...markers(), ...markers()] })).toBe(false);
  });
});

describe('MarkdownContent images and tables (E-07)', () => {
  it('given an image with a caption alone in its paragraph, when rendered, then it is a figure with the caption under it', () => {
    const { container } = render(<MarkdownContent content={'Текст\n\n![Кааба](/files/a.webp "Кааба, вид с севера")\n\nДальше'} />);
    const figure = container.querySelector('figure');

    expect(figure?.querySelector('img')?.getAttribute('alt')).toBe('Кааба');
    expect(figure?.querySelector('img')?.hasAttribute('title')).toBe(false);
    expect(figure?.querySelector('figcaption')?.textContent).toBe('Кааба, вид с севера');
    expect(container.querySelector('p figure, figure p')).toBeNull();
  });

  it('given an image inside running text or without a caption, when rendered, then it is no figure', () => {
    const { container } = render(<MarkdownContent content={'До ![a](/a.webp "подпись") после\n\n![b](/b.webp)'} />);

    expect(container.querySelector('figure')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('title')).toBe('подпись');
  });

  it('given HTML in a caption, when rendered, then it is text, not markup', () => {
    const { container } = render(<MarkdownContent content={'![a](/a.webp "<img src=x onerror=alert(1)><b>x</b>")'} />);

    expect(container.querySelector('figcaption')?.textContent).toBe('<img src=x onerror=alert(1)><b>x</b>');
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('figcaption b')).toBeNull();
  });

  it('given a captioned image and a table, when rendered on the server, then the HTML has the figure and the table', () => {
    const html = renderToString(<MarkdownContent content={'![Кааба](/a.webp "Кааба <b>x</b>")\n\n| a |\n| - |\n| 1 |'} />);

    expect(html).toMatch(/<figure><img [^>]*alt="Кааба"[^>]*><figcaption>Кааба &lt;b&gt;x&lt;\/b&gt;<\/figcaption><\/figure>/);
    expect(html).toMatch(/<div class="article-table"><table><thead><tr><th>a<\/th>/);
  });

  it('given a table, when rendered, then it sits in its own scroll box', () => {
    const { container } = render(<MarkdownContent content={'| a | b |\n| - | - |\n| 1 | 2 |'} />);

    expect(container.querySelector('div.article-table > table th')?.textContent).toBe('a');
  });
});

describe('MarkdownContent', () => {
  it('renders GitHub Flavored Markdown tables, strikethrough and autolinks', () => {
    const { container } = render(
      <MarkdownContent content={'| a | b |\n| - | - |\n| 1 | 2 |\n\n~~old~~ https://mktba.ru'} />,
    );

    expect(container.querySelectorAll('table td')).toHaveLength(2);
    expect(container.querySelector('del')?.textContent).toBe('old');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://mktba.ru');
  });

  it('opens external links in a new tab and keeps anchor links in place', () => {
    const { container } = render(<MarkdownContent content={'[out](https://example.com) [in](#part)'} />);
    const [external, anchor] = container.querySelectorAll('a');

    expect(external.getAttribute('target')).toBe('_blank');
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    expect(anchor.hasAttribute('target')).toBe(false);
  });

  it('given a link to an article of the site, when rendered, then it stays in the tab with its address', () => {
    const { container } = render(
      <MemoryRouter>
        <MarkdownContent content={'[намаз](/namaz#p-3) [чужой](//example.com/x)'} />
      </MemoryRouter>,
    );
    const [internal, protocolRelative] = container.querySelectorAll('a');

    expect(internal.getAttribute('href')).toBe('/namaz#p-3');
    expect(internal.hasAttribute('target')).toBe(false);
    expect(protocolRelative.getAttribute('target')).toBe('_blank');
  });

  it('loads images lazily so they do not compete with the text above them', () => {
    const { container } = render(<MarkdownContent content={'![map](/map.png)'} />);
    const image = container.querySelector('img');

    expect(image?.getAttribute('loading')).toBe('lazy');
    expect(image?.getAttribute('decoding')).toBe('async');
    expect(image?.getAttribute('alt')).toBe('map');
  });

  it('starts headings below the page h1 so the article keeps a single h1', () => {
    const { container } = render(<MarkdownContent content={'# Part\n\n## Detail\n\n# Next'} />);
    const levels = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((heading) => heading.tagName);

    expect(levels).toEqual(['H2', 'H3', 'H2']);
  });

  it('lifts content that starts at a deep level and closes skipped levels', () => {
    const { container } = render(<MarkdownContent content={'### Part\n\n###### Deep\n\n#### Child'} />);
    const levels = [...container.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((heading) => heading.tagName);

    expect(levels).toEqual(['H2', 'H3', 'H3']);
  });

  it('keeps an empty alt only when the markdown image has no description', () => {
    const { container } = render(<MarkdownContent content={'![](/divider.png)'} />);

    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('given heading anchors, when rendered, then each heading gets its id and a link to itself', () => {
    const { container } = render(
      <MarkdownContent
        content={'## Условия\n\nТекст\n\n### Ният'}
        headingAnchors={[
          { id: 'usloviya', text: 'Условия', linkLabel: 'Ссылка на раздел «Условия»' },
          { id: 'niyat', text: 'Ният', linkLabel: 'Ссылка на раздел «Ният»' },
        ]}
      />,
    );

    const headings = [...container.querySelectorAll('h2, h3')];
    expect(headings.map((heading) => heading.id)).toEqual(['usloviya', 'niyat']);
    expect(headings.map((heading) => heading.getAttribute('aria-label'))).toEqual(['Условия', 'Ният']);
    const links = [...container.querySelectorAll('a.heading-anchor')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['#usloviya', '#niyat']);
    expect(links.map((link) => link.getAttribute('aria-label'))).toEqual([
      'Ссылка на раздел «Условия»',
      'Ссылка на раздел «Ният»',
    ]);
    expect(links.every((link) => link.getAttribute('target') === null)).toBe(true);
  });

  it('given no heading anchors, when rendered, then headings carry neither an id nor a link', () => {
    const { container } = render(<MarkdownContent content={'## Условия'} />);

    expect(container.querySelector('h2')?.id).toBe('');
    expect(container.querySelector('a')).toBeNull();
  });

  it('given fewer anchors than headings, when rendered, then the extra heading stays plain', () => {
    const { container } = render(
      <MarkdownContent
        content={'## One\n\n## Two'}
        headingAnchors={[{ id: 'one', text: 'One', linkLabel: 'Link to One' }]}
      />,
    );

    expect([...container.querySelectorAll('h2')].map((heading) => heading.id)).toEqual(['one', '']);
    expect(container.querySelectorAll('a.heading-anchor')).toHaveLength(1);
  });

  it('renders nothing for empty content', () => {
    const { container } = render(<MarkdownContent content="" />);

    expect(container.textContent).toBe('');
  });
});

describe('MarkdownContent: Arabic (R-15)', () => {
  it('given an Arabic phrase inside a Russian sentence, when rendered, then the phrase is an isolated Arabic span', () => {
    const { container } = render(<MarkdownContent content={'Он сказал: «السلام عليكم», и ушёл.'} />);
    const paragraph = container.querySelector('p');
    const span = paragraph?.querySelector('span.arabic');

    expect(paragraph?.hasAttribute('dir')).toBe(false);
    expect(span?.textContent).toBe('السلام عليكم');
    expect(span?.getAttribute('lang')).toBe('ar');
    expect(span?.getAttribute('dir')).toBe('rtl');
    expect(paragraph?.textContent).toBe('Он сказал: «السلام عليكم», и ушёл.');
  });

  it('given a paragraph of Arabic only in a quote, when rendered, then the paragraph itself is right-to-left and the translation is not', () => {
    const { container } = render(
      <MarkdownContent content={'> بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n>\n> Во имя Аллаха, Милостивого, Милосердного.'} />,
    );
    const [ayah, translation] = container.querySelectorAll('blockquote p');

    expect(ayah.className).toBe('arabic-block');
    expect(ayah.getAttribute('lang')).toBe('ar');
    expect(ayah.getAttribute('dir')).toBe('rtl');
    expect(ayah.querySelector('span')).toBeNull();
    expect(translation.hasAttribute('dir')).toBe(false);
  });

  it('given Arabic in bold and in code, when rendered, then the bold run is marked and the code is left as written', () => {
    const { container } = render(<MarkdownContent content={'Слово **صلاة** и код `صلاة`.'} />);

    expect(container.querySelector('strong span.arabic')?.textContent).toBe('صلاة');
    expect(container.querySelector('code')?.querySelector('span')).toBeNull();
  });
});

describe('MarkdownContent ayah and hadith blocks (E-08)', () => {
  // Placeholder text only: the religious content of the articles is the owner's.
  const ayah = '> [!ayah] Коран, 1:1\n>\n> نص عربي\n>\n> Перевод **для** теста';

  it('given a marked blockquote, when rendered, then it is a figure: the Arabic right-to-left, the translation, the kind and source', () => {
    const { container } = render(
      <LocalizationProvider>
        <MarkdownContent content={`Текст\n\n${ayah}\n\nДальше`} />
      </LocalizationProvider>,
    );
    const figure = container.querySelector('figure.scripture');
    const [arabic, translation] = Array.from(figure?.querySelectorAll('blockquote > p') ?? []);

    expect(figure?.getAttribute('data-kind')).toBe('ayah');
    expect(arabic.getAttribute('lang')).toBe('ar');
    expect(arabic.getAttribute('dir')).toBe('rtl');
    expect(arabic.textContent).toBe('نص عربي');
    expect(translation.querySelector('strong')?.textContent).toBe('для');
    expect(figure?.querySelector('figcaption .scripture-kind')?.textContent).toBe('Аят');
    expect(figure?.querySelector('figcaption cite')?.textContent).toBe('Коран, 1:1');
    expect(container.textContent).not.toContain('[!ayah]');
  });

  it('given a hadith without a reference, an escaped marker and a plain quote, when rendered, then only the marked ones are blocks', () => {
    const { container } = render(
      <LocalizationProvider>
        <MarkdownContent content={'> \\[!hadith]\n>\n> نص\n\n> Цитата'} />
      </LocalizationProvider>,
    );

    expect(container.querySelectorAll('figure.scripture')).toHaveLength(1);
    expect(container.querySelector('figure.scripture')?.getAttribute('data-kind')).toBe('hadith');
    expect(container.querySelector('figure.scripture figcaption')?.textContent).toBe('Хадис');
    expect(container.querySelector('figure.scripture cite')).toBeNull();
    expect(container.querySelectorAll('blockquote')).toHaveLength(2);
  });

  it('given HTML in the reference, when rendered on the server, then it is escaped text in a figure', () => {
    const html = renderToString(
      <MemoryRouter>
        <MarkdownContent content={'> [!ayah] Коран <b>1:1</b> <img src="/x.webp">\n>\n> نص'} />
      </MemoryRouter>,
    );

    expect(html).toMatch(/<figcaption><cite>Коран .*&lt;b&gt;.*1:1.*&lt;img src=&quot;\/x\.webp&quot;&gt;<\/cite><\/figcaption><\/figure>/);
    expect(html).toContain('<figure class="scripture" data-kind="ayah">');
    expect(html).toContain('<p lang="ar" dir="rtl" class="arabic-block">نص</p>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
  });
});

describe('MarkdownContent footnote markers of sources (E-09)', () => {
  const markers = [
    { text: '[1]', href: '#source-2', label: 'Источник 1: Коран, 2:255' },
    { text: '[2]', href: '#source-1', label: 'Источник 2: аль-Бухари. Сахих' },
  ];

  it('given markers, when the text ends with a paragraph, then they end that paragraph as named links to the entries', () => {
    const { container } = render(<MarkdownContent content={'Первый\n\nВторой'} sourceMarkers={markers} />);
    const [first, last] = Array.from(container.querySelectorAll('p'));
    const links = Array.from(last.querySelectorAll('sup.source-refs > a'));

    expect(first.querySelector('sup')).toBeNull();
    expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-label')])).toEqual([
      ['[1]', '#source-2', 'Источник 1: Коран, 2:255'],
      ['[2]', '#source-1', 'Источник 2: аль-Бухари. Сахих'],
    ]);
  });

  it('given markers, when the text ends with a list, then they get a paragraph of their own after it', () => {
    const { container } = render(<MarkdownContent content={'- пункт'} sourceMarkers={markers} />);

    expect(container.querySelector('li sup')).toBeNull();
    expect(container.lastElementChild?.matches('p.source-refs-line')).toBe(true);
  });

  it('given a marker with markup in its text, when rendered on the server, then it stays text', () => {
    const html = renderToString(<MarkdownContent content="Текст" sourceMarkers={[{ text: '<b>1</b>', href: '#source-1', label: '"><img>' }]} />);

    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<img');
  });
});

describe('MarkdownContent attributes', () => {
  it("given links, images, headings and tables, when rendered, then none carries react-markdown's `node` as an attribute", () => {
    const content = '## Раздел\n\n[якорь](#a) [внешняя](https://example.com) [статья](/salat) ![к](/files/a.webp)\n\n| a |\n|---|\n| b |';
    const html = renderToString(
      <MemoryRouter>
        <MarkdownContent content={content} headingAnchors={[{ id: 'razdel', text: 'Раздел', linkLabel: 'Ссылка' }]} />
      </MemoryRouter>,
    );

    expect(html).toContain('href="https://example.com"');
    expect(html).not.toContain('[object Object]');
  });

  it('given a script address or raw HTML, when rendered, then neither reaches the page', () => {
    const html = renderToString(<MarkdownContent content={'[x](javascript:alert(1)) <img src=x onerror=alert(1)>'} />);

    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<img');
  });
});

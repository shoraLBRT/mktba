import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { ArticleFooter } from './ArticleFooter';

type FooterProps = Parameters<typeof ArticleFooter>[0];

const renderFooter = (props: Partial<FooterProps>) =>
  render(
    <MemoryRouter>
      <LocalizationProvider>
        <ArticleFooter sources={[]} childArticles={[]} relatedArticles={[]} previous={null} next={null} errorReportHref="/feedback?type=article-error&article=7" {...props} />
      </LocalizationProvider>
    </MemoryRouter>,
  );

const hrefs = (container: HTMLElement) =>
  within(container).getAllByRole('link').map((link) => link.getAttribute('href'));

describe('ArticleFooter', () => {
  it('given nothing else to show, when rendered, then the footer still offers to report an error in the article', () => {
    renderFooter({});

    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByTestId('article-navigation')).toBeNull();
    expect(screen.getByRole('link', { name: 'Сообщить об ошибке' }).getAttribute('href'))
      .toBe('/feedback?type=article-error&article=7');
  });

  it('given cited sources, when rendered, then they are a numbered list under a second-level heading with links back to the paragraphs', () => {
    renderFooter({
      sources: [
        {
          source: { id: 1, kind: 'HadithCollection', title: 'Сахих', author: 'аль-Бухари', details: 'Бейрут, 2002', url: 'https://example.com/sahih' },
          citations: [{ paragraphId: 10, locator: '№ 1' }, { paragraphId: 20, locator: '№ 52' }],
        },
        { source: { id: 2, kind: 'Quran', title: 'Коран' }, citations: [{ paragraphId: 10, locator: null }] },
      ],
    });

    const block = screen.getByRole('region', { name: 'Источники' });
    expect(within(block).getByRole('heading', { level: 2, name: 'Источники' }).tagName).toBe('H2');
    expect(within(block).getByRole('list').tagName).toBe('OL');
    expect(within(block).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'аль-Бухари. Сахих. Бейрут, 2002 — № 1, № 52',
      'Коран — в тексте',
    ]);
    expect(hrefs(block)).toEqual(['https://example.com/sahih', '#p-10', '#p-20', '#p-10']);
    expect(within(block).getByRole('link', { name: 'Сахих' }).getAttribute('rel')).toBe('noopener noreferrer');
    // E-09 (#145): the table of contents and the text's footnote markers lead to the block and its entries.
    expect(block.id).toBe('article-sources');
    expect(within(block).getAllByRole('listitem').map((item) => item.id)).toEqual(['source-1', 'source-2']);
  });

  it('given every kind of block, when rendered, then the sources stay with the article and the navigation and the actions are groups of the footer (R-22)', () => {
    renderFooter({
      sources: [{ source: { id: 2, kind: 'Quran', title: 'Коран' }, citations: [{ paragraphId: 10, locator: null }] }],
      childArticles: [{ id: 2, slug: 'usloviya', title: 'Условия намаза', hasContent: true }],
      relatedArticles: [{ id: 7, slug: 'post', title: 'Пост' }],
      mentionedIn: [{ id: 9, slug: 'safar', title: 'Сафар' }],
      verification: <p>marks</p>,
    });

    const footer = screen.getByTestId('article-footer');
    const navigation = within(footer).getByTestId('article-navigation');
    const actions = within(footer).getByTestId('article-actions');
    expect(footer.contains(screen.getByRole('region', { name: 'Источники' }))).toBe(false);
    expect(within(navigation).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent))
      .toEqual(['В этом разделе', 'Связанные статьи', 'Упоминается в']);
    expect(navigation.className).not.toContain('xl:hidden');
    expect(within(actions).getByText('marks').tagName).toBe('P');
    expect(hrefs(actions)).toEqual(['/feedback?type=article-error&article=7']);
    expect(within(actions).queryByRole('navigation')).toBeNull();
  });

  it('given child articles, when rendered, then they are listed in order under a second-level heading', () => {
    renderFooter({
      childArticles: [
        { id: 2, slug: 'usloviya', title: 'Условия намаза', hasContent: true, isVerified: true },
        { id: 3, slug: 'vremya', title: 'Время намаза', hasContent: true },
      ],
    });

    const block = screen.getByRole('navigation', { name: 'В этом разделе' });
    expect(within(block).getByRole('heading', { level: 2, name: 'В этом разделе' }).tagName).toBe('H2');
    // V-08 (#124): a verified child carries the mark.
    expect(within(block).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Условия намаза✓Проверено учёными', 'Время намаза']);
    expect(hrefs(block)).toEqual(['/usloviya', '/vremya']);
  });

  it('given a stub among the children, when rendered, then its title is shown without a link', () => {
    renderFooter({
      childArticles: [
        { id: 2, slug: 'usloviya', title: 'Условия намаза', hasContent: false },
        { id: 3, slug: 'vremya', title: 'Время намаза', hasContent: true },
      ],
    });

    const block = screen.getByRole('navigation', { name: 'В этом разделе' });
    expect(within(block).getByText('Условия намаза').tagName).toBe('LI');
    expect(hrefs(block)).toEqual(['/vremya']);
  });

  it('given related articles, when rendered, then they are linked by slug', () => {
    renderFooter({ relatedArticles: [{ id: 7, slug: 'post', title: 'Пост' }] });

    const block = screen.getByRole('navigation', { name: 'Связанные статьи' });
    expect(within(block).getByRole('heading', { level: 2, name: 'Связанные статьи' }).tagName).toBe('H2');
    expect(hrefs(block)).toEqual(['/post']);
    // Wide screens have them in the sidebar, so the group holding nothing else goes with the block.
    expect(screen.getByTestId('article-navigation').className).toContain('xl:hidden');
  });

  it('given articles mentioning this one, when rendered, then «Упоминается в» links them on every width', () => {
    renderFooter({ mentionedIn: [{ id: 9, slug: 'safar', title: 'Сафар' }] });

    const block = screen.getByRole('navigation', { name: 'Упоминается в' });
    expect(block.className).not.toContain('xl:hidden');
    expect(hrefs(block)).toEqual(['/safar']);
    expect(screen.queryByRole('navigation', { name: 'Связанные статьи' })).toBeNull();
  });

  it('given both neighbours, when rendered, then the previous and the next article are linked with rel', () => {
    renderFooter({
      previous: { id: 1, slug: 'omovenie', title: 'Омовение' },
      next: { id: 3, slug: 'post', title: 'Пост' },
    });

    const block = screen.getByRole('navigation', { name: 'Соседние статьи' });
    const [previous, next] = within(block).getAllByRole('link');
    expect(previous.textContent).toBe('Предыдущая статья Омовение');
    expect(previous.getAttribute('href')).toBe('/omovenie');
    expect(previous.getAttribute('rel')).toBe('prev');
    expect(next.textContent).toBe('Следующая статья Пост');
    expect(next.getAttribute('href')).toBe('/post');
    expect(next.getAttribute('rel')).toBe('next');
  });

  it('given only the next article, when rendered, then there is no previous link and no other block', () => {
    renderFooter({ next: { id: 3, slug: 'post', title: 'Пост' } });

    expect(screen.getAllByRole('navigation')).toHaveLength(1);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('rel'))).toEqual(['next', null]);
    expect(screen.queryByRole('heading')).toBeNull();
  });
});

import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import type { ArticleInfoData } from '../../shared/articleInfo';
import { ArticlePrintInfo } from './ArticleInfo';

const renderInfo = (info: ArticleInfoData) =>
  render(
    <MemoryRouter>
      <LocalizationProvider>
        <ArticlePrintInfo {...info} />
      </LocalizationProvider>
    </MemoryRouter>,
  );

const rows = () => [...screen.getByTestId('article-print-info').querySelectorAll('dl > div')].map((row) => row.textContent);
const section = { id: 1, slug: 'stolpy', title: 'Столпы ислама', hasContent: true };

describe('ArticleInfo', () => {
  it('given every value, when rendered, then the rows follow the order of the block', () => {
    renderInfo({
      section,
      authors: [{ displayName: 'Ахмад Иванов', slug: 'ahmad-ivanov' }],
      publishedAt: '2026-11-01T09:00:00Z',
      updatedAt: '2026-11-19T10:00:00.1234567Z',
      editCount: 3,
      readingMinutes: 7,
    });

    expect(rows()).toEqual([
      'Раздел: Столпы ислама',
      'Автор: Ахмад Иванов',
      'Опубликовано: 1 ноября 2026 г.',
      'Обновлено: 19 ноября 2026 г.',
      'Число правок: 3',
      'Время чтения: около 7 мин',
    ]);
    expect([...document.querySelectorAll('time')].map((time) => time.getAttribute('datetime'))).toEqual([
      '2026-11-01T09:00:00.000Z',
      '2026-11-19T10:00:00.123Z',
    ]);
    expect(screen.getByRole('link', { name: 'Столпы ислама' }).getAttribute('href')).toBe('/stolpy');
    const author = screen.getByRole('link', { name: 'Ахмад Иванов' });
    expect(author.getAttribute('href')).toBe('/authors/ahmad-ivanov');
    expect(author.getAttribute('rel')).toBe('author');
  });

  it('given a top-level stub without named authors, edited only on its first day, when rendered, then only the publication date is left', () => {
    renderInfo({
      section: undefined, authors: [], publishedAt: '2026-11-01T09:00:00Z', updatedAt: '2026-11-01T18:00:00Z', editCount: 0, readingMinutes: null,
    });

    expect(rows()).toEqual(['Опубликовано: 1 ноября 2026 г.']);
  });

  it('given a section without a page and a co-author without one, when rendered, then they are named without a link', () => {
    renderInfo({
      section: { ...section, hasContent: false },
      authors: [{ displayName: 'Ахмад Иванов', slug: 'ahmad-ivanov' }, { displayName: 'Умар Петров', slug: null }],
    });

    expect(rows()).toEqual(['Раздел: Столпы ислама', 'Авторы: Ахмад Иванов, Умар Петров']);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('given nothing to say, when rendered, then renders nothing', () => {
    const { container } = renderInfo({ authors: [], publishedAt: null, updatedAt: null, editCount: null, readingMinutes: null });

    expect(container.innerHTML).toBe('');
  });
});

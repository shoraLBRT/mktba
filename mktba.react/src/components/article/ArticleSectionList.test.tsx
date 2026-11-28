import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { sectionEntries } from '../../shared/articleTree';
import type { NavigationArticleDto } from '../../shared/types/ApiTypes';
import { ArticleSectionList } from './ArticleSectionList';

const node = (id: number, title: string, children: NavigationArticleDto[] = [], hasContent = true) =>
  ({ id, title, slug: `a${id}`, status: 'Published', hasContent, isVerified: id === 3, children }) as unknown as NavigationArticleDto;

const section = node(1, 'Ибадат', [
  node(2, 'Намаз', [node(3, 'Омовение')]),
  node(4, 'Пост', [node(5, 'Сухур')], false),
  node(6, 'Пустая заглушка', [], false),
], false);

const renderList = () =>
  render(
    <MemoryRouter>
      <LocalizationProvider>
        <ArticleSectionList entries={sectionEntries(section)} />
      </LocalizationProvider>
    </MemoryRouter>,
  );

describe('ArticleSectionList', () => {
  it('given a section, when rendered, then links every article under it in tree order with the nested ones inside', () => {
    renderList();

    const list = screen.getByRole('region', { name: 'Статьи раздела' });
    expect(within(list).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/a2', '/a3', '/a4', '/a5']);
    const namaz = within(list).getByRole('link', { name: 'Намаз' }).closest('li') as HTMLElement;
    expect(within(namaz).getByRole('link', { name: 'Омовение' })).toBeTruthy();
  });

  it('given a section, when rendered, then counts the articles with content and leaves out the empty stub', () => {
    renderList();

    expect(screen.getByText('3 статьи в разделе')).toBeTruthy();
    expect(screen.queryByText('Пустая заглушка')).toBeNull();
  });
});

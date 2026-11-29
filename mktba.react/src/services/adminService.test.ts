import { beforeEach, describe, expect, it, vi } from 'vitest';
import apiClient from '../shared/api-client/ApiClient';
import type { ArticleContentDto } from '../shared/types/ApiTypes';
import { createSection, renameArticle } from './adminService';

vi.mock('../shared/api-client/ApiClient', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));

// #188: the tree's create and rename go through the content save, the one path that writes a revision.
describe('tree writes through the content save', () => {
  beforeEach(() => {
    vi.mocked(apiClient.get).mockReset();
    vi.mocked(apiClient.post).mockReset();
    vi.mocked(apiClient.put).mockReset();
  });

  it('given a title and a parent, when a section is created, then it is an article without paragraphs', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 9 } });

    const created = await createSection('  Сунны ', 1);

    expect(created.id).toBe(9);
    expect(apiClient.post).toHaveBeenCalledWith('/articles/content', { title: 'Сунны', parentArticleId: 1, paragraphs: [] });
  });

  it('given no parent, when a section is created, then it goes to the top level', async () => {
    vi.mocked(apiClient.post).mockResolvedValue({ data: { id: 10 } });

    await createSection('Раздел');

    expect(apiClient.post).toHaveBeenCalledWith('/articles/content', { title: 'Раздел', parentArticleId: null, paragraphs: [] });
  });

  it('given a new title, when renamed, then the content as read is saved with it, based on the version read', async () => {
    const content = {
      id: 3,
      title: 'Время',
      slug: 'vremya',
      paragraphs: [{ id: 5, order: 1, opinions: [{ id: 6, content: 'Текст', isDefault: true, schoolIds: [] }] }],
      tags: ['намаз'],
      version: 4,
    } as unknown as ArticleContentDto;
    vi.mocked(apiClient.get).mockResolvedValue({ data: content });
    vi.mocked(apiClient.put).mockResolvedValue({ headers: {} });

    await renameArticle(3, ' Время намаза ');

    expect(apiClient.get).toHaveBeenCalledWith('/articles/3/content', { params: { edit: true } });
    expect(apiClient.put).toHaveBeenCalledWith('/articles/3/content', { ...content, title: 'Время намаза', expectedVersion: 4 });
  });
});

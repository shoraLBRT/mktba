import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { getArticleComments } from '../../services/commentService';
import { SCROLL_SETTLE_MS } from '../../shared/pageScroll';
import { ArticleCommentsSlot } from './ArticleCommentsSlot';

vi.mock('../../services/commentService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/commentService')>()),
  getArticleComments: vi.fn(),
}));

const tree = () => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <LocalizationProvider>
      <MemoryRouter>
        <ArticleCommentsSlot articleId={12} />
      </MemoryRouter>
    </LocalizationProvider>
  </QueryClientProvider>
);

afterEach(() => {
  cleanup();
  vi.mocked(getArticleComments).mockReset();
});

describe('ArticleCommentsSlot', () => {
  it('puts only the heading and the button into the server HTML: no comment text, no link', () => {
    const html = renderToString(tree());

    expect(html).toContain('Комментарии');
    expect(html).toContain('Показать комментарии');
    expect(html).not.toContain('<a ');
    expect(getArticleComments).not.toHaveBeenCalled();
  });

  it('loads the comments when the reader asks for them', async () => {
    vi.mocked(getArticleComments).mockResolvedValue({
      items: [{ id: 1, parentId: null, authorName: 'Аиша', body: 'Спасибо', isDeleted: false, isHidden: false, isPending: false, isMine: false, canEdit: false, canDelete: false, canReport: false, createdAt: '2026-11-26T10:00:00Z', editedAt: null, isArticleAuthor: false, isScholar: false, isPinned: false, canPin: false }],
      total: 1,
      threads: 1,
      page: 1,
      pageSize: 20,
      viewer: { canComment: false, block: 'SignInRequired', isSubscribed: false },
      paragraphs: [],
    });

    render(tree());
    expect(getArticleComments).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Показать комментарии' }));

    // The chunk is imported for real here: give it time when the whole suite runs at once.
    expect(await screen.findByText('Спасибо', {}, { timeout: 10_000 })).toBeTruthy();
    expect(getArticleComments).toHaveBeenCalledWith(12, 1);
  });

  it('opens the comments at once when the address leads to them, as a notification link does (C-05)', async () => {
    vi.mocked(getArticleComments).mockResolvedValue({
      items: [],
      total: 0,
      threads: 0,
      page: 1,
      pageSize: 20,
      viewer: { canComment: false, block: 'SignInRequired', isSubscribed: false },
      paragraphs: [],
    });
    window.location.hash = '#comments';
    try {
      render(tree());

      expect(screen.queryByRole('button', { name: 'Показать комментарии' })).toBeNull();
      await vi.waitFor(() => expect(getArticleComments).toHaveBeenCalledWith(12, 1), { timeout: 10_000 });
    } finally {
      window.location.hash = '';
    }
  });

  it('given the reader scrolling towards the comments, when they come near, then they load only once the scroll settles (#365)', () => {
    vi.mocked(getArticleComments).mockReturnValue(new Promise(() => {}));
    let report: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: typeof report) {
          report = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    vi.useFakeTimers();
    try {
      render(tree());
      const show = () => screen.queryByRole('button', { name: 'Показать комментарии' });

      act(() => report?.([{ isIntersecting: true }]));
      act(() => {
        vi.advanceTimersByTime(SCROLL_SETTLE_MS / 2);
        window.dispatchEvent(new Event('scroll'));
        vi.advanceTimersByTime(SCROLL_SETTLE_MS / 2);
      });
      expect(show()).not.toBeNull();

      act(() => {
        vi.advanceTimersByTime(SCROLL_SETTLE_MS);
      });
      expect(show()).toBeNull();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

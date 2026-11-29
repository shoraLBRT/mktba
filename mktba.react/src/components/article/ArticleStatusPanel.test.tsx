import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { changeArticleStatus, getArticleById } from '../../services/adminService';
import { ApiError } from '../../shared/api-client/apiError';
import type { ArticleReadDto } from '../../shared/types/ApiTypes';
import { ArticleStatusPanel } from './ArticleStatusPanel';

vi.mock('../../services/adminService', () => ({
  getArticleById: vi.fn(),
  changeArticleStatus: vi.fn(),
}));

const fetchArticle = vi.mocked(getArticleById);
const changeStatus = vi.mocked(changeArticleStatus);

const article = (overrides: Partial<ArticleReadDto>): ArticleReadDto => ({
  id: 7,
  title: 'Намаз',
  slug: 'namaz',
  parentArticleId: null,
  order: 0,
  status: 'Draft',
  allowedTransitions: ['InReview'],
  hasContent: true,
  createdAt: '2026-11-01T09:00:00Z',
  updatedAt: '2026-11-01T09:00:00Z',
  ...overrides,
});

const renderPanel = (onChanged = vi.fn(), onError = vi.fn(), extra: Partial<Parameters<typeof ArticleStatusPanel>[0]> = {}) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LocalizationProvider>
        <ArticleStatusPanel articleId={7} onChanged={onChanged} onError={onError} {...extra} />
      </LocalizationProvider>
    </QueryClientProvider>,
  );
  return { onChanged, onError };
};

describe('ArticleStatusPanel', () => {
  beforeEach(() => {
    fetchArticle.mockReset();
    changeStatus.mockReset();
  });

  it('given an article in review, when rendered, then shows its status and one button per allowed move', async () => {
    fetchArticle.mockResolvedValue(article({ status: 'InReview', allowedTransitions: ['Published', 'Draft'] }));

    renderPanel();

    expect(await screen.findByText('На проверке')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Опубликовать' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Вернуть в черновики' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Убрать в архив' })).toBeNull();
  });

  it('given a draft, when submitting for review, then calls the API and reports the new status', async () => {
    fetchArticle.mockResolvedValue(article({}));
    changeStatus.mockResolvedValue(article({ status: 'InReview', allowedTransitions: ['Published', 'Draft'] }));
    const { onChanged } = renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Отправить на проверку' }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledWith('InReview'));
    expect(changeStatus).toHaveBeenCalledWith(7, 'InReview');
  });

  it('given the API rejects the move, when clicking, then reports the error', async () => {
    fetchArticle.mockResolvedValue(article({}));
    changeStatus.mockRejectedValue(new ApiError('Статью нельзя перевести в этот статус из текущего.', 400));
    const { onChanged, onError } = renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Отправить на проверку' }));

    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining('Статью нельзя перевести')));
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('given unsaved edits, when the save before the move is refused, then the status is not changed', async () => {
    fetchArticle.mockResolvedValue(article({}));
    const beforeChange = vi.fn(async () => false);
    const { onChanged } = renderPanel(vi.fn(), vi.fn(), { hasUnsavedChanges: true, beforeChange });

    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить и отправить на проверку' }));

    await waitFor(() => expect(beforeChange).toHaveBeenCalledWith('InReview'));
    expect(screen.getByText(/будут сохранены перед сменой статуса/)).toBeTruthy();
    expect(changeStatus).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('given a draft a reviewer returned with a comment, when rendered, then shows the comment and who returned it', async () => {
    fetchArticle.mockResolvedValue(article({
      lastStatusChange: {
        fromStatus: 'InReview',
        toStatus: 'Draft',
        changedAt: '2026-11-20T10:00:00Z',
        changedByDisplayName: 'Рецензент',
        comment: 'Добавьте источники.',
      },
    }));

    renderPanel();

    const note = await screen.findByTestId('returned-for-revision');
    expect(note.textContent).toContain('Статью вернули на доработку');
    expect(note.textContent).toContain('Рецензент');
    expect(note.textContent).toContain('Добавьте источники.');
  });

  it('given the article was submitted again after the return, when rendered, then the old comment is not shown', async () => {
    fetchArticle.mockResolvedValue(article({
      status: 'InReview',
      allowedTransitions: ['Draft'],
      lastStatusChange: {
        fromStatus: 'Draft',
        toStatus: 'InReview',
        changedAt: '2026-11-20T11:00:00Z',
        changedByDisplayName: 'Автор',
        comment: null,
      },
    }));

    renderPanel();

    expect(await screen.findByText('На проверке')).toBeTruthy();
    expect(screen.queryByTestId('returned-for-revision')).toBeNull();
  });

  it('given an author on a Published article with an edit waiting for review, when rendered, then says readers see the published revision', async () => {
    fetchArticle.mockResolvedValue(article({ status: 'Published', allowedTransitions: [] }));

    renderPanel(vi.fn(), vi.fn(), { editsNeedReview: true, pendingEdit: { revisionNumber: 5, publishedRevisionNumber: 3 } });

    const note = await screen.findByTestId('published-edit-note');
    expect(note.textContent).toContain('Правка (ревизия 5) ждёт проверки. Читатели видят опубликованную версию — ревизию 3.');
    expect(note.textContent).toContain('ваши правки увидят читатели после проверки модератором');
  });

  it('given a returned edit, when rendered, then shows the reviewer and the comment', async () => {
    fetchArticle.mockResolvedValue(article({ status: 'Published', allowedTransitions: [] }));

    renderPanel(vi.fn(), vi.fn(), {
      editsNeedReview: true,
      pendingEdit: {
        revisionNumber: 5,
        publishedRevisionNumber: 3,
        returnedAt: '2026-11-21T10:00:00Z',
        returnedByDisplayName: 'Модератор',
        returnComment: 'Нужен источник',
      },
    });

    const note = await screen.findByTestId('published-edit-note');
    expect(note.textContent).toContain('Правку вернули на доработку');
    expect(note.textContent).toContain('Модератор');
    expect(note.textContent).toContain('Нужен источник');
  });

  it('given a reviewer on a Published article without an edit waiting, when rendered, then shows no note', async () => {
    fetchArticle.mockResolvedValue(article({ status: 'Published', allowedTransitions: ['Archived'] }));

    renderPanel(vi.fn(), vi.fn(), { editsNeedReview: false, pendingEdit: null });

    expect(await screen.findByTestId('article-status-panel')).toBeTruthy();
    expect(screen.queryByTestId('published-edit-note')).toBeNull();
  });
});

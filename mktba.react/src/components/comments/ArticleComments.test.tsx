import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import {
  createArticleComment,
  deleteArticleComment,
  getArticleComments,
  pinArticleComment,
  reportArticleComment,
  subscribeArticleComments,
  updateArticleComment,
} from '../../services/commentService';
import type { ArticleCommentDto, ArticleCommentPageDto, ArticleCommentViewerDto } from '../../shared/types/ApiTypes';
import ArticleComments from './ArticleComments';
import type { ArticleCommentsProps } from './ArticleCommentsSlot';

vi.mock('../../services/commentService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/commentService')>()),
  getArticleComments: vi.fn(),
  createArticleComment: vi.fn(),
  updateArticleComment: vi.fn(),
  deleteArticleComment: vi.fn(),
  reportArticleComment: vi.fn(),
  pinArticleComment: vi.fn(),
  subscribeArticleComments: vi.fn(),
}));

const comment = (id: number, patch: Partial<ArticleCommentDto> = {}): ArticleCommentDto => ({
  id,
  parentId: null,
  authorName: 'Аиша',
  body: `Комментарий ${id}`,
  isDeleted: false,
  isHidden: false,
  isPending: false,
  isMine: false,
  canEdit: false,
  canDelete: false,
  canReport: false,
  createdAt: '2026-11-26T10:00:00Z',
  editedAt: null,
  isArticleAuthor: false,
  isScholar: false,
  isPinned: false,
  canPin: false,
  ...patch,
});

const page = (items: ArticleCommentDto[], viewer: ArticleCommentViewerDto, patch: Partial<ArticleCommentPageDto> = {}): ArticleCommentPageDto => ({
  items,
  total: items.filter((item) => !item.isDeleted).length,
  threads: items.filter((item) => item.parentId == null).length,
  page: 1,
  pageSize: 20,
  viewer,
  paragraphs: [],
  ...patch,
});

const canComment: ArticleCommentViewerDto = { canComment: true, isSubscribed: false };

const comments = (props: Partial<ArticleCommentsProps> = {}) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <LocalizationProvider>
      <MemoryRouter>
        <ArticleComments articleId={12} {...props} />
      </MemoryRouter>
    </LocalizationProvider>
  </QueryClientProvider>
);

const renderComments = (props: Partial<ArticleCommentsProps> = {}) => render(comments(props));

afterEach(() => {
  cleanup();
  vi.mocked(getArticleComments).mockReset();
  vi.mocked(createArticleComment).mockReset();
  vi.mocked(updateArticleComment).mockReset();
  vi.mocked(deleteArticleComment).mockReset();
  vi.mocked(reportArticleComment).mockReset();
  vi.mocked(pinArticleComment).mockReset();
  vi.mocked(subscribeArticleComments).mockReset();
});

describe('ArticleComments', () => {
  it('shows the tree with names, the deleted placeholder and the edited mark, and asks an anonymous reader to sign in', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page(
      [
        comment(1, { isDeleted: true, authorName: null, body: null }),
        comment(2, { parentId: 1, authorName: 'Умар', body: '**Да**', editedAt: '2026-11-26T11:00:00Z' }),
      ],
      { canComment: false, block: 'SignInRequired', isSubscribed: false },
    ));

    renderComments();

    const items = await screen.findAllByTestId('comment');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Комментарий удалён.');
    expect(within(items[1]).getByText('Умар')).toBeTruthy();
    expect(within(items[1]).getByText('Да').tagName).toBe('STRONG');
    expect(within(items[1]).getByText('изменён')).toBeTruthy();
    expect(within(items[1]).queryByRole('button', { name: 'Ответить' })).toBeNull();
    const note = screen.getByTestId('comments-sign-in');
    expect(within(note).getByRole('link', { name: 'Войдите' }).getAttribute('href')).toBe('/login');
    expect(within(note).getByRole('link', { name: 'зарегистрируйтесь' }).getAttribute('href')).toBe('/register');
    expect(screen.queryByLabelText('Ваш комментарий')).toBeNull();
    expect(screen.getByText('1 комментарий')).toBeTruthy();
    expect(screen.queryByTestId('comments-follow')).toBeNull();
  });

  it.each([
    ['EmailNotConfirmed', 'подтвердите адрес почты'],
    ['DisplayNameRequired', 'укажите имя в профиле'],
  ] as const)('says why a signed-in reader cannot comment: %s', async (block, text) => {
    vi.mocked(getArticleComments).mockResolvedValue(page([], { canComment: false, block, isSubscribed: false }));

    renderComments();

    expect((await screen.findByText(/Комментариев пока нет/)).textContent).toBeTruthy();
    expect(screen.getByText(new RegExp(text))).toBeTruthy();
    expect(screen.queryByLabelText('Ваш комментарий')).toBeNull();
  });

  it('sends a new comment with the empty trap field and reloads the list', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page([], canComment));
    vi.mocked(createArticleComment).mockResolvedValue(comment(5));

    renderComments();
    fireEvent.change(await screen.findByLabelText('Ваш комментарий'), { target: { value: 'Спасибо!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => expect(createArticleComment).toHaveBeenCalledWith(12, { body: 'Спасибо!', parentId: null, website: '', paragraphId: null }));
    await waitFor(() => expect(getArticleComments).toHaveBeenCalledTimes(2));
  });

  it('comments on the paragraph a button asked for, quotes the paragraphs of comments and reports the counts', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page(
      [
        comment(1, { paragraph: { id: 21, excerpt: 'Второй абзац целиком' } }),
        comment(2, { paragraph: { id: null, excerpt: 'Удалённый абзац' } }),
      ],
      canComment,
      { paragraphs: [{ paragraphId: 21, count: 1 }] },
    ));
    vi.mocked(createArticleComment).mockResolvedValue(comment(5));
    const onParagraphCounts = vi.fn();
    const paragraphs = [{ id: 20, content: '## Начало' }, { id: 21, content: '**Второй** абзац' }];
    document.body.insertAdjacentHTML('beforeend', '<section data-paragraph="21"></section>');

    const view = renderComments({ paragraphs, onParagraphCounts });
    const [onSecond, onRemoved] = await screen.findAllByTestId('comment');
    expect(within(onSecond).getByText('К абзацу 2')).toBeTruthy();
    expect(within(onSecond).getByText('Второй абзац целиком')).toBeTruthy();
    fireEvent.click(within(onSecond).getByRole('button', { name: 'Показать абзац в статье' }));
    expect(document.querySelector('[data-paragraph="21"]')?.getAttribute('data-highlighted')).toBe('true');
    expect(within(onRemoved).getByText('К абзацу, которого больше нет в статье')).toBeTruthy();
    expect(within(onRemoved).queryByRole('button', { name: 'Показать абзац в статье' })).toBeNull();
    await waitFor(() => expect(onParagraphCounts).toHaveBeenCalledWith(new Map([[21, 1]])));

    const select = screen.getByLabelText<HTMLSelectElement>('К чему');
    expect([...select.options].map((option) => option.text)).toEqual(['Ко всей статье', 'Абзац 1: Начало', 'Абзац 2: Второй абзац']);
    expect(select.value).toBe('');
    view.rerender(comments({ paragraphs, onParagraphCounts, request: { paragraphId: 21, nonce: 1 } }));
    expect(select.value).toBe('21');
    expect(document.activeElement).toBe(screen.getByLabelText('Ваш комментарий'));
    fireEvent.change(screen.getByLabelText('Ваш комментарий'), { target: { value: 'Про второй' } });
    fireEvent.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => expect(createArticleComment).toHaveBeenCalledWith(12, { body: 'Про второй', parentId: null, website: '', paragraphId: 21 }));
    await waitFor(() => expect(select.value).toBe(''));
    document.querySelector('[data-paragraph="21"]')?.remove();
  });

  it('replies to a comment, edits one of the reader\'s own and deletes it after confirming', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page(
      [comment(1), comment(2, { parentId: 1, isMine: true, canEdit: true, canDelete: true, body: 'Мой' })],
      canComment,
    ));
    vi.mocked(createArticleComment).mockResolvedValue(comment(3));
    vi.mocked(updateArticleComment).mockResolvedValue(comment(2, { body: 'Мой, исправленный' }));
    vi.mocked(deleteArticleComment).mockResolvedValue(undefined);

    renderComments();
    const [first, mine] = await screen.findAllByTestId('comment');
    fireEvent.click(within(first).getByRole('button', { name: 'Ответить' }));
    fireEvent.change(within(first).getByLabelText('Ваш ответ'), { target: { value: 'Ответ' } });
    fireEvent.click(within(first).getByRole('button', { name: 'Отправить' }));
    await waitFor(() => expect(createArticleComment).toHaveBeenCalledWith(12, { body: 'Ответ', parentId: 1, website: '' }));

    fireEvent.click(within(mine).getByRole('button', { name: 'Изменить' }));
    const editor = within(mine).getByLabelText('Текст комментария') as HTMLTextAreaElement;
    expect(editor.value).toBe('Мой');
    fireEvent.change(editor, { target: { value: 'Мой, исправленный' } });
    fireEvent.click(within(mine).getByRole('button', { name: 'Сохранить' }));
    await waitFor(() => expect(updateArticleComment).toHaveBeenCalledWith(2, 'Мой, исправленный'));

    fireEvent.click(await within(mine).findByRole('button', { name: 'Удалить' }));
    expect(deleteArticleComment).not.toHaveBeenCalled();
    fireEvent.click(within(mine).getByRole('button', { name: 'Да, удалить' }));
    await waitFor(() => expect(deleteArticleComment).toHaveBeenCalledWith(2));
    expect(within(first).queryByRole('button', { name: 'Изменить' })).toBeNull();
  });

  it('keeps a comment over the length limit from being sent', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page([], canComment));

    renderComments();
    fireEvent.change(await screen.findByLabelText('Ваш комментарий'), { target: { value: 'а'.repeat(2001) } });

    expect((screen.getByRole('button', { name: 'Отправить' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('2001 из 2000')).toBeTruthy();
  });

  it('loads the next page of threads on request', async () => {
    vi.mocked(getArticleComments).mockImplementation(async (_articleId, pageNumber) =>
      pageNumber === 1
        ? page([comment(1)], canComment, { threads: 2, pageSize: 1, total: 2 })
        : page([comment(2)], canComment, { threads: 2, page: 2, pageSize: 1, total: 2 }));

    renderComments();
    fireEvent.click(await screen.findByRole('button', { name: 'Показать ещё' }));

    await waitFor(() => expect(screen.getAllByTestId('comment')).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull();
  });

  // C-02 (#128): moderation as readers see it.
  it('shows the hidden placeholder, marks the reader\'s own comment awaiting moderation and reports someone else\'s', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page(
      [
        comment(1, { isHidden: true, authorName: null, body: null }),
        comment(2, { parentId: 1, canReport: true }),
        comment(3, { isMine: true, isPending: true, canEdit: true, canDelete: true, body: 'Мой первый' }),
      ],
      canComment,
    ));
    vi.mocked(reportArticleComment).mockResolvedValue();

    renderComments();

    const items = await screen.findAllByTestId('comment');
    expect(items[0].textContent).toContain('Комментарий скрыт модератором.');
    expect(within(items[0]).queryByRole('button')).toBeNull();
    expect(within(items[2]).getByTestId('comment-pending').textContent).toContain('На проверке');
    expect(within(items[2]).queryByRole('button', { name: 'Пожаловаться' })).toBeNull();
    fireEvent.click(within(items[1]).getByRole('button', { name: 'Пожаловаться' }));
    const form = within(items[1]).getByRole('form', { name: 'Жалоба на комментарий' });
    fireEvent.change(within(form).getByLabelText('Что не так'), { target: { value: 'Abuse' } });
    fireEvent.change(within(form).getByLabelText('Пояснение (необязательно)'), { target: { value: '  Грубо ' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Отправить жалобу' }));

    await waitFor(() => expect(within(items[1]).getByRole('status').textContent).toBe('Жалоба отправлена. Спасибо!'));
    expect(reportArticleComment).toHaveBeenCalledWith(2, { reason: 'Abuse', note: 'Грубо' });
    expect(within(items[1]).queryByRole('button', { name: 'Пожаловаться' })).toBeNull();
  });

  it('tells a barred reader until when they may not comment', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page([], { canComment: false, block: 'Banned', bannedUntil: '2026-12-05T10:00:00Z', isSubscribed: false }));

    renderComments();

    expect((await screen.findByTestId('comments-banned')).textContent).toMatch(/^Модератор запретил вам комментировать до .*2026/);
    expect(screen.queryByLabelText('Ваш комментарий')).toBeNull();
  });
});

describe('ArticleComments badges and pinning (C-04)', () => {
  it('marks the article\'s author and a verified scholar, shows the pinned comment and lets the author pin another', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page(
      [
        comment(3, { isPinned: true, canPin: true, authorName: 'Читатель' }),
        comment(1, { isArticleAuthor: true, authorName: 'Автор', canPin: true }),
        comment(2, { parentId: 1, isScholar: true, authorName: 'Учёный' }),
      ],
      canComment,
    ));
    vi.mocked(pinArticleComment).mockResolvedValue();

    renderComments();

    const items = await screen.findAllByTestId('comment');
    expect(items[0].dataset.pinned).toBe('true');
    expect(within(items[0]).getByTestId('comment-pinned').textContent).toBe('Закреплён');
    expect(within(items[1]).getByTestId('comment-badge-author').textContent).toBe('Автор статьи');
    expect(within(items[2]).getByTestId('comment-badge-scholar').textContent).toBe('Учёный');
    expect(within(items[2]).queryByRole('button', { name: 'Закрепить' })).toBeNull();
    fireEvent.click(within(items[0]).getByRole('button', { name: 'Открепить' }));
    fireEvent.click(within(items[1]).getByRole('button', { name: 'Закрепить' }));

    await waitFor(() => expect(pinArticleComment).toHaveBeenCalledTimes(2));
    expect(vi.mocked(pinArticleComment).mock.calls).toEqual([[3, false], [1, true]]);
  });
});

describe('ArticleComments following (C-05)', () => {
  it('lets a signed-in reader follow the discussion and then stop, and reloads the list after each', async () => {
    vi.mocked(getArticleComments)
      .mockResolvedValueOnce(page([comment(1)], canComment))
      .mockResolvedValueOnce(page([comment(1)], { ...canComment, isSubscribed: true }));
    vi.mocked(subscribeArticleComments).mockResolvedValue();

    renderComments();

    const follow = await screen.findByRole('button', { name: 'Следить за обсуждением' });
    expect(follow.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(follow);
    const stop = await screen.findByRole('button', { name: 'Не следить за обсуждением' });
    expect(stop.getAttribute('aria-pressed')).toBe('true');
    expect(vi.mocked(subscribeArticleComments).mock.calls).toEqual([[12, true]]);
    fireEvent.click(stop);
    await waitFor(() => expect(subscribeArticleComments).toHaveBeenCalledTimes(2));
    expect(vi.mocked(subscribeArticleComments).mock.calls[1]).toEqual([12, false]);
  });

  it('does not offer following before the email is confirmed', async () => {
    vi.mocked(getArticleComments).mockResolvedValue(page([], { canComment: false, block: 'EmailNotConfirmed', isSubscribed: false }));

    renderComments();

    await screen.findByText(/подтвердите адрес почты/);
    expect(screen.queryByTestId('comments-follow')).toBeNull();
  });
});

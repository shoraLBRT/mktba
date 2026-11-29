import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { getFeedbackInbox, getFeedbackMessage, replyToFeedback } from '../../services/feedbackAdminService';
import { ApiError } from '../../shared/api-client/apiError';
import type { FeedbackDetailDto, FeedbackPageDto } from '../../shared/types/ApiTypes';
import AdminFeedbackMessagePage from './AdminFeedbackMessagePage';
import AdminFeedbackPage from './AdminFeedbackPage';

vi.mock('../../services/feedbackAdminService', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/feedbackAdminService')>()),
  getFeedbackInbox: vi.fn(),
  getFeedbackMessage: vi.fn(),
  replyToFeedback: vi.fn(),
}));

const page: FeedbackPageDto = {
  total: 2,
  page: 1,
  pageSize: 50,
  items: [
    {
      id: 12, type: 'ArticleError', excerpt: 'Опечатка во втором абзаце', createdAt: '2026-11-20T10:00:00Z',
      deliveryState: 'Delivered', issueNumber: 7, issueUrl: 'https://github.test/o/r/issues/7', issueState: 'Closed',
      hasContact: true, replyCount: 1,
    },
    {
      id: 11, type: 'Idea', excerpt: 'Добавьте тёмную тему', createdAt: '2026-11-19T10:00:00Z',
      deliveryState: 'Pending', issueNumber: null, issueUrl: null, issueState: undefined, hasContact: false, replyCount: 0,
    },
  ],
};

const message = (overrides: Partial<FeedbackDetailDto> = {}): FeedbackDetailDto => ({
  id: 12, type: 'ArticleError', text: 'Опечатка во втором абзаце', contact: 'reader@example.com', contactIsEmail: true,
  pageUrl: '/article/omovenie', article: { id: 3, title: 'Омовение', status: 'Published' }, mazhab: 'hanafi', quote: null,
  createdAt: '2026-11-20T10:00:00Z', deliveryState: 'Delivered', attempts: 1, lastError: null, deliveredAt: '2026-11-20T10:01:00Z',
  issueNumber: 7, issueUrl: 'https://github.test/o/r/issues/7', issueState: 'Open', issueLabels: ['feedback', 'needs-triage'],
  issueCheckedAt: '2026-11-20T10:30:00Z', replies: [], ...overrides,
});

const renderAt = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/admin/feedback" element={<AdminFeedbackPage />} />
            <Route path="/admin/feedback/:feedbackId" element={<AdminFeedbackMessagePage />} />
          </Routes>
        </MemoryRouter>
      </LocalizationProvider>
    </QueryClientProvider>,
  );

afterEach(() => {
  cleanup();
  vi.mocked(getFeedbackInbox).mockReset();
  vi.mocked(getFeedbackMessage).mockReset();
  vi.mocked(replyToFeedback).mockReset();
});

describe('AdminFeedbackPage', () => {
  it('given messages, when filtered, then lists their state and issue and sends each filter to the API', async () => {
    vi.mocked(getFeedbackInbox).mockResolvedValue(page);
    renderAt('/admin/feedback');

    const row = await screen.findByTestId('feedback-row-12');
    expect(within(row).getByText('Задача закрыта')).toBeTruthy();
    expect(within(row).getByRole('link', { name: '#7' }).getAttribute('href')).toBe('https://github.test/o/r/issues/7');
    expect(within(row).getByText('контакт оставлен · ответов: 1')).toBeTruthy();
    expect(within(screen.getByTestId('feedback-row-11')).getByText('Ждёт отправки в GitHub')).toBeTruthy();
    expect(screen.queryByText('reader@example.com')).toBeNull();

    fireEvent.change(screen.getByLabelText('Тип'), { target: { value: 'ArticleError' } });
    fireEvent.change(screen.getByLabelText('Состояние'), { target: { value: 'Closed' } });
    fireEvent.change(screen.getByLabelText('С даты'), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: 'опечатка' } });
    fireEvent.submit(screen.getByRole('search', { name: 'Фильтры обращений' }));

    await waitFor(() =>
      expect(vi.mocked(getFeedbackInbox)).toHaveBeenLastCalledWith({
        type: 'ArticleError', status: 'Closed', from: '2026-11-01', q: 'опечатка', page: 1, pageSize: 50,
      }),
    );
  });

  it('given a message with an email, when the admin answers, then the reply is sent and the page says it is queued', async () => {
    vi.mocked(getFeedbackMessage).mockResolvedValue(message());
    vi.mocked(replyToFeedback).mockResolvedValue({
      id: 1, text: 'Спасибо, исправили.', createdAt: '2026-11-20T11:00:00Z', authorName: 'Админ', state: 'Pending', sentAt: null, lastError: null,
    });
    renderAt('/admin/feedback/12');

    expect(await screen.findByRole('heading', { name: 'Обращение № 12', level: 1 })).toBeTruthy();
    expect(await screen.findByText('reader@example.com')).toBeTruthy();
    expect(screen.getByText('feedback, needs-triage')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Отправить ответ' });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Ответ на reader@example.com'), { target: { value: 'Спасибо, исправили.' } });
    fireEvent.click(send);

    await waitFor(() => expect(vi.mocked(replyToFeedback)).toHaveBeenCalledWith(12, 'Спасибо, исправили.'));
    expect(await screen.findByText('Ответ поставлен в очередь на отправку.')).toBeTruthy();
  });

  it('given a contact that is not an email, when opened, then it is shown for manual contact without a reply form', async () => {
    vi.mocked(getFeedbackMessage).mockResolvedValue(message({
      contact: 't.me/reader', contactIsEmail: false,
      replies: [{ id: 1, text: 'Старый ответ', createdAt: '2026-11-20T11:00:00Z', authorName: null, state: 'Failed', sentAt: null, lastError: 'SMTP 550' }],
    }));
    renderAt('/admin/feedback/12');

    expect(await screen.findByText('t.me/reader')).toBeTruthy();
    expect(screen.getByText(/свяжитесь с посетителем сами/)).toBeTruthy();
    expect(screen.getByText(/удалённый пользователь.*не отправлено \(SMTP 550\)/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Отправить ответ' })).toBeNull();
  });

  it('given a message about a paragraph, when opened, then the place links to it with the opinion and the quote is shown', async () => {
    vi.mocked(getFeedbackMessage).mockResolvedValue(message({
      place: { paragraphId: 5, opinionId: 9, opinionSchools: 'Ханафитский мазхаб', href: '/omovenie#p-5' },
      quote: 'выделенная опечатка',
    }));
    renderAt('/admin/feedback/12');

    const link = await screen.findByTestId('feedback-place-link');
    expect(link.getAttribute('href')).toBe('/omovenie#p-5');
    expect(screen.getByText('Мнение: Ханафитский мазхаб')).toBeTruthy();
    expect(screen.getByTestId('feedback-quote').textContent).toBe('выделенная опечатка');
  });

  it('given an unknown message, when opened, then the error is shown', async () => {
    vi.mocked(getFeedbackMessage).mockRejectedValue(new ApiError('Обращение не найдено.', 404, 'feedback_not_found'));
    renderAt('/admin/feedback/99');

    expect((await screen.findByRole('alert')).textContent).toContain('Обращение не найдено.');
  });
});

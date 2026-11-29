import apiClient from '../shared/api-client/ApiClient';
import type {
  FeedbackDetailDto,
  FeedbackListItemDto,
  FeedbackPageDto,
  FeedbackReplyDto,
  FeedbackStatusFilter,
  FeedbackType,
} from '../shared/types/ApiTypes';

/** The admin's filter of the feedback inbox (F-04, #163); days are `YYYY-MM-DD`, both included. */
export type FeedbackInboxFilter = {
  type?: FeedbackType;
  status?: FeedbackStatusFilter;
  from?: string;
  to?: string;
  q?: string;
  page: number;
  pageSize: number;
};

export const FEEDBACK_TYPES: readonly FeedbackType[] = ['ArticleError', 'SiteProblem', 'Idea'];

/** The API's limit of an answer (`FeedbackReply.TextMaxLength`). */
export const FEEDBACK_REPLY_MAX_LENGTH = 4000;

/** What a message waits for, in the words of the filter: a delivery state, else the issue's last known state. */
export const feedbackStatusOf = (item: Pick<FeedbackListItemDto, 'deliveryState' | 'issueState'>): FeedbackStatusFilter => {
  if (item.deliveryState === 'Pending') return 'Pending';
  if (item.deliveryState === 'Failed') return 'Failed';
  return item.issueState ?? 'Open';
};

export const FEEDBACK_INBOX_QUERY_KEY = ['admin', 'feedback'] as const;

export const feedbackInboxQueryKey = (filter: FeedbackInboxFilter) => [...FEEDBACK_INBOX_QUERY_KEY, 'list', filter] as const;

export const feedbackMessageQueryKey = (id: number) => [...FEEDBACK_INBOX_QUERY_KEY, 'message', id] as const;

/** One page of the inbox, newest first; admins only. The issue states are the ones the API last read from GitHub. */
export const getFeedbackInbox = async (filter: FeedbackInboxFilter): Promise<FeedbackPageDto> => {
  const response = await apiClient.get<FeedbackPageDto>('/admin/feedback', {
    params: {
      type: filter.type,
      status: filter.status,
      from: filter.from || undefined,
      to: filter.to || undefined,
      q: filter.q?.trim() || undefined,
      page: filter.page,
      pageSize: filter.pageSize,
    },
  });
  return response.data;
};

/** One message with the visitor's contact (personal data: shown only to admins). */
export const getFeedbackMessage = async (id: number): Promise<FeedbackDetailDto> => {
  const response = await apiClient.get<FeedbackDetailDto>(`/admin/feedback/${id}`);
  return response.data;
};

/** Queues an answer by email to the contact the visitor left. */
export const replyToFeedback = async (id: number, text: string): Promise<FeedbackReplyDto> => {
  const response = await apiClient.post<FeedbackReplyDto>(`/admin/feedback/${id}/replies`, { text });
  return response.data;
};

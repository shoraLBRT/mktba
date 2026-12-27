import apiClient from '../shared/api-client/ApiClient';
import type {
  AdminCleanupResultDto,
  AiConnectionCheckResultDto,
  AiProviderSettingsDto,
  AiStyleRequestDto,
  AiStyleResponseDto,
  ArticleAuthorsDto,
  ArticleBulkResultDto,
  ArticleBulkStatusDto,
  ArticleContentCreateDto,
  ArticleContentDto,
  ArticleListPageDto,
  ArticleMoveDto,
  ArticleReadDto,
  ArticleStatus,
  ArticleSummaryDto,
  ArticleAnalyticsDto,
  AuthorAnalyticsDto,
  ContentAnalyticsDto,
  SearchAnalyticsDto,
  SearchVisibilityDto,
  ArticleSearchVisibilityDto,
  SiteAnalyticsDto,
  ReviewQueueItemDto,
  UpdateAiProviderSettingsDto,
  UserSummaryDto,
} from '../shared/types/ApiTypes';
import type { ArticleListParams } from '../shared/articleListParams';
import { TRANSFER_TIMEOUT_MS } from '../shared/api-client/timeouts';

/** The dashboard's article counts (A-07): counted by the API, no article is loaded. */
export const getArticleSummary = async (): Promise<ArticleSummaryDto> => {
  const response = await apiClient.get<ArticleSummaryDto>('/articles/summary');
  return response.data;
};

export const getArticleById = async (id: number): Promise<ArticleReadDto> => {
  const response = await apiClient.get<ArticleReadDto>(`/articles/${id}`);
  return response.data;
};

/**
 * Moves the article to another status; the API rejects moves its transition table does not allow.
 * The comment is kept with the move (A-04: a reviewer's reason for returning the article).
 */
export const changeArticleStatus = async (id: number, status: ArticleStatus, comment?: string): Promise<ArticleReadDto> => {
  const response = await apiClient.post<ArticleReadDto>(`/articles/${id}/status`, { status, comment: comment?.trim() || null });
  return response.data;
};

/**
 * A reviewer's decision on an edit of a Published article (A-04b, #253): approval gives readers
 * `revisionNumber` — the newest revision the reviewer compared, else 409 `article_pending_edit_changed` —,
 * a return keeps them on the published one.
 */
export const decidePendingEdit = async (
  id: number,
  decision: 'approve' | 'return',
  revisionNumber: number,
  comment?: string,
): Promise<ArticleReadDto> => {
  const response = await apiClient.post<ArticleReadDto>(`/articles/${id}/pending-edit/${decision}`, {
    revisionNumber,
    comment: comment?.trim() || null,
  });
  return response.data;
};

/** The moderation queue (A-04): every article waiting for review, submitted longest ago first (reviewers only). */
export const getReviewQueue = async (): Promise<ReviewQueueItemDto[]> => {
  const response = await apiClient.get<ReviewQueueItemDto[]>('/articles/review-queue');
  return response.data;
};

/** Every user with their role, for choosing article authors and managing roles (admin only: the list carries emails). */
export const getUsers = async (): Promise<UserSummaryDto[]> => {
  const response = await apiClient.get<UserSummaryDto[]>('/users');
  return response.data;
};

export const getArticleAuthors = async (id: number): Promise<ArticleAuthorsDto> => {
  const response = await apiClient.get<ArticleAuthorsDto>(`/articles/${id}/authors`);
  return response.data;
};

/** Replaces the author and co-authors; the API rejects the author listed as a co-author. */
export const setArticleAuthors = async (id: number, dto: ArticleAuthorsDto): Promise<ArticleAuthorsDto> => {
  const response = await apiClient.put<ArticleAuthorsDto>(`/articles/${id}/authors`, dto);
  return response.data;
};

/**
 * Creates an article without text — a section of the tree — under the parent (none for the top
 * level), placed last. It goes through the content save, so it starts with its first revision (#188).
 */
export const createSection = async (title: string, parentArticleId?: number | null): Promise<ArticleContentDto> => {
  const dto: ArticleContentCreateDto = { title: title.trim(), parentArticleId: parentArticleId ?? null, paragraphs: [] };
  const response = await apiClient.post<ArticleContentDto>('/articles/content', dto);
  return response.data;
};

/**
 * Moves the article under another parent (null for the top level) at a 0-based index among its
 * new siblings; a null index appends. The API rejects its own subtree as the parent.
 */
export const moveArticle = async (id: number, dto: ArticleMoveDto): Promise<ArticleReadDto> => {
  const response = await apiClient.post<ArticleReadDto>(`/articles/${id}/move`, dto);
  return response.data;
};

/**
 * Renames the article through the content save (#188): the content as read, with the new title,
 * based on the version read — so the rename is a revision, the slug is kept, and an edit saved
 * in between answers 409 `article_version_conflict`.
 */
export const renameArticle = async (id: number, title: string): Promise<void> => {
  // The editor's read (A-04b, #253): based on the newest revision, so an edit waiting for review is kept.
  const { data: content } = await apiClient.get<ArticleContentDto>(`/articles/${id}/content`, { params: { edit: true } });
  const dto: ArticleContentDto = { ...content, title: title.trim(), expectedVersion: content.version ?? null };
  await apiClient.put(`/articles/${id}/content`, dto);
};

/** One page of the admin article list; only the filters that are set are sent. */
export const getArticleList = async (params: ArticleListParams): Promise<ArticleListPageDto> => {
  const response = await apiClient.get<ArticleListPageDto>('/articles/admin-list', {
    params: {
      search: params.search || undefined,
      status: params.status ?? undefined,
      authorId: params.authorId ?? undefined,
      tag: params.tag || undefined,
      locale: params.locale || undefined,
      sort: params.sort,
      dir: params.dir,
      page: params.page,
      pageSize: params.pageSize,
    },
  });
  return response.data;
};

/**
 * One page of the signed-in user's own articles — written or co-written (P-02, #90), newest edit
 * first; each item carries its latest status move, so a reviewer's comment can be shown.
 */
export const getMyArticles = async (status: ArticleStatus | null, page: number): Promise<ArticleListPageDto> => {
  const response = await apiClient.get<ArticleListPageDto>('/articles/admin-list', {
    params: { mine: true, status: status ?? undefined, page, pageSize: MY_ARTICLES_PAGE_SIZE },
  });
  return response.data;
};

export const MY_ARTICLES_PAGE_SIZE = 20;

/** Moves each article to the status on its own; the result says per article whether it moved and, if not, why. */
export const bulkChangeArticleStatus = async (dto: ArticleBulkStatusDto): Promise<ArticleBulkResultDto> => {
  const response = await apiClient.post<ArticleBulkResultDto>('/articles/bulk/status', dto);
  return response.data;
};

export const deleteArticle = async (id: number): Promise<void> => {
  await apiClient.delete(`/articles/${id}`);
};

export const cleanupDemoData = async (): Promise<AdminCleanupResultDto> => {
  const response = await apiClient.post<AdminCleanupResultDto>('/admin/cleanup', undefined, { timeout: TRANSFER_TIMEOUT_MS });
  return response.data;
};

export const getAiProviderSettings = async (): Promise<AiProviderSettingsDto> => {
  const response = await apiClient.get<AiProviderSettingsDto>('/admin/ai-settings');
  return response.data;
};

export const updateAiProviderSettings = async (payload: UpdateAiProviderSettingsDto): Promise<AiProviderSettingsDto> => {
  const response = await apiClient.put<AiProviderSettingsDto>('/admin/ai-settings', payload);
  return response.data;
};

export const styleMarkdownWithAi = async (payload: AiStyleRequestDto): Promise<AiStyleResponseDto> => {
  const response = await apiClient.post<AiStyleResponseDto>('/admin/ai-style', payload, { timeout: 120_000 });
  return response.data;
};

export const resetAiSettings = async (): Promise<AiProviderSettingsDto> => {
  const response = await apiClient.delete<AiProviderSettingsDto>('/admin/ai-settings');
  return response.data;
};

export const checkAiConnection = async (): Promise<AiConnectionCheckResultDto> => {
  const response = await apiClient.post<AiConnectionCheckResultDto>('/admin/ai-check', undefined, { timeout: 120_000 });
  return response.data;
};

/**
 * The period of a statistics endpoint (N-08, #102): the last `days` UTC days, today included, or the
 * UTC days `from` to `to` (`yyyy-MM-dd`, both included). Sent as the query string as it is.
 */
export type AnalyticsPeriodQuery = { days: number } | { from: string; to: string };

/** The admin dashboard's site-wide statistics (N-05): the last `days` UTC days, today included. */
export const getSiteAnalytics = async (period: AnalyticsPeriodQuery): Promise<SiteAnalyticsDto> => {
  const response = await apiClient.get<SiteAnalyticsDto>('/analytics/site', { params: period });
  return response.data;
};

/** The search analytics of the admin dashboard (N-06): popular queries and those that found nothing, over the period. */
export const getSearchAnalytics = async (period: AnalyticsPeriodQuery): Promise<SearchAnalyticsDto> => {
  const response = await apiClient.get<SearchAnalyticsDto>('/analytics/search', { params: period });
  return response.data;
};

/** Search visibility (N-10, #152): Yandex Webmaster and Search Console numbers imported daily, over the period. */
export const getSearchVisibility = async (period: AnalyticsPeriodQuery): Promise<SearchVisibilityDto> => {
  const response = await apiClient.get<SearchVisibilityDto>('/analytics/search-visibility', { params: period });
  return response.data;
};

/** One article's search visibility (N-10, #152): who may read it as for its statistics. */
export const getArticleSearchVisibility = async (articleId: number, period: AnalyticsPeriodQuery): Promise<ArticleSearchVisibilityDto> => {
  const response = await apiClient.get<ArticleSearchVisibilityDto>(`/analytics/articles/${articleId}/search-visibility`, { params: period });
  return response.data;
};

/** The content analytics of the admin dashboard (N-07): what to write, finish or refresh, over the period. */
export const getContentAnalytics = async (period: AnalyticsPeriodQuery): Promise<ContentAnalyticsDto> => {
  const response = await apiClient.get<ContentAnalyticsDto>('/analytics/content', { params: period });
  return response.data;
};

/** The author dashboard (P-03): the signed-in user's own articles over the period, today included. */
export const getAuthorAnalytics = async (period: AnalyticsPeriodQuery): Promise<AuthorAnalyticsDto> => {
  const response = await apiClient.get<AuthorAnalyticsDto>('/analytics/me', { params: period });
  return response.data;
};

/** One article's statistics (N-09, #103): an admin any article, an author their own. */
export const getArticleAnalytics = async (articleId: number, period: AnalyticsPeriodQuery): Promise<ArticleAnalyticsDto> => {
  const response = await apiClient.get<ArticleAnalyticsDto>(`/analytics/articles/${articleId}`, { params: period });
  return response.data;
};

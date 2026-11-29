import { articleLocaleParams, articleLocaleQuery, type Language } from '../../localization/language';
import apiClient from '../../shared/api-client/ApiClient';
import { searchApiParams, type SearchRequest } from '../../shared/search';
import type {
  ArticleContentCreateDto,
  ArticleContentDto,
  ArticleVerificationDto,
  PopularArticlesDto,
  RecentArticlesDto,
  SearchResultsDto,
} from '../../shared/types/ApiTypes';

/**
 * The article by id. `edit` is the editor's read (A-04b, #253): for someone who may edit a Published
 * article with an edit waiting for review, that newest revision with `pendingEdit`; readers always get
 * what is published.
 */
export const getArticleContentById = async (id: number, options?: { edit?: boolean }): Promise<ArticleContentDto> => {
  const response = await apiClient.get<ArticleContentDto>(`/articles/${id}/content`, options?.edit ? { params: { edit: true } } : undefined);
  return response.data;
};

/**
 * Content by slug in a language (the URL's, I-01). An old slug answers with a redirect that the
 * browser follows, so the result's `slug` can differ from the one asked for: it is then the current slug.
 */
export const getArticleContentBySlug = async (slug: string, language: Language): Promise<ArticleContentDto> => {
  const response = await apiClient.get<ArticleContentDto>(
    `/articles/by-slug/${encodeURIComponent(slug)}/content${articleLocaleQuery(language)}`,
  );
  return response.data;
};

/** The newest and the most recently updated published articles of a language, for its home page. */
export const getRecentArticles = async (language: Language): Promise<RecentArticlesDto> => {
  const response = await apiClient.get<RecentArticlesDto>('/articles/recent', { params: articleLocaleParams(language) });
  return response.data;
};

/** The most viewed published articles of a language in the last 30 days, for its home page. */
export const getPopularArticles = async (language: Language): Promise<PopularArticlesDto> => {
  const response = await apiClient.get<PopularArticlesDto>('/articles/popular', { params: articleLocaleParams(language) });
  return response.data;
};

/** One page of the full-text search over a language's published articles (R-10, #46; I-10, #114). */
export const searchArticles = async (request: SearchRequest, language: Language): Promise<SearchResultsDto> => {
  const response = await apiClient.get<SearchResultsDto>('/search', {
    params: { ...searchApiParams(request), ...articleLocaleParams(language) },
  });
  return response.data;
};

export const createArticleContent = async (payload: ArticleContentCreateDto): Promise<ArticleContentDto> => {
  const response = await apiClient.post<ArticleContentDto>('/articles/content', payload);
  return response.data;
};

/**
 * Saves the content as a new revision and returns the article's new version (E-16, #146: the
 * answer's ETag, `"7"`), the base of the next save; null when the answer carries none.
 * A `payload.expectedVersion` the article has moved past fails with 409 `article_version_conflict`.
 */
export const updateArticleContent = async (id: number, payload: ArticleContentDto): Promise<number | null> => {
  const response = await apiClient.put(`/articles/${id}/content`, payload);
  return versionFromEtag(response.headers?.etag);
};

/** `"7"` (or a weak `W/"7"`) → 7; anything else → null. */
export const versionFromEtag = (etag: unknown): number | null => {
  const match = typeof etag === 'string' ? /^(?:W\/)?"(\d+)"$/.exec(etag.trim()) : null;
  return match ? Number(match[1]) : null;
};

export const articleService = {
  getArticleContentById,
  getArticleContentBySlug,
  getRecentArticles,
  searchArticles,
  createArticleContent,
  updateArticleContent,
};

/** The scholars' marks on a published article as readers see them (V-04, #120). */
export const getArticleVerification = async (articleId: number): Promise<ArticleVerificationDto> => {
  const response = await apiClient.get<ArticleVerificationDto>(`/articles/${articleId}/verification`);
  return response.data;
};

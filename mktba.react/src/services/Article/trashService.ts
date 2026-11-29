import { APP_CONSTANTS } from '../../constants/AppConstants';
import apiClient from '../../shared/api-client/ApiClient';
import type {
  ArticleBulkResultDto,
  ArticleBulkTrashDto,
  ArticleBulkTrashPreviewDto,
  ArticleTrashItemDto,
} from '../../shared/types/ApiTypes';

/** What moving the selection to the trash would take (#198): every article, descendants included, and the refusals. */
export const previewBulkTrash = async (dto: ArticleBulkTrashDto): Promise<ArticleBulkTrashPreviewDto> => {
  const response = await apiClient.post<ArticleBulkTrashPreviewDto>('/articles/bulk/trash/preview', dto);
  return response.data;
};

/** Moves the selection to the trash (#198); the result says per article whether it went and, if not, why. */
export const bulkMoveToTrash = async (dto: ArticleBulkTrashDto): Promise<ArticleBulkResultDto> => {
  const response = await apiClient.post<ArticleBulkResultDto>('/articles/bulk/trash', dto);
  return response.data;
};

/** Moves an article to the trash (M-11, #133); 400 `article_has_children` while it has children. */
export const moveArticleToTrash = async (id: number): Promise<void> => {
  await apiClient.delete(`/articles/${id}`);
};

/** The trashed articles, most recently trashed first. */
export const getArticleTrash = async (): Promise<ArticleTrashItemDto[]> => {
  const response = await apiClient.get<ArticleTrashItemDto[]>('/articles/trash');
  return response.data;
};

/**
 * Takes an article out of the trash; 400 `article_parent_in_trash` while its parent is still there.
 * With `withChildren`, the descendants trashed in the same delete (`trashedWithCount`) come back too (#355).
 */
export const restoreArticleFromTrash = async (id: number, withChildren = false): Promise<void> => {
  if (withChildren) {
    await apiClient.post(`/articles/trash/${id}/restore`, undefined, { params: { withChildren: true } });
  } else {
    await apiClient.post(`/articles/trash/${id}/restore`);
  }
};

/** Deletes a trashed article for good. */
export const purgeArticle = async (id: number): Promise<void> => {
  await apiClient.delete(`/articles/trash/${id}`);
};

/** React Query key of the admin trash. */
export const TRASH_QUERY_KEY = [APP_CONSTANTS.QUERY_KEYS.ADMIN_TRASH] as const;

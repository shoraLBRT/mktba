import apiClient from '../../shared/api-client/ApiClient';
import type { ArticleEditingDto } from '../../shared/types/ApiTypes';

/** Reports that this editor has the article open (E-16, #146); answers who else has it open. */
export const reportArticleEditing = async (articleId: number): Promise<ArticleEditingDto> => {
  const response = await apiClient.put<ArticleEditingDto>(`/articles/${articleId}/editing`);
  return response.data;
};

/** Reports that this editor was closed, so others stop seeing it before its report expires. */
export const leaveArticleEditing = async (articleId: number): Promise<void> => {
  await apiClient.delete(`/articles/${articleId}/editing`);
};

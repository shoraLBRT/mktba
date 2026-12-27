import apiClient from '../shared/api-client/ApiClient';
import type { ContentExportDto, ContentImportConflictMode, ContentImportResultDto } from '../shared/types/ApiTypes';
import { TRANSFER_TIMEOUT_MS } from '../shared/api-client/timeouts';

/** The API's limit on the body of an import (`ContentTransferService.MaxImportBytes`). */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

/** The whole content of the site as one JSON file (A-09, #150). */
export const exportContent = async (): Promise<ContentExportDto> => {
  const response = await apiClient.get<ContentExportDto>('/admin/content/export', { timeout: TRANSFER_TIMEOUT_MS });
  return response.data;
};

/** One article as Markdown with YAML front matter. */
export const exportArticleMarkdown = async (articleId: number): Promise<string> => {
  const response = await apiClient.get<string>(`/admin/content/articles/${articleId}/markdown`, { responseType: 'text' });
  return response.data;
};

/** Checks (`dryRun`) or imports a file made by the export; nothing on the site is overwritten. */
export const importContent = async (
  content: ContentExportDto,
  mode: ContentImportConflictMode,
  dryRun: boolean,
): Promise<ContentImportResultDto> => {
  const response = await apiClient.post<ContentImportResultDto>('/admin/content/import', { content, mode, dryRun }, { timeout: TRANSFER_TIMEOUT_MS });
  return response.data;
};

/** Hands the browser a file to save. */
export const downloadFile = (fileName: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

import apiClient from '../shared/api-client/ApiClient';
import type { SourceDto, SourceKind, SourceWriteDto } from '../shared/types/ApiTypes';

/**
 * Entries of the directory of sources whose title or author contains `query`; blank lists it from
 * the start. `kind` keeps only the entries of that kind.
 */
export const searchSources = async (query: string, limit = 8, kind?: SourceKind): Promise<SourceDto[]> => {
  const trimmed = query.trim();
  const response = await apiClient.get<SourceDto[]>('/sources', {
    params: { ...(trimmed ? { q: trimmed } : {}), ...(kind ? { kind } : {}), limit },
  });
  return response.data;
};

/** Changes a directory entry (admins); every citation of it shows the new data. */
export const updateSource = async (id: number, payload: SourceWriteDto): Promise<SourceDto> => {
  const response = await apiClient.put<SourceDto>(`/sources/${id}`, payload);
  return response.data;
};

/** Deletes a directory entry (admins). An entry some opinion cites is refused with `source_in_use`. */
export const deleteSource = async (id: number): Promise<void> => {
  await apiClient.delete(`/sources/${id}`);
};

/** Adds an entry to the directory. The same kind, title and author again fails with `source_duplicate`. */
export const createSource = async (payload: SourceWriteDto): Promise<SourceDto> => {
  const response = await apiClient.post<SourceDto>('/sources', payload);
  return response.data;
};

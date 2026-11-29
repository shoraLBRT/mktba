import apiClient from '../shared/api-client/ApiClient';
import type { SiteSettingsDto } from '../shared/types/ApiTypes';

/** The query key of the admin's site settings (A-08, #149). */
export const SITE_SETTINGS_QUERY_KEY = ['admin', 'site-settings'] as const;

/** The site's settings as stored; null values keep the deployment's defaults. */
export const getSiteSettings = async (): Promise<SiteSettingsDto> => {
  const response = await apiClient.get<SiteSettingsDto>('/admin/site-settings');
  return response.data;
};

/** Replaces the site's settings; answers them as stored (trimmed, blanks as null). */
export const updateSiteSettings = async (settings: SiteSettingsDto): Promise<SiteSettingsDto> => {
  const response = await apiClient.put<SiteSettingsDto>('/admin/site-settings', settings);
  return response.data;
};

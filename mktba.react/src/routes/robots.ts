import type { LoaderFunctionArgs } from 'react-router';
import { resolveSiteUrl } from '../server/siteUrl.server';
import { getSiteSettings } from '../server/siteSettings.server';
import { robotsTxt } from '../shared/sitemap';
import { textResponse } from '../server/crawlerResponse.server';

/**
 * `/robots.txt` (O-06, #57): built per request, since it names the absolute sitemap URL; the admin's
 * additions (A-08, #149) come from the cached site settings, never a query per request.
 */
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const settings = await getSiteSettings();
  return textResponse(robotsTxt(resolveSiteUrl(request), {
    closeFromIndexing: settings?.closeFromIndexing,
    robotsDisallow: settings?.robotsDisallow,
  }));
};

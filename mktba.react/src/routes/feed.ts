import type { LoaderFunctionArgs } from 'react-router';
import ruBrand from '../localization/locales/ru/brand.json';
import enBrand from '../localization/locales/en/brand.json';
import { languageFromRequest, type Language } from '../localization/language';
import { applySiteBrand, siteBrandFor } from '../localization/siteBrand';
import { serverApi } from '../server/api.server';
import { atomResponse } from '../server/crawlerResponse.server';
import { getSiteSettings } from '../server/siteSettings.server';
import { resolveSiteUrl } from '../server/siteUrl.server';
import { atomFeedXml } from '../shared/feed';

// The dictionaries' brand, read on the server only: this route has no page, so no browser chunk.
const BRANDS: Record<Language, typeof ruBrand.brand> = { ru: ruBrand.brand, en: enBrand.brand };

/**
 * `/feed.xml` and `/en/feed.xml` (O-14, #156): the Atom feed of the language's new and updated
 * articles. Its title and subtitle are the site's, with the admin's name and description (A-08,
 * #149) over the dictionary's, as on the pages.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const language = languageFromRequest(request);
  const [entries, settings] = await Promise.all([serverApi.getArticleFeed(language), getSiteSettings()]);
  const brand = applySiteBrand(BRANDS[language], siteBrandFor(
    settings ? { name: settings.siteName ?? null, descriptions: { ru: settings.descriptionRu ?? null, en: settings.descriptionEn ?? null } } : undefined,
    language,
  ));
  const xml = atomFeedXml(entries, { language, title: brand.documentTitle, subtitle: brand.description, siteName: brand.name }, resolveSiteUrl(request));
  return atomResponse(xml, { noIndex: settings?.closeFromIndexing ?? false });
}

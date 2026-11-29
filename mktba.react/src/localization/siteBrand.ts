import type { Language } from './language';

/** The admin's site name and per-language descriptions (A-08, #149), as the root loader gives them. */
export type SiteBrandSettings = {
  name: string | null;
  descriptions: Partial<Record<Language, string | null>>;
};

/** What overrides the dictionary's `brand` on a page of one language; null keeps the dictionary's. */
export type SiteBrand = { name: string | null; description: string | null };

export const siteBrandFor = (settings: SiteBrandSettings | undefined, language: Language): SiteBrand => ({
  name: settings?.name?.trim() || null,
  description: settings?.descriptions[language]?.trim() || null,
});

type Brand = {
  name: string;
  shortName: string;
  description: string;
  documentTitle: string;
  sidebarCaption: string;
};

/**
 * The dictionary's `brand` with the admin's name and description (A-08, #149). The name replaces the
 * dictionary's wherever its texts carry it (the home page title, the sidebar caption); the short
 * name of the collapsed sidebar becomes the new name's first two letters.
 */
export const applySiteBrand = <T extends Brand>(brand: T, override: SiteBrand | undefined): T => {
  const name = override?.name;
  const description = override?.description;
  if (!name && !description) return brand;

  const rename = (text: string) => (name ? text.split(brand.name).join(name) : text);
  return {
    ...brand,
    name: name ?? brand.name,
    shortName: name ? Array.from(name).slice(0, 2).join('') : brand.shortName,
    description: description ?? brand.description,
    documentTitle: rename(brand.documentTitle),
    sidebarCaption: rename(brand.sidebarCaption),
  };
};

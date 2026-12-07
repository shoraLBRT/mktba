/**
 * The letter shown in place of a missing or broken avatar. Apart from `author.ts`, so the article
 * page does not load the author page's rules for it.
 */
export const authorInitial = (displayName: string): string =>
  Array.from(displayName.trim())[0]?.toLocaleUpperCase('ru-RU') ?? '';

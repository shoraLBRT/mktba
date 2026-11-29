import { serverApi } from './api.server';
import type { SiteSettingsDto } from '../shared/types/ApiTypes';

/**
 * The site's settings an admin edits (A-08, #149), as the SSR server sees them: read from the API
 * (`GET /seo/site-settings`) and kept in memory, so a page never waits on a settings query. A saved
 * change shows within `SITE_SETTINGS_TTL_MS`. The settings never break a page: while the API cannot
 * answer, the last value read is kept (none yet: the deployment's defaults), and it is asked again
 * after `SITE_SETTINGS_RETRY_MS`.
 */
export const SITE_SETTINGS_TTL_MS = 60_000;
export const SITE_SETTINGS_RETRY_MS = 10_000;

// Node's `process`; the app's TypeScript config has browser types only.
declare const process: { env: Record<string, string | undefined> };

/** `SITE_SETTINGS_CACHE_SECONDS` at runtime (e2e sets 0 to see a save at once), else `SITE_SETTINGS_TTL_MS`. */
const ttlMs = (): number => {
  const seconds = Number(process.env.SITE_SETTINGS_CACHE_SECONDS);
  return process.env.SITE_SETTINGS_CACHE_SECONDS?.trim() && Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : SITE_SETTINGS_TTL_MS;
};

type Cache = { value: SiteSettingsDto | null; expiresAt: number; pending: Promise<SiteSettingsDto | null> | null };

const cache: Cache = { value: null, expiresAt: 0, pending: null };

/** The cached settings; null while none could be read (every value then is the deployment's default). */
export const getSiteSettings = (now: number = Date.now()): Promise<SiteSettingsDto | null> => {
  if (now < cache.expiresAt) return Promise.resolve(cache.value);
  // Concurrent requests share one query.
  cache.pending ??= serverApi.getSiteSettings().then(
    (value) => {
      cache.value = value;
      cache.expiresAt = now + ttlMs();
      return value;
    },
    () => {
      cache.expiresAt = now + SITE_SETTINGS_RETRY_MS;
      return cache.value;
    },
  ).finally(() => {
    cache.pending = null;
  });
  return cache.pending;
};

/** Forgets the cached settings (tests). */
export const resetSiteSettingsCache = (): void => {
  cache.value = null;
  cache.expiresAt = 0;
  cache.pending = null;
};

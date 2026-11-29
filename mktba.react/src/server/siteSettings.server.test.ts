import { afterEach, describe, expect, it, vi } from 'vitest';
import { serverApi } from './api.server';
import { getSiteSettings, resetSiteSettingsCache, SITE_SETTINGS_RETRY_MS, SITE_SETTINGS_TTL_MS } from './siteSettings.server';
import type { SiteSettingsDto } from '../shared/types/ApiTypes';

const settings = (siteName: string): SiteSettingsDto => ({
  siteName,
  descriptionRu: null,
  descriptionEn: null,
  metrikaCounterId: null,
  yandexVerification: null,
  googleVerification: null,
  closeFromIndexing: false,
  robotsDisallow: [],
});

afterEach(() => {
  vi.restoreAllMocks();
  resetSiteSettingsCache();
});

describe('getSiteSettings (A-08)', () => {
  it('given settings read once, when asked again within the TTL, then answers from memory and reads again after it', async () => {
    const read = vi.spyOn(serverApi, 'getSiteSettings').mockResolvedValueOnce(settings('one')).mockResolvedValueOnce(settings('two'));

    expect((await getSiteSettings(0))?.siteName).toBe('one');
    expect((await getSiteSettings(SITE_SETTINGS_TTL_MS - 1))?.siteName).toBe('one');
    expect(read).toHaveBeenCalledTimes(1);
    expect((await getSiteSettings(SITE_SETTINGS_TTL_MS))?.siteName).toBe('two');
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('given concurrent requests, when nothing is cached, then they share one query', async () => {
    const read = vi.spyOn(serverApi, 'getSiteSettings').mockResolvedValue(settings('one'));

    await Promise.all([getSiteSettings(0), getSiteSettings(0), getSiteSettings(0)]);

    expect(read).toHaveBeenCalledTimes(1);
  });

  it('given the API down, when asked, then keeps the last settings (none: null) and retries after a pause', async () => {
    const read = vi.spyOn(serverApi, 'getSiteSettings').mockRejectedValueOnce(new Response(null, { status: 503 }));

    expect(await getSiteSettings(0)).toBeNull();
    expect(await getSiteSettings(SITE_SETTINGS_RETRY_MS - 1)).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);

    read.mockResolvedValueOnce(settings('one')).mockRejectedValueOnce(new Error('down'));
    expect((await getSiteSettings(SITE_SETTINGS_RETRY_MS))?.siteName).toBe('one');
    expect((await getSiteSettings(SITE_SETTINGS_RETRY_MS + SITE_SETTINGS_TTL_MS))?.siteName).toBe('one');
  });
});

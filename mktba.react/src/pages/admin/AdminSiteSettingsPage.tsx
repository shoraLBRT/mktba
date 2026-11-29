import React, { useState } from 'react';
import { Check } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { NoticeBanner } from '../../components/admin/NoticeBanner';
import { useNotice } from '../../components/admin/useNotice';
import { getSiteSettings, SITE_SETTINGS_QUERY_KEY, updateSiteSettings } from '../../services/siteSettingsService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import type { SiteSettingsDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';
import { Switch } from '../../shared/ui/Switch';
import { Textarea } from '../../shared/ui/Textarea';

/** The API's limits (`SiteSettingsService`); the API checks them again. */
const SITE_NAME_MAX_LENGTH = 60;
const SITE_DESCRIPTION_MAX_LENGTH = 160;
const ROBOTS_MAX_RULES = 20;

type FormState = {
  siteName: string;
  descriptionRu: string;
  descriptionEn: string;
  metrikaCounterId: string;
  yandexVerification: string;
  googleVerification: string;
  closeFromIndexing: boolean;
  robotsDisallow: string;
};

const toForm = (settings: SiteSettingsDto): FormState => ({
  siteName: settings.siteName ?? '',
  descriptionRu: settings.descriptionRu ?? '',
  descriptionEn: settings.descriptionEn ?? '',
  metrikaCounterId: settings.metrikaCounterId ? String(settings.metrikaCounterId) : '',
  yandexVerification: settings.yandexVerification ?? '',
  googleVerification: settings.googleVerification ?? '',
  closeFromIndexing: settings.closeFromIndexing,
  robotsDisallow: settings.robotsDisallow.join('\n'),
});

const blank = (value: string): string | null => value.trim() || null;

/** A counter that is not a number is sent as one the API refuses (`metrika_counter_invalid`), never dropped. */
const counterOf = (value: string): number | null => {
  const trimmed = value.trim();
  if (!trimmed) return null;
  return /^\d+$/.test(trimmed) ? Number(trimmed) : -1;
};

const toSettings = (form: FormState): SiteSettingsDto => ({
  siteName: blank(form.siteName),
  descriptionRu: blank(form.descriptionRu),
  descriptionEn: blank(form.descriptionEn),
  metrikaCounterId: counterOf(form.metrikaCounterId),
  yandexVerification: blank(form.yandexVerification),
  googleVerification: blank(form.googleVerification),
  closeFromIndexing: form.closeFromIndexing,
  robotsDisallow: form.robotsDisallow.split('\n').map((line) => line.trim()).filter(Boolean),
});

const LABEL = 'mb-2 block text-[11px] font-semibold uppercase tracking-widest text-[var(--color-ink-subtle)]';
const HINT = 'mt-2 text-xs text-[var(--color-ink-muted)]';
const SECTION_TITLE = 'text-base font-semibold text-[var(--color-ink-strong)]';

/**
 * `/admin/site-settings` (A-08, #149): the site's name and description, the Metrika counter number,
 * the webmaster verification codes and the robots.txt additions. Plain values only — no field takes
 * script or HTML; the site renders them itself. Admins only, as in the API.
 */
const AdminSiteSettingsPage: React.FC = () => {
  const t = useLocale().siteSettings;
  const query = useQuery({ queryKey: SITE_SETTINGS_QUERY_KEY, queryFn: getSiteSettings });
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
      </div>
      {query.isPending ? (
        <p className="text-sm text-[var(--color-ink-muted)]">{t.loading}</p>
      ) : query.isError ? (
        <p role="alert" className="text-sm text-red-600">{`${t.loadError}: ${extractApiErrorMessage(query.error)}`}</p>
      ) : (
        <SiteSettingsForm settings={query.data} />
      )}
    </div>
  );
};

const SiteSettingsForm = ({ settings }: { settings: SiteSettingsDto }) => {
  const t = useLocale().siteSettings;
  const queryClient = useQueryClient();
  const { notice, showNotice, clearNotice } = useNotice();
  const [form, setForm] = useState<FormState>(() => toForm(settings));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));

  const mutation = useMutation({
    mutationFn: () => updateSiteSettings(toSettings(form)),
    onSuccess: (saved) => {
      queryClient.setQueryData(SITE_SETTINGS_QUERY_KEY, saved);
      setForm(toForm(saved));
      showNotice('success', t.saved);
    },
    onError: (error) => showNotice('error', `${t.saveFailed}: ${extractApiErrorMessage(error)}`),
  });

  const field = (id: keyof FormState, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label htmlFor={`site-settings-${id}`} className={LABEL}>{label}</label>
      <Input
        id={`site-settings-${id}`}
        name={id}
        autoComplete="off"
        value={form[id] as string}
        onChange={(event) => set(id, event.target.value)}
        {...props}
      />
    </div>
  );

  return (
    <form
      autoComplete="off"
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        mutation.mutate();
      }}
    >
      <NoticeBanner notice={notice} onClose={clearNotice} />

      <Card className="space-y-4 p-6">
        <h2 className={SECTION_TITLE}>{t.brandTitle}</h2>
        <div>
          {field('siteName', t.siteName, { maxLength: SITE_NAME_MAX_LENGTH })}
          <p className={HINT}>{formatMessage(t.siteNameHint, { max: SITE_NAME_MAX_LENGTH })}</p>
        </div>
        {field('descriptionRu', t.descriptionRu, { maxLength: SITE_DESCRIPTION_MAX_LENGTH })}
        {field('descriptionEn', t.descriptionEn, { maxLength: SITE_DESCRIPTION_MAX_LENGTH, lang: 'en' })}
        <p className={HINT}>{formatMessage(t.descriptionHint, { max: SITE_DESCRIPTION_MAX_LENGTH })}</p>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className={SECTION_TITLE}>{t.analyticsTitle}</h2>
        <div>
          {field('metrikaCounterId', t.metrikaCounterId, { inputMode: 'numeric', maxLength: 11 })}
          <p className={HINT}>{t.metrikaHint}</p>
        </div>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className={SECTION_TITLE}>{t.verificationTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('yandexVerification', t.yandexVerification, { maxLength: 128, spellCheck: false })}
          {field('googleVerification', t.googleVerification, { maxLength: 128, spellCheck: false })}
        </div>
        <p className={HINT}>{t.verificationHint}</p>
      </Card>

      <Card className="space-y-4 p-6">
        <h2 className={SECTION_TITLE}>{t.robotsTitle}</h2>
        <div>
          <div className="flex items-center gap-3">
            <Switch
              id="site-settings-closeFromIndexing"
              aria-labelledby="site-settings-closeFromIndexing-label"
              checked={form.closeFromIndexing}
              onChange={(checked) => set('closeFromIndexing', checked)}
            />
            <span id="site-settings-closeFromIndexing-label" className="text-sm font-medium text-[var(--color-ink-strong)]">
              {t.closeFromIndexing}
            </span>
          </div>
          <p className={HINT}>{t.closeFromIndexingHint}</p>
        </div>
        <div>
          <label htmlFor="site-settings-robotsDisallow" className={LABEL}>{t.robotsDisallow}</label>
          <Textarea
            id="site-settings-robotsDisallow"
            name="robotsDisallow"
            rows={4}
            spellCheck={false}
            className="font-mono text-[13px] leading-5"
            value={form.robotsDisallow}
            onChange={(event) => set('robotsDisallow', event.target.value)}
          />
          <p className={HINT}>{formatMessage(t.robotsDisallowHint, { max: ROBOTS_MAX_RULES })}</p>
        </div>
      </Card>

      <Button type="submit" variant="primary" disabled={mutation.isPending}>
        <Check size={14} aria-hidden="true" />
        {mutation.isPending ? t.saving : t.save}
      </Button>
    </form>
  );
};

export default AdminSiteSettingsPage;

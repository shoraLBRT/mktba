declare global {
  interface Window {
    ym?: (counterId: number, action: string, ...args: unknown[]) => void;
  }
}

/**
 * The `<meta name>` the root layout puts the counter number in (A-08, #149): the admin's setting, else
 * `VITE_METRIKA_ID`. Only the number travels in the HTML; this module loads Metrika itself.
 */
export const METRIKA_COUNTER_META = 'mktba-metrika-counter';

let resolvedCounterId: number | null = null;

/** The counter of this page: the number the server rendered, else the build's `VITE_METRIKA_ID`; 0 is none. */
export const metrikaCounterId = (): number => {
  if (resolvedCounterId !== null) return resolvedCounterId;
  const rendered = typeof document === 'undefined'
    ? null
    : document.querySelector(`meta[name="${METRIKA_COUNTER_META}"]`)?.getAttribute('content');
  resolvedCounterId = rendered && /^\d{1,11}$/.test(rendered)
    ? Number(rendered)
    : Number(import.meta.env.VITE_METRIKA_ID ?? 0) || 0;
  return resolvedCounterId;
};

const CONSENT_KEY = 'mktba.consent';

export const getConsent = (): boolean | null => {
  const stored = localStorage.getItem(CONSENT_KEY);
  if (stored === 'true') return true;
  if (stored === 'false') return false;
  return null;
};

export const setConsent = (value: boolean): void => {
  localStorage.setItem(CONSENT_KEY, String(value));
};

/**
 * The event the «Настройки cookie» buttons send (N-12, #154): `CookieConsent` shows itself again,
 * even with an answer stored, so the visitor can change it.
 */
export const CONSENT_SETTINGS_EVENT = 'mktba:consent-settings';

export const openConsentSettings = (): void => {
  window.dispatchEvent(new Event(CONSENT_SETTINGS_EVENT));
};

/**
 * Removes Metrika's own cookies (`_ym_*`) once the consent is withdrawn (N-12, #154). A counter
 * already loaded keeps running until the page is left; the next page load starts none. Metrika
 * sets them for the host or a parent domain, so each is expired for every one of those.
 */
export const forgetMetrikaCookies = (): void => {
  const names = document.cookie
    .split(';')
    .map((part) => part.split('=')[0].trim())
    .filter((name) => name.startsWith('_ym'));
  const labels = window.location.hostname.split('.');
  const domains = ['', ...labels.slice(0, -1).map((_, index) => `; domain=.${labels.slice(index).join('.')}`)];
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
  }
};

/**
 * Webvisor (session recording) is off (N-12, #154): it records every move of the visitor, which the
 * site's goals do not need. A build with `VITE_METRIKA_WEBVISOR=true` turns it on.
 */
export const metrikaWebvisor = (): boolean => import.meta.env.VITE_METRIKA_WEBVISOR === 'true';

type YmFn = (counterId: number, action: string, ...args: unknown[]) => void;

export const initMetrika = (): void => {
  const counterId = metrikaCounterId();
  if (!counterId || getConsent() !== true || window.ym) return;

  const stub: YmFn & { a?: unknown[]; l?: number } = function (...args: unknown[]) {
    (stub.a ??= []).push(args);
  } as YmFn & { a?: unknown[]; l?: number };
  stub.l = Date.now();
  window.ym = stub;

  const script = document.createElement('script');
  script.src = 'https://mc.yandex.ru/metrika/tag.js';
  script.async = true;
  document.head.appendChild(script);

  window.ym(counterId, 'init', {
    clickmap: true,
    trackLinks: true,
    accurateTrackBounce: true,
    webvisor: metrikaWebvisor(),
  });
};

/** The goal ids sent to Metrika (N-01, #51). Goals are set up in the counter by these ids: never rename one. */
export const METRIKA_GOALS = {
  articleView: 'article_view',
  articleTime5min: 'article_time_5min',
  articleReadEnd: 'article_read_end',
  opinionSwitch: 'opinion_switch',
  mazhabChange: 'mazhab_change',
  search: 'search',
  tocClick: 'toc_click',
} as const;

export type MetrikaGoal = (typeof METRIKA_GOALS)[keyof typeof METRIKA_GOALS];

/** No counter id, no consent or no `init` yet → every call below does nothing (tests, e2e, declined visitors). */
const counter = (): YmFn | null => (metrikaCounterId() && getConsent() === true && window.ym ? window.ym : null);

export const trackGoal = (goal: MetrikaGoal, params?: Record<string, unknown>): void => {
  counter()?.(metrikaCounterId(), 'reachGoal', goal, params);
};

/**
 * A page view after a client-side navigation. The page a visit starts on is counted by `init`
 * itself, so only later locations come here (`usePageViewTracking`).
 */
export const trackPageView = (url: string, referer: string, title: string): void => {
  counter()?.(metrikaCounterId(), 'hit', url, { referer, title });
};

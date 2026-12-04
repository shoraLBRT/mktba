import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useLoaderData,
  useLocation,
  useMatches,
  useNavigate,
  useRouteError,
  useRouteLoaderData,
  type LinksFunction,
  type LoaderFunctionArgs,
} from 'react-router';
import interCyrillic400Url from '@fontsource/inter/files/inter-cyrillic-400-normal.woff2?url';
import './index.css';
import { usePageViewTracking } from './analytics/usePageViewTracking';
import { CookieConsent } from './components/CookieConsent';
import { PageMeta } from './components/PageMeta';
import { ErrorFallback } from './components/ErrorFallback';
import { MazhabProvider } from './context/MazhabProvider';
import { useLocale } from './localization/hooks';
import { DIRECTIONS, languageFromPath } from './localization/language';
import { LocalizationProvider } from './localization/provider';
import { reportClientError } from './services/clientErrors';
import { ADMIN_SESSION_EXPIRED_EVENT, useSession } from './services/session';
import { createQueryClient, invalidateArticleQueries } from './app/queryClient';
import type { RouteHandle } from './app/routeHandle';
import { SiteUrlContext } from './app/siteUrl';
import { resolveSiteUrl } from './server/siteUrl.server';
import { resolveSiteVerification, type SiteVerificationMeta } from './server/siteVerification.server';
import { getSiteSettings } from './server/siteSettings.server';
import { METRIKA_COUNTER_META } from './analytics/metrika';
import { siteBrandFor, type SiteBrandSettings } from './localization/siteBrand';
import { resolveMissingTranslation } from './server/missingTranslation.server';
import { MissingTranslationContext, type MissingTranslationMode } from './shared/missingTranslation';
import {
  ThemeContext,
  parseThemeCookie,
  switchThemeAtOnce,
  themeAttribute,
  themeCookie,
  type ThemePreference,
} from './shared/theme';
import {
  APPLE_TOUCH_ICON_PATH,
  FAVICON_ICO_PATH,
  FAVICON_SVG_PATH,
  THEME_COLOR,
  WEB_MANIFEST_PATH,
} from './shared/siteIcons';
import { ATOM_MIME_TYPE, feedPath } from './shared/feed';

type RootData = {
  /** Public site address for canonical links and Open Graph URLs (`PUBLIC_SITE_URL`). */
  siteUrl: string;
  /** Yandex Webmaster / Google Search Console verification tags (O-12, #61); empty when not configured. */
  siteVerification: SiteVerificationMeta[];
  /** What an article without a version in the URL's language shows (I-08, #112; `MISSING_TRANSLATION`). */
  missingTranslation: MissingTranslationMode;
  /** The reader's colour theme from the `mktba.theme` cookie (R-16, #140), so <html> is rendered with it. */
  theme: ThemePreference;
  /** The admin's site name and descriptions (A-08, #149); null keeps the dictionaries' own. */
  brand: SiteBrandSettings;
  /** The Metrika counter (N-01 #51, A-08 #149): the admin's setting, else `VITE_METRIKA_ID`; null: none. */
  metrikaCounterId: number | null;
};

/** The counter baked in at build time, the default when the admin set none. */
const BUILD_METRIKA_COUNTER_ID = Number(import.meta.env.VITE_METRIKA_ID ?? 0) || null;

/**
 * On the server, once per document: the address absolute page URLs are built on, the verification
 * tags and the admin's site settings (A-08, #149; cached by `getSiteSettings`, never a query per page).
 */
export const loader = async ({ request }: LoaderFunctionArgs): Promise<RootData> => {
  const settings = await getSiteSettings();
  return {
    siteUrl: resolveSiteUrl(request),
    siteVerification: resolveSiteVerification(settings),
    missingTranslation: resolveMissingTranslation(),
    theme: parseThemeCookie(request.headers.get('Cookie')),
    brand: {
      name: settings?.siteName ?? null,
      descriptions: { ru: settings?.descriptionRu ?? null, en: settings?.descriptionEn ?? null },
    },
    metrikaCounterId: settings?.metrikaCounterId ?? BUILD_METRIKA_COUNTER_ID,
  };
};

/**
 * The body text font (Inter, regular, Cyrillic) is fetched with the HTML instead of after the CSS
 * is parsed, so the swap from the fallback font happens before the first paint more often.
 */
export const links: LinksFunction = () => [
  { rel: 'preload', href: interCyrillic400Url, as: 'font', type: 'font/woff2', crossOrigin: 'anonymous' },
];

/** The site address does not change while the page is open; navigation never refetches it. */
export const shouldRevalidate = () => false;

/** The HTML document around every page (error pages included), rendered on the server. */
export function Layout({ children }: { children: ReactNode }) {
  const rootData = useRouteLoaderData<typeof loader>('root');
  const siteVerification = rootData?.siteVerification ?? [];
  const metrikaCounterId = rootData?.metrikaCounterId ?? null;
  // The language of the URL (I-01, #105): in the server HTML and kept on client-side navigation.
  const language = languageFromPath(useLocation().pathname);
  // The colour theme (R-16, #140): rendered on the server from the cookie, changed here by the toggle.
  const [theme, setThemeState] = useState<ThemePreference>(rootData?.theme ?? 'system');
  const themeContext = useMemo(
    () => ({
      theme,
      setTheme: (next: ThemePreference) => {
        document.cookie = themeCookie(next);
        switchThemeAtOnce(() => flushSync(() => setThemeState(next)));
      },
    }),
    [theme],
  );
  // Marks the page as hydrated, so its links and buttons answer. Set in the browser only, so the
  // server HTML (and its ETag) does not change; e2e tests wait for it (`gotoHydrated`).
  useEffect(() => {
    document.documentElement.dataset.hydrated = 'true';
  }, []);
  return (
    <html lang={language} dir={DIRECTIONS[language]} data-theme={themeAttribute(theme)}>
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" href={FAVICON_ICO_PATH} sizes="32x32" />
        <link rel="icon" type="image/svg+xml" href={FAVICON_SVG_PATH} />
        <link rel="apple-touch-icon" href={APPLE_TOUCH_ICON_PATH} />
        <link rel="manifest" href={WEB_MANIFEST_PATH} />
        <meta name="theme-color" content={THEME_COLOR} />
        {/* The language's Atom feed of new and updated articles (O-14, #156). */}
        <link rel="alternate" type={ATOM_MIME_TYPE} href={feedPath(language)} />
        {siteVerification.map(({ name, content }) => (
          <meta key={name} name={name} content={content} />
        ))}
        {/* The counter number only: the browser code loads Metrika itself, after consent (A-08, #149). */}
        {metrikaCounterId ? <meta name={METRIKA_COUNTER_META} content={String(metrikaCounterId)} /> : null}
        <Meta />
        <Links />
      </head>
      <body>
        <ThemeContext.Provider value={themeContext}>{children}</ThemeContext.Provider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

const AdminSessionExpirationHandler = () => {
  const navigate = useNavigate();

  useEffect(() => {
    const handleSessionExpired = () => {
      navigate('/admin/login', { replace: true });
    };

    window.addEventListener(ADMIN_SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => {
      window.removeEventListener(ADMIN_SESSION_EXPIRED_EVENT, handleSessionExpired);
    };
  }, [navigate]);

  return null;
};

/**
 * The server renders every page anonymously. When this browser's session is restored (or the user
 * signs in or out), the article data is refetched with the new rights, so drafts show up for editors.
 */
const SessionQueryRefresh = () => {
  const queryClient = useQueryClient();
  const signedIn = useSession().accessToken !== null;
  const previous = useRef(signedIn);

  useEffect(() => {
    if (previous.current !== signedIn) {
      previous.current = signedIn;
      void invalidateArticleQueries(queryClient);
    }
  }, [signedIn, queryClient]);

  return null;
};

/** Metrika hits on client-side navigations (N-01, #51); its own component, so a navigation re-renders only it. */
const PageViewTracker = () => {
  usePageViewTracking();
  return null;
};

/** Generic, non-indexed metadata (admin, sign-in, service pages), unless the matched page renders its own. */
const FallbackPageMeta = () => {
  const ownsMeta = useMatches().some((match) => (match.handle as RouteHandle | undefined)?.ownsMeta);
  return ownsMeta ? null : <PageMeta noIndex noFollow />;
};

export default function App() {
  // One client per server render and one for the browser's lifetime.
  const [queryClient] = useState(createQueryClient);
  const { siteUrl, missingTranslation, brand } = useLoaderData<typeof loader>();
  const language = languageFromPath(useLocation().pathname);

  return (
    <SiteUrlContext.Provider value={siteUrl}>
      <MissingTranslationContext.Provider value={missingTranslation}>
        <LocalizationProvider language={language} brand={siteBrandFor(brand, language)}>
          <QueryClientProvider client={queryClient}>
            <MazhabProvider>
              <FallbackPageMeta />
              <AdminSessionExpirationHandler />
              <SessionQueryRefresh />
              <CookieConsent />
              <PageViewTracker />
              <Outlet />
            </MazhabProvider>
          </QueryClientProvider>
        </LocalizationProvider>
      </MissingTranslationContext.Provider>
    </SiteUrlContext.Provider>
  );
}

/** A loader that failed or a page that threw while rendering. */
export function ErrorBoundary() {
  const rootData = useRouteLoaderData<typeof loader>('root');
  const siteUrl = rootData?.siteUrl ?? null;
  const error = useRouteError();
  const language = languageFromPath(useLocation().pathname);
  // A thrown response (404 and the like) is an answer, not a fault (X-05, #159).
  useEffect(() => {
    if (!isRouteErrorResponse(error)) reportClientError('render', error);
  }, [error]);

  return (
    <SiteUrlContext.Provider value={siteUrl}>
      <LocalizationProvider language={language} brand={siteBrandFor(rootData?.brand, language)}>
        <ErrorPageMeta />
        <ErrorFallback />
      </LocalizationProvider>
    </SiteUrlContext.Provider>
  );
}

/** The error page's metadata: its own title, not indexed. */
const ErrorPageMeta = () => <PageMeta title={useLocale().errorPage.title} description={null} noIndex />;

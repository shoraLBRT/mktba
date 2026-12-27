import React, { lazy, Suspense, useCallback, useState } from 'react';
import {
  ChevronRight,
  Home,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
} from 'lucide-react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router';
import { APP_CONSTANTS } from '../constants/AppConstants';
import { ErrorBoundary } from '../components/ErrorBoundary';
import Sidebar from '../components/Sidebar';
import type { UserMenuProps } from '../components/UserMenu';
import { useSidebar } from '../hooks/useSidebar';
import { useLocale, useLocalizedPath } from '../localization/hooks';
import { useCurrentUser } from '../auth/useCurrentUser';
import { logOut, useSession } from '../services/session';
import { FEEDBACK_PATH, feedbackHref } from '../shared/feedback';
import { PRIVACY_PATH } from '../shared/privacy';
import { openConsentSettings } from '../analytics/metrika';
import { Button } from '../shared/ui/Button';
import { MazhabSelector } from '../components/mazhab/MazhabSelector';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeToggle } from '../components/ThemeToggle';
import { DARK_THEME_ENABLED } from '../shared/theme';
import { SearchDialog } from '../components/search/SearchDialog';
import { useSearchShortcut } from '../components/search/searchShortcut';

/** Shown when the menu's chunk does not load: the profile stays reachable, and its page has the log out. */
const UserMenuFallback: React.FC<UserMenuProps> = () => {
  const t = useLocale().layout.userMenu;
  return <Link to="/admin/profile" className="px-2 text-xs text-[var(--color-brand-forest)] hover:underline">{t.profile}</Link>;
};

// Only a signed-in user downloads the menu (U-11, #374), so the article's first load stays as it was.
const UserMenu = lazy(() => import('../components/UserMenu').catch(() => ({ default: UserMenuFallback })));

/** The public site: header, the article tree with search, and the page. Admin pages use `AdminLayout`. */
const MainLayout: React.FC = () => {
  const locale = useLocale();
  // The site's own links stay in the reader's language (I-01, #105).
  const localize = useLocalizedPath();
  const navigate = useNavigate();
  const location = useLocation();
  const { collapsed, toggleCollapsed } = useSidebar();
  const isSignedIn = useSession().accessToken !== null;
  // Only roles that may write articles get the button (#322); while the role loads it stays hidden,
  // so a reader never sees it flash.
  const canAddArticle = useCurrentUser().can('canEditArticles');
  const currentPath = location.pathname;
  // On the form itself the link keeps what the form was opened with; elsewhere it carries this page.
  const feedbackLink = currentPath === localize(FEEDBACK_PATH)
    ? `${currentPath}${location.search}`
    : localize(feedbackHref({ from: `${location.pathname}${location.search}` }));
  const isCreateRoute = location.pathname === APP_CONSTANTS.ROUTES.ADD_ARTICLE;
  const [mobileSidebarState, setMobileSidebarState] = useState({ open: false, path: currentPath });
  const [searchFocusRequest, setSearchFocusRequest] = useState(0);
  const isMobileSidebarOpen = mobileSidebarState.open && mobileSidebarState.path === currentPath;
  // The dialog belongs to the page it was opened on: any navigation (the results page too) closes it.
  const [searchDialogKey, setSearchDialogKey] = useState<string | null>(null);
  const isSearchDialogOpen = searchDialogKey === location.key;
  const openSearchDialog = useCallback(() => setSearchDialogKey(location.key), [location.key]);
  useSearchShortcut(openSearchDialog);

  const handleLogOut = async () => {
    await logOut();
    navigate('/');
  };

  const handleExpandSidebarSearch = () => {
    if (!collapsed) {
      setSearchFocusRequest((current) => current + 1);
      return;
    }

    toggleCollapsed();
    setSearchFocusRequest((current) => current + 1);
  };

  const logoWidth = collapsed
    ? APP_CONSTANTS.DIMENSIONS.SIDEBAR_COLLAPSED_WIDTH
    : APP_CONSTANTS.DIMENSIONS.SIDEBAR_WIDTH;

  return (
    <div className="min-h-screen bg-page-bg text-ink-default">
      <header className="print:hidden! sticky top-0 z-40 flex h-[var(--layout-header-height)] items-stretch border-b border-[var(--color-border-soft)] bg-surface md:bg-surface/94 md:backdrop-blur-md">
        <div
          className="hidden items-center border-e border-[var(--color-border-soft)] px-4 transition-[width] duration-200 lg:flex"
          style={{ width: logoWidth }}
        >
          <Link to={localize('/')} className="flex min-w-0 flex-col leading-none">
            <span className="truncate text-[15px] font-bold tracking-[-0.03em] text-[var(--color-ink-strong)]">
              {collapsed ? locale.brand.shortName : locale.brand.name}
            </span>
          </Link>
        </div>

        <div className="flex min-w-0 flex-1 items-stretch">
          <div className="flex items-center border-e border-[var(--color-border-soft)] px-1 sm:px-3">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)] lg:flex"
              title={collapsed ? locale.layout.navigation.open : locale.layout.navigation.close}
              aria-label={collapsed ? locale.layout.navigation.open : locale.layout.navigation.close}
            >
              {collapsed ? <PanelLeftOpen size={16} className="rtl:-scale-x-100" /> : <PanelLeftClose size={16} className="rtl:-scale-x-100" />}
            </button>

            {/* Below `lg` the brand column is hidden, so the brand itself leads home. */}
            <Link
              to={localize('/')}
              className="flex h-9 items-center rounded-lg px-2 text-[15px] font-bold tracking-[-0.03em] text-[var(--color-ink-strong)] lg:hidden"
            >
              {locale.brand.name}
            </Link>

            <Link
              to={localize('/')}
              className="ms-1 hidden h-9 w-9 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-brand-forest)] lg:flex"
              title={locale.layout.menu.home}
              aria-label={locale.layout.menu.home}
            >
              <Home size={16} />
            </Link>
          </div>

          <div className="ms-auto flex items-center gap-1 px-2 sm:gap-1.5 sm:px-4">
            <LanguageSwitcher />

            {DARK_THEME_ENABLED ? <ThemeToggle /> : null}

            <button
              type="button"
              onClick={openSearchDialog}
              aria-haspopup="dialog"
              aria-keyshortcuts="Control+K Meta+K"
              title={locale.search.dialog.open}
              className="flex h-9 w-8 shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent text-xs text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)] md:w-auto md:border-[var(--color-border-soft)] md:px-2.5"
            >
              <Search size={15} aria-hidden="true" />
              <span className="sr-only md:not-sr-only">{locale.search.dialog.open}</span>
              <kbd aria-hidden="true" className="hidden rounded border border-[var(--color-border-soft)] px-1 font-sans text-[10px] md:inline">
                {locale.search.dialog.shortcut}
              </kbd>
            </button>

            {canAddArticle ? (
              <Button
                variant={isCreateRoute ? 'primary' : 'secondary'}
                className="hidden min-h-8 rounded-lg px-3 py-1.5 text-xs sm:inline-flex"
                onClick={() => navigate(APP_CONSTANTS.ROUTES.ADD_ARTICLE)}
              >
                <Plus size={13} />
                {locale.layout.menu.addArticle}
              </Button>
            ) : null}

            {/* The server renders anonymously, so neither the menu nor its placeholder is in the server HTML. */}
            {isSignedIn ? (
              <Suspense fallback={<span aria-hidden="true" className="h-9 w-9 shrink-0" />}>
                <UserMenu onLogOut={() => void handleLogOut()} />
              </Suspense>
            ) : null}

            <button
              type="button"
              onClick={() => setMobileSidebarState((current) => ({ open: !current.open, path: currentPath }))}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)] lg:hidden"
              title={isMobileSidebarOpen ? locale.layout.navigation.close : locale.layout.navigation.open}
              aria-expanded={isMobileSidebarOpen}
              aria-label={isMobileSidebarOpen ? locale.layout.navigation.close : locale.layout.navigation.open}
            >
              {isMobileSidebarOpen ? <PanelLeftClose size={18} className="rtl:-scale-x-100" /> : <ChevronRight size={18} className="rtl:-scale-x-100" />}
            </button>
          </div>
        </div>
      </header>

      {/* One picker for every width: below `md` a bar fixed to the bottom of the screen (R-11, #47), from
          `md` up a floating button in the bottom corner (R-23, #371). It stays outside the header, whose
          backdrop filter would make the header its containing block, and above the other floating
          controls (z-40), so its panel and hint cover them while open. */}
      <section
        aria-label={locale.layout.mazhabBar.label}
        data-testid="mazhab-bar"
        className="print:hidden! fixed inset-x-0 bottom-0 z-45 flex min-h-[var(--layout-bottom-bar-height)] items-center justify-between gap-3 border-t border-[var(--color-border-soft)] bg-surface px-4 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(28,27,24,0.06)] md:inset-s-auto md:inset-e-5 md:bottom-5 md:min-h-0 md:border-0 md:bg-transparent md:p-0 md:shadow-none"
      >
        <span aria-hidden="true" className="text-[12px] font-semibold text-[var(--color-ink-muted)] md:hidden">
          {locale.layout.mazhabBar.label}
        </span>
        <MazhabSelector />
      </section>

      {isSearchDialogOpen && <SearchDialog onClose={() => setSearchDialogKey(null)} />}

      <div className="flex min-h-[calc(100vh-var(--layout-header-height))] pb-[calc(var(--layout-bottom-bar-height)+env(safe-area-inset-bottom))] md:pb-0 print:block print:min-h-0 print:pb-0">
        <Sidebar
          collapsed={collapsed}
          mobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarState({ open: false, path: currentPath })}
          searchFocusRequest={searchFocusRequest}
          onExpandSidebarSearch={handleExpandSidebarSearch}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <main className="flex-1">
            <ErrorBoundary resetKey={currentPath}>
              <Outlet />
            </ErrorBoundary>
          </main>
          {/* The padding keeps the links clear of what floats over the end of the page: below `md` the back-to-top button and the picker's hint (under the links), from `md` the picker, from `xl` both buttons (beside them). */}
          <footer
            aria-label={locale.layout.footer.label}
            className="print:hidden! flex flex-col items-start gap-x-6 gap-y-2 border-t border-[var(--color-border-soft)] min-h-[var(--layout-footer-height)] px-4 pt-5 pb-20 text-[13px] text-[var(--color-ink-muted)] sm:flex-row sm:items-center sm:justify-between sm:px-6 md:py-3 md:pe-60 xl:pe-76"
            data-testid="site-footer"
          >
            <span>{locale.brand.sidebarCaption}</span>
            <span className="flex flex-wrap gap-x-6 gap-y-2">
              {/* Readers' sign-in (U-05, #126): Russian only, like the admin. */}
              {isSignedIn ? null : (
                <Link to="/login" className="text-[var(--color-brand-forest)] hover:underline">
                  {locale.layout.footer.signIn}
                </Link>
              )}
              <Link to={feedbackLink} className="text-[var(--color-brand-forest)] hover:underline">
                {locale.layout.footer.feedback}
              </Link>
              {/* The privacy policy and the consent choice (N-12, #154). */}
              <Link to={localize(PRIVACY_PATH)} className="text-[var(--color-brand-forest)] hover:underline">
                {locale.layout.footer.privacy}
              </Link>
              <button
                type="button"
                onClick={openConsentSettings}
                className="text-[var(--color-brand-forest)] hover:underline"
              >
                {locale.layout.footer.cookieSettings}
              </button>
            </span>
          </footer>
        </div>
      </div>
    </div>
  );
};

export default MainLayout;

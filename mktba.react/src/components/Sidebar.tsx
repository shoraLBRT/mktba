import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { Link } from 'react-router';
import { APP_CONSTANTS } from '../constants/AppConstants';
import { useLanguage, useLocale, useLocalizedPath } from '../localization/hooks';
import { useNavigationTree } from '../hooks/useNavigationTree';
import { Input } from '../shared/ui/Input';
import { isSearchableQuery, normalizeSearchQuery, searchHref } from '../shared/search';
import type { NavigationArticleDto } from '../shared/types/ApiTypes';
import NavigationTree from './NavigationTree';
import { NavigationTreeSkeleton } from './Skeleton';

const emptyNoteClass = 'mx-2 my-0 text-[12.5px] leading-5 text-[var(--color-ink-muted)]';

const filterNavigationTree = (articles: NavigationArticleDto[], searchValue: string): NavigationArticleDto[] => {
  const normalizedSearch = searchValue.trim().toLowerCase();

  if (!normalizedSearch) {
    return articles;
  }

  return articles.reduce<NavigationArticleDto[]>((filteredArticles, article) => {
    const filteredChildren = article.children
      ? filterNavigationTree(article.children, normalizedSearch)
      : [];

    const isArticleMatch = article.title.toLowerCase().includes(normalizedSearch);

    if (isArticleMatch || filteredChildren.length > 0) {
      filteredArticles.push({
        ...article,
        children: filteredChildren,
      });
    }

    return filteredArticles;
  }, []);
};

interface SidebarProps {
  collapsed: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  searchFocusRequest?: number;
  onExpandSidebarSearch?: () => void;
}

const Sidebar: React.FC<SidebarProps> = ({
  collapsed,
  mobileOpen = false,
  onCloseMobile,
  searchFocusRequest = 0,
  onExpandSidebarSearch,
}) => {
  const locale = useLocale();
  const localize = useLocalizedPath();
  const language = useLanguage();
  const [searchValue, setSearchValue] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  // The drawer's copy of the tree is built when it is first opened: on the server and on wide screens
  // it would only double the page.
  const [drawerOpened, setDrawerOpened] = useState(mobileOpen);
  if (mobileOpen && !drawerOpened) {
    setDrawerOpened(true);
  }
  const { data: navigationTree, isLoading, error } = useNavigationTree(language);
  const filterQuery = normalizeSearchQuery(searchValue);

  const filteredNavigationTree = useMemo(() => {
    if (!navigationTree) {
      return undefined;
    }

    return filterNavigationTree(navigationTree, searchValue);
  }, [navigationTree, searchValue]);

  useEffect(() => {
    // Only when the reader asked for the search: focusing it on every page load took the keyboard away.
    if (collapsed || searchFocusRequest === 0) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 220);

    return () => window.clearTimeout(timeoutId);
  }, [collapsed, searchFocusRequest]);

  const expandedContent = (inDrawer: boolean) => (
    <>
      <div className="border-b border-[var(--color-border-soft)] p-2.5">
        <div className="relative">
          <Search size={13} className="pointer-events-none absolute inset-s-2.5 top-1/2 -translate-y-1/2 text-[var(--color-ink-subtle)]" />
          <Input
            ref={inDrawer ? undefined : searchInputRef}
            aria-label={locale.layout.navigation.searchPlaceholder}
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
            placeholder={locale.layout.navigation.searchPlaceholder}
            autoComplete="off"
            className="bg-surface py-1.5 ps-8 text-[13px]"
          />
        </div>
      </div>

      <nav aria-label={locale.layout.navigation.treeLabel} className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {isLoading ? (
          <NavigationTreeSkeleton />
        ) : error ? (
          <div className="mx-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <p className="m-0 font-semibold">{locale.sidebar.loadError}</p>
            <p className="mb-0 mt-1 text-xs text-red-600">{(error as Error).message}</p>
          </div>
        ) : !navigationTree || navigationTree.length === 0 ? (
          <p className={emptyNoteClass}>{locale.sidebar.emptyTree}</p>
        ) : filteredNavigationTree?.length === 0 ? (
          <div className={emptyNoteClass}>
            <p className="m-0">{locale.sidebar.noMatches}</p>
            {/* The filter matches titles only; the full-text search may still find the words in the text. */}
            {isSearchableQuery(filterQuery) && (
              <Link
                to={localize(searchHref(filterQuery))}
                onClick={onCloseMobile}
                className="mt-1 inline-block text-[var(--color-brand-forest)] underline-offset-2 hover:underline"
              >
                {locale.sidebar.searchArticles.replace('{query}', filterQuery)}
              </Link>
            )}
          </div>
        ) : (
          <NavigationTree
            navigationTree={filteredNavigationTree}
            forceExpanded={searchValue.trim() !== ''}
            onNavigate={onCloseMobile}
          />
        )}
      </nav>

        <div className="flex min-h-[var(--layout-footer-height)] items-center border-t border-[var(--color-border-soft)] px-4 py-3">
          <p className="m-0 text-[11px] text-[var(--color-ink-subtle)]">
            {locale.brand.sidebarCaption}
          </p>
        </div>
    </>
  );

  return (
    <>
        <aside
          className="print:hidden! sticky top-[var(--layout-header-height)] hidden h-[calc(100vh-var(--layout-header-height))] shrink-0 border-e border-[var(--color-border-soft)] bg-[var(--color-page-panel)] transition-[width] duration-200 lg:flex lg:flex-col"
          style={{
            width: collapsed
              ? APP_CONSTANTS.DIMENSIONS.SIDEBAR_COLLAPSED_WIDTH
              : APP_CONSTANTS.DIMENSIONS.SIDEBAR_WIDTH,
          }}
        >
        {collapsed ? (
          <div className="flex h-full flex-col items-center justify-between px-3 py-4">
            <div className="flex w-full justify-center">
              <button
                type="button"
                onClick={onExpandSidebarSearch}
                className="flex h-10 w-10 items-center justify-center rounded-2xl border border-[var(--color-border-soft)] bg-surface text-[var(--color-brand-forest)] shadow-sm transition-colors hover:bg-[var(--color-brand-forest-soft)]"
                title={locale.layout.navigation.searchPlaceholder}
                aria-label={locale.layout.navigation.searchPlaceholder}
              >
                <Search size={15} />
              </button>
            </div>

            <div className="[writing-mode:vertical-rl] rotate-180 text-[10px] font-semibold uppercase tracking-[0.32em] text-[var(--color-ink-subtle)]">
              {locale.layout.navigation.label}
            </div>

            <div className="h-10 w-10" />
          </div>
        ) : expandedContent(false)}
      </aside>

      <div inert={!mobileOpen} className={`fixed inset-0 z-50 lg:hidden print:hidden ${mobileOpen ? '' : 'pointer-events-none'}`}>
        <button
          type="button"
          aria-label={locale.layout.navigation.mobileClose}
          onClick={onCloseMobile}
          className={`absolute inset-0 bg-[rgba(20,20,18,0.35)] backdrop-blur-sm transition-opacity duration-200 ${mobileOpen ? 'opacity-100' : 'opacity-0'}`}
        />
        <aside
          className={`absolute inset-s-0 top-0 h-full w-[min(82vw,300px)] border-e border-[var(--color-border-soft)] bg-[var(--color-page-panel)] shadow-[0_24px_80px_rgba(28,27,24,0.16)] transition-transform duration-200 ${mobileOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}`}
        >
          <div className="flex h-[var(--layout-header-height)] items-center border-b border-[var(--color-border-soft)] px-4">
            <div>
              <p className="m-0 text-[15px] font-bold tracking-[-0.03em] text-[var(--color-ink-strong)]">{locale.brand.name}</p>
              <p className="mb-0 mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--color-brand-forest)]">{locale.layout.navigation.label}</p>
            </div>
          </div>
          <div className="flex h-[calc(100%-var(--layout-header-height))] flex-col">{drawerOpened ? expandedContent(true) : null}</div>
        </aside>
      </div>
    </>
  );
};

export default Sidebar;

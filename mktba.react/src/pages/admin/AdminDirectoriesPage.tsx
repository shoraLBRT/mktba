import type { ReactElement } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';
import { DIRECTORY_TABS, type DirectoryTabId } from '../../layouts/adminSections';
import { useLocale } from '../../localization/hooks';
import NotFoundPage from '../NotFoundPage';
import AdminSchoolsPage from './AdminSchoolsPage';
import AdminSourcesPage from './AdminSourcesPage';
import AdminTagsPage from './AdminTagsPage';

const TAB_PAGES: Record<DirectoryTabId, ReactElement> = {
  tags: <AdminTagsPage />,
  schools: <AdminSchoolsPage />,
  sources: <AdminSourcesPage />,
};

/** The tab's route under `/admin/directories/*`. */
const tabRoute = (path: string) => path.replace(/^\/admin\/directories\//, '');

/**
 * `/admin/directories/*` (A-05, #148): «Справочники», the one menu entry of the shared directories —
 * tags, schools and scholar opinions, sources — each a tab with its own page; the section opens on the
 * first. Admins only, as in the API.
 */
const AdminDirectoriesPage = () => {
  const t = useLocale().adminLayout;

  return (
    <div className="space-y-4">
      <nav aria-label={t.directoryTabsLabel}>
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {DIRECTORY_TABS.map((tab) => (
            <li key={tab.id}>
              <NavLink
                to={tab.path}
                className={({ isActive }) =>
                  `inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium transition-colors ${
                    isActive
                      ? 'border-[var(--color-brand-forest)] bg-[var(--color-brand-forest-soft)] text-[var(--color-ink-strong)]'
                      : 'border-[var(--color-border-soft)] bg-surface text-[var(--color-ink-muted)] hover:text-[var(--color-ink-strong)]'
                  }`
                }
              >
                {t.directoryTabs[tab.id]}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <Routes>
        <Route index element={<Navigate to={DIRECTORY_TABS[0].path} replace />} />
        {DIRECTORY_TABS.map((tab) => (
          <Route key={tab.id} path={tabRoute(tab.path)} element={TAB_PAGES[tab.id]} />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </div>
  );
};

export default AdminDirectoriesPage;

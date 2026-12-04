import { useSyncExternalStore } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useLocale } from '../localization/hooks';
import { effectiveTheme, nextTheme, useTheme } from '../shared/theme';

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

const subscribeToScheme = (onChange: () => void) => {
  const query = window.matchMedia?.(DARK_SCHEME_QUERY);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
};

const systemPrefersDark = () => window.matchMedia?.(DARK_SCHEME_QUERY).matches ?? false;

/**
 * The colour theme button in the header (R-16, #140): light ⇄ dark, remembered in a cookie
 * (`shared/theme.ts`). Until it is pressed the page follows the system's scheme. The icon and the
 * accessible name show the theme on screen: «Тема оформления: светлая». The server, which cannot
 * know the system's scheme, renders the light one; the icon settles right after hydration.
 */
export const ThemeToggle = () => {
  const t = useLocale().layout.theme;
  const { theme, setTheme } = useTheme();
  const prefersDark = useSyncExternalStore(subscribeToScheme, systemPrefersDark, () => false);
  const shown = effectiveTheme(theme, prefersDark);
  const Icon = shown === 'dark' ? Moon : Sun;
  const label = `${t.toggle}: ${t[shown]}`;

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme(theme, prefersDark))}
      aria-label={label}
      title={label}
      data-testid="theme-toggle"
      data-theme-choice={theme}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)]"
    >
      <Icon size={16} aria-hidden="true" />
    </button>
  );
};

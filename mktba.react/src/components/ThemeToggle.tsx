import { Monitor, Moon, Sun } from 'lucide-react';
import { useLocale } from '../localization/hooks';
import { nextTheme, useTheme } from '../shared/theme';

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;

/**
 * The colour theme button in the header (R-16, #140): system → light → dark, remembered in a cookie
 * (`shared/theme.ts`). The icon and the accessible name show the current choice:
 * «Тема оформления: как в системе».
 */
export const ThemeToggle = () => {
  const t = useLocale().layout.theme;
  const { theme, setTheme } = useTheme();
  const Icon = ICONS[theme];
  const label = `${t.toggle}: ${t[theme]}`;

  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme(theme))}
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

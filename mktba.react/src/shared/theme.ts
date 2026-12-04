import { createContext, useContext } from 'react';

/**
 * The colour theme (R-16, #140). `system` follows `prefers-color-scheme`; `light` and `dark` are the
 * reader's own choice, kept in the `mktba.theme` cookie for a year so the server renders
 * `data-theme` on <html> (`root.tsx`) and the page never flashes the other theme. No inline script
 * is needed, which keeps the coming script CSP (#267) simple. The cookie is a display preference,
 * not tracking, so it does not wait for the analytics consent. The tokens are in `styles/theme.css`.
 */
export type ThemePreference = 'system' | 'light' | 'dark';

export const THEME_COOKIE = 'mktba.theme';

const THEME_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The reader's choice from a `Cookie` header (or `document.cookie`); `system` when there is none. */
export const parseThemeCookie = (cookieHeader: string | null | undefined): ThemePreference => {
  const value = (cookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${THEME_COOKIE}=`))
    ?.slice(THEME_COOKIE.length + 1);
  return value === 'light' || value === 'dark' ? value : 'system';
};

/** The `document.cookie` assignment that stores `theme`; `system` removes the cookie. */
export const themeCookie = (theme: ThemePreference): string =>
  theme === 'system'
    ? `${THEME_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`
    : `${THEME_COOKIE}=${theme}; Path=/; Max-Age=${THEME_COOKIE_MAX_AGE}; SameSite=Lax`;

/** The theme the reader sees: the choice, or the system's scheme while there is none. */
export const effectiveTheme = (theme: ThemePreference, systemPrefersDark: boolean): 'light' | 'dark' =>
  theme === 'system' ? (systemPrefersDark ? 'dark' : 'light') : theme;

/**
 * The next choice of the header button: always the opposite of what the reader sees. The system
 * theme is only the starting point; once the button is pressed the choice is light or dark.
 */
export const nextTheme = (theme: ThemePreference, systemPrefersDark: boolean): ThemePreference =>
  effectiveTheme(theme, systemPrefersDark) === 'dark' ? 'light' : 'dark';

/**
 * Whether readers get the dark theme at all. Off until the owner approves the dark design: the header
 * button is hidden and a page without a choice is light whatever the system's scheme. The cookie
 * still works, so `mktba.theme=dark` set by hand shows the dark theme for a review. Turning it on
 * brings back the button and the system's scheme as the default.
 */
export const DARK_THEME_ENABLED = false;

/**
 * The `data-theme` attribute of <html>: none for `system`, so the CSS media query decides — or
 * `light` while the dark theme is off.
 */
export const themeAttribute = (
  theme: ThemePreference,
  darkThemeEnabled: boolean = DARK_THEME_ENABLED,
): 'light' | 'dark' | undefined => (theme === 'system' ? (darkThemeEnabled ? undefined : 'light') : theme);

/**
 * Switches the theme in one paint: while `theme-switching` is on <html> no transition runs, so the
 * blocks with `transition-colors` do not fade one after another (`index.css`).
 */
export const switchThemeAtOnce = (apply: () => void) => {
  const root = document.documentElement;
  root.classList.add('theme-switching');
  apply();
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
};

export type ThemeContextValue = {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
};

export const ThemeContext = createContext<ThemeContextValue>({ theme: 'system', setTheme: () => {} });

export const useTheme = (): ThemeContextValue => useContext(ThemeContext);

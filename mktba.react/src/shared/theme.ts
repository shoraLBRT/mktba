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

/** The order the header button walks through. */
const THEME_CYCLE: readonly ThemePreference[] = ['system', 'light', 'dark'];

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

/** The next choice of the header button: system → light → dark → system. */
export const nextTheme = (theme: ThemePreference): ThemePreference =>
  THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];

/** The `data-theme` attribute of <html>: none for `system`, so the CSS media query decides. */
export const themeAttribute = (theme: ThemePreference): 'light' | 'dark' | undefined =>
  theme === 'system' ? undefined : theme;

export type ThemeContextValue = {
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;
};

export const ThemeContext = createContext<ThemeContextValue>({ theme: 'system', setTheme: () => {} });

export const useTheme = (): ThemeContextValue => useContext(ThemeContext);

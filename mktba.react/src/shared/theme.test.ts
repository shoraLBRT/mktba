import { describe, expect, it } from 'vitest';
import { nextTheme, parseThemeCookie, themeAttribute, themeCookie } from './theme';

describe('theme preference (R-16)', () => {
  it.each([
    [null, 'system'],
    ['', 'system'],
    ['mktba.consent=true', 'system'],
    ['a=1; mktba.theme=dark; b=2', 'dark'],
    ['mktba.theme=light', 'light'],
    ['mktba.theme=purple', 'system'],
    ['xmktba.theme=dark', 'system'],
  ])('given the cookie header %j, when parsed, then the choice is %s', (header, expected) => {
    expect(parseThemeCookie(header)).toBe(expected);
  });

  it('given a choice, when stored, then the cookie lasts a year site-wide and the system theme removes it', () => {
    expect(themeCookie('dark')).toBe('mktba.theme=dark; Path=/; Max-Age=31536000; SameSite=Lax');
    expect(themeCookie('system')).toBe('mktba.theme=; Path=/; Max-Age=0; SameSite=Lax');
  });

  it('given the stored cookie, when read back, then the same choice comes out', () => {
    expect(parseThemeCookie(themeCookie('light').split(';')[0])).toBe('light');
  });

  it('given the theme on screen, when toggled, then it switches to the other one, never back to the system theme', () => {
    expect(nextTheme('system', false)).toBe('dark');
    expect(nextTheme('system', true)).toBe('light');
    expect(nextTheme('light', true)).toBe('dark');
    expect(nextTheme('dark', false)).toBe('light');
  });

  it('given the system theme with the dark theme on, then <html> carries no data-theme and the media query decides', () => {
    expect(themeAttribute('system', true)).toBeUndefined();
    expect(themeAttribute('dark', true)).toBe('dark');
  });

  it('given the dark theme off, then a page without a choice is light and a chosen theme still applies', () => {
    expect(themeAttribute('system', false)).toBe('light');
    expect(themeAttribute('dark', false)).toBe('dark');
  });
});

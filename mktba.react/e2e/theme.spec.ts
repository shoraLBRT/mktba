import { expect, test, type Page } from '@playwright/test';
import { declineAnalytics } from './helpers';

// The dark theme and reduced motion (R-16, #140). The tokens are in `src/styles/theme.css`; their
// contrast is checked by `themeContrast.test.ts`. Here: which theme the page ends up in, and that the
// server renders the reader's choice, so the first paint already has it.

test.beforeEach(async ({ page }) => {
  await declineAnalytics(page);
});

// The e2e project has no DOM types, so the page-side code is a string; it runs in the page.
const pageBackground = (page: Page) =>
  page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('--color-page-bg').trim()`);

const LIGHT_PAGE_BG = '#fafaf8';
const DARK_PAGE_BG = '#141513';

test('with no choice the page follows the system colour scheme', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  expect(await pageBackground(page)).toBe(DARK_PAGE_BG);

  await page.emulateMedia({ colorScheme: 'light' });
  expect(await pageBackground(page)).toBe(LIGHT_PAGE_BG);
});

test('the header button switches the theme, and the server renders the choice after a reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const toggle = page.getByTestId('theme-toggle');
  await expect(toggle).toHaveAttribute('data-theme-choice', 'system');

  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  expect(await pageBackground(page)).toBe(DARK_PAGE_BG);

  // The server HTML itself carries the choice: no flash of the light theme before hydration.
  const html = await (await page.request.get('/')).text();
  expect(html).toMatch(/<html[^>]*data-theme="dark"/);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByTestId('theme-toggle')).toHaveAttribute('data-theme-choice', 'dark');

  // Back to the system theme, then a chosen light theme wins over a dark system.
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  expect(await pageBackground(page)).toBe(DARK_PAGE_BG);
  await page.getByTestId('theme-toggle').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  expect(await pageBackground(page)).toBe(LIGHT_PAGE_BG);
});

test('with reduced motion transitions end at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByTestId('theme-toggle')).toBeVisible();
  const duration = await page.evaluate(
    `getComputedStyle(document.querySelector('[data-testid="theme-toggle"]')).transitionDuration`,
  );
  expect(parseFloat(String(duration))).toBeLessThan(0.001);
});

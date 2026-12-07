import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { API_URL, declineAnalytics, gotoHydrated, publishArticle } from './helpers';

// WCAG 2.1 AA (R-17, #141): axe with every WCAG A/AA rule, colour contrast included, over the key
// public pages, at the desktop and the phone width, in the light and the dark theme. Serious and
// critical violations fail the test. The token pairs are also checked offline by `themeContrast.test.ts`.

test.beforeEach(async ({ page }) => {
  await declineAnalytics(page);
});

const WIDTHS = [
  ['desktop', { width: 1440, height: 900 }],
  ['mobile', { width: 390, height: 844 }],
] as const;
const THEMES = ['light', 'dark'] as const;

const seriousViolations = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
};

/** Opens `path` in every width and theme and collects what axe finds, labelled by where. */
const scanEverywhere = async (page: Page, path: string, ready: (page: Page) => Promise<void>) => {
  const found: string[] = [];
  for (const [profile, viewport] of WIDTHS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      // The dark theme is reached by its cookie: while it is hidden (`DARK_THEME_ENABLED`) the
      // system's scheme alone does not switch the page, but the cookie still does.
      await page.context().clearCookies({ name: 'mktba.theme' });
      if (theme === 'dark') {
        await page.context().addCookies([{ name: 'mktba.theme', value: 'dark', url: String(test.info().project.use.baseURL) }]);
      }
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(path);
      await ready(page);
      found.push(...(await seriousViolations(page)).map((violation) => `${path} ${profile} ${theme} - ${violation}`));
    }
  }
  return found;
};

const h1 = (name: string | RegExp) => async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
};

test('the home page meets WCAG 2.1 AA in both themes and widths', async ({ page }) => {
  expect(await scanEverywhere(page, '/', async (p) => {
    await expect(p.getByRole('main')).toBeVisible();
  })).toEqual([]);
});

test('an article with opinion tabs meets WCAG 2.1 AA in both themes and widths', async ({ page }) => {
  expect(await scanEverywhere(page, '/salat', h1('Салат'))).toEqual([]);

  // The compare mode of the opinions block too.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await gotoHydrated(page, '/salat');
  await page.getByRole('button', { name: /Сравнить/ }).first().click();
  await expect(page.getByTestId('opinion-compare').first()).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

/** The WCAG contrast of two opaque computed colours, `rgb(r, g, b)`. */
const contrast = (first: string, second: string): number => {
  const luminance = (color: string) => {
    const [r, g, b] = color.match(/^rgb\((\d+), (\d+), (\d+)\)$/)!.slice(1).map((channel) => {
      const value = Number(channel) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
};

// axe cannot judge this header: the paragraphs of the text (on a phone, the button that opens the
// card) are boxes over the card, so axe reports its contrast as incomplete (`bgOverlap`), never as a
// violation, and the scan above passes whatever the colours are.
test('the infobox header is readable in both themes and widths and on paper (#383)', async ({ page }) => {
  // The page code is a string: the e2e project has no DOM types.
  const measure = async () => {
    const { fill, texts } = await page.evaluate(`(() => {
      const header = document.querySelector('[data-testid="infobox-header"]');
      return {
        fill: getComputedStyle(header).backgroundColor,
        texts: [...header.querySelectorAll('p, button')]
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => ({ tag: element.tagName, color: getComputedStyle(element).color })),
      };
    })()`) as { fill: string; texts: { tag: string; color: string }[] };
    return texts.map(({ tag, color }) => ({ tag, onFill: contrast(color, fill), onPaper: contrast(color, 'rgb(255, 255, 255)') }));
  };

  for (const [profile, viewport] of WIDTHS) {
    await page.setViewportSize(viewport);
    for (const theme of THEMES) {
      const where = `${profile} ${theme}`;
      await page.context().addCookies([{ name: 'mktba.theme', value: theme, url: String(test.info().project.use.baseURL) }]);
      // Not with reduced motion: its near-zero transitions keep the screen's colours for a frame after the switch to print.
      await page.emulateMedia({ media: 'screen', colorScheme: theme });
      await gotoHydrated(page, '/salat');
      await expect(page.locator('html'), where).toHaveAttribute('data-theme', theme);
      const onScreen = await measure();
      // The title, the subtitle and, on a phone, the button that opens the card.
      expect(onScreen.map(({ tag }) => tag), where).toEqual(profile === 'mobile' ? ['P', 'P', 'BUTTON'] : ['P', 'P']);
      for (const { tag, onFill } of onScreen) {
        expect.soft(onFill, `${where} ${tag}`).toBeGreaterThanOrEqual(4.5);
      }

      // Browsers leave backgrounds out of a print by default: the text must read with and without the fill.
      await page.emulateMedia({ media: 'print' });
      const printed = await measure();
      expect(printed.map(({ tag }) => tag), where).toEqual(['P', 'P']);
      for (const { onFill, onPaper } of printed) {
        expect.soft(Math.min(onFill, onPaper), `${where} print`).toBeGreaterThanOrEqual(4.5);
      }
    }
  }
});

test('an opinion shared by several schools meets WCAG 2.1 AA in both themes and widths (R-24)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const schoolIds = (...slugs: string[]) => schools.filter((school) => slugs.includes(school.slug)).map((school) => school.id);
  // Both blocks: every school's chip is checked filled and not filled.
  const opinions = (sharedIsDefault: boolean) => [
    { content: 'Мнение трёх школ', isDefault: sharedIsDefault, schoolIds: schoolIds('maliki', 'shafii', 'hanbali') },
    { content: 'Мнение одной школы', isDefault: !sharedIsDefault, schoolIds: schoolIds('hanafi') },
  ];
  const article = await publishArticle(request, `Чипы доступности ${Date.now()}`, [
    { order: 1, opinions: opinions(true) },
    { order: 2, opinions: opinions(false) },
  ]);

  try {
    expect(await scanEverywhere(page, `/${article.slug}`, async (opened) => {
      await expect(opened.getByRole('tablist', { name: 'Мазхабы:' })).toHaveCount(2);
    })).toEqual([]);
  } finally {
    await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers });
  }
});

test('the search results meet WCAG 2.1 AA in both themes and widths', async ({ page }) => {
  expect(await scanEverywhere(page, `/search?q=${encodeURIComponent('салат')}`, async (p) => {
    await expect(p.getByRole('main').getByRole('link', { name: /Салат/ }).first()).toBeVisible();
  })).toEqual([]);
});

test('a tag page meets WCAG 2.1 AA in both themes and widths', async ({ page }) => {
  await page.goto('/salat');
  const tagLink = page.locator('a[href*="/tags/"]').first();
  await expect(tagLink).toBeAttached();
  const href = new URL((await tagLink.getAttribute('href'))!, page.url()).pathname;

  expect(await scanEverywhere(page, href, async (p) => {
    await expect(p.getByRole('heading', { level: 1 })).toBeVisible();
  })).toEqual([]);
});

test('an article with an ayah block meets WCAG 2.1 AA in both themes and widths (E-08)', async ({ page, request }) => {
  const stamp = Date.now();
  // Placeholder text only: the religious content of the articles is the owner's.
  const content = '> [!ayah] [Коран](https://example.com), 1:1\n>\n> نص عربي\n>\n> Перевод для проверки доступности.';
  const article = await publishArticle(request, `Аят доступности ${stamp}`, [{ order: 1, opinions: [{ content, isDefault: true, schoolIds: [] }] }]);

  try {
    expect(await scanEverywhere(page, `/${article.slug}`, async (opened) => {
      await expect(opened.locator('figure.scripture')).toBeVisible();
    })).toEqual([]);
  } finally {
    await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers });
  }
});

test('a section page meets WCAG 2.1 AA in both themes and widths', async ({ page, request }) => {
  const stamp = Date.now();
  const text = [{ order: 1, opinions: [{ content: 'Текст статьи раздела', isDefault: true, schoolIds: [] }] }];
  const section = await publishArticle(request, `Раздел доступности ${stamp}`, null);
  const child = await publishArticle(request, `Статья раздела доступности ${stamp}`, text, { parentArticleId: section.id });

  try {
    expect(await scanEverywhere(page, `/${section.slug}`, h1(`Раздел доступности ${stamp}`))).toEqual([]);
  } finally {
    // Later specs share the tree: leave it as it was.
    for (const id of [child.id, section.id]) {
      await request.delete(`${API_URL}/articles/${id}`, { headers: section.headers });
    }
  }
});

test('the privacy policy with the consent settings open meets WCAG 2.1 AA in both themes and widths (N-12)', async ({ page }) => {
  expect(await scanEverywhere(page, '/privacy', async (p) => {
    await expect(p.getByRole('heading', { level: 1, name: 'Политика конфиденциальности' })).toBeVisible();
    // The button answers once the page is hydrated.
    await expect(async () => {
      await p.getByTestId('site-footer').getByRole('button', { name: 'Настройки cookie' }).click({ timeout: 1000 });
      await expect(p.getByTestId('cookie-consent')).toBeVisible({ timeout: 1000 });
    }).toPass();
  })).toEqual([]);
});

test('the privacy policy is in the server HTML, indexable, and linked from the footer (N-12)', async ({ page, request }) => {
  const response = await request.get('/privacy');
  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain('Политика конфиденциальности');
  expect(html).not.toMatch(/<meta name="robots" content="noindex/);

  await gotoHydrated(page, '/');
  await page.getByTestId('site-footer').getByRole('link', { name: 'Конфиденциальность' }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Политика конфиденциальности' })).toBeVisible();
});

test('the keyboard focus is visible on a link', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/salat');
  await expect(page.getByRole('heading', { level: 1, name: 'Салат' })).toBeVisible();

  await page.keyboard.press('Tab');
  // The page code is a string: the e2e project has no DOM types.
  const focus = await page.evaluate(`(() => {
    const element = document.activeElement;
    const style = getComputedStyle(element);
    return { tag: element.tagName, outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow };
  })()`) as { tag: string; outline: string; width: string; shadow: string };

  expect(focus.tag).not.toBe('BODY');
  const outlined = focus.outline !== 'none' && focus.width !== '0px';
  const ringed = focus.shadow !== 'none';
  expect(outlined || ringed, JSON.stringify(focus)).toBe(true);
});

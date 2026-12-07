import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { adminCredentials, API_URL, declineAnalytics, gotoHydrated, publishArticle } from './helpers';

test.beforeEach(async ({ page }) => {
  await declineAnalytics(page);
});

test('a reader opens an article from the navigation tree', async ({ page }) => {
  await gotoHydrated(page, '/');
  await page.getByRole('complementary').getByRole('link', { name: 'Салат', exact: true }).click();

  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/salat$/);
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Мазхабы:' }).first()).toBeVisible();
});

test('an article page sets its own document title and canonical link', async ({ page }) => {
  await page.goto('/salat');

  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Салат — mktba');
  await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute('href', /^https?:\/\/[^/]+\/salat$/);
});

test('choosing a mazhab switches the shown opinions and is remembered', async ({ page }) => {
  await gotoHydrated(page, '/');
  await page.getByRole('complementary').getByRole('link', { name: 'Салат', exact: true }).click();
  const firstSlot = page.getByRole('tablist', { name: 'Мазхабы:' }).first();
  await expect(firstSlot.getByRole('tab', { name: 'Ханафиты' })).toHaveAttribute('aria-selected', 'true');

  await page.getByRole('button', { name: 'Мазхаб не выбран' }).click();
  await page.getByRole('button', { name: /Шафиитский мазхаб/ }).click();

  await expect(firstSlot.getByRole('tab', { name: /^Шаф, Шафииты.*ваш мазхаб$/ })).toHaveAttribute('aria-selected', 'true');
  expect(await page.evaluate(() => localStorage.getItem('mktba.mazhab'))).not.toBeNull();

  await page.reload();
  await expect(
    page.getByRole('tablist', { name: 'Мазхабы:' }).first().getByRole('tab', { name: 'Шафииты' }),
  ).toHaveAttribute('aria-selected', 'true');
});

test('the mazhab picker floats in the bottom corner and explains itself once on the first visit (R-03, R-23)', async ({ page }) => {
  await page.goto('/salat');
  const picker = page.getByTestId('mazhab-bar');
  const hint = picker.getByRole('note');
  await expect(hint).toContainText('Мазхаб — школа исламского права');
  await expect(picker.getByRole('button', { name: 'Мазхаб не выбран' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('button', { name: 'Мазхаб не выбран' })).toHaveCount(0);

  await hint.getByRole('button', { name: 'Закрыть подсказку' }).click();
  await expect(hint).toBeHidden();

  await page.reload();
  await expect(picker.getByRole('button', { name: 'Мазхаб не выбран' })).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
});

test('the floating mazhab button covers neither the other floating buttons nor the footer links, and works from the keyboard (R-23)', async ({ page, request }) => {
  const article = await publishArticle(request, `Плавающая ${Date.now()}`, [
    { order: 1, opinions: [{ content: 'Текст для прокрутки. '.repeat(900), isDefault: true, schoolIds: [] }] },
  ]);
  await page.addInitScript(() => localStorage.setItem('mktba.mazhabHintSeen', '1'));
  const button = page.getByTestId('mazhab-bar').getByRole('button').first();
  const overlaps = async (other: Locator) => {
    const a = (await button.boundingBox())!;
    const b = (await other.boundingBox())!;
    return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  };

  for (const width of [768, 1024, 1440]) {
    const where = `at ${width}`;
    await page.setViewportSize({ width, height: 800 });
    await gotoHydrated(page, `/${article.slug}`);
    const box = (await button.boundingBox())!;
    expect(box.x + box.width, where).toBeGreaterThan(width - 40);
    expect(box.y + box.height, where).toBeCloseTo(780, 0);

    await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
    const toTop = page.getByRole('button', { name: 'Наверх' });
    await expect(toTop).toBeVisible();
    expect(await overlaps(toTop), where).toBe(false);
    for (const link of await page.getByTestId('site-footer').locator('a, button').all()) {
      expect(await overlaps(link), where).toBe(false);
    }
  }

  // The panel opens upward; Tab leads into it, Escape closes it and returns the focus.
  await button.focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('group', { name: 'Выберите мазхаб по умолчанию:' });
  const panelBox = (await panel.boundingBox())!;
  expect(panelBox.y + panelBox.height).toBeLessThan((await button.boundingBox())!.y);
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(button).toBeFocused();
});

test('a link with a mazhab opens the article with it and leaves the reader their own choice (R-03)', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await gotoHydrated(page, '/salat');
  await page.getByRole('button', { name: 'Мазхаб не выбран' }).click();
  await page.getByRole('button', { name: /Шафиитский мазхаб/ }).click();
  await page.getByRole('button', { name: 'Шафиитский мазхаб' }).click();
  await page.getByRole('button', { name: 'Скопировать ссылку с этим мазхабом' }).click();
  await expect(page.getByText('Ссылка скопирована')).toBeVisible();
  const link = await page.evaluate<string>('navigator.clipboard.readText()');
  expect(link).toMatch(/^https?:\/\/[^/]+\/salat\?mazhab=shafii$/);

  // The recipient has a mazhab of their own: the link wins on this page only.
  await page.getByRole('button', { name: /Ханафитский мазхаб/ }).click();
  const saved = await page.evaluate(() => localStorage.getItem('mktba.mazhab'));
  await page.goto(link);

  const firstSlot = page.getByRole('tablist', { name: 'Мазхабы:' }).first();
  await expect(firstSlot.getByRole('tab', { name: /^Шаф, Шафииты.*ваш мазхаб$/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('mazhab-bar').getByRole('button', { name: 'Шафиитский мазхаб' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('mktba.mazhab'))).toBe(saved);

  // Choosing by hand saves the choice and drops the parameter.
  await page.getByRole('button', { name: 'Шафиитский мазхаб' }).click();
  await page.getByRole('button', { name: /Маликитский мазхаб/ }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/salat$/);
  await expect(firstSlot.getByRole('tab', { name: /^Мал, Маликиты.*ваш мазхаб$/ })).toHaveAttribute('aria-selected', 'true');
});

test('a reader whose mazhab has no opinion of its own sees the common one with a note (R-01)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const schoolId = (slug: string) => schools.find((school) => school.slug === slug)!.id;
  const article = await publishArticle(request, `Мнения без ханафитов ${Date.now()}`, [
    {
      order: 1,
      opinions: [
        { content: 'Общее мнение для всех', isDefault: true, schoolIds: [] },
        { content: 'Отдельное мнение маликитов', isDefault: false, schoolIds: [schoolId('maliki')] },
      ],
    },
  ]);
  await page.addInitScript((id) => localStorage.setItem('mktba.mazhab', String(id)), schoolId('hanafi'));

  await page.goto(`/${article.slug}`);

  const slot = page.getByRole('tablist', { name: 'Мазхабы:' });
  await expect(slot.getByRole('tab', { name: 'Общее мнение' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('У ханафитов отдельного мнения нет — показано общее')).toBeVisible();
  await expect(page.getByText('Общее мнение для всех')).toBeVisible();

  await slot.getByRole('tab', { name: 'Маликиты' }).click();
  await expect(page.getByText('Отдельное мнение маликитов')).toBeVisible();
  await expect(page.getByText(/отдельного мнения нет/)).toBeHidden();
});

test('the compare mode shows every opinion of a block side by side, and one under another on a phone (R-02)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const schoolId = (slug: string) => schools.find((school) => school.slug === slug)!.id;
  const article = await publishArticle(request, `Сравнение мнений ${Date.now()}`, [
    {
      order: 1,
      opinions: [
        { content: 'Сравниваемое мнение ханафитов', isDefault: true, schoolIds: [schoolId('hanafi')] },
        { content: 'Сравниваемое мнение маликитов', isDefault: false, schoolIds: [schoolId('maliki')] },
      ],
    },
  ]);

  for (const [width, sideBySide] of [[1280, true], [390, false]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${article.slug}`);
    const where = `at ${width}`;
    await expect(page.getByText('Сравниваемое мнение маликитов'), where).toBeHidden();

    const toggle = page.getByRole('button', { name: 'Сравнить' });
    await toggle.click();
    await expect(toggle, where).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('tablist', { name: 'Мазхабы:' }), where).toBeHidden();
    const hanafi = page.getByRole('group', { name: 'Ханафиты' });
    const maliki = page.getByRole('group', { name: 'Маликиты' });
    await expect(hanafi.getByText('Сравниваемое мнение ханафитов'), where).toBeVisible();
    await expect(maliki.getByText('Сравниваемое мнение маликитов'), where).toBeVisible();

    const first = (await hanafi.boundingBox())!;
    const second = (await maliki.boundingBox())!;
    if (sideBySide) {
      expect(Math.abs(second.y - first.y), where).toBeLessThan(1);
      expect(second.x, where).toBeGreaterThanOrEqual(first.x + first.width);
    } else {
      expect(second.y, where).toBeGreaterThanOrEqual(first.y + first.height);
    }
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), where)
      .toBeLessThanOrEqual(0);

    await toggle.click();
    await expect(page.getByRole('tablist', { name: 'Мазхабы:' }).getByRole('tab', { name: 'Ханафиты' }), where)
      .toHaveAttribute('aria-selected', 'true');
    await expect(page.getByText('Сравниваемое мнение маликитов'), where).toBeHidden();
  }
});

test('an opinion block names its source once and shows the schools as short chips beside «Мазхабы:» (R-24)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const schoolId = (slug: string) => schools.find((school) => school.slug === slug)!.id;
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  const { accessToken } = await login.json() as { accessToken: string };
  const sourceTitle = `Аль-Хидая ${Date.now()}`;
  const created = await request.post(`${API_URL}/sources`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    data: { kind: 'Book', title: sourceTitle, author: 'аль-Маргинани' },
  });
  expect(created.ok()).toBe(true);
  const source = await created.json() as { id: number };
  const longText = Array.from({ length: 14 }, (_, index) => `Довод ${index + 1}: намерение относится к сердцу, и произносить его вслух не обязательно.`).join('\n\n');
  const article = await publishArticle(request, `Намерение ${Date.now()}`, [
    { order: 1, opinions: [{ content: 'Намерение отличает поклонение от привычки.', isDefault: true, schoolIds: [] }] },
    {
      order: 2,
      opinions: [
        { content: longText, isDefault: false, schoolIds: ['maliki', 'shafii', 'hanbali'].map(schoolId) },
        {
          content: 'Намерение — желательное действие, а не обязательное.',
          isDefault: true,
          schoolIds: [schoolId('hanafi')],
          sources: [{ sourceId: source.id, locator: 'т. 1, с. 13' }],
        },
      ],
    },
    { order: 3, opinions: [{ content: longText, isDefault: true, schoolIds: [] }] },
  ]);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await gotoHydrated(page, `/${article.slug}`);
    const where = `at ${width}`;
    const tabs = page.getByRole('tablist', { name: 'Мазхабы:' });
    const block = page.locator('article section').filter({ has: tabs });

    // The marker is the only mention of the source in the block; the entry itself is in «Источники».
    await expect(block.getByRole('link', { name: `Источник 1: аль-Маргинани. ${sourceTitle}, т. 1, с. 13`, exact: true }), where).toHaveText('[1]');
    await expect(block.getByText(sourceTitle), where).toHaveCount(0);
    await expect(page.getByTestId('article-sources').getByRole('listitem'), where).toContainText(sourceTitle);

    const shared = tabs.getByRole('tab', { name: 'Мал Шаф Ханб, Маликиты, Шафииты, Ханбалиты', exact: true });
    const hanafi = tabs.getByRole('tab', { name: 'Хан, Ханафиты', exact: true });
    await expect(shared.locator('> span'), where).toHaveText(['Мал', 'Шаф', 'Ханб']);
    await expect(hanafi, where).toHaveText('Хан');
    const caption = (await block.getByText('Мазхабы:', { exact: true }).boundingBox())!;
    const firstChip = (await shared.boundingBox())!;
    expect(firstChip.x - (caption.x + caption.width), where).toBeLessThan(16);
    expect(Math.abs(firstChip.y + firstChip.height / 2 - (caption.y + caption.height / 2)), where).toBeLessThan(4);
    expect(await page.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth'), where)
      .toBeLessThanOrEqual(0);

    // The tabs are under the text: whichever opinion is longer, the tab just used stays on screen.
    await shared.click();
    await expect(block.getByText('Довод 14:'), where).toBeVisible();
    await expect(shared, where).toBeInViewport({ ratio: 1 });
    await hanafi.click();
    await expect(block.getByText('Намерение — желательное действие'), where).toBeInViewport();
    await expect(hanafi, where).toBeInViewport({ ratio: 1 });
  }
});

test('the infobox never overlaps the text, an ayah block or a quote, or overflows, and collapses on a phone (R-04, #367)', async ({ page, request }) => {
  const unbroken = `https://example.org/${'ochen-dlinnaya-ssylka-'.repeat(6)}`;
  const article = await publishArticle(
    request,
    `Инфобокс ${Date.now()}`,
    [
      { order: 1, opinions: [{ content: `Вступление. ${'Обычный текст абзаца. '.repeat(20)}`, isDefault: true, schoolIds: [] }] },
      // Placeholder text only: the religious content of the articles is the owner's.
      { order: 2, opinions: [{ content: '> [!ayah] Коран, 1:1\n>\n> نص عربي\n>\n> Перевод для проверки.\n\n> Обычная цитата.', isDefault: true, schoolIds: [] }] },
      {
        order: 3,
        opinions: [
          { content: 'Первое мнение блока', isDefault: true, schoolIds: [] },
          { content: 'Второе мнение блока', isDefault: false, schoolIds: [] },
        ],
      },
      { order: 4, opinions: [{ content: `## Раздел\n\n${'Ещё текст. '.repeat(40)}`, isDefault: true, schoolIds: [] }] },
    ],
    {
      infobox: {
        title: 'الصلاة',
        subtitle: 'Салят',
        fields: [
          { order: 1, key: 'translit', label: 'Транслитерация', value: 'Достопримечательность-без-пробелов' },
          { order: 2, key: 'source', label: 'Источник', value: unbroken },
          { order: 3, key: 'type', label: 'Тип', value: 'Столп ислама' },
        ],
      },
    },
  );
  const url = `/${article.slug}`;

  // Collapsed or not, the facts are in the server HTML.
  expect(await (await request.get(url)).text()).toContain('Столп ислама');

  const infobox = page.getByRole('complementary', { name: 'الصلاة' });
  const body = infobox.getByTestId('infobox-body');
  type Box = { left: number; right: number; top: number; bottom: number };
  type Layout = { pageOverflow: number; infoboxOverflow: number; column: Box; infobox: Box; blocks: Box[] };
  // Runs in the page (the e2e project compiles without DOM types, hence a script string).
  const layout = () => page.evaluate<Layout>(`(() => {
    const box = (element) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const aside = document.querySelector('#article-overview aside');
    return {
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      infoboxOverflow: aside.scrollWidth - aside.clientWidth,
      column: box(aside.closest('.\\\\@container')),
      infobox: box(aside),
      blocks: [
        ...[...document.querySelectorAll('article [role="tablist"]')].map((tablist) => tablist.closest('section')),
        ...document.querySelectorAll('article .article-markdown h2'),
        ...document.querySelectorAll('article .article-markdown figure.scripture'),
        ...document.querySelectorAll('article .article-markdown blockquote:not(figure blockquote)'),
      ].map(box),
    };
  })()`);

  for (const width of [320, 390, 640, 768, 1024, 1280, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    await expect(infobox).toBeVisible();
    const seen = await layout();

    expect(seen.pageOverflow, `page scrolls sideways at ${width}`).toBeLessThanOrEqual(0);
    expect(seen.infoboxOverflow, `infobox content is clipped at ${width}`).toBeLessThanOrEqual(0);
    expect(seen.infobox.left, `infobox leaves the column at ${width}`).toBeGreaterThanOrEqual(seen.column.left - 0.5);
    expect(seen.infobox.right, `infobox leaves the column at ${width}`).toBeLessThanOrEqual(seen.column.right + 0.5);
    expect(seen.blocks.length).toBeGreaterThanOrEqual(2);
    for (const block of seen.blocks) {
      const apart = block.left >= seen.infobox.right || block.right <= seen.infobox.left
        || block.top >= seen.infobox.bottom || block.bottom <= seen.infobox.top;
      expect(apart, `infobox overlaps a block at ${width}`).toBe(true);
    }
    const floated = seen.infobox.right - seen.infobox.left < seen.column.right - seen.column.left;
    expect(floated, `infobox floats beside the text only in a wide column (${width})`).toBe(width >= 768);
    if (width < 640) {
      await expect(body).toBeHidden();
    } else {
      await expect(body).toBeVisible();
    }
  }

  await page.setViewportSize({ width: 390, height: 900 });
  await gotoHydrated(page, url);
  await infobox.getByRole('button', { name: 'Показать сведения' }).click();
  await expect(body).toBeVisible();
  await expect(body).toContainText('Столп ислама');
  expect((await layout()).infoboxOverflow).toBeLessThanOrEqual(0);
  await infobox.getByRole('button', { name: 'Скрыть сведения' }).click();
  await expect(body).toBeHidden();
});

test('an unknown page and a missing article show the 404 page', async ({ page }) => {
  await page.goto('/no/such/page');
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();

  await gotoHydrated(page, '/article/999999999');
  await expect(page.getByRole('heading', { name: 'Страница не найдена' })).toBeVisible();
  await page.getByRole('link', { name: 'На главную' }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('an article page has no serious or critical accessibility violations (O-10)', async ({ page }) => {
  await page.goto('/salat');
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);

  expect(serious).toEqual([]);
});

test('the home page offers sections, new and updated articles and the search (R-05, R-10)', async ({ page, request }) => {
  const title = `Главная новинка ${Date.now()}`;
  const article = await publishArticle(request, title, [
    { order: 1, opinions: [{ content: 'Текст новой статьи', isDefault: true, schoolIds: [] }] },
  ]);

  await page.goto('/');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'mktba — исламская wiki', level: 1 })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Разделы' }).getByRole('link').first()).toBeVisible();
  await expect(main.getByRole('region', { name: 'Что такое mktba' })).toContainText('открытая исламская wiki');
  const fresh = main.getByRole('region', { name: 'Новые статьи' });
  await expect(fresh.getByRole('listitem').first().getByRole('link', { name: title, exact: true })).toBeVisible();
  await expect(main.getByRole('region', { name: 'Обновлённые статьи' }).getByRole('link', { name: title, exact: true })).toHaveCount(0);

  const content = await (await request.get(`${API_URL}/articles/${article.id}/content`, { headers: article.headers })).json();
  const saved = await request.put(`${API_URL}/articles/${article.id}/content`, {
    headers: article.headers,
    data: { ...content, summary: 'Описание, добавленное после публикации' },
  });
  expect(saved.ok()).toBe(true);

  await page.reload();
  const updated = main.getByRole('region', { name: 'Обновлённые статьи' }).getByRole('listitem').first();
  await expect(updated.getByRole('link', { name: title, exact: true })).toBeVisible();
  await expect(updated).toContainText('Описание, добавленное после публикации');

  await main.getByRole('searchbox', { name: 'Поиск по статьям' }).fill('главной новинке');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/search\?q=/);
  await page.getByRole('list', { name: 'Результаты поиска' }).getByRole('link', { name: title, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`^[^/]+//[^/]+/${article.slug}(#p-[0-9]+)?$`));
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
});

test('the home page has no serious or critical accessibility violations (R-05)', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('main').getByRole('region', { name: 'Разделы' })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);

  expect(serious).toEqual([]);
});

test('the table of contents follows the scroll, headings and paragraphs have links, and a button leads back up (R-07)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const shafiiId = schools.find((school) => school.slug === 'shafii')!.id;
  const filler = 'Текст раздела для прокрутки. '.repeat(250);
  const article = await publishArticle(request, `Оглавление ${Date.now()}`, [
    { order: 1, opinions: [{ content: `Вступление без заголовка. ${filler}`, isDefault: true, schoolIds: [] }] },
    { order: 2, opinions: [{ content: `## Условия\n\n${filler}\n\n### Ният\n\n${filler}`, isDefault: true, schoolIds: [] }] },
    {
      order: 3,
      opinions: [
        { content: `## Общий раздел\n\n${filler}`, isDefault: true, schoolIds: [] },
        { content: `## Раздел шафиитов\n\n${filler}`, isDefault: false, schoolIds: [shafiiId] },
      ],
    },
    { order: 4, opinions: [{ content: `## Условия\n\n${filler}`, isDefault: true, schoolIds: [] }] },
  ]);
  const path = `/${article.slug}`;

  // The anchors are in the server HTML: paragraph ids, heading slugs, a repeated heading numbered.
  const html = await (await request.get(path)).text();
  for (const id of ['usloviya', 'niyat', 'obshchiy-razdel', 'usloviya-2']) {
    expect(html).toContain(`id="${id}"`);
  }
  expect(html).toMatch(/<section[^>]* id="p-\d+"/);
  expect(html).not.toContain('id="razdel-shafiitov"');

  await page.goto(path);
  const toc = page.getByRole('navigation', { name: 'На этой странице' });
  await expect(toc.getByRole('link')).toHaveText(['Общее описание', 'Условия', 'Ният', 'Общий раздел', 'Условия']);
  await expect(toc.getByRole('link', { name: 'Общее описание' })).toHaveAttribute('aria-current', 'location');
  await expect(page.getByRole('button', { name: 'Наверх' })).toBeHidden();
  // A late web font re-wraps the text and moves the sections; wait it out before measuring.
  await page.evaluate('document.fonts.ready');
  // The first-visit mazhab hint appears only after hydration: jump once the page has settled, since
  // hydration may still move the window (the tree scrolls the current article into view).
  await expect(page.getByRole('note')).toBeVisible();

  // A table of contents entry jumps to its section and becomes the current one.
  await toc.getByRole('link', { name: 'Ният' }).click();
  await expect(page).toHaveURL(/#niyat$/);
  await expect(page.getByRole('heading', { name: 'Ният', level: 3 })).toBeInViewport();
  await expect(toc.getByRole('link', { name: 'Ният' })).toHaveAttribute('aria-current', 'location');
  await expect(toc.locator('[aria-current]')).toHaveCount(1);

  // Scrolling on moves the highlight; at the end of the page the last section is current.
  await page.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)');
  await expect(toc.getByRole('link', { name: 'Условия' }).last()).toHaveAttribute('aria-current', 'location');

  // The button leads back to the top and goes away there.
  await page.getByRole('button', { name: 'Наверх' }).click();
  await expect.poll(() => page.evaluate<number>('window.scrollY')).toBe(0);
  await expect(page.getByRole('button', { name: 'Наверх' })).toBeHidden();

  // A heading carries a link to itself.
  await page.getByRole('link', { name: 'Ссылка на раздел «Общий раздел»' }).click();
  await expect(page).toHaveURL(/#obshchiy-razdel$/);
  await expect(page.getByRole('heading', { name: 'Общий раздел', exact: true })).toBeInViewport();
  // A paragraph shows no link of its own (R-21, #369), but its anchor still opens it.
  await expect(page.locator('[data-paragraph]').getByText('¶')).toHaveCount(0);
  const introId = await page.locator('[data-paragraph]').first().getAttribute('id');
  expect(introId).toMatch(/^p-\d+$/);
  await page.goto(`${path}#${introId}`);
  await expect(page.getByText('Вступление без заголовка.')).toBeInViewport();

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => violation.id)).toEqual([]);

  // A mazhab link with an anchor: the heading exists only in that mazhab's opinion, so the page
  // goes to it once the mazhab is applied.
  await page.goto(`${path}?mazhab=shafii#razdel-shafiitov`);
  await expect(page.getByRole('heading', { name: 'Раздел шафиитов', exact: true })).toBeInViewport();
  await expect(page.getByRole('navigation', { name: 'На этой странице' }).getByRole('link', { name: 'Раздел шафиитов' }))
    .toHaveAttribute('aria-current', 'location');
  await expect(page).toHaveURL(/\?mazhab=shafii#razdel-shafiitov$/);
});

test('the bottom of an article leads to its children and neighbours and stays accessible on a narrow screen (R-08)', async ({ page, request }) => {
  const stamp = Date.now();
  const text = [{ order: 1, opinions: [{ content: 'Текст', isDefault: true, schoolIds: [] }] }];
  const section = await publishArticle(request, `Раздел перехода ${stamp}`, text);
  const child = await publishArticle(request, `Глава перехода ${stamp}`, text, {
    parentArticleId: section.id,
    relatedLinks: [{ relatedArticleId: section.id, order: 1 }],
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await gotoHydrated(page, `/${section.slug}`);
  // R-22 (#370): the navigation group does not print, and the actions leave no rule behind.
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByTestId('article-navigation')).toBeHidden();
  await expect(page.getByTestId('article-actions')).toHaveCSS('border-top-width', '0px');
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('navigation', { name: 'В этом разделе' }).getByRole('link', { name: `Глава перехода ${stamp}` }).click();
  await expect(page).toHaveURL(new RegExp(`^[^/]+//[^/]+/${child.slug}$`));
  await expect(page.getByRole('heading', { name: `Глава перехода ${stamp}`, level: 1 })).toBeVisible();

  const related = page.getByRole('navigation', { name: 'Связанные статьи' });
  await expect(related.getByRole('link', { name: `Раздел перехода ${stamp}` })).toBeVisible();

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => violation.id)).toEqual([]);

  // Previous / next are hidden for now (ADJACENT_ARTICLES_ENABLED, owner 2026-12-06).
  await expect(page.getByRole('navigation', { name: 'Соседние статьи' })).toHaveCount(0);
  await related.getByRole('link', { name: `Раздел перехода ${stamp}` }).click();
  await expect(page).toHaveURL(new RegExp(`^[^/]+//[^/]+/${section.slug}$`));
  await expect(page.getByRole('heading', { name: `Раздел перехода ${stamp}`, level: 1 })).toBeVisible();

  // On a wide screen the related articles live in the right sidebar only.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/${child.slug}`);
  await expect(page.getByRole('navigation', { name: 'Связанные статьи' })).toHaveCount(1);
  await expect(page.getByTestId('article-related')).toBeHidden();
  await expect(page.getByTestId('article-navigation')).toBeHidden();
});

test('the navigation tree remembers collapsed sections, opens the path to the current article and follows the arrow keys (R-09)', async ({ page, request }) => {
  const stamp = Date.now();
  const text = [{ order: 1, opinions: [{ content: 'Текст', isDefault: true, schoolIds: [] }] }];
  const section = await publishArticle(request, `Раздел дерева ${stamp}`, text);
  const chapter = await publishArticle(request, `Глава дерева ${stamp}`, text, { parentArticleId: section.id });
  const leaf = await publishArticle(request, `Параграф дерева ${stamp}`, text, { parentArticleId: chapter.id });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const tree = page.getByRole('complementary').getByRole('navigation', { name: 'Статьи', exact: true });
  const link = (title: string) => tree.getByRole('link', { name: title, exact: true });
  const sectionLink = link(`Раздел дерева ${stamp}`);
  const chapterLink = link(`Глава дерева ${stamp}`);
  const leafLink = link(`Параграф дерева ${stamp}`);
  const sectionRow = sectionLink.locator('..');

  await expect(leafLink).toBeVisible();
  await expect(sectionRow.getByText('Подразделов: 1')).toBeAttached();

  // The toggle answers once the page is hydrated.
  await expect(async () => {
    await sectionRow.getByRole('button', { name: 'Свернуть раздел' }).click({ timeout: 1000 });
    await expect(chapterLink).toBeHidden({ timeout: 1000 });
  }).toPass();

  await page.reload();
  await expect(sectionRow.getByRole('button', { name: 'Развернуть раздел' })).toHaveAttribute('aria-expanded', 'false');
  await expect(chapterLink).toBeHidden();

  // Arrow keys: right expands and steps in, down walks on, left collapses and steps out.
  await sectionLink.focus();
  await page.keyboard.press('ArrowRight');
  await expect(chapterLink).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(chapterLink).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(leafLink).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(chapterLink).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(leafLink).toBeHidden();
  await page.keyboard.press('ArrowLeft');
  await expect(sectionLink).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(chapterLink).toBeHidden();

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => violation.id)).toEqual([]);

  // Opening the leaf directly expands both collapsed ancestors and marks the leaf.
  await page.goto(`/${leaf.slug}`);
  await expect(leafLink).toBeVisible();
  await expect(leafLink).toHaveAttribute('aria-current', 'page');
  await expect(leafLink).toBeInViewport();

  // The server HTML holds the whole tree whatever the reader collapsed.
  const html = await (await request.get('/')).text();
  expect(html).toContain(`href="/${chapter.slug}"`);
  expect(html).toContain(`href="/${leaf.slug}"`);
});

/** Serious and critical axe violations inside `scope`. Colour contrast included (R-17, #141). */
const seriousViolations = async (page: Page, scope: string): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).include(scope).analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
};

test('Ctrl+K opens the search, the results page marks the matches and leads to the article (R-10)', async ({ page }) => {
  await page.goto('/salat');
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();

  await page.keyboard.press('Control+K');
  const dialog = page.getByRole('dialog', { name: 'Поиск по статьям' });
  await expect(dialog.getByRole('searchbox')).toBeFocused();
  expect(await seriousViolations(page, '[role="dialog"]')).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: 'Поиск' }).click();
  await dialog.getByRole('searchbox').fill('ритуальной молитвой');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/search\?q=/);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveTitle('Поиск: ритуальной молитвой — mktba');
  const results = page.getByRole('list', { name: 'Результаты поиска' });
  await expect(results.locator('mark').first()).toBeVisible();
  expect(await seriousViolations(page, 'main')).toEqual([]);

  await results.getByRole('link', { name: 'Салат', exact: true }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/salat(#p-\d+)?$/);
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();
});

test('the home page search field leads to the results page and an empty result is said plainly (R-10)', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('main').getByRole('searchbox', { name: 'Поиск по статьям' }).fill('abrakadabraksis');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(/\/search\?q=abrakadabraksis$/);
  await expect(page.getByRole('status')).toContainText('По запросу abrakadabraksis ничего не найдено.');
  await expect(page.getByRole('searchbox', { name: 'Поиск по статьям' })).toHaveValue('abrakadabraksis');
});

test('on a phone the header keeps the brand and the search, the contents open from a block and the mazhab sits in a bottom bar (R-11)', async ({ page, request }) => {
  const filler = 'Текст раздела для прокрутки. '.repeat(120);
  const article = await publishArticle(request, `Мобильная ${Date.now()}`, [
    { order: 1, opinions: [{ content: `Вступление. ${filler}`, isDefault: true, schoolIds: [] }] },
    { order: 2, opinions: [{ content: `## Условия\n\n${filler}`, isDefault: true, schoolIds: [] }] },
  ]);
  const path = `/${article.slug}`;

  // The block is plain HTML in the server response, closed.
  const html = await (await request.get(path)).text();
  expect(html).toMatch(/<details[^>]*data-testid="article-mobile-overview"/);

  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(path);
  const banner = page.getByRole('banner');
  await expect(banner.getByRole('link', { name: 'mktba', exact: true })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Поиск' })).toBeVisible();
  expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);

  // The mazhab picker is in a bar at the bottom of the screen, and its panel opens above it.
  const bar = page.getByTestId('mazhab-bar');
  const barBox = (await bar.boundingBox())!;
  expect(barBox.y + barBox.height).toBeCloseTo(740, 0);
  await page.getByRole('note').getByRole('button', { name: 'Закрыть подсказку' }).click();
  await bar.getByRole('button', { name: 'Мазхаб не выбран' }).click();
  const shafii = page.getByRole('button', { name: /Шафиитский мазхаб/ });
  const optionBox = (await shafii.boundingBox())!;
  expect(optionBox.y + optionBox.height).toBeLessThan(barBox.y);
  await shafii.click();
  await expect(bar.getByRole('button', { name: /Шафиитский мазхаб/ })).toBeVisible();

  // The contents and the information (R-25) are in one disclosure under the header; an entry leads to its section.
  const overview = page.getByTestId('article-mobile-overview');
  await expect(overview.getByRole('link', { name: 'Условия' })).toBeHidden();
  await overview.getByText('Содержание и информация').click();
  await expect(overview.getByTestId('article-published')).toBeVisible();
  await overview.getByRole('link', { name: 'Условия' }).click();
  await expect(page).toHaveURL(new RegExp(`${path}#usloviya$`));
  expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);

  // On a wide screen the right sidebar takes over and the picker is a floating button in the bottom corner (R-23).
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(overview).toBeHidden();
  await expect(page.getByTestId('article-sidebar-info').getByTestId('article-published')).toBeVisible();
  const wideBox = (await page.getByTestId('mazhab-bar').getByRole('button', { name: /Шафиитский мазхаб/ }).boundingBox())!;
  expect(wideBox.x).toBeGreaterThan(1440 - 240);
  expect(wideBox.y + wideBox.height).toBeCloseTo(880, 0);
});

test('the print version keeps the article, the active opinion and the facts and drops the site around them (R-19)', async ({ page, request }) => {
  const schools = await (await request.get(`${API_URL}/schools/system`)).json() as { id: number; slug: string }[];
  const schoolId = (slug: string) => schools.find((school) => school.slug === slug)!.id;
  const article = await publishArticle(
    request,
    `Печать ${Date.now()}`,
    [
      { order: 1, opinions: [{ content: 'Вступление со [ссылкой наружу](https://example.org/pechat).', isDefault: true, schoolIds: [] }] },
      {
        order: 2,
        opinions: [
          { content: 'Мнение ханафитов для печати', isDefault: true, schoolIds: [schoolId('hanafi')] },
          { content: 'Мнение шафиитов для печати', isDefault: false, schoolIds: [schoolId('shafii')] },
        ],
      },
    ],
    {
      infobox: {
        title: 'Карточка для печати',
        fields: [1, 2, 3, 4, 5, 6, 7].map((order) => ({ order, key: `f${order}`, label: `Поле ${order}`, value: `Значение ${order}` })),
      },
    },
  );
  await page.addInitScript((id) => localStorage.setItem('mktba.mazhab', String(id)), schoolId('shafii'));

  for (const width of [1440, 390]) {
    await page.emulateMedia({ media: 'screen' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${article.slug}`);
    await expect(page.getByRole('tab', { name: /^Шаф, Шафииты.*ваш мазхаб$/ })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByTestId('article-print-info')).toBeHidden();

    await page.emulateMedia({ media: 'print' });
    const where = `at ${width}`;
    await expect(page.getByRole('heading', { name: /^Печать \d+$/, level: 1 }), where).toBeVisible();
    // The dates and authors print under the title: the sidebar and the overview do not (R-25).
    await expect(page.getByTestId('article-print-info').getByTestId('article-published'), where).toBeVisible();
    // The chrome is gone: header, the mazhab picker, the tree, the site footer, the article's buttons.
    for (const chrome of [
      page.locator('header'),
      page.getByTestId('mazhab-bar'),
      page.getByTestId('site-footer'),
      page.getByTestId('article-report-error'),
      page.getByRole('tablist', { name: 'Мазхабы:' }),
    ]) {
      await expect(chrome, where).toBeHidden();
    }
    expect(await page.evaluate<number>(`[...document.querySelectorAll('aside')]
      .filter((aside) => !aside.closest('article') && aside.getBoundingClientRect().height > 0).length`), where).toBe(0);

    // The reader's mazhab is printed, named in the block's caption; the other opinion is not.
    await expect(page.getByText('Мнение шафиитов для печати'), where).toBeVisible();
    await expect(page.getByText('Мнение ханафитов для печати'), where).toBeHidden();
    await expect(page.getByText(/^Мнение мазхаба: Шафи/), where).toBeVisible();

    // The fact card is open with every field, also those behind «Подробнее» and on a phone.
    const infobox = page.getByRole('complementary', { name: 'Карточка для печати' });
    await expect(infobox.getByText('Значение 7'), where).toBeVisible();
    await expect(infobox.getByRole('button'), where).toHaveCount(0);

    // An external link prints its address.
    const after = await page.evaluate<string>(`getComputedStyle(document.querySelector('article a[href="https://example.org/pechat"]'), '::after').content`);
    expect(after, where).toContain('https://example.org/pechat');
  }
});

test('Arabic in an article is marked right-to-left, set in Amiri and keeps the punctuation around it in place (R-15)', async ({ page, request }) => {
  const article = await publishArticle(request, `Арабский ${Date.now()}`, [
    {
      order: 1,
      opinions: [
        {
          content: 'Он сказал: «السلام عليكم», и ушёл.\n\n> بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ\n>\n> Во имя Аллаха.',
          isDefault: true,
          schoolIds: [],
        },
      ],
    },
  ]);

  // The server render already carries the marks: no script is needed for them.
  const html = await (await request.get(`/${article.slug}`)).text();
  expect(html).toMatch(/<span(?=[^>]*lang="ar")(?=[^>]*dir="rtl")[^>]*>السلام عليكم<\/span>/);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/${article.slug}`);
    const where = `at ${width}`;
    const inline = page.locator('.article-markdown span.arabic', { hasText: 'السلام عليكم' }).first();
    const ayah = page.locator('.article-markdown blockquote p.arabic-block').first();
    await expect(inline, where).toBeVisible();
    await expect(ayah, where).toHaveAttribute('dir', 'rtl');

    await expect(inline, where).toHaveCSS('font-family', /^"?Amiri/);
    await expect(inline, where).toHaveCSS('letter-spacing', 'normal');
    await expect(inline, where).toHaveCSS('unicode-bidi', 'isolate');
    await expect(ayah, where).toHaveCSS('text-align', /^(start|right)$/);

    // The Russian sentence stays left-to-right: the closing quote and comma follow the Arabic run on the right.
    const order = (await page.evaluate(`(() => {
      const span = [...document.querySelectorAll('.article-markdown span.arabic')].find((element) => element.textContent === 'السلام عليكم');
      const range = document.createRange();
      range.setStart(span.nextSibling, 0);
      range.setEnd(span.nextSibling, 1);
      return { span: span.getBoundingClientRect().right, quote: range.getBoundingClientRect().left };
    })()`)) as { span: number; quote: number };
    expect(order.quote, where).toBeGreaterThanOrEqual(order.span - 1);
    // Amiri's Arabic subset is what the page downloads for it (unicode-range).
    await expect
      .poll(() => page.evaluate(`[...document.fonts].some((face) => face.family.includes('Amiri') && face.status === 'loaded')`), { message: where })
      .toBe(true);
  }
});

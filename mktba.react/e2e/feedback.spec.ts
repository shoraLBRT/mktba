import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { declineAnalytics, gotoHydrated } from './helpers';

test.beforeEach(async ({ page }) => {
  await declineAnalytics(page);
});

/** Serious and critical axe violations on the page. Colour contrast included (R-17, #141). */
const seriousViolations = async (page: Page): Promise<string[]> => {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
};

// The e2e API runs with Feedback:GitHub:Enabled=false: a message is stored and nothing is filed.
test('a reader reports an error from the article and gets the message number (F-01)', async ({ page }) => {
  await gotoHydrated(page, '/salat?mazhab=shafii');
  await expect(page.getByRole('contentinfo')).toHaveCount(1);
  await page.getByTestId('article-report-error').getByRole('link', { name: 'Сообщить об ошибке' }).click();

  await expect(page).toHaveURL(/\/feedback\?/);
  await expect(page.getByRole('heading', { name: 'Обратная связь', level: 1 })).toBeVisible();
  await expect(page).toHaveTitle('Обратная связь — mktba');
  await expect(page.locator('head meta[name="robots"]')).toHaveAttribute('content', 'noindex');
  await expect(page.getByRole('radio', { name: 'Ошибка в статье' })).toBeChecked();

  // What goes with the message is said before sending: the page, the article and the mazhab of the link.
  const attached = page.getByRole('region', { name: 'Что будет отправлено вместе с сообщением' });
  await expect(attached.getByRole('link')).toHaveAttribute('href', '/salat?mazhab=shafii');
  await expect(attached).toContainText('Статья: Салат');
  await expect(attached.getByTestId('feedback-mazhab')).toContainText('Шафиит');
  await expect(attached).toContainText('Контакт туда не попадает');

  // The trap for bots is in the form, but a person neither sees it nor reaches it with Tab.
  const trap = page.locator('input[name="website"]');
  await expect(trap).toHaveCount(1);
  await expect(trap).not.toBeInViewport();
  await expect(trap).toHaveAttribute('tabindex', '-1');
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel(/Контакт для ответа/)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: /\/salat/ })).toBeFocused();

  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Во втором абзаце опечатка.');
  await page.getByLabel(/Контакт для ответа/).fill('reader@example.com');
  const sent = page.waitForRequest((candidate) => candidate.method() === 'POST' && candidate.url().endsWith('/feedback'));
  await page.getByRole('button', { name: 'Отправить' }).click();

  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body).toMatchObject({
    type: 'ArticleError',
    text: 'Во втором абзаце опечатка.',
    contact: 'reader@example.com',
    pageUrl: '/salat?mazhab=shafii',
    mazhab: 'shafii',
    website: '',
  });
  expect(typeof body.articleId).toBe('number');
  expect((await (await sent).response())?.status()).toBe(202);

  const confirmation = page.getByRole('heading', { name: /^Сообщение № \d+ отправлено$/, level: 1 });
  await expect(confirmation).toBeVisible();
  await expect(confirmation).toBeFocused();
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('link', { name: 'Вернуться на страницу' }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/salat\?mazhab=shafii$/);
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();
});

test('a reader on a narrow phone writes from the site footer, and an empty form says what is missing (F-01)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  // On a first visit the mazhab hint sits above the bottom bar (R-11), over the end of the page.
  await page.getByRole('note').getByRole('button', { name: 'Закрыть подсказку' }).click();
  await page.getByRole('contentinfo').getByRole('link', { name: 'Обратная связь' }).click();

  await expect(page).toHaveURL(/\/feedback\?from=%2F$/);
  await expect(page.getByRole('heading', { name: 'Обратная связь', level: 1 })).toBeVisible();
  await expect(page.getByTestId('feedback-mazhab')).toHaveText('не выбран');
  expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);

  await page.getByRole('button', { name: 'Отправить' }).click();
  await expect(page.getByRole('radio', { name: 'Ошибка в статье' })).toBeFocused();
  await expect(page.getByText('Выберите, о чём сообщение')).toBeVisible();
  await expect(page.getByText('Напишите текст сообщения.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toHaveAttribute('aria-invalid', 'true');
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('radio', { name: 'Идея' }).check();
  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Добавьте тёмную тему.');
  await expect(page.getByText('21 из 4000')).toBeVisible();
  await page.getByRole('button', { name: 'Отправить' }).click();

  await expect(page.getByRole('heading', { name: /^Сообщение № \d+ отправлено$/, level: 1 })).toBeVisible();
  expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);

  await page.getByRole('button', { name: 'Написать ещё одно' }).click();
  await expect(page.getByRole('textbox', { name: 'Сообщение', exact: true })).toHaveValue('');
});

/** Selects the first words of the article's first plain paragraph, as a reader would with the mouse; returns them. */
const selectInFirstParagraph = (page: Page) => page.evaluate<{ paragraphId: number; quote: string }>(`(() => {
  const paragraph = document.querySelector('section[data-paragraph]');
  const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.textContent.trim().length > 20 ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP),
  });
  const text = walker.nextNode();
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, 20);
  document.getSelection().removeAllRanges();
  document.getSelection().addRange(range);
  return { paragraphId: Number(paragraph.getAttribute('data-paragraph')), quote: range.toString().split(/\\s+/).join(' ').trim() };
})()`);

test('a reader selects a passage and reports an error bound to its paragraph (F-05)', async ({ page }) => {
  await page.goto('/salat');
  await expect(page.getByRole('heading', { name: 'Салат', level: 1 })).toBeVisible();

  // The margin action of a paragraph has a name of its own (keyboard and mouse).
  const firstReport = page.getByTestId('paragraph-report').first();
  await expect(firstReport).toHaveAccessibleName(/^Сообщить об ошибке в абзаце \d+$/);

  // The bar listens once the page is hydrated: select again until it answers.
  const bar = page.getByTestId('paragraph-feedback');
  let selected = { paragraphId: 0, quote: '' };
  await expect(async () => {
    selected = await selectInFirstParagraph(page);
    await expect(bar).toBeVisible({ timeout: 1000 });
  }).toPass();
  const { paragraphId, quote } = selected;
  expect(await seriousViolations(page)).toEqual([]);
  await bar.getByRole('link', { name: 'Сообщить об ошибке в выделенном' }).click();

  await expect(page).toHaveURL(/\/feedback\?.*paragraph=/);
  await expect(page.getByRole('radio', { name: 'Ошибка в статье' })).toBeChecked();
  await expect(page.getByTestId('feedback-quote')).toHaveText(quote);
  await expect(page.getByTestId('feedback-paragraph')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('textbox', { name: 'Сообщение', exact: true }).fill('Здесь опечатка.');
  const sent = page.waitForRequest((candidate) => candidate.method() === 'POST' && candidate.url().endsWith('/feedback'));
  await page.getByRole('button', { name: 'Отправить' }).click();
  const body = (await sent).postDataJSON() as Record<string, unknown>;
  expect(body).toMatchObject({ type: 'ArticleError', paragraphId, opinionId: null, quote, pageUrl: `/salat#p-${paragraphId}` });
  expect((await (await sent).response())?.status()).toBe(202);

  await page.getByRole('link', { name: 'Вернуться на страницу' }).click();
  await expect(page).toHaveURL(new RegExp(`/salat#p-${paragraphId}$`));
});

test.describe('on a touch phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap on a paragraph offers the report for it (F-05)', async ({ page }) => {
    await page.goto('/salat');
    await page.getByRole('note').getByRole('button', { name: 'Закрыть подсказку' }).click();
    // The very start of the first line: plain text, not a link inside the paragraph.
    await page.locator('section[data-paragraph] p').first().tap({ position: { x: 2, y: 4 } });

    const bar = page.getByTestId('paragraph-feedback');
    const report = bar.getByRole('link', { name: 'Сообщить об ошибке в этом абзаце' });
    await expect(report).toBeVisible();
    await expect(report).toHaveAttribute('href', /paragraph=\d+/);
    expect(await page.evaluate<boolean>('document.documentElement.scrollWidth <= window.innerWidth')).toBe(true);
    expect(await seriousViolations(page)).toEqual([]);

    await bar.getByRole('button', { name: 'Скрыть' }).tap();
    await expect(bar).toHaveCount(0);
  });
});

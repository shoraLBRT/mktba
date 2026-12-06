import AxeBuilder from '@axe-core/playwright';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { API_URL, declineAnalytics, logIn, publishArticle } from './helpers';

// Comments are hidden from readers for now (COMMENTS_ENABLED in src/shared/readerFeatures.ts, owner
// 2026-12-06); turn these back on with it.
test.fixme(true, 'comments are hidden from readers (COMMENTS_ENABLED = false)');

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

/** A reader invited by the article's author: confirmed, with a profile name, so they may comment. */
const readerAccount = async (request: APIRequestContext, headers: Record<string, string>, stamp: string) => {
  const invite = await request.post(`${API_URL}/invites`, { headers, data: { role: 'Reader' } });
  expect(invite.ok()).toBe(true);
  const { token } = await invite.json() as { token: string };
  const email = `commenter-${stamp}@mktba.local`;
  const password = 'E2e-reader-password-1';
  expect((await request.post(`${API_URL}/auth/register`, { data: { email, password, inviteToken: token } })).ok()).toBe(true);
  const login = await request.post(`${API_URL}/auth/login`, { data: { email, password } });
  const reader = { Authorization: `Bearer ${(await login.json() as { accessToken: string }).accessToken}` };
  const name = `Читатель ${stamp}`;
  expect((await request.put(`${API_URL}/profile`, { headers: reader, data: { displayName: name, links: [] } })).ok()).toBe(true);
  return { email, password, reader, name };
};

const signIn = async (page: Page, email: string, password: string) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Пароль', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page).toHaveURL(/\/admin\/profile$/);
};

// C-01 (#127), moderation C-02 (#128): comments under a published article. They come in the browser only (not in the server
// HTML), render the Markdown minimum without raw HTML, and their links are not followed (C-06, #132).
test('a reader comments under an article, answers, edits and deletes; the server HTML holds no comment', async ({ page, request, browser }, testInfo) => {
  const stamp = `${Date.now()}-${testInfo.project.name}`;
  const article = await publishArticle(request, `Комментарии E2E ${stamp}`, [
    { order: 1, opinions: [{ content: 'Текст статьи для комментариев.', isDefault: true, schoolIds: [] }] },
  ]);

  // An invited reader is confirmed when they register; the comment is signed with the profile name.
  const { email, password, reader, name } = await readerAccount(request, article.headers, stamp);
  const first = await request.post(`${API_URL}/articles/${article.id}/comments`, {
    headers: reader,
    data: { body: '**Спасибо** за [источник](https://example.com/e2e)! <script>window.__commentXss = 1</script>', website: '' },
  });
  expect(first.ok()).toBe(true);

  // C-02 (#128): a new reader's first comment waits for a moderator; the admin approves it in /admin/comments.
  const held = await first.json() as { id: number; isPending: boolean };
  expect(held.isPending).toBe(true);
  expect((await (await request.get(`${API_URL}/articles/${article.id}/comments`)).json() as { total: number }).total).toBe(0);
  // A page of its own context: axe cannot analyse a page made by browser.newPage().
  const moderatorContext = await browser.newContext();
  const moderator = await moderatorContext.newPage();
  await declineAnalytics(moderator);
  await logIn(moderator);
  await moderator.goto('/admin/comments');
  const queued = moderator.locator(`[data-testid="moderation-item"][data-comment-id="${held.id}"]`);
  await expect(queued).toContainText('Новый читатель');
  expect(await seriousViolations(moderator)).toEqual([]);
  await queued.getByRole('button', { name: 'Одобрить' }).click();
  await expect(queued).toHaveCount(0);
  await moderatorContext.close();

  const html = await (await request.get(`/${article.slug}`)).text();
  expect(html).not.toContain('Спасибо');
  expect(html).not.toContain('example.com/e2e');

  // An anonymous visitor reads the comment and is asked to sign in to write one.
  await page.goto(`/${article.slug}`);
  const comments = page.getByRole('region', { name: 'Комментарии' });
  await comments.scrollIntoViewIfNeeded();
  const firstComment = comments.getByTestId('comment').first();
  await expect(firstComment).toContainText(name);
  await expect(firstComment.locator('strong')).toHaveText('Спасибо');
  await expect(firstComment.getByRole('link', { name: 'источник' })).toHaveAttribute('rel', 'nofollow ugc noopener noreferrer');
  expect(await page.evaluate(() => (globalThis as { __commentXss?: number }).__commentXss)).toBeUndefined();
  await expect(comments.getByTestId('comments-sign-in')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  // Signed in, the reader answers, edits the answer and deletes it.
  await signIn(page, email, password);
  await page.goto(`/${article.slug}`);
  await comments.scrollIntoViewIfNeeded();
  const answered = comments.getByTestId('comment').first();
  await answered.getByRole('button', { name: 'Ответить' }).click();
  await answered.getByLabel('Ваш ответ').fill('Ответ *читателя*.');
  await answered.getByRole('button', { name: 'Отправить' }).click();
  const reply = comments.getByTestId('comment').nth(1);
  await expect(reply).toContainText('Ответ читателя.');
  await expect(reply.locator('em')).toHaveText('читателя');
  expect(await seriousViolations(page)).toEqual([]);

  await reply.getByRole('button', { name: 'Изменить' }).click();
  await reply.getByLabel('Текст комментария').fill('Ответ исправлен.');
  await reply.getByRole('button', { name: 'Сохранить' }).click();
  await expect(reply).toContainText('Ответ исправлен.');
  await expect(reply).toContainText('изменён');

  await reply.getByRole('button', { name: 'Удалить' }).click();
  await reply.getByRole('button', { name: 'Да, удалить' }).click();
  await expect(comments.getByTestId('comment')).toHaveCount(1);

  expect((await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers })).ok()).toBe(true);
});

// C-03 (#129): a comment on one paragraph — started from the paragraph's button in the margin (on a phone, which has no
// margin buttons, from the choice in the form: ArticleComments.test.tsx), quoted over the comment; the quote shows the place.
test('a reader comments on a paragraph and the comment shows that paragraph in the article', async ({ page, request }, testInfo) => {
  const stamp = `p-${Date.now()}-${testInfo.project.name}`;
  const article = await publishArticle(request, `Комментарий к абзацу E2E ${stamp}`, [
    { order: 1, opinions: [{ content: 'Первый абзац статьи.', isDefault: true, schoolIds: [] }] },
    { order: 2, opinions: [{ content: 'Второй абзац, к которому вопрос.', isDefault: true, schoolIds: [] }] },
  ]);
  const { email, password } = await readerAccount(request, article.headers, stamp);
  await signIn(page, email, password);
  await page.goto(`/${article.slug}`);
  const second = page.locator('[data-paragraph]').nth(1);
  const comments = page.getByRole('region', { name: 'Комментарии' });
  await second.hover();
  await second.getByRole('button', { name: 'Комментировать абзац 2' }).click();
  await expect(comments.getByLabel('Ваш комментарий')).toBeFocused();

  await expect(comments.getByLabel('К чему')).toHaveValue(/\d+/);
  await comments.getByLabel('Ваш комментарий').fill('Откуда это правило?');
  await comments.getByRole('button', { name: 'Отправить' }).click();
  const comment = comments.getByTestId('comment').first();
  await expect(comment).toContainText('Откуда это правило?');
  const quote = comment.getByTestId('comment-paragraph-quote');
  await expect(quote).toContainText('К абзацу 2');
  await expect(quote).toContainText('Второй абзац, к которому вопрос.');
  await expect(comments.getByLabel('К чему')).toHaveValue('');
  expect(await seriousViolations(page)).toEqual([]);

  await quote.getByRole('button', { name: 'Показать абзац в статье' }).click();
  await expect(second).toHaveAttribute('data-highlighted', 'true');
  await expect(second).toBeInViewport();

  expect((await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers })).ok()).toBe(true);
});

// C-04 (#130): the article's author (here the admin who published it) pins a reader's comment; it opens the list for everyone.
test('the article\'s author pins a comment and it is listed first', async ({ page, request }, testInfo) => {
  const stamp = `pin-${Date.now()}-${testInfo.project.name}`;
  const article = await publishArticle(request, `Закреплённый комментарий E2E ${stamp}`, [
    { order: 1, opinions: [{ content: 'Текст статьи.', isDefault: true, schoolIds: [] }] },
  ]);
  const { reader } = await readerAccount(request, article.headers, stamp);
  const ids: number[] = [];
  for (const body of ['Первый вопрос.', 'Второй вопрос.']) {
    const created = await request.post(`${API_URL}/articles/${article.id}/comments`, { headers: reader, data: { body, website: '' } });
    expect(created.ok()).toBe(true);
    const { id } = await created.json() as { id: number };
    // A new reader's comments wait for a moderator (C-02): the admin approves them.
    expect((await request.post(`${API_URL}/comments/${id}/moderation`, { headers: article.headers, data: { action: 'Approve' } })).ok()).toBe(true);
    ids.push(id);
  }

  await logIn(page);
  await page.goto(`/${article.slug}`);
  const comments = page.getByRole('region', { name: 'Комментарии' });
  await comments.scrollIntoViewIfNeeded();
  const second = comments.locator(`[data-testid="comment"][data-comment-id="${ids[1]}"]`);
  await second.getByRole('button', { name: 'Закрепить' }).click();
  await expect(comments.getByTestId('comment').first()).toHaveAttribute('data-comment-id', String(ids[1]));
  await expect(second.getByTestId('comment-pinned')).toHaveText('Закреплён');
  await expect(second.getByRole('button', { name: 'Открепить' })).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  expect((await request.delete(`${API_URL}/articles/${article.id}`, { headers: article.headers })).ok()).toBe(true);
});

import { expect, test } from '@playwright/test';
import { API_URL, adminCredentials, declineAnalytics, gotoHydrated, logIn } from './helpers';

test.beforeEach(async ({ page }) => {
  await declineAnalytics(page);
});

// A-04 (#87): an article in review is in the queue, shows what is new, goes back with a comment the
// editor then shows, and is published by approval.
test('a reviewer returns an article from the queue with a comment, then approves it', async ({ page, request }) => {
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  const { accessToken } = await login.json() as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };
  const title = `Модерация ${Date.now()}`;
  const created = await request.post(`${API_URL}/articles/content`, {
    headers,
    data: { title, paragraphs: [{ order: 1, opinions: [{ content: 'Текст на проверке.', isDefault: true, schoolIds: [] }] }] },
  });
  expect(created.status()).toBe(201);
  const { id, slug } = await created.json() as { id: number; slug: string };
  expect((await request.post(`${API_URL}/articles/${id}/status`, { headers, data: { status: 'InReview' } })).ok()).toBe(true);

  try {
    await logIn(page);
    await page.getByRole('link', { name: 'Модерация' }).click();
    const row = page.getByTestId(`review-item-${id}`);
    await expect(row).toContainText('Новая статья');
    await row.getByRole('link', { name: 'Проверить' }).click();

    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.getByText(/Статья ещё не публиковалась/)).toBeVisible();
    await expect(page.locator('[data-diff="added"]', { hasText: 'Текст на проверке.' })).toBeVisible();

    const returnButton = page.getByRole('button', { name: 'Вернуть автору' });
    await expect(returnButton).toBeDisabled();
    await page.getByLabel('Комментарий автору').fill('Добавьте источники.');
    await returnButton.click();
    await expect(page.getByText(`Статья «${title}» возвращена автору.`)).toBeVisible();

    await page.goto(`/admin/articles/${id}/edit`);
    const note = page.getByTestId('returned-for-revision');
    await expect(note).toContainText('Добавьте источники.');
    await page.getByTestId('article-status-panel').getByRole('button', { name: 'Отправить на проверку' }).click();
    await expect(note).toHaveCount(0);

    await page.goto(`/admin/review/${id}`);
    await page.getByRole('button', { name: 'Одобрить и опубликовать' }).click();
    await expect(page.getByText(`Статья «${title}» опубликована.`)).toBeVisible();

    expect((await request.get(`${API_URL}/articles/by-slug/${slug}/content`)).status()).toBe(200);
  } finally {
    await request.delete(`${API_URL}/articles/${id}`, { headers });
  }
});

// A-04b (#253, D4): an author's edit of a published article waits in the queue; readers keep the
// published text until a reviewer approves the edit.
test('readers keep the published text while an author edit waits for review, and get the edit once it is approved', async ({ page, request }) => {
  const stamp = Date.now();
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  const admin = { Authorization: `Bearer ${(await login.json() as { accessToken: string }).accessToken}` };
  const invite = await request.post(`${API_URL}/invites`, { headers: admin, data: { role: 'Author' } });
  expect(invite.ok()).toBe(true);
  const { token } = await invite.json() as { token: string };
  const email = `author-${stamp}@mktba.local`;
  const password = 'E2e-author-password-1';
  expect((await request.post(`${API_URL}/auth/register`, { data: { email, password, inviteToken: token } })).ok()).toBe(true);
  const authorLogin = await request.post(`${API_URL}/auth/login`, { data: { email, password } });
  const author = { Authorization: `Bearer ${(await authorLogin.json() as { accessToken: string }).accessToken}` };

  const title = `Правка опубликованной ${stamp}`;
  const created = await request.post(`${API_URL}/articles/content`, {
    headers: author,
    data: { title, paragraphs: [{ order: 1, opinions: [{ content: 'Опубликованный текст.', isDefault: true, schoolIds: [] }] }] },
  });
  expect(created.status()).toBe(201);
  const { id, slug } = await created.json() as { id: number; slug: string };

  try {
    for (const status of ['InReview', 'Published']) {
      expect((await request.post(`${API_URL}/articles/${id}/status`, { headers: admin, data: { status } })).ok()).toBe(true);
    }

    // The author's edit, through the editor's read and save.
    const read = await request.get(`${API_URL}/articles/${id}/content?edit=true`, { headers: author });
    const content = await read.json() as { version: number; paragraphs: { id: number; opinions: { id: number }[] }[] };
    const paragraph = content.paragraphs[0];
    const saved = await request.put(`${API_URL}/articles/${id}/content`, {
      headers: author,
      data: {
        ...content,
        expectedVersion: content.version,
        paragraphs: [{ id: paragraph.id, order: 1, opinions: [{ id: paragraph.opinions[0].id, content: 'Исправленный текст.', isDefault: true, schoolIds: [] }] }],
      },
    });
    expect(saved.status()).toBe(204);

    await gotoHydrated(page, `/${slug}`);
    await expect(page.getByText('Опубликованный текст.').first()).toBeVisible();
    await expect(page.getByText('Исправленный текст.')).toHaveCount(0);

    await logIn(page);
    await page.goto('/admin/review');
    const row = page.getByTestId(`review-item-${id}`);
    await expect(row).toContainText('Правка опубликованной статьи');
    await row.getByRole('link', { name: 'Проверить' }).click();
    await expect(page.locator('[data-diff="added"]', { hasText: 'Исправленный текст.' })).toBeVisible();
    await page.getByRole('button', { name: 'Одобрить и опубликовать' }).click();
    await expect(page.getByText(`Правка статьи «${title}» опубликована.`)).toBeVisible();

    await gotoHydrated(page, `/${slug}`);
    await expect(page.getByText('Исправленный текст.').first()).toBeVisible();
    await expect(page.getByText('Опубликованный текст.')).toHaveCount(0);
  } finally {
    await request.delete(`${API_URL}/articles/${id}`, { headers: admin });
  }
});

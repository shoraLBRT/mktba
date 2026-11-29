import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { adminCredentials, API_URL, declineAnalytics, logIn } from './helpers';

// A-09 (#150): an admin checks and imports a content file. Specs share one tree, so the file holds one
// article of its own slug, and the imported article goes to the trash in `finally`.
test('an admin checks a content file, imports it as a draft and the page passes axe', async ({ page, request }) => {
  await declineAnalytics(page);
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  expect(login.ok()).toBe(true);
  const { accessToken } = await login.json() as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };
  const slug = `e2e-import-${Date.now()}`;
  const file = {
    format: 'mktba-content',
    version: 1,
    exportedAt: new Date().toISOString(),
    schools: [],
    sources: [],
    articles: [{
      key: 1, locale: 'ru', slug, title: `Импорт ${slug}`, parentKey: null, order: 0, translationGroup: null, translatedFromKey: null,
      status: 'Published', summary: null, tags: [], infobox: null, seo: null, relatedKeys: [],
      paragraphs: [{ order: 1, opinions: [{ content: 'Текст из файла', isDefault: true, schoolSlugs: [] }] }],
    }],
  };

  try {
    await logIn(page);
    await page.goto('/admin/content-transfer');
    await expect(page.getByRole('heading', { name: 'Импорт и экспорт', level: 1 })).toBeVisible();

    await page.getByLabel('Файл выгрузки (.json)').setInputFiles({
      name: 'export.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)),
    });
    await page.getByRole('button', { name: 'Проверить файл' }).click();
    await expect(page.getByText('Создать: 1')).toBeVisible();

    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations
        .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
        .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`),
    ).toEqual([]);

    page.once('dialog', (dialog) => void dialog.accept());
    await page.getByRole('button', { name: 'Импортировать' }).click();
    await expect(page.getByText('Создано: 1')).toBeVisible();

    const imported = await request.get(`${API_URL}/articles/by-slug/${slug}/content`, { headers });
    expect(imported.ok()).toBe(true);
    expect((await imported.json() as { title: string }).title).toBe(`Импорт ${slug}`);
  } finally {
    const found = await request.get(`${API_URL}/articles/by-slug/${slug}/content`, { headers });
    if (found.ok()) {
      const { id } = await found.json() as { id: number };
      await request.delete(`${API_URL}/articles/${id}`, { headers });
    }
  }
});

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { adminCredentials, API_URL, declineAnalytics, logIn } from './helpers';

// A-08 (#149): the admin's site settings reach robots.txt. Specs share the database, so only an
// extra Disallow path is set (no name, counter or verification code other specs read), and the
// settings as they were are put back in `finally`.
test('an admin adds a robots.txt Disallow path and robots.txt serves it', async ({ page, request }) => {
  await declineAnalytics(page);
  const login = await request.post(`${API_URL}/auth/login`, { data: adminCredentials() });
  expect(login.ok()).toBe(true);
  const { accessToken } = await login.json() as { accessToken: string };
  const headers = { Authorization: `Bearer ${accessToken}` };
  const before = await (await request.get(`${API_URL}/admin/site-settings`, { headers })).json() as Record<string, unknown>;
  const path = `/e2e-hidden-${Date.now()}`;

  try {
    await logIn(page);
    await page.goto('/admin/site-settings');
    await expect(page.getByRole('heading', { name: 'Настройки сайта', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Название сайта')).toBeVisible();
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations
        .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
        .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`),
    ).toEqual([]);

    const rules = page.getByLabel('Дополнительные запреты (Disallow)');
    await rules.fill([await rules.inputValue(), path].filter(Boolean).join('\n'));
    await page.getByRole('button', { name: 'Сохранить' }).click();
    await expect(page.getByText(/Настройки сохранены/)).toBeVisible();

    const robots = await (await request.get('/robots.txt')).text();
    expect(robots).toContain(`Disallow: ${path}`);
    expect(robots).toContain('Disallow: /admin');
  } finally {
    expect((await request.put(`${API_URL}/admin/site-settings`, { headers, data: before })).ok()).toBe(true);
  }
});

import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { API_URL, declineAnalytics, logIn } from './helpers';

// F-04 (#163): a visitor's message with an email reaches the admin's inbox; the admin finds it, opens
// it, sees the contact and answers. The e2e API sends email to its log, never to a real mailbox.
test('an admin finds a feedback message, answers the visitor by email and the pages pass axe', async ({ page, request }) => {
  await declineAnalytics(page);
  const marker = `e2e-${Date.now()}`;
  const contact = `${marker}@example.com`;
  const submitted = await request.post(`${API_URL}/feedback`, {
    data: { type: 'SiteProblem', text: `Не открывается поиск ${marker}`, contact, website: '' },
  });
  expect(submitted.status()).toBe(202);
  const { id } = await submitted.json() as { id: number };

  await logIn(page);
  await page.goto('/admin/feedback');
  await expect(page.getByRole('heading', { name: 'Обращения', level: 1 })).toBeVisible();
  await page.getByLabel('Поиск', { exact: true }).fill(marker);
  await page.getByRole('search').getByRole('button', { name: 'Поиск' }).click();
  const row = page.getByTestId(`feedback-row-${id}`);
  await expect(row).toContainText('контакт оставлен');
  await expect(page.getByText(contact)).toHaveCount(0);

  const violations = async () => (await new AxeBuilder({ page }).analyze()).violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`);
  expect(await violations()).toEqual([]);

  await row.getByRole('link', { name: `Открыть обращение № ${id}` }).click();
  await expect(page.getByRole('heading', { name: `Обращение № ${id}`, level: 1 })).toBeVisible();
  await expect(page.getByText(contact, { exact: true })).toBeVisible();
  await page.getByLabel(`Ответ на ${contact}`).fill('Спасибо, проверим поиск.');
  await page.getByRole('button', { name: 'Отправить ответ' }).click();
  await expect(page.getByText('Ответ поставлен в очередь на отправку.')).toBeVisible();
  await expect(page.getByText('Спасибо, проверим поиск.')).toBeVisible();
  expect(await violations()).toEqual([]);
});

#!/usr/bin/env node
// Убирает всё, что залил seed.mjs: статьи (в корзину и навсегда), мнения учёных, источники, теги,
// затем тестовых пользователей и приглашения. Пользователей API удалять не умеет, поэтому они
// удаляются SQL-запросом через `docker exec` в контейнер базы (по домену адресов, не по списку).
//
//   node scripts/review-seed/remove.mjs --email <админ> --password <пароль>
//
// Флаги: --api, --container (mktba_postgres), --db (mktba), --db-user (mktba).

import { execFileSync } from 'node:child_process';
import { EMAIL_DOMAIN, INVITE_NOTE, adminToken, color, createApi, parseArgs, readState, removeState, step, waitForApi } from './lib.mjs';

const args = parseArgs(process.argv.slice(2));

const ignoreMissing = async (run) => {
  try {
    await run();
  } catch (error) {
    if (!/→ 404/.test(String(error.message))) throw error;
  }
};

const main = async () => {
  const state = await readState();
  if (!state) console.log(color.warn('Файла состояния нет: удаляю только пользователей и приглашения по домену адресов.'));
  const client = createApi(args.api ?? state?.api ?? 'http://localhost:5172');
  await waitForApi(client);
  const admin = client.as(await adminToken(client, args));
  const failures = [];

  if (state?.articles.length) {
    await step(`Статьи (${state.articles.length}) — в корзину`, async () => {
      const { results } = await admin.post('/articles/bulk/trash', { ids: state.articles, withChildren: true });
      const refused = results.filter((item) => !item.ok && item.code !== 'article_not_found');
      if (refused.length) throw new Error(refused.map((item) => `${item.id}: ${item.code}`).join(', '));
    }, failures);
    await step('Статьи — удалить из корзины навсегда', async () => {
      for (const id of [...state.articles].reverse()) await ignoreMissing(() => admin.del(`/articles/trash/${id}`));
    }, failures);
  }

  for (const id of state?.schools ?? []) {
    await step(`Мнение учёного ${id}`, () => ignoreMissing(() => admin.del(`/schools/${id}`)), failures);
  }
  for (const id of state?.sources ?? []) {
    await step(`Источник ${id}`, () => ignoreMissing(() => admin.del(`/sources/${id}`)), failures);
  }

  if (state?.tags.length) {
    await step('Теги без статей', async () => {
      let removed = 0;
      for (const locale of ['ru', 'en']) {
        for (const tag of await admin.get(`/tags?locale=${locale}`)) {
          if (state.tags.includes(tag.name) && tag.articleCount === 0) {
            await admin.del(`/tags/${tag.id}`);
            removed += 1;
          }
        }
      }
      return `${removed}`;
    }, failures);
  }

  await step(`Пользователи *@${EMAIL_DOMAIN} и приглашения`, () => {
    // Before the users go: what they caused for others (notifications to the admin, audit entries
    // naming them or the test articles), and the invites, which point at the user who took them.
    const seedUsers = `SELECT "Id" FROM "Users" WHERE "Email" LIKE '%@${EMAIL_DOMAIN}'`;
    const articleIds = (state?.articles ?? []).map(Number).filter(Number.isInteger);
    const seedArticles = articleIds.length ? ` OR "ArticleId" IN (${articleIds.join(', ')})` : '';
    const sql = [
      `DELETE FROM "Notifications" WHERE "ActorId" IN (${seedUsers});`,
      `DELETE FROM "AuditLogEntries" WHERE "ActorId" IN (${seedUsers}) OR "TargetUserId" IN (${seedUsers})${seedArticles};`,
      `DELETE FROM "Invites" WHERE "Note" = '${INVITE_NOTE}';`,
      `DELETE FROM "Users" WHERE "Email" LIKE '%@${EMAIL_DOMAIN}';`,
    ].join(' ');
    const output = execFileSync(
      'docker',
      ['exec', '-i', args.container ?? 'mktba_postgres', 'psql', '-U', args['db-user'] ?? 'mktba', '-d', args.db ?? 'mktba', '-v', 'ON_ERROR_STOP=1', '-c', sql],
      { encoding: 'utf-8' },
    );
    return output.trim().split('\n').join(', ');
  }, failures);

  if (failures.length) {
    console.log(color.warn(`\nНе получилось (${failures.length}); файл состояния оставлен, можно запустить ещё раз.`));
    process.exitCode = 1;
    return;
  }
  await removeState();
  console.log(color.ok('\nТестовые данные удалены.'));
};

main().catch((error) => {
  console.error(color.err(`\n${error.message}`));
  process.exitCode = 1;
});

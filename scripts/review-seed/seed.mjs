#!/usr/bin/env node
// Заполняет локальный сайт тестовыми данными для ревью: пользователи всех ролей, заявки учёных,
// разнородные статьи, отметки и замечания учёных, комментарии. Всё — через API, как сделал бы
// человек. Убрать: node scripts/review-seed/remove.mjs. Подробно — README.md рядом.
//
//   node scripts/review-seed/seed.mjs --email <админ> --password <пароль>
//
// Флаги: --api (http://localhost:5172), --user-password (пароль тестовых пользователей).

import { articles, scholarOpinions, sources } from './content.mjs';
import {
  EMAIL_DOMAIN,
  INVITE_NOTE,
  STATE_FILE,
  adminToken,
  color,
  createApi,
  parseArgs,
  readState,
  step,
  waitForApi,
  writeState,
} from './lib.mjs';

const args = parseArgs(process.argv.slice(2));
const client = createApi(args.api ?? 'http://localhost:5172');
const USER_PASSWORD = args['user-password'] ?? process.env.REVIEW_SEED_PASSWORD ?? 'review-seed-2026';

/** Тестовые пользователи. `scholar` — подаёт заявку учёного; `decision` — что решит админ. */
const USERS = {
  author: { role: 'Author', name: 'Амир Тестов', bio: 'Тестовый автор: пишет статьи и отвечает на замечания.' },
  coauthor: { role: 'Author', name: 'Марьям Тестова', bio: 'Тестовый соавтор.' },
  scholarHanafi: {
    role: 'Reader',
    name: 'Шейх Юсуф (тест)',
    bio: 'Тестовый учёный ханафитского мазхаба.',
    scholar: { degree: 'Иджаза по ханафитскому фикху', institution: 'Тестовый исламский институт', specialization: 'Фикх поклонения, очищение и молитва', mazhab: 'hanafi', decision: 'approve' },
  },
  scholarShafii: {
    role: 'Reader',
    name: 'Устаз Ахмад (тест)',
    bio: 'Тестовый учёный шафиитского мазхаба.',
    scholar: { degree: 'Магистр исламских наук', institution: 'Тестовый университет', specialization: 'Пост и закят', mazhab: 'shafii', decision: 'approve' },
  },
  applicant: {
    role: 'Reader',
    name: 'Ильяс Заявитель',
    scholar: { degree: 'Бакалавр исламских наук', institution: 'Тестовый колледж', specialization: 'Семейное право', mazhab: 'maliki', decision: 'pending' },
  },
  rejected: {
    role: 'Reader',
    name: 'Карим Отказ',
    scholar: { degree: 'Слушатель курсов', institution: 'Тестовые курсы', specialization: 'Хадисоведение', mazhab: null, decision: 'reject' },
  },
  reader: { role: 'Reader', name: 'Читатель Тестов' },
};

const emailOf = (key) => `${key.toLowerCase()}@${EMAIL_DOMAIN}`;

// The smallest PDF the API accepts as a scholar's document: the header and %%EOF at the end.
const testPdf = () =>
  new Blob([`%PDF-1.4\n% review-seed: тестовый документ заявки учёного\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n`], {
    type: 'application/pdf',
  });

const main = async () => {
  if (await readState()) {
    throw new Error(`Тестовые данные уже залиты (${STATE_FILE}). Сначала: node scripts/review-seed/remove.mjs`);
  }
  await waitForApi(client);
  const admin = client.as(await adminToken(client, args));
  const failures = [];
  const state = { api: client.url, users: [], articles: [], schools: [], sources: [], tags: [], userPassword: USER_PASSWORD };
  const save = () => writeState(state);
  const tokens = {};
  const userIds = {};

  // 1. Users: an invite of the role, registration with it, a profile with a name.
  for (const [key, user] of Object.entries(USERS)) {
    await step(`Пользователь ${user.name} (${user.role})`, async () => {
      const invite = await admin.post('/invites', { role: user.role, lifetimeHours: 24, note: INVITE_NOTE });
      const auth = await client.anonymous.post('/auth/register', { email: emailOf(key), password: USER_PASSWORD, inviteToken: invite.token });
      tokens[key] = auth.accessToken;
      state.users.push(emailOf(key));
      await save();
      await client.as(tokens[key]).put('/profile', {
        displayName: user.name,
        slug: null,
        avatarUrl: null,
        bio: user.bio ?? null,
        degree: user.scholar?.degree ?? null,
        institution: user.scholar?.institution ?? null,
        links: [],
      });
      return emailOf(key);
    }, failures);
  }
  for (const listed of await admin.get('/users')) userIds[listed.email] = listed.id;
  const as = (key) => (key === 'admin' ? admin : client.as(tokens[key]));

  // 2. Scholar applications: approved, rejected and one left pending for the admin.
  for (const [key, user] of Object.entries(USERS)) {
    if (!user.scholar || !tokens[key]) continue;
    const { decision, ...fields } = user.scholar;
    await step(`Заявка учёного: ${user.name} → ${decision}`, async () => {
      const form = new FormData();
      form.set('degree', fields.degree);
      form.set('institution', fields.institution);
      form.set('specialization', fields.specialization);
      form.set('mazhab', fields.mazhab ?? '');
      form.append('documents', testPdf(), 'diploma.pdf');
      const application = await as(key).post('/scholar-application', form);
      if (decision === 'approve') await admin.post(`/scholar-applications/${application.id}/approve`);
      if (decision === 'reject') {
        await admin.post(`/scholar-applications/${application.id}/reject`, {
          reason: 'Тестовый отказ: приложенный документ не подтверждает образование. Можно подать заявку снова.',
        });
      }
    }, failures);
  }

  // 3. The directory: sources (an existing entry with the same title is reused, not recorded) and
  // scholar opinions.
  const sourceIds = {};
  for (const [key, source] of Object.entries(sources)) {
    await step(`Источник «${source.title}»`, async () => {
      try {
        const created = await admin.post('/sources', source);
        sourceIds[key] = created.id;
        state.sources.push(created.id);
        await save();
        return `id ${created.id}`;
      } catch (error) {
        if (!String(error.message).includes('source_duplicate')) throw error;
        const found = await admin.get(`/sources?q=${encodeURIComponent(source.title)}&limit=5`);
        const existing = (Array.isArray(found) ? found : (found.items ?? [])).find((item) => item.title === source.title);
        if (!existing) throw error;
        sourceIds[key] = existing.id;
        return `уже был, id ${existing.id}`;
      }
    }, failures);
  }

  const schoolIds = {};
  for (const school of await admin.get('/schools/system')) schoolIds[school.slug] = school.id;
  for (const [key, opinion] of Object.entries(scholarOpinions)) {
    await step(`Мнение учёного «${opinion.name}»`, async () => {
      const created = await admin.post('/schools', { ...opinion, slug: null, articleScopeId: null });
      schoolIds[key] = created.id;
      state.schools.push(created.id);
      await save();
      return `id ${created.id}`;
    }, failures);
  }

  // 4. Articles: created by their author, parents and originals first.
  const articleIds = {};
  const toParagraphs = (blocks) =>
    blocks.map((block, index) => ({
      articleId: 0,
      order: index + 1,
      opinions:
        typeof block === 'string'
          ? [{ content: block, isDefault: true, schoolIds: [] }]
          : block.opinions.map((opinion) => ({
              content: opinion.text,
              isDefault: Boolean(opinion.default),
              schoolIds: (opinion.schools ?? []).map((school) => schoolIds[school]).filter(Boolean),
              sources: (opinion.sources ?? [])
                .filter((source) => sourceIds[source.key])
                .map((source) => ({ sourceId: sourceIds[source.key], locator: source.locator ?? null })),
            })),
    }));

  const moveTo = async (article, id) => {
    if (article.status === 'Draft') return;
    await as(article.author).post(`/articles/${id}/status`, { status: 'InReview' });
    if (article.status === 'Published') await admin.post(`/articles/${id}/status`, { status: 'Published' });
  };

  for (const article of articles) {
    await step(`Статья «${article.title}» (${article.status})`, async () => {
      const created = await as(article.author).post('/articles/content', {
        title: article.title,
        slug: article.slug,
        parentArticleId: article.parent ? articleIds[article.parent] ?? null : null,
        locale: article.locale ?? null,
        translationOfId: article.translationOf ? articleIds[article.translationOf] ?? null : null,
        summary: article.summary ?? null,
        tags: article.tags ?? [],
        infobox: article.infobox
          ? {
              title: article.infobox.title,
              subtitle: article.infobox.subtitle,
              fields: article.infobox.fields.map(([key, label, value], index) => ({ order: index + 1, key, label, value })),
            }
          : null,
        relatedLinks: [],
        paragraphs: toParagraphs(article.blocks),
        editComment: 'review-seed',
      });
      articleIds[article.key] = created.id;
      state.articles.push(created.id);
      for (const tag of article.tags ?? []) if (!state.tags.includes(tag)) state.tags.push(tag);
      await save();
      if (article.coAuthors?.length) {
        await admin.put(`/articles/${created.id}/authors`, {
          authorId: userIds[emailOf(article.author)] ?? null,
          coAuthorIds: article.coAuthors.map((key) => userIds[emailOf(key)]).filter(Boolean),
        });
      }
      await moveTo(article, created.id);
      return `id ${created.id}, /${article.locale === 'en' ? 'en/' : ''}${article.slug}`;
    }, failures);
  }

  /** Reads an article for editing, lets `change` alter it, saves it as `who`. */
  const edit = async (who, id, change) => {
    const content = await as(who).get(`/articles/${id}/content?edit=true`);
    change(content);
    await as(who).put(`/articles/${id}/content`, { ...content, expectedVersion: content.version, editComment: 'review-seed' });
  };

  // 5. Related links (a live save by the admin), then an author's edit of a published article that
  // waits for moderation.
  for (const article of articles.filter((item) => item.related && articleIds[item.key])) {
    await step(`Связанные статьи для «${article.title}»`, () =>
      edit('admin', articleIds[article.key], (content) => {
        content.relatedLinks = article.related
          .filter((key) => articleIds[key])
          .map((key, index) => ({ id: 0, relatedArticleId: articleIds[key], relatedArticleTitle: '', order: index + 1 }));
      }), failures);
  }
  for (const article of articles.filter((item) => item.pendingEdit && articleIds[item.key])) {
    await step(`Правка автора на модерации: «${article.title}»`, () =>
      edit(article.author, articleIds[article.key], (content) => {
        content.paragraphs[0].opinions[0].content = article.pendingEdit;
      }), failures);
  }

  // 6. Scholars' verdicts. The zakat article is then edited by the admin, so its mark is stale.
  const review = (scholar, articleKey, verdict, comment) =>
    step(`Отметка: ${USERS[scholar].name} → «${articles.find((a) => a.key === articleKey).title}»: ${verdict}`, async () => {
      const id = articleIds[articleKey];
      const context = await as(scholar).get(`/article-reviews/${id}`);
      await as(scholar).post(`/article-reviews/${id}`, { revisionNumber: context.revision.number, verdict, comment: comment ?? null });
    }, failures);
  await review('scholarHanafi', 'wudu', 'Confirmed');
  await review('scholarShafii', 'wudu', 'Confirmed');
  await review('scholarShafii', 'fasting', 'ConfirmedWithRemarks', 'Стоит добавить, что у шафиитов намерение нужно до рассвета на каждый день.');
  await review('scholarHanafi', 'zakat', 'HasErrors', 'Нисаб серебра у ханафитов считают иначе — проверьте таблицу.');
  await review('scholarHanafi', 'talaq', 'Confirmed');
  const zakat = articles.find((item) => item.key === 'zakat');
  await step('Правка администратора: отметка по закяту устаревает', () =>
    edit('admin', articleIds.zakat, (content) => {
      content.paragraphs[0].opinions[0].content = zakat.adminEdit;
    }), failures);

  // 7. Remarks on blocks of the wudu article: one fixed by the author, one left open.
  await step('Замечания учёного к блокам «Омовения»', async () => {
    const id = articleIds.wudu;
    const scholar = as('scholarHanafi');
    const context = await scholar.get(`/article-reviews/${id}`);
    const content = await scholar.get(`/articles/${id}/content`);
    const byText = (part) => content.paragraphs.find((p) => p.opinions.some((o) => o.content.includes(part)));
    const head = byText('четверти головы');
    const hanafiOpinion = head.opinions.find((o) => o.content.includes('четверти'));
    const fixed = await scholar.post(`/articles/${id}/remarks`, {
      revisionNumber: context.revision.number,
      paragraphId: head.id,
      opinionId: hanafiOpinion.id,
      body: 'Уточните, что четверть головы — минимум, а протереть всю голову — сунна.',
    });
    await as('author').post(`/article-remarks/${fixed.id}/messages`, { body: 'Спасибо, добавлю в следующей правке.' });
    await as('author').post(`/article-remarks/${fixed.id}/close`, { outcome: 'Resolved', message: 'Исправлено.' });
    const intention = byText('Намерение — сунна');
    await scholar.post(`/articles/${id}/remarks`, {
      revisionNumber: context.revision.number,
      paragraphId: intention.id,
      opinionId: null,
      body: 'Хорошо бы привести хадис «Поистине, дела оцениваются по намерениям» как довод большинства.',
    });
    return '2 замечания';
  }, failures);

  // 8. Comments: an author's pinned one, a scholar's on a paragraph with a reply, a reader's held
  // for moderation, a report, a follower.
  await step('Комментарии под «Омовением»', async () => {
    const id = articleIds.wudu;
    const content = await admin.get(`/articles/${id}/content`);
    const intention = content.paragraphs.find((p) => p.opinions.some((o) => o.content.includes('Намерение — сунна')));
    const post = (who, body, extra = {}) => as(who).post(`/articles/${id}/comments`, { body, parentId: null, website: '', ...extra });
    const pinned = await post('author', 'Статья обновлена: добавлены мнения о кровотечении. Пишите, если что-то неточно.');
    await as('author').put(`/comments/${pinned.id}/pin`);
    const scholarComment = await post('scholarHanafi', 'Ханафиты считают намерение сунной, но **очень** советуют его делать.', { paragraphId: intention.id });
    const reply = await post('coauthor', 'Спасибо! Добавим это в текст.', { parentId: scholarComment.id });
    await post('reader', 'А если сомневаюсь, было ли омовение? Подскажите, где почитать.');
    await as('reader').post(`/comments/${reply.id}/reports`, { reason: 'Offtopic', note: 'Тестовая жалоба' });
    await as('reader').put(`/articles/${id}/comments/subscription`);
    await as('scholarShafii').post(`/articles/${articleIds.fasting}/comments`, {
      body: 'Добавил отметку учёного с замечанием — см. блок о времени намерения.',
      parentId: null,
      website: '',
    });
    return '5 комментариев, 1 на премодерации, 1 жалоба';
  }, failures);

  await save();
  console.log(`\nГотово. Пользователи — *@${EMAIL_DOMAIN}, пароль у всех в ${STATE_FILE} (поле userPassword).`);
  console.log(`Статей: ${state.articles.length}. Убрать всё: ${color.dim('node scripts/review-seed/remove.mjs --email … --password …')}`);
  if (failures.length) {
    console.log(color.warn(`\nНе получилось (${failures.length}):`));
    for (const failure of failures) console.log(`  - ${failure}`);
    process.exitCode = 1;
  }
};

main().catch((error) => {
  console.error(color.err(`\n${error.message}`));
  process.exitCode = 1;
});

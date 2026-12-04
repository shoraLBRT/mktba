// Общие помощники review-seed: аргументы, вызовы API с повтором после 429, файл состояния.

import { readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const STATE_FILE = join(HERE, '.state.json');

/** Домен всех тестовых адресов: по нему remove.mjs находит пользователей. */
export const EMAIL_DOMAIN = 'review-seed.test';
/** Пометка приглашений, по ней remove.mjs удаляет их. */
export const INVITE_NOTE = 'review-seed';

export const parseArgs = (argv) => {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (!argv[i].startsWith('--')) continue;
    const key = argv[i].slice(2);
    const next = argv[i + 1];
    args[key] = next && !next.startsWith('--') ? ((i += 1), next) : 'true';
  }
  return args;
};

export const color = {
  ok: (s) => `\x1b[32m${s}\x1b[0m`,
  err: (s) => `\x1b[31m${s}\x1b[0m`,
  warn: (s) => `\x1b[33m${s}\x1b[0m`,
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Клиент API. `as(token)` даёт вызовы от имени пользователя. Ответ 429 ждёт столько, сколько
 * просит `Retry-After` (лимиты входа и комментариев в API строгие), и повторяет запрос.
 */
export const createApi = (baseUrl) => {
  const api = baseUrl.replace(/\/$/, '');

  const request = async (token, method, path, body) => {
    for (let attempt = 1; ; attempt += 1) {
      const isForm = body instanceof FormData;
      const response = await fetch(`${api}${path}`, {
        method,
        headers: {
          ...(isForm || body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
      });

      if (response.status === 429 && attempt <= 5) {
        const wait = Number(response.headers.get('Retry-After') ?? 30);
        process.stdout.write(color.dim(` [лимит запросов, жду ${wait} с]`));
        await sleep((wait + 1) * 1000);
        continue;
      }

      const text = await response.text();
      let payload = null;
      try {
        payload = text.trim() ? JSON.parse(text) : null;
      } catch {
        payload = text;
      }
      if (!response.ok) {
        const code = payload?.code ? ` ${payload.code}` : '';
        const detail = payload?.title ?? (typeof payload === 'string' ? payload.slice(0, 300) : '');
        throw new Error(`${method} ${path} → ${response.status}${code}: ${detail}`);
      }
      return payload;
    }
  };

  const as = (token) => ({
    get: (path) => request(token, 'GET', path),
    post: (path, body) => request(token, 'POST', path, body ?? {}),
    put: (path, body) => request(token, 'PUT', path, body ?? {}),
    del: (path) => request(token, 'DELETE', path),
  });

  return { as, anonymous: as(null), url: api };
};

export const waitForApi = async (client, seconds = 60) => {
  const deadline = Date.now() + seconds * 1000;
  process.stdout.write(`Жду API на ${client.url}`);
  for (;;) {
    try {
      await client.anonymous.get('/auth/status');
      process.stdout.write(` ${color.ok('готов')}\n`);
      return;
    } catch {
      if (Date.now() > deadline) throw new Error(`API на ${client.url} не отвечает ${seconds} с.`);
      process.stdout.write('.');
      await sleep(2000);
    }
  }
};

/** Вход администратора: `--token` или `--email` + `--password` (берутся и из MKTBA_ADMIN_*). */
export const adminToken = async (client, args) => {
  if (args.token) return args.token;
  const email = args.email ?? process.env.MKTBA_ADMIN_EMAIL;
  const password = args.password ?? process.env.MKTBA_ADMIN_PASSWORD;
  if (!email || !password) {
    throw new Error('Нужен администратор: --email и --password (или MKTBA_ADMIN_EMAIL / MKTBA_ADMIN_PASSWORD), либо --token.');
  }
  const auth = await client.anonymous.post('/auth/login', { email, password });
  if (auth.role !== 'Admin') throw new Error(`${email} — не администратор (${auth.role}).`);
  return auth.accessToken;
};

export const readState = async () => {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf-8'));
  } catch {
    return null;
  }
};

export const writeState = (state) => writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);

export const removeState = () => rm(STATE_FILE, { force: true });

/** Шаг сценария: печатает название, и ошибка шага не обрывает остальные. */
export const step = async (label, run, failures) => {
  process.stdout.write(`${label}… `);
  try {
    const note = await run();
    console.log(color.ok(`✓${note ? ` ${note}` : ''}`));
  } catch (error) {
    console.log(color.err(`✗ ${error.message}`));
    failures.push(`${label}: ${error.message}`);
  }
};

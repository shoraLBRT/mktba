import { afterEach, describe, expect, it, vi } from 'vitest';

/** The module reads the counter id once, at import: each case imports it afresh. */
const loadMetrika = async (counterId: string | undefined) => {
  vi.resetModules();
  if (counterId !== undefined) vi.stubEnv('VITE_METRIKA_ID', counterId);
  return import('./metrika');
};

afterEach(() => {
  vi.unstubAllEnvs();
  delete window.ym;
  localStorage.clear();
});

describe('Metrika calls', () => {
  it('given a counter, consent and a started counter, when a goal and a page view are sent, then both reach ym', async () => {
    const metrika = await loadMetrika('123');
    metrika.setConsent(true);
    const ym = vi.fn();
    window.ym = ym;

    metrika.trackGoal(metrika.METRIKA_GOALS.search);
    metrika.trackPageView('https://mktba.ru/zakyat', 'https://mktba.ru/', 'Закят — mktba');

    expect(ym.mock.calls).toEqual([
      [123, 'reachGoal', 'search', undefined],
      [123, 'hit', 'https://mktba.ru/zakyat', { referer: 'https://mktba.ru/', title: 'Закят — mktba' }],
    ]);
  });

  it('given a declined consent, when a goal and a page view are sent, then ym is not called', async () => {
    const metrika = await loadMetrika('123');
    metrika.setConsent(false);
    const ym = vi.fn();
    window.ym = ym;

    metrika.trackGoal(metrika.METRIKA_GOALS.tocClick, { depth: 2 });
    metrika.trackPageView('https://mktba.ru/a', 'https://mktba.ru/', 'A');

    expect(ym).not.toHaveBeenCalled();
  });

  it('given no counter id, when Metrika is started and used, then nothing is loaded or sent', async () => {
    const metrika = await loadMetrika('');
    metrika.setConsent(true);

    metrika.initMetrika();
    metrika.trackGoal(metrika.METRIKA_GOALS.articleReadEnd, { articleId: 1 });

    expect(window.ym).toBeUndefined();
    expect(document.querySelector('script[src*="mc.yandex.ru"]')).toBeNull();
  });

  it('given a counter the server rendered (A-08), when read, then it wins over the build one', async () => {
    const meta = document.createElement('meta');
    meta.name = 'mktba-metrika-counter';
    meta.content = '87654321';
    document.head.appendChild(meta);
    try {
      const metrika = await loadMetrika('123');
      expect(metrika.metrikaCounterId()).toBe(87654321);
    } finally {
      meta.remove();
    }
  });

  it('given a rendered counter that is not a number, when read, then the build one is used', async () => {
    const meta = document.createElement('meta');
    meta.name = 'mktba-metrika-counter';
    meta.content = '<script>';
    document.head.appendChild(meta);
    try {
      expect((await loadMetrika('123')).metrikaCounterId()).toBe(123);
    } finally {
      meta.remove();
    }
  });
});

describe('Metrika init (N-12, #154)', () => {
  afterEach(() => {
    document.querySelectorAll('script[src*="mc.yandex.ru"]').forEach((script) => script.remove());
  });

  const initOptions = () => (window.ym as unknown as { a: unknown[][] }).a[0][2];

  it('given a counter and consent, when started, then Webvisor is off', async () => {
    const metrika = await loadMetrika('123');
    metrika.setConsent(true);

    metrika.initMetrika();

    expect(initOptions()).toMatchObject({ webvisor: false, clickmap: true });
  });

  it('given a build with VITE_METRIKA_WEBVISOR=true, when started, then Webvisor is on', async () => {
    vi.stubEnv('VITE_METRIKA_WEBVISOR', 'true');
    const metrika = await loadMetrika('123');
    metrika.setConsent(true);

    metrika.initMetrika();

    expect(initOptions()).toMatchObject({ webvisor: true });
  });

  it('given a withdrawn consent, when the next page starts, then no counter is loaded', async () => {
    const metrika = await loadMetrika('123');
    metrika.setConsent(true);
    metrika.setConsent(false);

    metrika.initMetrika();

    expect(window.ym).toBeUndefined();
    expect(document.querySelector('script[src*="mc.yandex.ru"]')).toBeNull();
  });

  it('given Metrika cookies, when they are forgotten, then only the _ym ones are gone', async () => {
    const metrika = await loadMetrika('123');
    document.cookie = '_ym_uid=1; path=/';
    document.cookie = '_ym_d=2; path=/';
    document.cookie = 'mktba.theme=dark; path=/';

    metrika.forgetMetrikaCookies();

    expect(document.cookie).toBe('mktba.theme=dark');
    document.cookie = 'mktba.theme=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
  });
});

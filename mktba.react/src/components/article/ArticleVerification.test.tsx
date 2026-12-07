import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import type { ArticleVerificationMarkDto, SchoolDto } from '../../shared/types/ApiTypes';
import { ArticleVerification } from './ArticleVerification';

const schools = [
  { id: 1, slug: 'hanafi', name: 'Ханафитский' },
  { id: 3, slug: 'shafii', name: 'Шафиитский' },
] as SchoolDto[];

const mark = (overrides: Partial<ArticleVerificationMarkDto>): ArticleVerificationMarkDto => ({
  scholarName: null,
  scholarSlug: null,
  scholarAvatarUrl: null,
  verdict: 'Confirmed',
  mazhab: null,
  revisionNumber: 3,
  reviewedAt: '2026-11-20T10:00:00Z',
  isLatestRevision: true,
  isCurrent: true,
  ...overrides,
});

const renderWidget = (marks: ArticleVerificationMarkDto[] | null) =>
  render(
    <MemoryRouter>
      <LocalizationProvider>
        <ArticleVerification marks={marks} schools={schools} />
      </LocalizationProvider>
    </MemoryRouter>,
  );

const stale = { revisionNumber: 2, isLatestRevision: false, isCurrent: false } as const;
const row = () => screen.getByRole('button', { name: /учёными/ });
const avatars = () => Array.from(screen.getByTestId('article-verification-avatars').children);
const printed = () => screen.getByTestId('article-verification-print').textContent;

describe('ArticleVerification', () => {
  // jsdom has no modal dialogs: the two calls open and close it, a browser does the rest (e2e/scholar.spec.ts).
  const prototype = HTMLDialogElement.prototype;
  const original = { showModal: prototype.showModal, close: prototype.close };

  beforeEach(() => {
    prototype.showModal = function showModal() {
      this.open = true;
    };
    prototype.close = function close() {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    Object.assign(prototype, original);
    vi.doUnmock('./VerificationDialog');
  });

  it('given no marks, when rendered, then there is no widget', () => {
    renderWidget([]);
    renderWidget(null);

    expect(screen.queryByTestId('article-verification')).toBeNull();
  });

  it('given confirmations and stale marks, when rendered, then only the current confirmations are pictured and counted', () => {
    renderWidget([
      mark({ scholarName: 'Абдулла Ибрагимов', scholarAvatarUrl: 'https://cdn.example.org/a.webp' }),
      mark({ scholarName: 'юсуф Карими', verdict: 'ConfirmedWithRemarks', mazhab: 'hanafi' }),
      mark({}),
      mark({ scholarName: 'Карим', ...stale }),
    ]);

    expect(row().textContent).toMatch(/^Подтверждено учёными/);
    expect(screen.getByTestId('article-verification-count').textContent).toBe('3');
    expect(avatars().map((avatar) => avatar.textContent)).toEqual(['А', 'Ю', '']);
    const image = avatars()[0].querySelector('img');
    expect(image?.getAttribute('src')).toBe('https://cdn.example.org/a.webp');
    expect(image?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(printed()).toBe('Проверка учёными: подтвердили 3 учёных · 1 отметка — для предыдущей версии');
  });

  it('given a picture that does not load, when it fails, then the letter is left', () => {
    renderWidget([mark({ scholarName: 'Абдулла', scholarAvatarUrl: 'https://cdn.example.org/gone.webp' })]);

    fireEvent.error(avatars()[0].querySelector('img')!);

    expect(avatars()[0].querySelector('img')).toBeNull();
    expect(avatars()[0].textContent).toBe('А');
  });

  it('given more confirmations than the row pictures, when rendered, then the number still counts all of them', () => {
    renderWidget(Array.from({ length: 8 }, (_, index) => mark({ scholarName: `Учёный ${index}` })));

    expect(avatars()).toHaveLength(5);
    expect(screen.getByTestId('article-verification-count').textContent).toBe('8');
  });

  it('given a confirmation and found errors, when rendered, then the errors are spelled out beside the confirmation', () => {
    renderWidget([mark({ scholarName: 'Абдулла' }), mark({ scholarName: 'Хасан', verdict: 'HasErrors' })]);

    expect(screen.getByTestId('article-verification-count').textContent).toBe('1');
    expect(avatars().map((avatar) => avatar.textContent)).toEqual(['А']);
    expect(row().textContent).toContain('ошибки нашёл 1 учёный');
  });

  it('given only errors and stale marks, when rendered, then the article is not called confirmed and the marks are still there', () => {
    renderWidget([mark({ scholarName: 'Хасан', verdict: 'HasErrors' }), mark({ scholarName: 'Карим', ...stale })]);

    expect(row().textContent).toMatch(/^Проверка учёными/);
    expect(row().textContent).toContain('ошибки нашёл 1 учёный');
    expect(row().textContent).toContain('1 отметка — для предыдущей версии');
    expect(screen.queryByTestId('article-verification-count')).toBeNull();
    expect(screen.getByTestId('article-verification').textContent).not.toContain('Подтверждено');
    expect(avatars()).toHaveLength(2);
  });

  it('given marks, when the row is clicked, then a dialog lists every mark, the stale last, and closing returns the focus', async () => {
    renderWidget([
      mark({ scholarName: 'Карим', ...stale }),
      mark({ scholarName: 'Абдулла Ибрагимов', scholarSlug: 'abdulla', verdict: 'ConfirmedWithRemarks', mazhab: 'hanafi' }),
      mark({ verdict: 'HasErrors', mazhab: 'shafii' }),
    ]);

    fireEvent.click(row());

    const dialog = await screen.findByRole('dialog', { name: 'Проверка учёными' });
    const [head, ...rows] = within(dialog).getAllByRole('row').map((item) => Array.from(item.children));
    expect(head.map((cell) => cell.textContent)).toEqual(['Учёный', 'Мазхаб', 'Отметка', 'Дата']);
    expect(rows.map((cells) => cells.map((cell) => cell.textContent))).toEqual([
      ['ААбдулла Ибрагимов', 'Ханафитский', 'подтвердил, есть замечания', '20.11.2026'],
      ['Учёный', 'Шафиитский', 'нашёл ошибки', '20.11.2026'],
      ['ККарим', 'без мазхаба', 'подтвердилдля предыдущей версии', '20.11.2026'],
    ]);
    expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/authors/abdulla']);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(row());
  });

  it('given the dialog chunk does not load, when the row is clicked, then it says so and the row stays', async () => {
    vi.doMock('./VerificationDialog', () => {
      throw new Error('offline');
    });
    vi.resetModules();
    renderWidget([mark({ scholarName: 'Абдулла' })]);

    fireEvent.click(row());

    expect((await screen.findByRole('alert')).textContent).toBe('Не удалось открыть список учёных. Попробуйте ещё раз.');
    expect(row()).toBeTruthy();
  });
});

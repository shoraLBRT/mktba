import { describe, expect, it } from 'vitest';
import { confirmationsOf, reviewersOf, summarizeMarks } from './articleVerification';
import type { ArticleVerificationMarkDto } from './types/ApiTypes';

const mark = (overrides: Partial<ArticleVerificationMarkDto>): ArticleVerificationMarkDto => ({
  scholarName: null,
  scholarSlug: null,
  scholarAvatarUrl: null,
  verdict: 'Confirmed',
  mazhab: null,
  revisionNumber: 2,
  reviewedAt: '2026-11-26T10:00:00Z',
  isLatestRevision: true,
  isCurrent: true,
  ...overrides,
});

describe('reviewersOf (V-08, #124)', () => {
  it('given current confirmations, when read, then the named ones are the reviewers and stale or nameless ones are not', () => {
    expect(reviewersOf([
      mark({ scholarName: 'Абдулла', scholarSlug: 'abdulla', reviewedAt: '2026-11-26T10:00:00Z' }),
      mark({ scholarName: 'Юсуф', verdict: 'ConfirmedWithRemarks', mazhab: 'hanafi', reviewedAt: '2026-11-20T10:00:00Z' }),
      mark({ scholarName: null }),
      mark({ scholarName: 'Карим', isCurrent: false, isLatestRevision: false }),
      mark({ scholarName: 'Хасан', verdict: 'HasErrors', isCurrent: false, isLatestRevision: false }),
    ])).toEqual([
      { name: 'Абдулла', slug: 'abdulla', reviewedAt: '2026-11-26T10:00:00Z' },
      { name: 'Юсуф', slug: null, reviewedAt: '2026-11-20T10:00:00Z' },
    ]);
  });

  it('given a current «есть ошибки», when read, then nobody is named, as the article is not verified', () => {
    expect(reviewersOf([mark({ scholarName: 'Абдулла' }), mark({ verdict: 'HasErrors' })])).toEqual([]);
    expect(reviewersOf([])).toEqual([]);
  });
});

describe('articleVerification', () => {
  it('given marks on the latest and an earlier revision, when summarized, then remarks count as confirmed and earlier marks apart', () => {
    const summary = summarizeMarks([
      mark({ verdict: 'Confirmed' }),
      mark({ verdict: 'ConfirmedWithRemarks' }),
      mark({ verdict: 'HasErrors' }),
      mark({ verdict: 'Confirmed', isLatestRevision: false, isCurrent: false, revisionNumber: 1 }),
      mark({ verdict: 'HasErrors', isLatestRevision: false, isCurrent: false, revisionNumber: 1 }),
    ]);

    expect(summary).toEqual({ confirmed: 2, errors: 1, previous: 2 });
  });

  it('given a mark of an earlier revision that no substantial edit followed, when summarized, then it counts as current', () => {
    const summary = summarizeMarks([mark({ verdict: 'HasErrors', isLatestRevision: false, isCurrent: true, revisionNumber: 1 })]);

    expect(summary).toEqual({ confirmed: 0, errors: 1, previous: 0 });
  });

  it('given every kind of mark, when the confirmations are taken, then errors and stale marks are left out', () => {
    const confirmed = mark({ scholarName: 'Абдулла' });
    const withRemarks = mark({ scholarName: 'Юсуф', verdict: 'ConfirmedWithRemarks' });

    expect(confirmationsOf([
      confirmed,
      mark({ verdict: 'HasErrors' }),
      mark({ isCurrent: false, isLatestRevision: false }),
      withRemarks,
    ])).toEqual([confirmed, withRemarks]);
  });
});

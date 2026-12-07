import type { ArticleVerificationMarkDto } from './types/ApiTypes';

/**
 * What the marks add up to (V-04, #120): of the current marks, how many confirm the article (with
 * or without remarks) and how many found errors; and how many marks a substantial edit has made
 * stale (D5, #115; V-05, #121: shown «для предыдущей версии», counted apart). A mark of an earlier
 * revision whose text the edits since left alone is current.
 */
export type VerificationSummary = { confirmed: number; errors: number; previous: number };

export const summarizeMarks = (marks: readonly ArticleVerificationMarkDto[]): VerificationSummary => {
  const summary: VerificationSummary = { confirmed: 0, errors: 0, previous: 0 };
  for (const mark of marks) {
    if (!mark.isCurrent) summary.previous += 1;
    else if (mark.verdict === 'HasErrors') summary.errors += 1;
    else summary.confirmed += 1;
  }
  return summary;
};

/** The current confirmations, with or without remarks: the only marks «Подтверждено учёными» may count (V-10, #368). */
export const confirmationsOf = (marks: readonly ArticleVerificationMarkDto[]): ArticleVerificationMarkDto[] =>
  marks.filter((mark) => mark.isCurrent && mark.verdict !== 'HasErrors');

/** A scholar the page names as its reviewer (V-08, #124). */
export type ReviewerMark = { name: string; slug: string | null; reviewedAt: string };

/**
 * The scholars Schema.org's `reviewedBy` names (V-08, #124): the rule of `VerifiedArticles` on the
 * server — at least one current confirmation (with or without remarks) and no current «есть ошибки»,
 * else nobody — then, of the current confirmations, those with a public name, in the API's order.
 */
export const reviewersOf = (marks: readonly ArticleVerificationMarkDto[]): ReviewerMark[] => {
  const current = marks.filter((mark) => mark.isCurrent);
  if (current.some((mark) => mark.verdict === 'HasErrors')) return [];
  return current.flatMap((mark) =>
    mark.scholarName ? [{ name: mark.scholarName, slug: mark.scholarSlug ?? null, reviewedAt: mark.reviewedAt }] : []);
};

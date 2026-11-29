import { MAZHAB_LINK_PARAM } from '../context/mazhabContext';
import type { FeedbackType } from './types/ApiTypes';

/** Path of the feedback form (F-01, #66). */
export const FEEDBACK_PATH = '/feedback';

/** The server's limits (`FeedbackService`), mirrored so the form can say so before sending. */
export const FEEDBACK_TEXT_MAX_LENGTH = 4000;
export const FEEDBACK_CONTACT_MAX_LENGTH = 200;
export const FEEDBACK_PAGE_URL_MAX_LENGTH = 2048;
/** Longest quote of the article (F-05, #164); the server cuts a longer one the same way. */
export const FEEDBACK_QUOTE_MAX_LENGTH = 300;

/** The kinds of message, in the order the form offers them. */
export const FEEDBACK_TYPES: FeedbackType[] = ['ArticleError', 'SiteProblem', 'Idea'];

const TYPE_PARAM = 'type';
const ARTICLE_PARAM = 'article';
const FROM_PARAM = 'from';
const PARAGRAPH_PARAM = 'paragraph';
const OPINION_PARAM = 'opinion';
const QUOTE_PARAM = 'quote';

const typeSlugs: Record<FeedbackType, string> = {
  ArticleError: 'article-error',
  SiteProblem: 'site-problem',
  Idea: 'idea',
};

/** What a link to the form carries: everything the form attaches to the message by itself. */
export type FeedbackRequest = {
  /** The kind of message chosen in advance; the reader can change it. */
  type: FeedbackType | null;
  /** The article the reader came from. */
  articleId: number | null;
  /** The page the reader came from: a site-relative path with its query, never another site. */
  from: string | null;
  /** F-05 (#164): the block of the article the message is about (`#p-{id}`). */
  paragraphId: number | null;
  /** The opinion of that block the reader was reading, in a block of several. */
  opinionId: number | null;
  /** The text the reader selected in the article, cut to `FEEDBACK_QUOTE_MAX_LENGTH`. */
  quote: string | null;
};

const idPattern = /^[1-9]\d{0,8}$/;
const readId = (value: string | null): number | null => (value !== null && idPattern.test(value) ? Number(value) : null);

/**
 * A selection as the message quotes it: white space collapsed to single spaces, trimmed, and cut
 * to `FEEDBACK_QUOTE_MAX_LENGTH` with an ellipsis, never between the halves of a surrogate pair
 * (the server's `FeedbackService.Cut`). Null when nothing is left.
 */
export const feedbackQuote = (text: string | null | undefined): string | null => {
  const collapsed = (text ?? '').replace(/\s+/g, ' ').trim();
  if (collapsed.length === 0) {
    return null;
  }
  if (collapsed.length <= FEEDBACK_QUOTE_MAX_LENGTH) {
    return collapsed;
  }
  let end = FEEDBACK_QUOTE_MAX_LENGTH - 1;
  const last = collapsed.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) {
    end -= 1;
  }
  return `${collapsed.slice(0, end).trimEnd()}…`;
};

/** A path on this site (`/…`), not a protocol-relative or absolute address, within the server's limit. */
const isSitePath = (value: string): boolean =>
  value.startsWith('/')
  && !value.startsWith('//')
  && !value.includes('\\')
  && value.length <= FEEDBACK_PAGE_URL_MAX_LENGTH;

/**
 * The link to the form from the page at `from` (path with query). A mazhab the reader got from a
 * shared link (`?mazhab=`) is carried over as the form's own `?mazhab=`, so the form attaches the
 * mazhab the reader was actually reading in.
 */
export const feedbackHref = ({
  type = null,
  articleId = null,
  from = null,
  paragraphId = null,
  opinionId = null,
  quote = null,
}: Partial<FeedbackRequest> = {}): string => {
  const params = new URLSearchParams();
  if (type) {
    params.set(TYPE_PARAM, typeSlugs[type]);
  }
  if (articleId !== null) {
    params.set(ARTICLE_PARAM, String(articleId));
  }
  if (from && isSitePath(from)) {
    params.set(FROM_PARAM, from);
    const queryStart = from.indexOf('?');
    const linkedMazhab = queryStart < 0
      ? null
      : new URLSearchParams(from.slice(queryStart + 1).split('#')[0]).get(MAZHAB_LINK_PARAM);
    if (linkedMazhab) {
      params.set(MAZHAB_LINK_PARAM, linkedMazhab);
    }
  }
  // F-05: the place only together with its article; the quote is cut before it goes into the link.
  if (articleId !== null && paragraphId !== null) {
    params.set(PARAGRAPH_PARAM, String(paragraphId));
    if (opinionId !== null) {
      params.set(OPINION_PARAM, String(opinionId));
    }
  }
  const cutQuote = feedbackQuote(quote);
  if (cutQuote !== null) {
    params.set(QUOTE_PARAM, cutQuote);
  }

  const query = params.toString();
  return query ? `${FEEDBACK_PATH}?${query}` : FEEDBACK_PATH;
};

/** Reads a form link back; anything malformed is dropped, never an error. */
export const readFeedbackRequest = (searchParams: URLSearchParams): FeedbackRequest => {
  const typeSlug = searchParams.get(TYPE_PARAM);
  const type = FEEDBACK_TYPES.find((candidate) => typeSlugs[candidate] === typeSlug) ?? null;

  const articleId = readId(searchParams.get(ARTICLE_PARAM));
  const paragraphId = articleId === null ? null : readId(searchParams.get(PARAGRAPH_PARAM));
  const opinionId = paragraphId === null ? null : readId(searchParams.get(OPINION_PARAM));
  const quote = feedbackQuote(searchParams.get(QUOTE_PARAM));

  const fromParam = searchParams.get(FROM_PARAM);
  const from = fromParam && isSitePath(fromParam) ? fromParam : null;

  return { type, articleId, from, paragraphId, opinionId, quote };
};

/** The number of characters as the server counts them (UTF-16 units, after trimming). */
export const feedbackTextLength = (text: string): number => text.trim().length;

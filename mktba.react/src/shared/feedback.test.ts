import { describe, expect, it } from 'vitest';
import { FEEDBACK_QUOTE_MAX_LENGTH, feedbackHref, feedbackQuote, feedbackTextLength, readFeedbackRequest } from './feedback';

const read = (href: string) => readFeedbackRequest(new URL(href, 'http://site.test').searchParams);

describe('feedbackHref', () => {
  it('given nothing, when built, then it is the bare form address', () => {
    expect(feedbackHref()).toBe('/feedback');
  });

  it('given an article page, when built and read back, then the kind, the article and the page survive', () => {
    const href = feedbackHref({ type: 'ArticleError', articleId: 12, from: '/taharat' });

    expect(href).toBe('/feedback?type=article-error&article=12&from=%2Ftaharat');
    expect(read(href)).toEqual({ type: 'ArticleError', articleId: 12, from: '/taharat', paragraphId: null, opinionId: null, quote: null });
  });

  it('given a page opened by a mazhab link, when built, then the mazhab is carried over to the form address', () => {
    const href = feedbackHref({ from: '/taharat?mazhab=shafii' });

    const params = new URL(href, 'http://site.test').searchParams;
    expect(params.get('mazhab')).toBe('shafii');
    expect(params.get('from')).toBe('/taharat?mazhab=shafii');
  });

  it('given an address on another site, when built, then the page is left out', () => {
    expect(feedbackHref({ from: '//evil.test/x' })).toBe('/feedback');
    expect(feedbackHref({ from: 'https://evil.test/x' })).toBe('/feedback');
  });
});

describe('a place in the article (F-05)', () => {
  it('given a paragraph, an opinion and a quote, when built and read back, then they survive with the back link to the paragraph', () => {
    const href = feedbackHref({ type: 'ArticleError', articleId: 12, from: '/taharat#p-5', paragraphId: 5, opinionId: 9, quote: ' вторая\n строка ' });

    expect(read(href)).toEqual({ type: 'ArticleError', articleId: 12, from: '/taharat#p-5', paragraphId: 5, opinionId: 9, quote: 'вторая строка' });
  });

  it('given a paragraph without its article or an opinion without its paragraph, when read, then it is dropped', () => {
    expect(feedbackHref({ paragraphId: 5, opinionId: 9 })).toBe('/feedback');
    expect(read('/feedback?paragraph=5&opinion=9')).toMatchObject({ paragraphId: null, opinionId: null });
    expect(read('/feedback?article=1&opinion=9')).toMatchObject({ paragraphId: null, opinionId: null });
    expect(read('/feedback?article=1&paragraph=x')).toMatchObject({ articleId: 1, paragraphId: null });
  });

  it('given a long selection, when quoted, then it is cut with an ellipsis and never splits a surrogate pair', () => {
    const cut = feedbackQuote('я'.repeat(FEEDBACK_QUOTE_MAX_LENGTH + 10));
    expect(cut).toHaveLength(FEEDBACK_QUOTE_MAX_LENGTH);
    expect(cut?.endsWith('…')).toBe(true);
    expect(feedbackQuote(`${'a'.repeat(FEEDBACK_QUOTE_MAX_LENGTH - 2)}😀b`)).toBe(`${'a'.repeat(FEEDBACK_QUOTE_MAX_LENGTH - 2)}…`);
    expect(feedbackQuote(' \n ')).toBeNull();
  });
});

describe('readFeedbackRequest', () => {
  it('given malformed values, when read, then each is dropped', () => {
    expect(read('/feedback?type=spam&article=abc&from=https%3A%2F%2Fevil.test')).toEqual({
      type: null,
      articleId: null,
      from: null,
      paragraphId: null, opinionId: null, quote: null,
    });
    expect(read('/feedback?article=0&from=%2F%2Fevil.test')).toEqual({ type: null, articleId: null, from: null, paragraphId: null, opinionId: null, quote: null });
    expect(read(`/feedback?from=%2F${'a'.repeat(2048)}`).from).toBeNull();
  });

  it('given the other kinds, when read, then they are recognised', () => {
    expect(read('/feedback?type=site-problem').type).toBe('SiteProblem');
    expect(read('/feedback?type=idea').type).toBe('Idea');
  });
});

describe('feedbackTextLength', () => {
  it('given text with outer white space, when counted, then the white space does not count', () => {
    expect(feedbackTextLength('  опечатка \n')).toBe(8);
  });
});

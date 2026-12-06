import React, { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocale } from '../../localization/hooks';
import { whenScrollSettles } from '../../shared/pageScroll';
import { Button } from '../../shared/ui/Button';

/** Shown when the comments' chunk does not load (offline, a new deploy): the article stays. */
const LoadFailed: React.FC = () => {
  const t = useLocale().articleComments;
  return <p role="alert" className="text-sm text-red-600">{t.loadError}</p>;
};

/** A paragraph of the article as the comments know it (C-03, #129): its id and the text shown now. */
export type CommentParagraph = { id: number; content: string };

/** The reader pressed a paragraph's comment button; `nonce` tells a second press on the same paragraph apart. */
export type ParagraphCommentRequest = { paragraphId: number; nonce: number };

export type ArticleCommentsProps = {
  articleId: number;
  /** The article's paragraphs in order, for the choice of paragraph and the quotes' numbers. */
  paragraphs?: readonly CommentParagraph[];
  request?: ParagraphCommentRequest | null;
  /** Gets the published comments per paragraph id whenever the list loads. */
  onParagraphCounts?: (counts: ReadonlyMap<number, number>) => void;
};

// Pure: with comments switched off (COMMENTS_ENABLED) nothing of this module stays in the article chunk.
const ArticleComments = /* @__PURE__ */ lazy(() =>
  import('./ArticleComments').catch(() => ({ default: LoadFailed as React.FC<ArticleCommentsProps> })),
);

/** The address's fragment leads to the comments: a notification's link (C-05, #131). Never on the server. */
const subscribeHash = (onChange: () => void) => {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
};
const commentsInHash = () => window.location.hash === '#comments';
const noHashOnServer = () => false;

/** How far below the screen the comments start loading. */
const LOAD_MARGIN = '600px 0px';

/**
 * The place of the comments under an article (C-01, #127). The server HTML holds only the heading
 * and a button: the comments themselves, their code and their requests come in the browser when
 * the reader scrolls near them (once the scroll settles, #365) or presses the button, so the
 * article's first load stays as it was and search engines never see comments as the article's
 * text (C-06, #132).
 */
export const ArticleCommentsSlot: React.FC<ArticleCommentsProps> = ({ articleId, paragraphs, request, onParagraphCounts }) => {
  const t = useLocale().articleComments;
  const [loadAsked, setOpen] = useState(false);
  const linked = useSyncExternalStore(subscribeHash, commentsInHash, noHashOnServer);
  // A paragraph's comment button (C-03, #129) and a link to `#comments` open the comments too, and bring them into view.
  const open = loadAsked || request != null || linked;
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    if (linked) {
      ref.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [linked]);

  useEffect(() => {
    if (request) {
      ref.current?.scrollIntoView?.({ block: 'start' });
    }
  }, [request]);

  useEffect(() => {
    const node = ref.current;
    if (open || !node || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }

    // Loading them while the reader scrolls past would cost frames, so it waits for the scroll to settle (#365).
    let cancelLoad: (() => void) | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          cancelLoad = whenScrollSettles(() => setOpen(true));
        }
      },
      { rootMargin: LOAD_MARGIN },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelLoad?.();
    };
  }, [open]);

  return (
    <section ref={ref} id="comments" aria-labelledby="comments-title" className="mt-10 border-t border-[var(--color-border-soft)] pt-6 print:hidden!">
      <h2 id="comments-title" className="mb-3 text-xl font-semibold text-[var(--color-ink-strong)]">{t.title}</h2>
      {open ? (
        <Suspense fallback={<p role="status" className="text-sm text-[var(--color-ink-muted)]">{t.loading}</p>}>
          <ArticleComments articleId={articleId} paragraphs={paragraphs} request={request} onParagraphCounts={onParagraphCounts} />
        </Suspense>
      ) : (
        <Button onClick={() => setOpen(true)}>{t.show}</Button>
      )}
    </section>
  );
};

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Flag, X } from 'lucide-react';
import { Link } from 'react-router';
import { useLocale } from '../../localization/hooks';
import { feedbackQuote } from '../../shared/feedback';

/** Where in the article a report points (F-05, #164). */
export type ParagraphFeedbackPlace = {
  paragraphId: number;
  /** The opinion of a block of several the reader was in; null for a plain paragraph. */
  opinionId: number | null;
  /** The selected text, already cut (`feedbackQuote`); null without a selection. */
  quote: string | null;
};

type Found = ParagraphFeedbackPlace & { fromSelection: boolean };

/** The block element of a node: `data-paragraph` on the paragraph, `data-opinion` on an opinion's panel. */
const closestElement = (node: Node | null): Element | null =>
  node === null ? null : node instanceof Element ? node : node.parentElement;

const placeOf = (element: Element | null, container: HTMLElement): Omit<ParagraphFeedbackPlace, 'quote'> | null => {
  const paragraph = element?.closest('[data-paragraph]');
  if (!paragraph || !container.contains(paragraph)) {
    return null;
  }
  const opinion = element?.closest('[data-opinion]');
  return {
    paragraphId: Number(paragraph.getAttribute('data-paragraph')),
    opinionId: opinion && paragraph.contains(opinion) ? Number(opinion.getAttribute('data-opinion')) : null,
  };
};

/** Taps (not mouse clicks) on text open the action too: selecting on a touch screen is awkward. */
const isTouch = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

type ParagraphFeedbackProps = {
  /** The article's text; selections and taps outside it are ignored. */
  containerRef: RefObject<HTMLElement | null>;
  /** The feedback form's address for this place (`feedbackHref`). */
  hrefFor: (place: ParagraphFeedbackPlace) => string;
};

/**
 * «Сообщить об ошибке» for one place of the article (F-05, #164): a bar at the bottom of the
 * screen that appears while the reader has text of one paragraph selected — with the selection as
 * the quote — or, on a touch screen, after a tap on a paragraph. It leads to the feedback form
 * (its own route chunk), so the article page carries only this bar. The margin button of each
 * paragraph (`ArticleParagraphList`) is the same action for a mouse and the keyboard.
 */
export const ParagraphFeedback = ({ containerRef, hrefFor }: ParagraphFeedbackProps) => {
  const t = useLocale().articlePage;
  const [found, setFound] = useState<Found | null>(null);
  // While the bar is pressed, the selection it was opened for may collapse; that must not hide it.
  const pressingRef = useRef(false);

  useEffect(() => {
    let frame = 0;
    const readSelection = () => {
      frame = 0;
      const container = containerRef.current;
      const selection = document.getSelection();
      if (!container || !selection || selection.rangeCount === 0 || selection.isCollapsed) {
        if (!pressingRef.current) {
          setFound((current) => (current?.fromSelection ? null : current));
        }
        return;
      }
      const start = placeOf(closestElement(selection.anchorNode), container);
      const end = placeOf(closestElement(selection.focusNode), container);
      const quote = feedbackQuote(selection.toString());
      if (!start || !end || start.paragraphId !== end.paragraphId || quote === null) {
        setFound(null);
        return;
      }
      setFound({
        paragraphId: start.paragraphId,
        opinionId: start.opinionId === end.opinionId ? start.opinionId : null,
        quote,
        fromSelection: true,
      });
    };
    const onSelectionChange = () => {
      if (frame === 0) {
        frame = window.requestAnimationFrame(readSelection);
      }
    };
    const onClick = (event: MouseEvent) => {
      const container = containerRef.current;
      const target = event.target instanceof Element ? event.target : null;
      if (!container || !target || !isTouch() || target.closest('a, button, input, select, textarea, [role="tab"]')) {
        return;
      }
      const selection = document.getSelection();
      if (selection && !selection.isCollapsed) {
        return;
      }
      const place = placeOf(target, container);
      if (place) {
        setFound({ ...place, quote: null, fromSelection: false });
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setFound(null);
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    // A selection made before the page was hydrated counts too.
    onSelectionChange();
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
      }
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [containerRef]);

  if (found === null) {
    return null;
  }

  const { fromSelection, ...place } = found;
  return (
    <div
      data-testid="paragraph-feedback"
      onPointerDown={() => { pressingRef.current = true; }}
      onPointerUp={() => { pressingRef.current = false; }}
      onPointerCancel={() => { pressingRef.current = false; }}
      className="fixed inset-x-0 bottom-[calc(var(--layout-bottom-bar-height)+env(safe-area-inset-bottom)+1.25rem)] z-40 mx-auto flex w-fit max-w-[calc(100%-8rem)] items-center gap-1 rounded-full border border-[var(--color-border-soft)] bg-surface p-1 text-sm shadow-lg md:bottom-[4.5rem] lg:bottom-5 print:hidden"
    >
      <Link
        to={hrefFor(place)}
        // Keeps the selection: a mouse press on the link would otherwise collapse it before the click.
        onMouseDown={(event) => event.preventDefault()}
        className="inline-flex min-h-9 items-center gap-2 rounded-full px-3 font-medium text-[var(--color-brand-forest)] no-underline hover:bg-[var(--color-brand-forest-soft)]"
      >
        <Flag aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="truncate">{fromSelection ? t.reportSelection : t.reportParagraph}</span>
      </Link>
      <button
        type="button"
        onClick={() => setFound(null)}
        aria-label={t.reportDismiss}
        title={t.reportDismiss}
        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--color-ink-muted)] hover:bg-[var(--color-surface-muted)] hover:text-[var(--color-ink-strong)]"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
};

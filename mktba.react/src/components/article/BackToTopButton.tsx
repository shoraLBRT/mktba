import { ArrowUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocale } from '../../localization/hooks';
import { scrollBehavior } from '../../shared/motion';
import { scrolledPastMargin, watchPageBody } from '../../shared/pageScroll';

/** The button appears once the reader is this many pixels down the page. */
const SHOW_AFTER = 600;

/**
 * A floating «back to top» button for long articles. It is absent from the server HTML and
 * appears only after scrolling; the jump is instant for readers who asked for reduced motion.
 * It sits above the mazhab picker, and beside it from `xl` up.
 */
export const BackToTopButton = () => {
  const label = useLocale().articlePage.backToTop;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // An observer rather than `scrollY` per frame: reading the position forces a style recalculation (#365).
    if (typeof IntersectionObserver === 'undefined') return;
    return watchPageBody((height) => scrolledPastMargin(height, SHOW_AFTER), setVisible);
  }, []);

  if (!visible) return null;

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: scrollBehavior() });
  };

  return (
    <button
      type="button"
      onClick={scrollToTop}
      aria-label={label}
      title={label}
      className="print:hidden fixed bottom-[calc(var(--layout-bottom-bar-height)+env(safe-area-inset-bottom)+1.25rem)] inset-e-5 md:bottom-[4.5rem] z-40 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border-soft)] bg-surface text-[var(--color-ink-default)] shadow-lg transition-colors hover:bg-[var(--color-brand-forest-soft)] hover:text-[var(--color-brand-forest)] xl:bottom-5 xl:inset-e-[240px]"
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  );
};

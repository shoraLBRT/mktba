import { ArrowUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useLocale } from '../../localization/hooks';
import { scrollBehavior } from '../../shared/motion';

/** The button appears once the reader is this many pixels down the page. */
const SHOW_AFTER = 600;

/**
 * A floating «back to top» button for long articles. It is absent from the server HTML and
 * appears only after scrolling; the jump is instant for readers who asked for reduced motion.
 */
export const BackToTopButton = () => {
  const label = useLocale().articlePage.backToTop;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Read once per frame: reading `scrollY` in every scroll event can force a style recalculation.
    let frame = 0;
    const update = () => {
      frame = 0;
      setVisible(window.scrollY > SHOW_AFTER);
    };
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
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
      className="print:hidden fixed bottom-[calc(var(--layout-bottom-bar-height)+env(safe-area-inset-bottom)+1.25rem)] inset-e-5 md:bottom-5 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-[var(--color-border-soft)] bg-surface text-[var(--color-ink-default)] shadow-lg transition-colors hover:bg-[var(--color-brand-forest-soft)] hover:text-[var(--color-brand-forest)] xl:inset-e-[240px]"
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  );
};

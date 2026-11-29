import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  CONSENT_SETTINGS_EVENT,
  forgetMetrikaCookies,
  getConsent,
  initMetrika,
  setConsent,
} from '../analytics/metrika';
import { startWebVitals, VISITOR_KEY } from '../analytics/events';
import { useLocale, useLocalizedPath } from '../localization/hooks';
import { PRIVACY_PATH } from '../shared/privacy';
import { useHydrated } from '../shared/useHydrated';

/**
 * Asks for analytics consent once; shown only in the browser, after hydration, since the answer is in
 * `localStorage`. The «Настройки cookie» buttons (`openConsentSettings`, N-12 #154) show it again with
 * the current answer, so the visitor can change it: a withdrawn consent stops the site's own events at
 * once and Metrika from the next page load on, and forgets the day's visitor id and Metrika's cookies.
 */
export const CookieConsent = () => {
  const locale = useLocale();
  const t = locale.cookieConsent;
  const localize = useLocalizedPath();
  const hydrated = useHydrated();
  const [answered, setAnswered] = useState(false);
  const [reopened, setReopened] = useState(false);
  const acceptRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener(CONSENT_SETTINGS_EVENT, open);
    return () => window.removeEventListener(CONSENT_SETTINGS_EVENT, open);
  }, []);

  useEffect(() => {
    if (reopened) acceptRef.current?.focus();
  }, [reopened]);

  if (!hydrated) return null;
  const consent = getConsent();
  if (!reopened && (answered || consent !== null)) return null;

  const close = () => {
    setAnswered(true);
    setReopened(false);
  };

  const handleAccept = () => {
    setConsent(true);
    initMetrika();
    startWebVitals();
    close();
  };

  const handleDecline = () => {
    const withdrawn = consent === true;
    setConsent(false);
    if (withdrawn) {
      localStorage.removeItem(VISITOR_KEY);
      forgetMetrikaCookies();
    }
    close();
  };

  return (
    <section
      aria-label={t.label}
      data-testid="cookie-consent"
      className="fixed bottom-5 inset-s-5 z-50 max-w-[320px] rounded-2xl border border-[var(--color-border-soft)] bg-surface p-4 shadow-lg"
    >
      <p className="text-[12.5px] leading-relaxed text-[var(--color-ink-muted)]">
        {t.message}{' '}
        <Link to={localize(PRIVACY_PATH)} className="text-[var(--color-brand-forest)] underline">
          {t.policyLink}
        </Link>
      </p>
      {reopened ? (
        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--color-ink-muted)]" data-testid="cookie-consent-current">
          {consent === true ? t.currentAccepted : consent === false ? t.currentDeclined : t.currentNone}
        </p>
      ) : null}
      <div className="mt-3 flex gap-2">
        <button
          ref={acceptRef}
          type="button"
          onClick={handleAccept}
          className="flex-1 rounded-xl bg-[var(--color-brand-forest)] px-3 py-1.5 text-[12px] font-semibold text-on-brand transition-colors hover:bg-[var(--color-brand-forest-strong)]"
        >
          {t.accept}
        </button>
        <button
          type="button"
          onClick={handleDecline}
          className="flex-1 rounded-xl border border-[var(--color-border-soft)] px-3 py-1.5 text-[12px] font-medium text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)]"
        >
          {t.decline}
        </button>
      </div>
    </section>
  );
};

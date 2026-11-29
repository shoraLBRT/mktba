import { useId } from 'react';
import { openConsentSettings } from '../analytics/metrika';
import { useLocale } from '../localization/hooks';

const sectionTitleClass = 'm-0 text-lg font-semibold text-[var(--color-ink-strong)]';
const textClass = 'mb-0 mt-3 text-base leading-7 text-[var(--color-ink-muted)]';

/**
 * The privacy policy (N-12, #154): what the site keeps in the browser, what the statistics collect
 * (only with consent), what feedback and accounts store, and the button that reopens the consent
 * choice. The text lives in `pages.json` (`privacyPage`): a draft listing what the code does, for
 * the owner to rewrite.
 */
const PrivacyPage = () => {
  const t = useLocale().privacyPage;
  const settingsTitleId = useId();

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6 sm:py-12" data-testid="privacy-page">
      <h1 className="m-0 text-[28px] font-bold tracking-[-0.02em] text-[var(--color-ink-strong)]">{t.title}</h1>
      <p className={textClass}>{t.intro}</p>

      {t.sections.map((section) => (
        <section key={section.heading} className="mt-8">
          <h2 className={sectionTitleClass}>{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className={textClass}>
              {paragraph}
            </p>
          ))}
          {section.items.length > 0 ? (
            <ul className="mb-0 mt-3 list-disc space-y-1 ps-6 text-base leading-7 text-[var(--color-ink-muted)]">
              {section.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}

      <section aria-labelledby={settingsTitleId} className="mt-8 rounded-2xl border border-[var(--color-border-soft)] bg-surface p-5">
        <h2 id={settingsTitleId} className={sectionTitleClass}>
          {t.settingsTitle}
        </h2>
        <p className={textClass}>{t.settingsText}</p>
        <button
          type="button"
          onClick={openConsentSettings}
          className="mt-4 rounded-xl border border-[var(--color-brand-forest)] bg-[var(--color-brand-forest)] px-4 py-2 text-sm font-medium text-on-brand hover:bg-[var(--color-brand-forest-strong)]"
        >
          {t.settingsButton}
        </button>
      </section>
    </div>
  );
};

export default PrivacyPage;

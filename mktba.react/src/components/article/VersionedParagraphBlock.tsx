import { BookOpen, Columns2, Info } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { getSchoolPalette, type SchoolPaletteKey } from '../mazhab/schoolPalette';
import { directionOf, tabKeyStep } from '../../shared/tabKeys';

/** One switchable opinion inside a paragraph slot. */
export type OpinionTab = {
  /** The opinion's schools in full, for the accessible name. */
  label: string;
  /** What the tab shows: a chip per school with its short name in its colour, joined into one tab. */
  chips: OpinionTabChip[];
  /** Caption above the opinion's text while its tab is active. */
  heading: string;
  paletteKey: SchoolPaletteKey;
  /** The opinion belongs to the reader's chosen mazhab. */
  isReaderSchool: boolean;
  /** About the scholar when the opinion is one scholar's (M-08, #116): a note and the article about them. */
  scholar?: ScholarNote | null;
};

export type OpinionTabChip = {
  text: string;
  paletteKey: SchoolPaletteKey;
  isReaderSchool: boolean;
};

export type ScholarNote = {
  description: string | null;
  article: { title: string; href: string } | null;
};

type VersionedParagraphBlockProps = {
  activeIndex: number;
  tabs: OpinionTab[];
  onSelect: (index: number) => void;
  /** Shown above the text, e.g. when the reader's mazhab has no opinion of its own here. */
  note?: string | null;
  /**
   * One panel per tab, in the same order. Every panel is rendered, also on the server, so the
   * page HTML carries the text of every opinion; only the active one is visible — or every one,
   * side by side, while the reader compares them (R-02, #137).
   */
  panels: ReactNode[];
};

/**
 * The tab's accessible name: the short names on screen first, so that a reader can ask for the tab
 * by what they see (WCAG 2.5.3), then the schools in full.
 */
const tabName = (tab: OpinionTab, readerSchool: string): string => {
  const shown = tab.chips.map((chip) => chip.text).join(' ');
  return `${shown === tab.label ? shown : `${shown}, ${tab.label}`}${tab.isReaderSchool ? readerSchool : ''}`;
};

export const VersionedParagraphBlock = ({
  activeIndex,
  tabs,
  onSelect,
  note,
  panels,
}: VersionedParagraphBlockProps) => {
  const locale = useLocale();
  const t = locale.versionedParagraph;
  const idPrefix = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabId = (index: number) => `${idPrefix}-tab-${index}`;
  const panelId = (index: number) => `${idPrefix}-panel-${index}`;

  // The tabs sit under the text, so a text of another height moves them: the page follows only when
  // the tab just used would leave the screen.
  const switchedByReader = useRef(false);
  useEffect(() => {
    if (!switchedByReader.current) return;
    switchedByReader.current = false;
    tabRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  }, [activeIndex]);

  const selectTab = (index: number) => {
    switchedByReader.current = index !== activeIndex;
    onSelect(index);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = tabKeyStep(event.key, directionOf(event.currentTarget));
    if (!step) return;
    event.preventDefault();
    const nextIndex = step(index, tabs.length);
    selectTab(nextIndex);
    tabRefs.current[nextIndex]?.focus();
  };

  // R-02 (#137): the compare mode starts off, so the server HTML and the first render are the tabs.
  const [comparing, setComparing] = useState(false);
  const activeTab = tabs[activeIndex] ?? tabs[0];
  const palette = getSchoolPalette(comparing ? 'neutral' : (activeTab?.paletteKey ?? 'neutral'));

  const caption = (tab: OpinionTab | undefined, accent: string) => (
    <>
      <div className="mb-2 flex items-start gap-1.5">
        <BookOpen size={15} aria-hidden="true" className="mt-0.5 shrink-0" style={{ color: accent }} />
        <span className="text-[12.5px] font-semibold leading-5" style={{ color: accent }}>
          {tab?.heading}
        </span>
      </div>

      {tab?.scholar ? (
        <p className="mb-2 text-[12px] leading-5 text-[var(--color-ink-muted)]" data-scholar-note="">
          {tab.scholar.description}
          {tab.scholar.description && tab.scholar.article ? ' ' : null}
          {tab.scholar.article ? (
            <Link to={tab.scholar.article.href} className="underline underline-offset-2 hover:text-[var(--color-ink-strong)]">
              {formatMessage(t.scholarArticle, { title: tab.scholar.article.title })}
            </Link>
          ) : null}
        </p>
      ) : null}
    </>
  );

  return (
    <section
      data-print-block=""
      data-comparing={comparing ? '' : undefined}
      className="my-4 flow-root min-w-0 rounded-2xl border transition-colors duration-200"
      style={{ backgroundColor: palette.bg, borderColor: palette.border }}
    >
      {comparing ? (
        // Every opinion in its own card: two columns once the block itself is wide enough, else one under another.
        <div className="@container px-3 pt-3 pb-1">
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2" data-testid="opinion-compare">
            {panels.map((panel, index) => {
              const tab = tabs[index];
              const cardPalette = getSchoolPalette(tab?.paletteKey ?? 'neutral');
              return (
                <div
                  key={index}
                  role="group"
                  aria-label={tab ? `${tab.label}${tab.isReaderSchool ? t.readerSchool : ''}` : undefined}
                  data-reader-school={tab?.isReaderSchool ? '' : undefined}
                  className="min-w-0 rounded-xl border px-3 pt-2.5 pb-2"
                  style={{
                    backgroundColor: cardPalette.bg,
                    borderColor: tab?.isReaderSchool ? cardPalette.accent : cardPalette.border,
                  }}
                >
                  {caption(tab, cardPalette.accent)}
                  <div className="text-[14.5px] leading-7 text-[var(--color-ink-strong)]">{panel}</div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="px-4 pt-3 pb-2">
          {caption(activeTab, palette.accent)}

          {note ? (
            <p className="mb-2 flex items-start gap-1.5 text-[12px] leading-5 text-[var(--color-ink-muted)]">
              <Info size={13} aria-hidden="true" className="mt-[3px] shrink-0" />
              <span>{note}</span>
            </p>
          ) : null}

          <div className="text-[14.5px] leading-7 text-[var(--color-ink-strong)]">
            {panels.map((panel, index) => (
              <div
                key={index}
                id={panelId(index)}
                role="tabpanel"
                aria-labelledby={tabId(index)}
                hidden={index !== activeIndex}
              >
                {panel}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 pt-1 print:hidden">
        <button
          type="button"
          aria-pressed={comparing}
          onClick={() => setComparing((value) => !value)}
          className="flex min-h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[11.5px] font-semibold transition-colors"
          style={{
            backgroundColor: comparing ? palette.accent : 'var(--color-surface)',
            color: comparing ? 'var(--color-surface)' : palette.accent,
            borderColor: comparing ? palette.accent : palette.border,
          }}
        >
          <Columns2 size={12} aria-hidden="true" />
          {t.compare}
        </button>
        <div hidden={comparing} className="ms-auto flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-[11.5px] text-[var(--color-ink-muted)]">{t.versions}</span>
          <div role="tablist" aria-label={t.versions} className="flex min-w-0 flex-wrap justify-end gap-1.5">
            {tabs.map((tab, index) => {
              const isActive = index === activeIndex;

              return (
                <button
                  key={index}
                  ref={(element) => {
                    tabRefs.current[index] = element;
                  }}
                  id={tabId(index)}
                  type="button"
                  role="tab"
                  aria-label={tabName(tab, t.readerSchool)}
                  aria-selected={isActive}
                  aria-controls={panelId(index)}
                  tabIndex={isActive ? 0 : -1}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  onClick={() => selectTab(index)}
                  className="flex min-h-6 min-w-0 scroll-mt-24 scroll-mb-20 rounded-md text-[11.5px] font-semibold md:scroll-mb-4"
                >
                  {tab.chips.map((chip, chipIndex) => {
                    const chipPalette = getSchoolPalette(chip.paletteKey);
                    return (
                      <Fragment key={chipIndex}>
                        {/* Not drawn in a flex row: it keeps the short names apart as words, as in the tab's name. */}
                        {chipIndex > 0 ? ' ' : null}
                        <span
                          className="relative flex items-center border px-2 transition-colors not-first:-ms-px first:rounded-s-md last:rounded-e-md"
                          style={{
                            backgroundColor: isActive ? chipPalette.accent : 'var(--color-surface)',
                            color: isActive ? 'var(--color-surface)' : chipPalette.accent,
                            borderColor: isActive ? chipPalette.accent : chipPalette.border,
                          }}
                        >
                          {chip.text}
                          {chip.isReaderSchool ? (
                            // In the chip's padding: the reader's mazhab is known only after hydration and must not move the row.
                            <span
                              aria-hidden="true"
                              data-reader-school=""
                              className="absolute inset-e-0.5 top-0.5 h-[5px] w-[5px] rounded-full bg-current"
                            />
                          ) : null}
                        </span>
                      </Fragment>
                    );
                  })}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};

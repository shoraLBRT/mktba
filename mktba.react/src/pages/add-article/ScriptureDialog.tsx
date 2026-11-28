import { useEffect, useId, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { BookOpen, X } from 'lucide-react';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { searchSources } from '../../services/sourceService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import { sourceLabel } from '../../shared/articleSources';
import { SCRIPTURE_KINDS } from '../../shared/scriptureQuote';
import type { SourceDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';
import { Textarea } from '../../shared/ui/Textarea';
import { createCitation } from './draftHelpers';
import { emptyScripture, scriptureToMarkdown, type ScriptureData } from './scriptureMarkdown';
import type { CitationDraft } from './types';

type ScriptureDialogProps = {
  /** The block at the caret when the button was pressed; null makes a new one. */
  initial: ScriptureData | null;
  /**
   * The block's Markdown, to insert (or to put in place of the block it was opened with), and the
   * directory entry it cites, which the page adds to the opinion's sources (M-07).
   */
  onApply: (markdown: string, citation: CitationDraft | null) => void;
  onClose: () => void;
};

const LOCATOR_MAX_LENGTH = 200;
/** The Arabic field is typed right to left, in the Arabic face. */
const ARABIC_FIELD = { lang: 'ar', dir: 'rtl' } as const;

const iconButton =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)]';
const labelClass = 'block text-sm font-semibold text-[var(--color-ink-strong)]';
const hintClass = 'm-0 text-xs text-[var(--color-ink-subtle)]';

/** The visible reference of a directory entry and a place in it: «Коран, 112:1». */
const referenceOf = (source: SourceDto, locator: string) => [sourceLabel(source), locator.trim()].filter(Boolean).join(', ');

/**
 * Makes or changes an ayah or hadith block (E-08, #144): the kind, the Arabic text, its translation
 * and the reference to the source. An entry picked from the shared directory (M-07) writes the
 * reference and is cited by the opinion, so it is listed under «Источники» at the article's foot.
 * The result is the marked blockquote of `shared/scriptureQuote.ts`.
 */
export const ScriptureDialog = ({ initial, onApply, onClose }: ScriptureDialogProps) => {
  const t = useLocale().addArticleEditor.richText.scriptureDialog;
  const titleId = useId();
  const hintId = useId();
  const arabicId = useId();
  const arabicHintId = useId();
  const translationId = useId();
  const translationHintId = useId();
  const referenceId = useId();
  const referenceHintId = useId();
  const errorId = useId();
  const [data, setData] = useState<ScriptureData>(() => initial ?? emptyScripture());
  const [isSearching, setIsSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<SourceDto | null>(null);
  const [locator, setLocator] = useState('');
  const [showError, setShowError] = useState(false);
  const missingArabic = !data.arabic.trim();

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const searchQuery = useQuery({
    queryKey: ['sources', 'search', query.trim()],
    queryFn: () => searchSources(query),
    enabled: isSearching,
    placeholderData: keepPreviousData,
  });

  const update = (patch: Partial<ScriptureData>) => setData((current) => ({ ...current, ...patch }));

  const pick = (source: SourceDto) => {
    setPicked(source);
    setIsSearching(false);
    update({ reference: referenceOf(source, locator) });
  };

  const changeLocator = (value: string) => {
    setLocator(value);
    if (picked) update({ reference: referenceOf(picked, value) });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(20,20,18,0.35)] p-4 backdrop-blur-sm">
      <Card role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={hintId} className="flex max-h-full w-full max-w-2xl flex-col">
        <form
          noValidate
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (missingArabic) {
              setShowError(true);
              return;
            }
            onApply(scriptureToMarkdown(data), picked ? createCitation(picked, locator.trim()) : null);
          }}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border-soft)] px-6 py-5">
            <h2 id={titleId} className="m-0 text-xl font-semibold text-[var(--color-ink-strong)]">{initial ? t.editTitle : t.title}</h2>
            <button type="button" onClick={onClose} aria-label={t.cancel} className={iconButton}>
              <X size={18} />
            </button>
          </div>

          <div className="min-h-0 space-y-4 overflow-auto px-6 py-5">
            <p id={hintId} className={hintClass}>{t.hint}</p>

            <fieldset className="m-0 border-0 p-0">
              <legend className={labelClass}>{t.kindLabel}</legend>
              <div className="mt-2 flex gap-4">
                {SCRIPTURE_KINDS.map((kind) => (
                  <label key={kind} className="flex items-center gap-2 text-sm text-[var(--color-ink-default)]">
                    <input
                      type="radio"
                      name="scripture-kind"
                      value={kind}
                      checked={data.kind === kind}
                      onChange={() => update({ kind })}
                      className="accent-[var(--color-brand-forest)]"
                    />
                    {t.kinds[kind]}
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="space-y-1">
              <label htmlFor={arabicId} className={labelClass}>{t.arabicLabel}</label>
              <Textarea
                id={arabicId}
                {...ARABIC_FIELD}
                rows={3}
                autoFocus
                required
                value={data.arabic}
                aria-invalid={showError && missingArabic}
                aria-describedby={showError && missingArabic ? `${arabicHintId} ${errorId}` : arabicHintId}
                className="font-[family-name:var(--font-arabic)] text-xl leading-loose"
                onChange={(event) => update({ arabic: event.target.value })}
              />
              <p id={arabicHintId} className={hintClass}>{t.arabicHint}</p>
              {showError && missingArabic ? (
                <p id={errorId} role="alert" className="m-0 text-xs text-red-600">{t.required}</p>
              ) : null}
            </div>

            <div className="space-y-1">
              <label htmlFor={translationId} className={labelClass}>{t.translationLabel}</label>
              <Textarea
                id={translationId}
                rows={3}
                value={data.translation}
                aria-describedby={translationHintId}
                onChange={(event) => update({ translation: event.target.value })}
              />
              <p id={translationHintId} className={hintClass}>{t.translationHint}</p>
            </div>

            <div className="space-y-2">
              <label htmlFor={referenceId} className={labelClass}>{t.referenceLabel}</label>
              <Input
                id={referenceId}
                type="text"
                value={data.reference}
                placeholder={t.referencePlaceholder}
                aria-describedby={referenceHintId}
                onChange={(event) => update({ reference: event.target.value })}
              />
              <p id={referenceHintId} className={hintClass}>{t.referenceHint}</p>

              {picked ? (
                <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--color-ink-default)]">
                  <BookOpen size={14} aria-hidden="true" className="shrink-0 text-[var(--color-ink-subtle)]" />
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{formatMessage(t.cataloguePicked, { title: sourceLabel(picked) })}</span>
                  <Input
                    type="text"
                    value={locator}
                    maxLength={LOCATOR_MAX_LENGTH}
                    aria-label={t.locatorLabel}
                    placeholder={t.locatorPlaceholder}
                    className="w-40 rounded-lg px-2 py-1 text-xs"
                    onChange={(event) => changeLocator(event.target.value)}
                  />
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={formatMessage(t.catalogueRemove, { title: picked.title })}
                    onClick={() => setPicked(null)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <Button type="button" className="gap-1 px-2 py-1 text-xs" aria-expanded={isSearching} onClick={() => setIsSearching((current) => !current)}>
                  <BookOpen size={12} aria-hidden="true" />
                  {t.catalogueSearch}
                </Button>
              )}

              {isSearching && !picked ? (
                <div className="space-y-2 rounded-xl border border-[var(--color-border-soft)] bg-surface p-2" data-testid="scripture-source-picker">
                  <Input
                    type="search"
                    value={query}
                    aria-label={t.catalogueSearch}
                    placeholder={t.catalogueSearchPlaceholder}
                    className="rounded-lg px-2 py-1 text-xs"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {searchQuery.isError ? <p className="m-0 text-xs text-red-600" role="alert">{extractApiErrorMessage(searchQuery.error)}</p> : null}
                  {searchQuery.data?.length === 0 ? <p className={hintClass}>{t.catalogueNoResults}</p> : null}
                  {searchQuery.data?.length ? (
                    <ul className="m-0 max-h-40 list-none space-y-0.5 overflow-y-auto p-0" aria-label={t.catalogueResults}>
                      {searchQuery.data.map((source) => (
                        <li key={source.id}>
                          <button
                            type="button"
                            className="w-full rounded-lg px-2 py-1 text-start text-xs text-[var(--color-ink-default)] hover:bg-[var(--color-brand-forest-soft)]"
                            onClick={() => pick(source)}
                          >
                            {sourceLabel(source)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--color-border-soft)] px-6 py-4">
            <Button type="button" onClick={onClose}>{t.cancel}</Button>
            <Button type="submit" variant="primary">{initial ? t.save : t.insert}</Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

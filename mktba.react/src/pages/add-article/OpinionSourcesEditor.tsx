import { useRef, useState, type KeyboardEvent } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, BookOpen, Check, Plus, X } from 'lucide-react';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { createSource, searchSources } from '../../services/sourceService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import { sourceLabel } from '../../shared/articleSources';
import { cn } from '../../shared/lib/cn';
import type { SourceDto, SourceKind, SourceWriteDto } from '../../shared/types/ApiTypes';
import { Input } from '../../shared/ui/Input';
import { createCitation } from './draftHelpers';
import type { CitationDraft } from './types';

type OpinionSourcesEditorProps = {
  /** The citations of one opinion, in order. */
  citations: CitationDraft[];
  disabled: boolean;
  onChange: (citations: CitationDraft[]) => void;
};

const SOURCE_KINDS: SourceKind[] = ['Book', 'HadithCollection', 'Quran', 'Other'];
const LOCATOR_MAX_LENGTH = 200;
const emptyDraft: SourceWriteDto = { kind: 'Book', title: '', author: '', details: '', url: '' };

const smallInputClass = 'rounded-lg px-2 py-1 text-[12px]';
const textButtonClass =
  'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[var(--color-brand-forest)] hover:bg-[var(--color-brand-forest-soft)] disabled:opacity-40';

const iconButtonClass =
  'rounded-lg p-1 text-[var(--color-ink-muted)] hover:bg-surface hover:text-[var(--color-ink-strong)] disabled:opacity-30';

/** The citation at `index` moved by `step` places (−1 up, +1 down); the list is kept as is at its ends. */
const moveCitation = (citations: CitationDraft[], index: number, step: -1 | 1): CitationDraft[] => {
  const target = index + step;
  if (target < 0 || target >= citations.length) {
    return citations;
  }
  const next = [...citations];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
};

/**
 * The sources one opinion cites (M-07, E-09): the attached ones with their locators, in the order
 * the reader sees their footnote markers (moved up and down here), and a panel that attaches an
 * entry of the shared directory or adds a new entry to it. In the panel the arrow keys move
 * between the search field and the results, Escape closes it, a kind narrows the search, and an
 * entry the opinion already cites is marked (it can still be cited again, at another place).
 */
export const OpinionSourcesEditor = ({ citations, disabled, onChange }: OpinionSourcesEditorProps) => {
  const t = useLocale().addArticleEditor.sources;
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SourceKind | ''>('');
  const [isCreating, setIsCreating] = useState(false);
  const [draft, setDraft] = useState<SourceWriteDto>(emptyDraft);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLUListElement>(null);

  const searchQuery = useQuery({
    queryKey: ['sources', 'search', query.trim(), kind],
    queryFn: () => searchSources(query, undefined, kind || undefined),
    enabled: isOpen,
    placeholderData: keepPreviousData,
  });

  const attach = (source: SourceDto) => onChange([...citations, createCitation(source)]);
  const citedIds = new Set(citations.map((citation) => citation.source.id));

  /** The result buttons, in order, for the arrow keys. */
  const resultButtons = () => [...(resultsRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];

  const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      toggleRef.current?.focus();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
      return;
    }
    const buttons = resultButtons();
    const target = event.target as HTMLElement;
    const index = buttons.indexOf(target as HTMLButtonElement);
    if (target === searchRef.current) {
      if (event.key === 'ArrowDown' && buttons.length > 0) {
        event.preventDefault();
        buttons[0].focus();
      }
      return;
    }
    if (index < 0) {
      return;
    }
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? index + 1 : index - 1;
    if (next < 0) {
      searchRef.current?.focus();
    } else {
      buttons[Math.min(next, buttons.length - 1)].focus();
    }
  };

  const createMutation = useMutation({
    mutationFn: createSource,
    onSuccess: (created) => {
      attach(created);
      setDraft(emptyDraft);
      setIsCreating(false);
      void queryClient.invalidateQueries({ queryKey: ['sources'] });
    },
  });

  const updateDraft = (patch: Partial<SourceWriteDto>) => {
    createMutation.reset();
    setDraft((current) => ({ ...current, ...patch }));
  };

  return (
    <div className="mt-2" data-testid="opinion-sources">
      {citations.length > 0 && (
        <ul className="m-0 mb-1 list-none space-y-1 p-0" aria-label={t.title}>
          {citations.map((citation, index) => (
            <li key={citation.localId} className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--color-ink-default)]">
              <BookOpen size={12} aria-hidden="true" className="shrink-0 text-[var(--color-ink-subtle)]" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{sourceLabel(citation.source)}</span>
              {citations.length > 1 && (
                <span className="inline-flex">
                  <button
                    type="button"
                    disabled={disabled || index === 0}
                    aria-label={formatMessage(t.moveUp, { title: citation.source.title })}
                    title={formatMessage(t.moveUp, { title: citation.source.title })}
                    className={iconButtonClass}
                    onClick={() => onChange(moveCitation(citations, index, -1))}
                  >
                    <ArrowUp size={12} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || index === citations.length - 1}
                    aria-label={formatMessage(t.moveDown, { title: citation.source.title })}
                    title={formatMessage(t.moveDown, { title: citation.source.title })}
                    className={iconButtonClass}
                    onClick={() => onChange(moveCitation(citations, index, 1))}
                  >
                    <ArrowDown size={12} aria-hidden="true" />
                  </button>
                </span>
              )}
              <Input
                value={citation.locator}
                disabled={disabled}
                maxLength={LOCATOR_MAX_LENGTH}
                aria-label={formatMessage(t.locatorLabel, { title: citation.source.title })}
                placeholder={t.locatorPlaceholder}
                className={`w-40 ${smallInputClass}`}
                onChange={(event) =>
                  onChange(citations.map((c) => (c.localId === citation.localId ? { ...c, locator: event.target.value } : c)))
                }
              />
              <button
                type="button"
                disabled={disabled}
                aria-label={formatMessage(t.remove, { title: citation.source.title })}
                title={formatMessage(t.remove, { title: citation.source.title })}
                className="rounded-lg p-1 text-[var(--color-ink-muted)] hover:bg-surface hover:text-red-600 disabled:opacity-30"
                onClick={() => onChange(citations.filter((c) => c.localId !== citation.localId))}
              >
                <X size={12} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <button
        ref={toggleRef}
        type="button"
        disabled={disabled}
        aria-expanded={isOpen}
        // Like the block's own toolbar, the button stays out of the way until the block is used.
        className={cn(
          textButtonClass,
          citations.length === 0 && !isOpen &&
            'opacity-0 transition-opacity focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100',
        )}
        onClick={() => setIsOpen((current) => !current)}
      >
        <Plus size={11} aria-hidden="true" />
        {t.add}
      </button>

      {isOpen && (
        <div
          className="mt-1 space-y-2 rounded-xl border border-[var(--color-border-soft)] bg-surface p-2"
          data-testid="source-picker"
          onKeyDown={onPanelKeyDown}
        >
          <div className="flex flex-wrap gap-1.5">
            <Input
              ref={searchRef}
              type="search"
              value={query}
              disabled={disabled}
              aria-label={t.searchLabel}
              placeholder={t.searchPlaceholder}
              className={`min-w-0 flex-1 ${smallInputClass}`}
              onChange={(event) => setQuery(event.target.value)}
            />
            <select
              value={kind}
              disabled={disabled}
              aria-label={t.kindFilterLabel}
              className="rounded-lg border border-[var(--color-border-soft)] bg-surface px-2 py-1 text-[12px]"
              onChange={(event) => setKind(event.target.value as SourceKind | '')}
            >
              <option value="">{t.kindFilterAll}</option>
              {SOURCE_KINDS.map((option) => (
                <option key={option} value={option}>{t.kinds[option]}</option>
              ))}
            </select>
          </div>

          {searchQuery.isError && <p className="m-0 text-[11px] text-red-600" role="alert">{extractApiErrorMessage(searchQuery.error)}</p>}
          {searchQuery.data && searchQuery.data.length === 0 && (
            <p className="m-0 text-[11px] text-[var(--color-ink-subtle)]">{t.noResults}</p>
          )}
          {searchQuery.data && searchQuery.data.length > 0 && (
            <ul ref={resultsRef} className="m-0 max-h-48 list-none space-y-0.5 overflow-y-auto p-0" aria-label={t.resultsLabel}>
              {searchQuery.data.map((source) => {
                const isCited = citedIds.has(source.id);
                return (
                  <li key={source.id}>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={isCited ? formatMessage(t.alreadyCitedLabel, { title: sourceLabel(source) }) : undefined}
                      className="flex w-full items-baseline justify-between gap-2 rounded-lg px-2 py-1 text-start text-[12px] hover:bg-[var(--color-brand-forest-soft)] focus-visible:bg-[var(--color-brand-forest-soft)] disabled:opacity-40"
                      onClick={() => attach(source)}
                    >
                      <span className="min-w-0 [overflow-wrap:anywhere]">{sourceLabel(source)}</span>
                      <span className="inline-flex shrink-0 items-center gap-1 text-[10px] text-[var(--color-ink-muted)]">
                        {isCited && (
                          <span className="inline-flex items-center gap-0.5 font-semibold text-[var(--color-brand-forest)]" data-testid="source-already-cited">
                            <Check size={10} aria-hidden="true" />
                            {t.alreadyCited}
                          </span>
                        )}
                        {t.kinds[source.kind]}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          <button
            type="button"
            disabled={disabled}
            aria-expanded={isCreating}
            className={textButtonClass}
            onClick={() => setIsCreating((current) => !current)}
          >
            {t.createToggle}
          </button>

          {isCreating && (
            <div className="grid gap-1.5 sm:grid-cols-2" data-testid="source-create-form">
              <select
                value={draft.kind}
                disabled={disabled}
                aria-label={t.kindLabel}
                className="rounded-lg border border-[var(--color-border-soft)] bg-surface px-2 py-1 text-[12px]"
                onChange={(event) => updateDraft({ kind: event.target.value as SourceKind })}
              >
                {SOURCE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>{t.kinds[kind]}</option>
                ))}
              </select>
              <Input
                value={draft.title}
                disabled={disabled}
                maxLength={300}
                aria-label={t.titleLabel}
                placeholder={t.titleLabel}
                className={smallInputClass}
                onChange={(event) => updateDraft({ title: event.target.value })}
              />
              <Input
                value={draft.author ?? ''}
                disabled={disabled}
                maxLength={200}
                aria-label={t.authorLabel}
                placeholder={t.authorLabel}
                className={smallInputClass}
                onChange={(event) => updateDraft({ author: event.target.value })}
              />
              <Input
                value={draft.details ?? ''}
                disabled={disabled}
                maxLength={500}
                aria-label={t.detailsLabel}
                placeholder={t.detailsPlaceholder}
                className={smallInputClass}
                onChange={(event) => updateDraft({ details: event.target.value })}
              />
              <Input
                type="url"
                value={draft.url ?? ''}
                disabled={disabled}
                maxLength={2048}
                aria-label={t.urlLabel}
                placeholder={t.urlPlaceholder}
                className={`sm:col-span-2 ${smallInputClass}`}
                onChange={(event) => updateDraft({ url: event.target.value })}
              />
              {createMutation.isError && (
                <p className="m-0 text-[11px] text-red-600 sm:col-span-2" role="alert">{extractApiErrorMessage(createMutation.error)}</p>
              )}
              <button
                type="button"
                disabled={disabled || createMutation.isPending || !draft.title.trim()}
                className="justify-self-start rounded-lg bg-[var(--color-brand-forest)] px-3 py-1 text-[12px] font-semibold text-on-brand disabled:opacity-40"
                onClick={() => createMutation.mutate(draft)}
              >
                {t.createSubmit}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

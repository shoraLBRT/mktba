import { useState, type ReactNode } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { NoticeBanner } from '../../components/admin/NoticeBanner';
import { useNotice } from '../../components/admin/useNotice';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { createSource, deleteSource, searchSources, updateSource } from '../../services/sourceService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import type { SourceDto, SourceKind, SourceWriteDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';

const SOURCE_KINDS: SourceKind[] = ['Book', 'HadithCollection', 'Quran', 'Other'];
/** The API's most entries in one answer (`SourceService.MaxLimit`). */
const PAGE_LIMIT = 50;
const selectClass = 'mt-1 h-9 w-full rounded-lg border border-[var(--color-border-soft)] bg-surface px-2 text-sm';
const labelClass = 'min-w-40 flex-1 text-xs text-[var(--color-ink-muted)]';

const toWrite = (source: SourceDto): SourceWriteDto => ({
  kind: source.kind,
  title: source.title,
  author: source.author ?? '',
  details: source.details ?? '',
  url: source.url ?? '',
});

const EMPTY_SOURCE: SourceWriteDto = { kind: 'Book', title: '', author: '', details: '', url: '' };

type SourceFormProps = {
  label: string;
  initial: SourceWriteDto;
  busy: boolean;
  submitLabel: string;
  onSubmit: (payload: SourceWriteDto) => void;
  /** More buttons after the submit one. */
  children?: ReactNode;
};

/** The fields of an entry as a form: a row of the list, or the form that adds one (A-05, #148). */
const SourceForm = ({ label, initial, busy, submitLabel, onSubmit, children }: SourceFormProps) => {
  const locale = useLocale();
  const t = locale.sourceDirectory;
  const kinds = locale.addArticleEditor.sources.kinds;
  const [draft, setDraft] = useState<SourceWriteDto>(initial);
  const changed = (Object.keys(initial) as (keyof SourceWriteDto)[]).some((key) => (draft[key] ?? '') !== (initial[key] ?? ''));
  const update = (patch: Partial<SourceWriteDto>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <form
      className="grid gap-2 sm:grid-cols-2"
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(draft);
      }}
    >
      <label className={labelClass}>
        {t.kindLabel}
        <select value={draft.kind} className={selectClass} onChange={(event) => update({ kind: event.target.value as SourceKind })}>
          {SOURCE_KINDS.map((kind) => <option key={kind} value={kind}>{kinds[kind]}</option>)}
        </select>
      </label>
      <label className={labelClass}>
        {t.titleLabel}
        <Input value={draft.title} maxLength={300} required className="mt-1" onChange={(event) => update({ title: event.target.value })} />
      </label>
      <label className={labelClass}>
        {t.authorLabel}
        <Input value={draft.author ?? ''} maxLength={200} className="mt-1" onChange={(event) => update({ author: event.target.value })} />
      </label>
      <label className={labelClass}>
        {t.detailsLabel}
        <Input value={draft.details ?? ''} maxLength={500} className="mt-1" onChange={(event) => update({ details: event.target.value })} />
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        {t.urlLabel}
        <Input type="url" value={draft.url ?? ''} maxLength={2048} className="mt-1" onChange={(event) => update({ url: event.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={busy || !changed || !draft.title.trim()}>{submitLabel}</Button>
        {children}
      </div>
    </form>
  );
};

type SourceRowProps = {
  source: SourceDto;
  busy: boolean;
  onSave: (source: SourceDto, payload: SourceWriteDto) => void;
  onDelete: (source: SourceDto) => void;
};

/** One directory entry: its fields as a form, saved or deleted. */
const SourceRow = ({ source, busy, onSave, onDelete }: SourceRowProps) => {
  const t = useLocale().sourceDirectory;

  return (
    <li className="py-4" data-testid={`source-row-${source.id}`}>
      <SourceForm
        label={formatMessage(t.rowLabel, { title: source.title })}
        initial={toWrite(source)}
        busy={busy}
        submitLabel={t.save}
        onSubmit={(payload) => onSave(source, payload)}
      >
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm(formatMessage(t.deleteConfirm, { title: source.title }))) {
              onDelete(source);
            }
          }}
        >
          {t.delete}
        </Button>
      </SourceForm>
    </li>
  );
};

/**
 * `/admin/directories/sources` (E-09, #145; under «Справочники» since A-05, #148): the shared
 * directory of sources, searched by title or author and narrowed by kind; an entry is added (as
 * authors do from the editor's picker), edited (every article citing it shows the change) or
 * deleted. A cited entry is not deleted — the API refuses with `source_in_use`, shown as the notice.
 * Admins only, as in the API.
 */
const AdminSourcesPage = () => {
  const locale = useLocale();
  const t = locale.sourceDirectory;
  const kinds = locale.addArticleEditor.sources.kinds;
  const queryClient = useQueryClient();
  const { notice, showNotice, clearNotice } = useNotice();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SourceKind | ''>('');
  const sourcesQuery = useQuery({
    queryKey: ['sources', 'admin', query.trim(), kind],
    queryFn: () => searchSources(query, PAGE_LIMIT, kind || undefined),
    placeholderData: keepPreviousData,
  });
  const sources = sourcesQuery.data ?? [];

  const settle = () => queryClient.invalidateQueries({ queryKey: ['sources'] });
  const saveMutation = useMutation({
    mutationFn: ({ source, payload }: { source: SourceDto; payload: SourceWriteDto }) => updateSource(source.id, payload),
    onSuccess: (saved) => showNotice('success', formatMessage(t.saved, { title: saved.title })),
    onError: (error) => showNotice('error', extractApiErrorMessage(error)),
    onSettled: settle,
  });
  const deleteMutation = useMutation({
    mutationFn: (source: SourceDto) => deleteSource(source.id),
    onSuccess: (_, source) => showNotice('success', formatMessage(t.deleted, { title: source.title })),
    onError: (error) => showNotice('error', extractApiErrorMessage(error)),
    onSettled: settle,
  });
  // The create form starts again empty after each addition.
  const [createKey, setCreateKey] = useState(0);
  const createMutation = useMutation({
    mutationFn: (payload: SourceWriteDto) => createSource(payload),
    onSuccess: (created) => {
      setCreateKey((key) => key + 1);
      showNotice('success', formatMessage(t.created, { title: created.title }));
    },
    onError: (error) => showNotice('error', extractApiErrorMessage(error)),
    onSettled: settle,
  });
  const busy = saveMutation.isPending || deleteMutation.isPending || createMutation.isPending;

  return (
    <div className="space-y-4">
      <NoticeBanner notice={notice} onClose={clearNotice} />
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
      </div>
      <Card className="p-6">
        <h2 className="m-0 mb-3 text-base font-semibold text-[var(--color-ink-strong)]">{t.createTitle}</h2>
        <SourceForm
          key={createKey}
          label={t.createTitle}
          initial={EMPTY_SOURCE}
          busy={busy}
          submitLabel={t.create}
          onSubmit={(payload) => createMutation.mutate(payload)}
        />
      </Card>
      <Card className="p-6">
        <div className="flex flex-wrap items-end gap-2">
          <label className={labelClass}>
            {t.searchLabel}
            <Input type="search" value={query} placeholder={t.searchPlaceholder} className="mt-1" onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="min-w-40 text-xs text-[var(--color-ink-muted)]">
            {t.kindFilterLabel}
            <select value={kind} className={selectClass} onChange={(event) => setKind(event.target.value as SourceKind | '')}>
              <option value="">{t.kindFilterAll}</option>
              {SOURCE_KINDS.map((option) => <option key={option} value={option}>{kinds[option]}</option>)}
            </select>
          </label>
        </div>
        {sourcesQuery.isPending && <p className="mb-0 mt-4 text-sm text-[var(--color-ink-muted)]">{locale.common.loading}</p>}
        {sourcesQuery.isError && (
          <p className="mb-0 mt-4 text-sm text-red-600" role="alert">{extractApiErrorMessage(sourcesQuery.error)}</p>
        )}
        {sourcesQuery.isSuccess && sources.length === 0 && <p className="mb-0 mt-4 text-sm text-[var(--color-ink-muted)]">{t.empty}</p>}
        {sources.length > 0 && (
          <ul className="m-0 mt-2 list-none divide-y divide-[var(--color-border-soft)] p-0" aria-label={t.listLabel}>
            {sources.map((source) => (
              <SourceRow
                // A save reloads the list: the row starts again from the saved values.
                key={`${source.id} ${source.kind} ${source.title} ${source.author ?? ''} ${source.details ?? ''} ${source.url ?? ''}`}
                source={source}
                busy={busy}
                onSave={(target, payload) => saveMutation.mutate({ source: target, payload })}
                onDelete={(target) => deleteMutation.mutate(target)}
              />
            ))}
          </ul>
        )}
        {sources.length >= PAGE_LIMIT && (
          <p className="mb-0 mt-2 text-xs text-[var(--color-ink-muted)]">{formatMessage(t.limitNote, { count: PAGE_LIMIT })}</p>
        )}
      </Card>
    </div>
  );
};

export default AdminSourcesPage;

import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { NoticeBanner } from '../../components/admin/NoticeBanner';
import { useNotice } from '../../components/admin/useNotice';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { createCustomSchool, deleteCustomSchool, getSchoolDirectory, updateCustomSchool } from '../../services/schoolService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import { localizedArticleHref } from '../../shared/slug';
import type { SchoolDirectoryEntryDto, SchoolDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';
import { Textarea } from '../../shared/ui/Textarea';

/** The admin's directory; the editor loads its lists of schools afresh when it opens. */
const DIRECTORY_QUERY_KEY = ['adminSchoolDirectory'] as const;
const labelClass = 'min-w-40 flex-1 text-xs text-[var(--color-ink-muted)]';
/** The API's limits (`School.*MaxLength`). */
const MAX = { name: 200, shortName: 20, scholarName: 200, scholarYears: 100, description: 2000 } as const;

/** The fields an admin edits here; the article about the scholar is chosen in the editor and kept as it is. */
type SchoolFields = { name: string; shortName: string; scholarName: string; scholarYears: string; description: string };

const EMPTY_FIELDS: SchoolFields = { name: '', shortName: '', scholarName: '', scholarYears: '', description: '' };

const toFields = (school: SchoolDto): SchoolFields => ({
  name: school.name,
  shortName: school.shortName,
  scholarName: school.scholarName ?? '',
  scholarYears: school.scholarYears ?? '',
  description: school.description ?? '',
});

const orNull = (value: string) => (value.trim() ? value.trim() : null);

type FieldsFormProps = {
  label: string;
  initial: SchoolFields;
  busy: boolean;
  submitLabel: string;
  onSubmit: (fields: SchoolFields) => void;
  /** More buttons after the submit one. */
  children?: ReactNode;
};

/** The fields of a scholar opinion as a form: a row of the list, or the form that adds one. */
const FieldsForm = ({ label, initial, busy, submitLabel, onSubmit, children }: FieldsFormProps) => {
  const t = useLocale().schoolDirectory;
  const [draft, setDraft] = useState<SchoolFields>(initial);
  const changed = (Object.keys(initial) as (keyof SchoolFields)[]).some((key) => draft[key] !== initial[key]);
  const update = (patch: Partial<SchoolFields>) => setDraft((current) => ({ ...current, ...patch }));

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
        {t.nameLabel}
        <Input value={draft.name} maxLength={MAX.name} required className="mt-1" onChange={(event) => update({ name: event.target.value })} />
      </label>
      <label className={labelClass}>
        {t.shortNameLabel}
        <Input value={draft.shortName} maxLength={MAX.shortName} required className="mt-1" onChange={(event) => update({ shortName: event.target.value })} />
      </label>
      <label className={labelClass}>
        {t.scholarNameLabel}
        <Input value={draft.scholarName} maxLength={MAX.scholarName} className="mt-1" onChange={(event) => update({ scholarName: event.target.value })} />
      </label>
      <label className={labelClass}>
        {t.scholarYearsLabel}
        <Input value={draft.scholarYears} maxLength={MAX.scholarYears} className="mt-1" onChange={(event) => update({ scholarYears: event.target.value })} />
      </label>
      <label className={`${labelClass} sm:col-span-2`}>
        {t.descriptionLabel}
        <Textarea value={draft.description} maxLength={MAX.description} rows={2} className="mt-1" onChange={(event) => update({ description: event.target.value })} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" disabled={busy || !changed || !draft.name.trim() || !draft.shortName.trim()}>
          {submitLabel}
        </Button>
        {children}
      </div>
    </form>
  );
};

type SchoolRowProps = {
  entry: SchoolDirectoryEntryDto;
  busy: boolean;
  onSave: (school: SchoolDto, fields: SchoolFields) => void;
  onDelete: (school: SchoolDto) => void;
};

/** One school: a system school read-only, a scholar opinion as a form saved or deleted. */
const SchoolRow = ({ entry, busy, onSave, onDelete }: SchoolRowProps) => {
  const t = useLocale().schoolDirectory;
  const { school, articleCount } = entry;
  const count = formatMessage(t.articleCount, { count: articleCount });

  if (school.isSystem) {
    return (
      <li className="py-4" data-testid={`school-row-${school.id}`}>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-medium text-[var(--color-ink-strong)]">{school.name}</span>
          <span className="text-xs text-[var(--color-ink-subtle)]">{t.systemBadge} · {count}</span>
        </div>
        <p className="mb-0 mt-1 text-xs text-[var(--color-ink-muted)]">{t.systemNote}</p>
      </li>
    );
  }

  return (
    <li className="space-y-2 py-4" data-testid={`school-row-${school.id}`}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-[var(--color-ink-subtle)]">
        <span>{count}</span>
        {school.scholarArticle && (
          <Link
            to={localizedArticleHref(school.scholarArticle.locale, school.scholarArticle.slug)}
            className="text-[var(--color-brand-forest)] hover:underline"
          >
            {formatMessage(t.aboutScholar, { title: school.scholarArticle.title })}
          </Link>
        )}
      </div>
      <FieldsForm
        label={formatMessage(t.rowLabel, { name: school.name })}
        initial={toFields(school)}
        busy={busy}
        submitLabel={t.save}
        onSubmit={(fields) => onSave(school, fields)}
      >
        <Button
          variant="danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm(formatMessage(t.deleteConfirm, { name: school.name }))) {
              onDelete(school);
            }
          }}
        >
          {t.delete}
        </Button>
      </FieldsForm>
    </li>
  );
};

/**
 * `/admin/directories/schools` (A-05, #148): the four system schools (read-only) and the shared
 * directory of scholar opinions (M-08, #116), each with the number of articles using it. An opinion is
 * added straight into the directory (for no article), changed (every article using it shows the
 * change) or deleted; one other articles use is refused by the API (`school_used_by_articles`), shown
 * as the notice. Admins only, as in the API.
 */
const AdminSchoolsPage = () => {
  const locale = useLocale();
  const t = locale.schoolDirectory;
  const queryClient = useQueryClient();
  const { notice, showNotice, clearNotice } = useNotice();
  // The create form starts again empty after each addition.
  const [createKey, setCreateKey] = useState(0);
  const directoryQuery = useQuery({ queryKey: DIRECTORY_QUERY_KEY, queryFn: getSchoolDirectory });
  const entries = directoryQuery.data ?? [];

  const settle = () => queryClient.invalidateQueries({ queryKey: DIRECTORY_QUERY_KEY });
  const onError = (error: unknown) => showNotice('error', extractApiErrorMessage(error));
  const createMutation = useMutation({
    mutationFn: (fields: SchoolFields) =>
      createCustomSchool({
        name: fields.name.trim(),
        shortName: fields.shortName.trim(),
        articleScopeId: null,
        scholarName: orNull(fields.scholarName),
        scholarYears: orNull(fields.scholarYears),
        description: orNull(fields.description),
      }),
    onSuccess: (created) => {
      setCreateKey((key) => key + 1);
      showNotice('success', formatMessage(t.created, { name: created.name }));
    },
    onError,
    onSettled: settle,
  });
  const saveMutation = useMutation({
    mutationFn: ({ school, fields }: { school: SchoolDto; fields: SchoolFields }) =>
      updateCustomSchool(school.id, {
        name: fields.name.trim(),
        shortName: fields.shortName.trim(),
        scholarName: orNull(fields.scholarName),
        scholarYears: orNull(fields.scholarYears),
        description: orNull(fields.description),
        // The PUT replaces every field: the link to the article about the scholar stays as it is.
        scholarArticleId: school.scholarArticleId ?? null,
      }),
    onSuccess: (saved) => showNotice('success', formatMessage(t.saved, { name: saved.name })),
    onError,
    onSettled: settle,
  });
  const deleteMutation = useMutation({
    mutationFn: (school: SchoolDto) => deleteCustomSchool(school.id),
    onSuccess: (_, school) => showNotice('success', formatMessage(t.deleted, { name: school.name })),
    onError,
    onSettled: settle,
  });
  const busy = createMutation.isPending || saveMutation.isPending || deleteMutation.isPending;
  const hasOpinions = entries.some((entry) => !entry.school.isSystem);

  return (
    <div className="space-y-4">
      <NoticeBanner notice={notice} onClose={clearNotice} />
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
      </div>
      <Card className="p-6">
        <h2 className="m-0 mb-3 text-base font-semibold text-[var(--color-ink-strong)]">{t.createTitle}</h2>
        <FieldsForm
          key={createKey}
          label={t.createTitle}
          initial={EMPTY_FIELDS}
          busy={busy}
          submitLabel={t.create}
          onSubmit={(fields) => createMutation.mutate(fields)}
        />
      </Card>
      <Card className="p-6">
        {directoryQuery.isPending && <p className="m-0 text-sm text-[var(--color-ink-muted)]">{locale.common.loading}</p>}
        {directoryQuery.isError && (
          <p className="m-0 text-sm text-red-600" role="alert">{extractApiErrorMessage(directoryQuery.error)}</p>
        )}
        {entries.length > 0 && (
          <ul className="m-0 list-none divide-y divide-[var(--color-border-soft)] p-0" aria-label={t.listLabel}>
            {entries.map((entry) => (
              <SchoolRow
                // A save reloads the list: the row starts again from the saved values.
                key={`${entry.school.id} ${entry.school.name} ${entry.school.shortName} ${entry.school.scholarName ?? ''} ${entry.school.scholarYears ?? ''} ${entry.school.description ?? ''}`}
                entry={entry}
                busy={busy}
                onSave={(school, fields) => saveMutation.mutate({ school, fields })}
                onDelete={(school) => deleteMutation.mutate(school)}
              />
            ))}
          </ul>
        )}
        {directoryQuery.isSuccess && !hasOpinions && <p className="mb-0 mt-2 text-sm text-[var(--color-ink-muted)]">{t.empty}</p>}
      </Card>
    </div>
  );
};

export default AdminSchoolsPage;

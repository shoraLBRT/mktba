import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { Download, FileSearch, Upload } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { invalidateArticleQueries } from '../../app/queryClient';
import { NoticeBanner } from '../../components/admin/NoticeBanner';
import { useNotice } from '../../components/admin/useNotice';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { getArticleList } from '../../services/adminService';
import {
  downloadFile,
  exportArticleMarkdown,
  exportContent,
  importContent,
  MAX_IMPORT_BYTES,
} from '../../services/contentTransferService';
import { DEFAULT_ARTICLE_LIST_PARAMS } from '../../shared/articleListParams';
import { extractApiErrorMessage, translateApiError } from '../../shared/api-client/apiError';
import type { ContentExportDto, ContentImportConflictMode, ContentImportResultDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';

/** The export's format name (`ContentTransferService.FormatName`); the API checks it again. */
const FORMAT_NAME = 'mktba-content';
const SEARCH_DEBOUNCE_MS = 300;
const MARKDOWN_RESULTS = 5;
const CONFLICTS_SHOWN = 50;

const LABEL = 'mb-2 block text-[11px] font-semibold uppercase tracking-widest text-[var(--color-ink-subtle)]';
const HINT = 'text-sm text-[var(--color-ink-muted)]';
const SECTION_TITLE = 'text-base font-semibold text-[var(--color-ink-strong)]';
const MODES: readonly ContentImportConflictMode[] = ['Skip', 'Copy'];

const today = () => new Date().toISOString().slice(0, 10);

/** The parsed file, or null when it is not an export of this site's format. */
const parseExport = (text: string): ContentExportDto | null => {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && (parsed as { format?: unknown }).format === FORMAT_NAME) {
      return parsed as ContentExportDto;
    }
  } catch {
    // Not JSON: reported below.
  }
  return null;
};

/**
 * `/admin/content-transfer` (A-09, #150): the whole content exported as one JSON file, one article as
 * Markdown, and the import of a JSON file — first a check (a dry run: counts and taken addresses),
 * then the import itself. Nothing on the site is overwritten or deleted. Admins only, as in the API.
 */
const AdminContentTransferPage = () => {
  const t = useLocale().contentTransfer;
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.backupNote}</p>
      </div>
      <ExportCard />
      <MarkdownCard />
      <ImportCard />
    </div>
  );
};

const ExportCard = () => {
  const t = useLocale().contentTransfer;
  const { notice, showNotice, clearNotice } = useNotice();
  const mutation = useMutation({
    mutationFn: exportContent,
    onSuccess: (file) => {
      downloadFile(`mktba-content-${today()}.json`, JSON.stringify(file, null, 2), 'application/json');
      showNotice('success', formatMessage(t.exported, { count: file.articles?.length ?? 0 }));
    },
    onError: (error) => showNotice('error', `${t.exportFailed}: ${extractApiErrorMessage(error)}`),
  });

  return (
    <Card className="space-y-4 p-6">
      <h2 className={SECTION_TITLE}>{t.exportTitle}</h2>
      <p className={HINT}>{t.exportHint}</p>
      <NoticeBanner notice={notice} onClose={clearNotice} />
      <Button variant="primary" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
        <Download size={14} aria-hidden="true" />
        {mutation.isPending ? t.exporting : t.exportJson}
      </Button>
    </Card>
  );
};

const MarkdownCard = () => {
  const t = useLocale().contentTransfer;
  const { notice, showNotice, clearNotice } = useNotice();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const results = useQuery({
    queryKey: ['admin', 'content-transfer', 'markdown-search', debounced],
    queryFn: () => getArticleList({ ...DEFAULT_ARTICLE_LIST_PARAMS, search: debounced, page: 1, pageSize: MARKDOWN_RESULTS }),
    enabled: debounced.length > 0,
  });

  const download = useMutation({
    mutationFn: async ({ id, slug, locale }: { id: number; slug: string; locale: string }) => ({
      text: await exportArticleMarkdown(id),
      fileName: `${locale}-${slug}.md`,
    }),
    onSuccess: ({ text, fileName }) => downloadFile(fileName, text, 'text/markdown;charset=utf-8'),
    onError: (error) => showNotice('error', `${t.markdownFailed}: ${extractApiErrorMessage(error)}`),
  });

  return (
    <Card className="space-y-4 p-6">
      <h2 className={SECTION_TITLE}>{t.markdownTitle}</h2>
      <p className={HINT}>{t.markdownHint}</p>
      <NoticeBanner notice={notice} onClose={clearNotice} />
      <div>
        <label htmlFor="content-transfer-markdown-search" className={LABEL}>{t.markdownSearch}</label>
        <Input
          id="content-transfer-markdown-search"
          type="search"
          autoComplete="off"
          placeholder={t.markdownSearchPlaceholder}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      {debounced && results.data && (
        results.data.items.length === 0 ? (
          <p className={HINT}>{t.markdownNothing}</p>
        ) : (
          <ul className="divide-y divide-[var(--color-border-soft)]">
            {results.data.items.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 text-sm text-[var(--color-ink-default)]">
                  {item.title}{' '}
                  <span className="text-[var(--color-ink-muted)]">/{item.locale === 'ru' ? '' : `${item.locale}/`}{item.slug}</span>
                </span>
                <Button
                  onClick={() => download.mutate({ id: item.id, slug: item.slug, locale: item.locale })}
                  disabled={download.isPending}
                  aria-label={formatMessage(t.markdownDownloadLabel, { title: item.title })}
                >
                  <Download size={14} aria-hidden="true" />
                  {t.markdownDownload}
                </Button>
              </li>
            ))}
          </ul>
        )
      )}
    </Card>
  );
};

const ImportCard = () => {
  const t = useLocale().contentTransfer;
  const queryClient = useQueryClient();
  const fileId = useId();
  const { notice, showNotice, clearNotice } = useNotice();
  const [file, setFile] = useState<ContentExportDto | null>(null);
  const [mode, setMode] = useState<ContentImportConflictMode>('Skip');
  const [result, setResult] = useState<ContentImportResultDto | null>(null);

  const mutation = useMutation({
    // The file and mode come with the call: useMutation takes a new mutationFn only in an effect after the render.
    mutationFn: (request: { file: ContentExportDto; mode: ContentImportConflictMode; dryRun: boolean }) =>
      importContent(request.file, request.mode, request.dryRun),
    onSuccess: (outcome) => {
      setResult(outcome);
      clearNotice();
      if (!outcome.dryRun) void invalidateArticleQueries(queryClient);
    },
    onError: (error) => showNotice('error', `${t.failed}: ${extractApiErrorMessage(error)}`),
  });

  const choose = async (picked: File | undefined) => {
    setFile(null);
    setResult(null);
    clearNotice();
    if (!picked) return;
    if (picked.size > MAX_IMPORT_BYTES) {
      showNotice('error', formatMessage(t.fileTooLarge, { max: MAX_IMPORT_BYTES / 1024 / 1024 }));
      return;
    }
    const parsed = parseExport(await picked.text());
    if (!parsed) {
      showNotice('error', t.fileInvalid);
      return;
    }
    setFile(parsed);
  };

  const preview = result?.dryRun ? result : null;
  return (
    <Card className="space-y-4 p-6">
      <h2 className={SECTION_TITLE}>{t.importTitle}</h2>
      <p className={HINT}>{t.importHint}</p>
      <NoticeBanner notice={notice} onClose={clearNotice} />
      <div>
        <label htmlFor={fileId} className={LABEL}>{t.file}</label>
        <input
          id={fileId}
          type="file"
          accept=".json,application/json"
          onChange={(event) => void choose(event.target.files?.[0])}
          className="block w-full max-w-full text-sm text-[var(--color-ink-default)] file:me-3 file:rounded-md file:border file:border-[var(--color-border-soft)] file:bg-[var(--color-surface)] file:px-3 file:py-1.5 file:text-sm file:text-[var(--color-ink-default)]"
        />
      </div>
      <fieldset className="space-y-2 border-0 p-0">
        <legend className="mb-1 text-sm font-medium text-[var(--color-ink-default)]">{t.mode}</legend>
        {MODES.map((option) => (
          <label key={option} className="flex items-center gap-2 text-sm text-[var(--color-ink-default)]">
            <input
              type="radio"
              name="content-import-mode"
              value={option}
              checked={mode === option}
              onChange={() => {
                setMode(option);
                setResult(null);
              }}
              className="accent-[var(--color-brand-forest)]"
            />
            {option === 'Skip' ? t.modeSkip : t.modeCopy}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => file && mutation.mutate({ file, mode, dryRun: true })} disabled={!file || mutation.isPending}>
          <FileSearch size={14} aria-hidden="true" />
          {mutation.isPending && mutation.variables?.dryRun ? t.checking : t.check}
        </Button>
        <Button
          variant="primary"
          disabled={!preview || preview.created === 0 || mutation.isPending}
          onClick={() => {
            if (file && preview && window.confirm(formatMessage(t.importConfirm, { count: preview.created }))) {
              mutation.mutate({ file, mode, dryRun: false });
            }
          }}
        >
          <Upload size={14} aria-hidden="true" />
          {mutation.isPending && !mutation.variables?.dryRun ? t.importing : t.import}
        </Button>
      </div>
      {result && <ImportResult result={result} />}
    </Card>
  );
};

const ImportResult = ({ result }: { result: ContentImportResultDto }) => {
  const t = useLocale().contentTransfer;
  const reasons = t.reason as Record<string, string>;
  const conflicts = result.conflicts.slice(0, CONFLICTS_SHOWN);
  return (
    <section aria-live="polite" className="space-y-4 border-t border-[var(--color-border-soft)] pt-4">
      <h3 className={SECTION_TITLE}>{result.dryRun ? t.previewTitle : t.resultTitle}</h3>
      <ul className="space-y-1 text-sm text-[var(--color-ink-default)]" data-testid="content-import-counts">
        <li>{formatMessage(t.countArticles, { count: result.articles })}</li>
        <li>{formatMessage(result.dryRun ? t.countCreated : t.countCreatedDone, { count: result.created })}</li>
        <li>{formatMessage(t.countSkipped, { count: result.skipped })}</li>
        {result.failed > 0 && <li>{formatMessage(t.countFailed, { count: result.failed })}</li>}
        <li>{formatMessage(t.countSchools, { created: result.schoolsCreated, reused: result.schoolsReused })}</li>
        <li>{formatMessage(t.countSources, { created: result.sourcesCreated, reused: result.sourcesReused })}</li>
        <li>{formatMessage(t.countLinks, { count: result.relatedLinks })}</li>
      </ul>
      {result.dryRun && <p className={HINT}>{t.previewNote}</p>}
      {conflicts.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-2 text-start font-medium text-[var(--color-ink-strong)]">{t.conflictsTitle}</caption>
            <thead>
              <tr className="text-start text-[var(--color-ink-muted)]">
                <th scope="col" className="px-3 py-2 text-start font-medium">{t.columnArticle}</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">{t.columnAddress}</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">{t.columnWhat}</th>
              </tr>
            </thead>
            <tbody>
              {conflicts.map((conflict) => (
                <tr key={conflict.key} className="border-t border-[var(--color-border-soft)] align-top">
                  <td className="px-3 py-2 text-[var(--color-ink-default)]">{conflict.title}</td>
                  <td className="px-3 py-2 text-[var(--color-ink-muted)]">{conflict.locale}/{conflict.slug}</td>
                  <td className="px-3 py-2 text-[var(--color-ink-default)]">
                    {reasons[conflict.reason] ?? conflict.reason}
                    {conflict.existingArticleId ? (
                      <>
                        {' · '}
                        <Link to={`/admin/articles/${conflict.existingArticleId}/edit`} className="text-[var(--color-brand-forest)] hover:underline">
                          {t.openExisting}
                        </Link>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.conflicts.length > conflicts.length && (
            <p className={HINT}>{formatMessage(t.conflictsMore, { count: result.conflicts.length - conflicts.length })}</p>
          )}
        </div>
      )}
      {result.failures.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="mb-2 text-start font-medium text-[var(--color-ink-strong)]">{t.failuresTitle}</caption>
            <thead>
              <tr className="text-[var(--color-ink-muted)]">
                <th scope="col" className="px-3 py-2 text-start font-medium">{t.columnArticle}</th>
                <th scope="col" className="px-3 py-2 text-start font-medium">{t.columnReason}</th>
              </tr>
            </thead>
            <tbody>
              {result.failures.map((failure) => (
                <tr key={failure.key} className="border-t border-[var(--color-border-soft)] align-top">
                  <td className="px-3 py-2 text-[var(--color-ink-default)]">{failure.title}</td>
                  <td className="px-3 py-2 text-[var(--color-ink-default)]">{translateApiError(failure.code)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default AdminContentTransferPage;

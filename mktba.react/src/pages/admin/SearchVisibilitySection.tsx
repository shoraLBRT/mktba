import React, { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { type Locale, formatMessage } from '../../localization';
import { useFormat, useLanguage, useLocale } from '../../localization/hooks';
import { type AnalyticsPeriodQuery, getArticleSearchVisibility, getSearchVisibility } from '../../services/adminService';
import type {
  ArticleSearchVisibilityDto,
  SearchEngineVisibilityDto,
  SearchVisibilityDto,
  SearchVisibilityTotalsDto,
} from '../../shared/types/ApiTypes';
import { Card } from '../../shared/ui/Card';
import { CardHeading, ComparisonNote, CsvButton, PeriodPicker, StatCard } from './analyticsParts';
import { formatDay } from './analyticsFormat';
import { DEFAULT_PERIOD, articleStatsHref, periodKey } from './analyticsPeriod';

// Kept here rather than in APP_CONSTANTS, which the article page loads too.
const SEARCH_VISIBILITY_QUERY_KEY = 'searchVisibility';
const ARTICLE_SEARCH_VISIBILITY_QUERY_KEY = 'articleSearchVisibility';
const COMPARISON_TEST_ID = 'search-visibility-comparison';

type Format = ReturnType<typeof useFormat>;

const ctrText = (format: Format, ctr?: number | null) =>
  ctr == null ? '—' : format.number(ctr, { style: 'percent', maximumFractionDigits: 1 });

const positionText = (format: Format, position?: number | null) =>
  position == null ? '—' : format.number(position, { maximumFractionDigits: 1 });

/** Whether the engine is connected, demo data, and how fresh its numbers are. */
const EngineStatus: React.FC<{ engine: SearchEngineVisibilityDto; testId: string }> = ({ engine, testId }) => {
  const t = useLocale().searchVisibility;
  const language = useLanguage();
  const format = useFormat();
  const freshness = engine.lastImportedDay && engine.importedAtUtc
    ? formatMessage(t.lastImported, { day: formatDay(language, engine.lastImportedDay), time: format.date(engine.importedAtUtc, 'shortDateTime') })
    : t.notImported;
  return (
    <div className="space-y-1 text-sm text-[var(--color-ink-muted)]" data-testid={testId}>
      {engine.connected ? null : (
        <p className="font-semibold text-[var(--color-ink-strong)]">{engine.lastImportedDay ? t.notConnectedWithData : t.notConnected}</p>
      )}
      {engine.demo ? <p className="font-semibold text-[var(--color-ink-strong)]">{t.demo}</p> : null}
      {engine.connected || engine.lastImportedDay ? <p>{freshness}</p> : null}
    </div>
  );
};

/** Impressions, clicks, CTR and position; the first two compared with the previous period. */
const Totals: React.FC<{ totals: SearchVisibilityTotalsDto; previous: SearchVisibilityTotalsDto; testId: string }> = ({ totals, previous, testId }) => {
  const t = useLocale().searchVisibility;
  const format = useFormat();
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid={testId}>
      <StatCard testId={`${testId}-impressions`} label={t.impressions} value={totals.impressions} previous={previous.impressions} />
      <StatCard testId={`${testId}-clicks`} label={t.clicks} value={totals.clicks} previous={previous.clicks} />
      <StatCard testId={`${testId}-ctr`} label={t.ctr} value={ctrText(format, totals.ctr)} hint={t.ctrHint} />
      <StatCard testId={`${testId}-position`} label={t.position} value={positionText(format, totals.position)} hint={t.positionHint} />
    </div>
  );
};

type Row = { key: string; label: React.ReactNode; impressions: number; clicks: number; ctr?: number | null; position?: number | null };

const StatTable: React.FC<{ first: string; rows: Row[]; emptyText: string; testId: string }> = ({ first, rows, emptyText, testId }) => {
  const t = useLocale().searchVisibility;
  const format = useFormat();
  if (rows.length === 0) {
    return <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{emptyText}</p>;
  }

  return (
    <table className="mt-3 w-full text-sm" data-testid={testId}>
      <thead>
        <tr className="text-start text-[11px] uppercase tracking-widest text-[var(--color-ink-subtle)]">
          <th scope="col" className="pb-2 font-semibold">{first}</th>
          <th scope="col" className="pb-2 text-end font-semibold">{t.impressionsColumn}</th>
          <th scope="col" className="pb-2 text-end font-semibold">{t.clicksColumn}</th>
          <th scope="col" className="pb-2 text-end font-semibold">{t.ctrColumn}</th>
          <th scope="col" className="pb-2 text-end font-semibold">{t.positionColumn}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-t border-[var(--color-border-soft)]">
            <td className="py-2 pe-3 [overflow-wrap:anywhere]">{row.label}</td>
            <td className="py-2 text-end tabular-nums">{row.impressions}</td>
            <td className="py-2 text-end tabular-nums">{row.clicks}</td>
            <td className="py-2 text-end tabular-nums">{ctrText(format, row.ctr)}</td>
            <td className="py-2 text-end tabular-nums">{positionText(format, row.position)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

const header = (t: Locale['searchVisibility'], first: string) => [first, t.impressionsColumn, t.clicksColumn, t.ctrColumn, t.positionColumn];

/** One engine: its status, totals, top queries and top pages. */
const EngineBlock: React.FC<{ engine: SearchEngineVisibilityDto; period: SearchVisibilityDto }> = ({ engine, period }) => {
  const t = useLocale().searchVisibility;
  const id = engine.engine.toLowerCase();
  const name = t.engines[engine.engine];
  const linkClass = 'text-[var(--color-brand-forest)] hover:underline';
  return (
    <section className="space-y-4" data-testid={`search-visibility-${id}`} aria-labelledby={`search-visibility-${id}-title`}>
      <h3 id={`search-visibility-${id}-title`} className="text-base font-semibold text-[var(--color-ink-strong)]">{name}</h3>
      <EngineStatus engine={engine} testId={`search-visibility-${id}-status`} />
      <Totals totals={engine.totals} previous={engine.previous.totals} testId={`search-visibility-${id}-totals`} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-6">
          <CardHeading title={t.topQueriesTitle}>
            <CsvButton
              table={`${t.topQueriesTitle} (${name})`}
              name={`search-visibility-${id}-queries`}
              period={period}
              rows={() => [header(t, t.queryColumn), ...engine.topQueries.map((q) => [q.query, q.impressions, q.clicks, q.ctr ?? '', q.position ?? ''])]}
            />
          </CardHeading>
          <StatTable
            first={t.queryColumn}
            emptyText={t.noQueries}
            testId={`search-visibility-${id}-queries`}
            rows={engine.topQueries.map((q) => ({ key: q.query, label: q.query, ...q }))}
          />
        </Card>

        <Card className="p-6">
          <CardHeading title={t.topPagesTitle}>
            <CsvButton
              table={`${t.topPagesTitle} (${name})`}
              name={`search-visibility-${id}-pages`}
              period={period}
              rows={() => [header(t, t.pageColumn), ...engine.topPages.map((p) => [p.path, p.impressions, p.clicks, p.ctr ?? '', p.position ?? ''])]}
            />
          </CardHeading>
          <StatTable
            first={t.pageColumn}
            emptyText={t.noPages}
            testId={`search-visibility-${id}-pages`}
            rows={engine.topPages.map((p) => ({
              key: p.path,
              label: (
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <Link to={p.path} className={linkClass}>{p.title ?? p.path}</Link>
                  {p.articleId != null ? (
                    <Link to={articleStatsHref(p.articleId, period)} className={`text-xs ${linkClass}`}>{t.statsLink}</Link>
                  ) : null}
                </span>
              ),
              ...p,
            }))}
          />
        </Card>
      </div>
    </section>
  );
};

/**
 * Search visibility on `/admin` (N-10, #152), for admins only: how the site shows in Yandex and Google
 * search — impressions, clicks, CTR, average position, top queries and pages per engine — imported
 * daily from Yandex Webmaster and Google Search Console (`GET /analytics/search-visibility`). An engine
 * without credentials says it is not connected; generated test data says it is demo data.
 */
export const SearchVisibilitySection: React.FC = () => {
  const locale = useLocale();
  const t = locale.searchVisibility;
  const common = locale.siteAnalytics;
  const [period, setPeriod] = useState<AnalyticsPeriodQuery>(DEFAULT_PERIOD);
  const query = useQuery({
    queryKey: [SEARCH_VISIBILITY_QUERY_KEY, periodKey(period)],
    queryFn: () => getSearchVisibility(period),
  });

  const body = () => {
    if (query.isError) return <p className="text-sm text-red-700">{common.loadFailed}</p>;
    if (!query.data) return <p className="text-sm text-[var(--color-ink-muted)]">{common.loading}</p>;
    const data = query.data;
    return (
      <div className="space-y-6">
        <p className="max-w-2xl text-sm text-[var(--color-ink-muted)]">{t.lagNote}</p>
        {data.engines.map((engine) => <EngineBlock key={engine.engine} engine={engine} period={data} />)}
        {data.engines[0] ? <ComparisonNote previous={data.engines[0].previous} testId={COMPARISON_TEST_ID} /> : null}
      </div>
    );
  };

  return (
    <section className="space-y-4" data-testid="search-visibility" aria-labelledby="search-visibility-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="search-visibility-title" className="text-lg font-semibold text-[var(--color-ink-strong)]">{t.title}</h2>
          <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">{t.description}</p>
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
      </div>
      {body()}
    </section>
  );
};

/** The engines' numbers for one article, on its statistics page (N-10, #152), over the page's period. */
export const ArticleSearchVisibilityCard: React.FC<{ articleId: number; period: AnalyticsPeriodQuery }> = ({ articleId, period }) => {
  const locale = useLocale();
  const t = locale.searchVisibility;
  const common = locale.siteAnalytics;
  const query = useQuery({
    queryKey: [ARTICLE_SEARCH_VISIBILITY_QUERY_KEY, articleId, periodKey(period)],
    queryFn: () => getArticleSearchVisibility(articleId, period),
  });

  const body = (data: ArticleSearchVisibilityDto) => data.engines.map((engine) => {
    const id = engine.engine.toLowerCase();
    return (
      <div key={engine.engine} className="space-y-2" data-testid={`article-search-visibility-${id}`}>
        <h4 className="text-sm font-semibold text-[var(--color-ink-strong)]">{t.engines[engine.engine]}</h4>
        {engine.connected ? null : <p className="text-sm text-[var(--color-ink-muted)]">{t.notConnected}</p>}
        {engine.demo ? <p className="text-sm text-[var(--color-ink-muted)]">{t.demo}</p> : null}
        <Totals totals={engine.totals} previous={engine.previous.totals} testId={`article-search-visibility-${id}-totals`} />
      </div>
    );
  });

  return (
    <Card className="space-y-4 p-6" data-testid="article-search-visibility">
      <div>
        <h3 className="text-base font-semibold text-[var(--color-ink-strong)]">{t.articleTitle}</h3>
        <p className="mt-1 text-sm text-[var(--color-ink-muted)]">{t.articleDescription}</p>
      </div>
      {query.isError ? <p className="text-sm text-red-700">{common.loadFailed}</p> : null}
      {!query.isError && !query.data ? <p className="text-sm text-[var(--color-ink-muted)]">{common.loading}</p> : null}
      {query.data ? body(query.data) : null}
    </Card>
  );
};

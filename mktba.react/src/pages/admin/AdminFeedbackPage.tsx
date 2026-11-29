import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatMessage } from '../../localization';
import { useFormat, useLocale } from '../../localization/hooks';
import {
  FEEDBACK_TYPES,
  feedbackInboxQueryKey,
  feedbackStatusOf,
  getFeedbackInbox,
  type FeedbackInboxFilter,
} from '../../services/feedbackAdminService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import type { FeedbackStatusFilter } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';

const FEEDBACK_STATUSES: readonly FeedbackStatusFilter[] = ['Pending', 'Failed', 'Open', 'Closed', 'Missing'];
const PAGE_SIZE = 50;
const LABEL = 'mb-1 block text-xs text-[var(--color-ink-muted)]';
const SELECT = 'h-9 w-full rounded-lg border border-[var(--color-border-soft)] bg-surface px-2 text-sm';

const pick = <T extends string>(values: readonly T[], value: string): T | undefined =>
  (values as readonly string[]).includes(value) ? (value as T) : undefined;

/**
 * `/admin/feedback` (F-04, #163): visitors' messages, newest first, filtered by type, state, days and
 * text; 50 a page. The state of a delivered message is its GitHub issue's as the API last read it
 * (the worker refreshes it; the page never asks GitHub). The list does not show the contact, only
 * that one was left. Admins only, as in the API.
 */
const AdminFeedbackPage = () => {
  const locale = useLocale();
  const t = locale.feedbackInbox;
  const format = useFormat();
  const [filter, setFilter] = useState<FeedbackInboxFilter>({ page: 1, pageSize: PAGE_SIZE });
  const [search, setSearch] = useState('');
  const inbox = useQuery({
    queryKey: feedbackInboxQueryKey(filter),
    queryFn: () => getFeedbackInbox(filter),
    placeholderData: keepPreviousData,
  });
  const items = inbox.data?.items ?? [];
  const total = inbox.data?.total ?? 0;
  const page = inbox.data?.page ?? filter.page;
  const pageSize = inbox.data?.pageSize ?? filter.pageSize;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const change = (next: Partial<FeedbackInboxFilter>) => setFilter((current) => ({ ...current, ...next, page: 1 }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.title}</h1>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
      </div>
      <form
        role="search"
        aria-label={t.filtersLabel}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end"
        onSubmit={(event) => {
          event.preventDefault();
          change({ q: search });
        }}
      >
        <div>
          <label htmlFor="feedback-type" className={LABEL}>{t.typeLabel}</label>
          <select
            id="feedback-type"
            value={filter.type ?? ''}
            onChange={(event) => change({ type: pick(FEEDBACK_TYPES, event.target.value) })}
            className={SELECT}
          >
            <option value="">{t.allTypes}</option>
            {FEEDBACK_TYPES.map((type) => <option key={type} value={type}>{t.types[type]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="feedback-status" className={LABEL}>{t.statusLabel}</label>
          <select
            id="feedback-status"
            value={filter.status ?? ''}
            onChange={(event) => change({ status: pick(FEEDBACK_STATUSES, event.target.value) })}
            className={SELECT}
          >
            <option value="">{t.allStatuses}</option>
            {FEEDBACK_STATUSES.map((status) => <option key={status} value={status}>{t.statuses[status]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="feedback-from" className={LABEL}>{t.fromLabel}</label>
          <Input id="feedback-from" type="date" value={filter.from ?? ''} onChange={(event) => change({ from: event.target.value || undefined })} />
        </div>
        <div>
          <label htmlFor="feedback-to" className={LABEL}>{t.toLabel}</label>
          <Input id="feedback-to" type="date" value={filter.to ?? ''} onChange={(event) => change({ to: event.target.value || undefined })} />
        </div>
        <div className="lg:col-span-2">
          <label htmlFor="feedback-search" className={LABEL}>{t.searchLabel}</label>
          <div className="flex gap-2">
            <Input
              id="feedback-search"
              type="search"
              value={search}
              placeholder={t.searchPlaceholder}
              onChange={(event) => setSearch(event.target.value)}
            />
            <Button type="submit" className="px-3">{t.searchLabel}</Button>
            <Button
              className="px-3"
              onClick={() => {
                setSearch('');
                setFilter({ page: 1, pageSize: PAGE_SIZE });
              }}
            >
              {t.reset}
            </Button>
          </div>
        </div>
      </form>
      <Card className="overflow-hidden p-0">
        {inbox.isPending ? (
          <p className="m-0 px-4 py-6 text-sm text-[var(--color-ink-muted)]">{locale.common.loading}</p>
        ) : inbox.isError ? (
          <p role="alert" className="m-0 px-4 py-6 text-sm text-[var(--color-ink-strong)]">
            {`${t.loadError}: ${extractApiErrorMessage(inbox.error)}`}
          </p>
        ) : items.length === 0 ? (
          <p className="m-0 px-4 py-8 text-center text-sm text-[var(--color-ink-muted)]">{t.empty}</p>
        ) : (
          <div className="overflow-x-auto">
            <table aria-label={t.tableLabel} className="w-full border-collapse text-sm">
              <thead className="bg-[var(--color-page-panel)] text-[12px] text-[var(--color-ink-muted)]">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.number}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.createdAt}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.type}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.text}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.status}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t.columns.issue}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} data-testid={`feedback-row-${item.id}`} className="border-t border-[var(--color-border-soft)] align-top">
                    <td className="px-3 py-2 whitespace-nowrap">
                      <Link
                        to={`/admin/feedback/${item.id}`}
                        aria-label={formatMessage(t.open, { id: item.id })}
                        className="font-medium text-[var(--color-brand-forest)] hover:underline"
                      >
                        {item.id}
                      </Link>
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-[var(--color-ink-muted)]">{format.date(item.createdAt, 'dateTime')}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{t.types[item.type]}</td>
                    <td className="px-3 py-2">
                      <span className="block max-w-xl break-words">{item.excerpt}</span>
                      {(item.hasContact || item.replyCount > 0) && (
                        <span className="mt-1 block text-xs text-[var(--color-ink-muted)]">
                          {[item.hasContact ? t.contactLeft : null, item.replyCount > 0 ? formatMessage(t.replies, { count: item.replyCount }) : null]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{t.statuses[feedbackStatusOf(item)]}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {item.issueUrl && item.issueNumber ? (
                        <a href={item.issueUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--color-brand-forest)] hover:underline">
                          {formatMessage(t.issueLink, { number: item.issueNumber })}
                        </a>
                      ) : (
                        t.noIssue
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <nav
          aria-label={t.paginationLabel}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border-soft)] px-3 py-2 text-sm"
        >
          <span className="text-[var(--color-ink-muted)]">{formatMessage(t.pageInfo, { from, to, total })}</span>
          <div className="flex items-center gap-2">
            <Button className="px-3 py-1" disabled={page <= 1} onClick={() => setFilter({ ...filter, page: page - 1 })}>
              {t.previousPage}
            </Button>
            <Button className="px-3 py-1" disabled={to >= total} onClick={() => setFilter({ ...filter, page: page + 1 })}>
              {t.nextPage}
            </Button>
          </div>
        </nav>
      </Card>
    </div>
  );
};

export default AdminFeedbackPage;

import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';
import { formatMessage } from '../../localization';
import { useFormat, useLocale, useLocalizedPath } from '../../localization/hooks';
import { hasArticleInfo, type ArticleInfoData } from '../../shared/articleInfo';
import { articleHref, authorHref } from '../../shared/slug';

const linkClass = 'text-[var(--color-brand-forest)] underline';

const InfoRow = ({ label, 'data-testid': testId, children }: { label: string; 'data-testid': string; children: ReactNode }) => (
  <div data-testid={testId}>
    <dt className="inline text-[var(--color-ink-muted)]">{label}</dt>
    {' '}
    <dd className="m-0 inline text-[var(--color-ink-default)] [overflow-wrap:anywhere]">{children}</dd>
  </div>
);

/**
 * The rows of «Информация»: the section, the authors, the dates, the number of edits and the reading
 * time. The sidebar, the overview below `xl` and the print version each render it, CSS shows one of
 * them, so all of it is in the server HTML. The update date is left out when it falls on the
 * publication day. A section or an author is a link only when their page exists.
 */
export const ArticleInfo = ({ section, authors, publishedAt, updatedAt, editCount, readingMinutes, className }: ArticleInfoData & { className: string }) => {
  const t = useLocale().articleInfo;
  const format = useFormat();
  const localize = useLocalizedPath();
  const date = (iso: string) => <time dateTime={new Date(iso).toISOString()} className="whitespace-nowrap">{format.date(iso)}</time>;
  const isUpdated = updatedAt && (!publishedAt || format.date(updatedAt) !== format.date(publishedAt));

  return (
    <dl className={`m-0 ${className}`}>
      {section ? (
        <InfoRow label={t.section} data-testid="article-section">
          {section.hasContent ? <Link to={localize(articleHref(section.slug))} className={linkClass}>{section.title}</Link> : section.title}
        </InfoRow>
      ) : null}
      {authors?.length ? (
        <InfoRow label={authors.length > 1 ? t.authors : t.author} data-testid="article-authors">
          {authors.map(({ displayName, slug }, index) => (
            <Fragment key={slug ?? displayName}>
              {index > 0 ? ', ' : null}
              {slug ? <Link to={localize(authorHref(slug))} rel="author" className={linkClass}>{displayName}</Link> : displayName}
            </Fragment>
          ))}
        </InfoRow>
      ) : null}
      {publishedAt ? <InfoRow label={t.published} data-testid="article-published">{date(publishedAt)}</InfoRow> : null}
      {isUpdated ? <InfoRow label={t.updated} data-testid="article-updated">{date(updatedAt)}</InfoRow> : null}
      {editCount ? <InfoRow label={t.edits} data-testid="article-edits">{format.number(editCount)}</InfoRow> : null}
      {readingMinutes ? (
        <InfoRow label={t.readingTime} data-testid="article-reading-time">
          {formatMessage(t.readingMinutes, { minutes: readingMinutes })}
        </InfoRow>
      ) : null}
    </dl>
  );
};

/**
 * The same rows under the title on paper only (R-19, #142): the sidebar and the overview do not print.
 */
export const ArticlePrintInfo = (info: ArticleInfoData) =>
  hasArticleInfo(info) ? (
    <div className="hidden print:block" data-testid="article-print-info">
      <ArticleInfo {...info} className="mb-4 flex flex-wrap gap-x-4 text-xs" />
    </div>
  ) : null;

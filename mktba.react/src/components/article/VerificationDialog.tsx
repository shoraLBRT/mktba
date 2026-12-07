import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Link } from 'react-router';
import { useFormat, useLocale, useLocalizedPath } from '../../localization/hooks';
import { authorHref } from '../../shared/slug';
import type { ArticleVerificationMarkDto, SchoolDto } from '../../shared/types/ApiTypes';
import { Avatar } from '../Avatar';

export type VerificationDialogProps = {
  marks: readonly ArticleVerificationMarkDto[];
  /** The canonical schools, for the madhab names. */
  schools: readonly SchoolDto[];
  /** The dialog was closed, in whatever way; the caller takes it away and takes the focus back. */
  onClose: () => void;
};

const headClass = 'px-3 py-2 text-start text-[12px] font-medium text-[var(--color-ink-muted)]';
const cellClass = 'p-0 align-middle sm:px-3 sm:py-2.5';

/**
 * Every scholar's mark on the article (V-10, #368): who, their madhab, the verdict, the date, the
 * stale ones last. A native modal `<dialog>`: the browser keeps the focus inside, closes it on Escape
 * and draws it above the whole page. Below `sm` a row of the table is two lines; the roles are
 * spelled out because the changed `display` takes the native ones away in some browsers.
 */
export const VerificationDialog = ({ marks, schools, onClose }: VerificationDialogProps) => {
  const t = useLocale().articlePage.verification;
  const format = useFormat();
  const localize = useLocalizedPath();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const ordered = [...marks.filter((mark) => mark.isCurrent), ...marks.filter((mark) => !mark.isCurrent)];

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      // The panel fills the dialog, so a click on the dialog itself is a click on the backdrop.
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      className="m-auto max-h-[80dvh] w-[calc(100%-2rem)] max-w-3xl overflow-hidden rounded-2xl border border-[var(--color-border-soft)] bg-surface p-0 text-[var(--color-ink-default)] shadow-xl backdrop:bg-black/30 open:flex print:hidden"
      data-testid="verification-dialog"
    >
      <div className="flex min-h-0 w-full flex-col">
        <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-4 sm:px-5">
          <h2 id={titleId} className="m-0 text-[17px] font-semibold text-[var(--color-ink-strong)]">{t.title}</h2>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={t.dialog.close}
            className="rounded-lg p-1.5 text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-surface-muted)]"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 sm:px-2">
          <table role="table" aria-labelledby={titleId} className="w-full border-collapse text-[14px] max-sm:block">
            <thead role="rowgroup" className="max-sm:sr-only">
              <tr role="row">
                {[t.scholar, t.dialog.mazhab, t.dialog.verdict, t.dialog.date].map((heading) => (
                  <th key={heading} role="columnheader" scope="col" className={headClass}>{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className="max-sm:block">
              {ordered.map((mark, index) => (
                <tr
                  key={`${mark.scholarSlug ?? mark.scholarName ?? ''}-${index}`}
                  role="row"
                  className="border-t border-[var(--color-border-soft)] max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:items-center max-sm:gap-x-4 max-sm:gap-y-1.5 max-sm:py-3"
                >
                  <th role="rowheader" scope="row" className={`${cellClass} text-start font-medium text-[var(--color-ink-strong)]`}>
                    <span className="flex items-center gap-2.5 text-[13px]">
                      <Avatar name={mark.scholarName} url={mark.scholarAvatarUrl} size={28} />
                      <span className="min-w-0 text-[14px] [overflow-wrap:anywhere]">
                        {mark.scholarName && mark.scholarSlug ? (
                          <Link to={localize(authorHref(mark.scholarSlug))} className="text-[var(--color-brand-forest)] hover:underline">
                            {mark.scholarName}
                          </Link>
                        ) : (mark.scholarName ?? t.scholar)}
                      </span>
                    </span>
                  </th>
                  <td role="cell" className={`${cellClass} max-sm:text-end sm:whitespace-nowrap`}>
                    {mark.mazhab
                      ? (schools.find((school) => school.slug === mark.mazhab)?.name ?? mark.mazhab)
                      : <span className="text-[var(--color-ink-muted)]">{t.dialog.noMazhab}</span>}
                  </td>
                  <td role="cell" className={cellClass}>
                    <span className={mark.isCurrent && mark.verdict === 'HasErrors' ? 'text-red-700' : undefined}>{t.verdicts[mark.verdict]}</span>
                    {mark.isCurrent ? null : <span className="block text-[12px] text-[var(--color-ink-muted)]">{t.previousVersion}</span>}
                  </td>
                  <td role="cell" className={`${cellClass} whitespace-nowrap text-[var(--color-ink-muted)] max-sm:text-end`}>
                    <time dateTime={new Date(mark.reviewedAt).toISOString()}>{format.date(mark.reviewedAt, 'short')}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </dialog>
  );
};

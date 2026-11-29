import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { previewBulkTrash } from '../../services/Article/trashService';
import { extractApiErrorMessage, translateApiError } from '../../shared/api-client/apiError';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';

/** From this many articles on, the admin types the number to confirm, as for a subtree (#198). */
export const BULK_TRASH_TYPED_CONFIRM_FROM = 10;

type BulkTrashModalProps = {
  ids: number[];
  /** Titles of the selected rows, for the refusals the preview names only by id. */
  titles: Map<number, string>;
  isPending: boolean;
  onConfirm: (withChildren: boolean) => void;
  onClose: () => void;
};

/**
 * Bulk delete of the admin article table (A-02 follow-up, #198): the articles go to the trash, as with a
 * single delete. The admin sees exactly which articles go — descendants included when «Удалить вместе с
 * дочерними статьями» is checked — and which are refused; a subtree or a large selection needs a second
 * step where the admin types the number of articles.
 */
export const BulkTrashModal = ({ ids, titles, isPending, onConfirm, onClose }: BulkTrashModalProps) => {
  const locale = useLocale();
  const t = locale.articleTrash.bulk;
  const [withChildren, setWithChildren] = useState(false);
  const [step, setStep] = useState<'review' | 'confirm'>('review');
  const [typed, setTyped] = useState('');

  const preview = useQuery({
    queryKey: ['bulkTrashPreview', ids, withChildren],
    queryFn: () => previewBulkTrash({ ids, withChildren }),
  });

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isPending) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPending, onClose]);

  const articles = preview.data?.articles ?? [];
  const refused = preview.data?.refused ?? [];
  const total = articles.length;
  const descendants = articles.filter((article) => !article.selected).length;
  const needsTypedConfirm = withChildren || total >= BULK_TRASH_TYPED_CONFIRM_FROM;
  const ready = preview.isSuccess && total > 0 && !preview.isFetching;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(20,20,18,0.35)] p-4 backdrop-blur-sm">
      <Card className="flex max-h-[90vh] w-full max-w-md flex-col" role="dialog" aria-modal="true" aria-labelledby="bulk-trash-title">
        <div className="border-b border-[var(--color-border-soft)] px-5 py-4">
          <p id="bulk-trash-title" className="m-0 text-[15px] font-semibold text-[var(--color-ink-strong)]">
            {step === 'review' ? t.title : t.confirmTitle}
          </p>
        </div>

        {step === 'review' ? (
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5 py-4 text-sm text-[var(--color-ink-default)]">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={withChildren}
                disabled={isPending}
                onChange={(event) => setWithChildren(event.target.checked)}
              />
              <span>
                <span className="font-medium text-[var(--color-ink-strong)]">{t.withChildren}</span>
                <span className="block text-xs text-[var(--color-ink-muted)]">{t.withChildrenHint}</span>
              </span>
            </label>

            {preview.isPending || preview.isFetching ? <p className="m-0" role="status">{t.loading}</p> : null}
            {preview.isError ? (
              <p role="alert" className="m-0 text-red-600">{`${t.loadError}: ${extractApiErrorMessage(preview.error)}`}</p>
            ) : null}
            {preview.isSuccess && !preview.isFetching ? (
              <>
                <p className="m-0 font-medium text-[var(--color-ink-strong)]" data-testid="bulk-trash-count">
                  {total === 0
                    ? t.nothing
                    : descendants > 0
                      ? formatMessage(t.willMoveWithChildren, { count: total, descendants })
                      : formatMessage(t.willMove, { count: total })}
                </p>
                {total > 0 ? (
                  <ul aria-label={t.listLabel} className="m-0 max-h-48 list-none overflow-y-auto p-0">
                    {articles.map((article) => (
                      <li key={article.id} style={{ paddingInlineStart: `${article.depth * 1.25}rem` }}>
                        {article.title}
                        {article.selected ? null : <span className="ms-1 text-[var(--color-ink-muted)]">{t.descendant}</span>}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {refused.length > 0 ? (
                  <div>
                    <p className="m-0 font-medium">{formatMessage(t.refused, { count: refused.length })}</p>
                    <ul className="mb-0 mt-1 list-disc ps-5 text-[var(--color-ink-muted)]">
                      {refused.map((entry) => (
                        <li key={entry.id}>
                          {`${titles.get(entry.id) ?? `#${entry.id}`}: ${translateApiError(entry.code ?? undefined)}`}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-col gap-3 px-5 py-4 text-sm text-[var(--color-ink-default)]">
            <p className="m-0">{formatMessage(t.confirm, { count: total })}</p>
            <label className="flex flex-col gap-1">
              <span>{formatMessage(t.typeCount, { count: total })}</span>
              <Input
                inputMode="numeric"
                autoComplete="off"
                value={typed}
                disabled={isPending}
                onChange={(event) => setTyped(event.target.value)}
              />
            </label>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-[var(--color-border-soft)] px-5 py-3">
          {step === 'confirm' ? (
            <Button className="me-auto" onClick={() => setStep('review')} disabled={isPending}>
              {t.back}
            </Button>
          ) : null}
          <Button onClick={onClose} disabled={isPending}>
            {t.cancel}
          </Button>
          {step === 'review' && needsTypedConfirm ? (
            <Button
              variant="primary"
              disabled={!ready || isPending}
              onClick={() => {
                setTyped('');
                setStep('confirm');
              }}
            >
              {t.next}
            </Button>
          ) : (
            <Button
              variant="danger"
              disabled={!ready || isPending || (step === 'confirm' && typed.trim() !== String(total))}
              onClick={() => onConfirm(withChildren)}
            >
              {t.apply}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
};

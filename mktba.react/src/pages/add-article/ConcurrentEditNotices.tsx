import { useEffect, useRef } from 'react';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import type { ArticleEditorPresenceDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';

/** «Эту статью сейчас тоже редактирует …» (E-16, #146): only a warning, nothing is locked. */
export const EditingPresenceNotice = ({ others }: { others: ArticleEditorPresenceDto[] }) => {
  const t = useLocale().editArticlePage.concurrentEditing;
  if (others.length === 0) {
    return null;
  }

  const names = others.map((other) => other.displayName?.trim() || t.unnamed).join(', ');
  return (
    <section
      role="status"
      data-testid="editing-presence"
      className="mb-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm"
    >
      <p className="m-0 font-semibold">{formatMessage(others.length === 1 ? t.one : t.many, { names })}</p>
      <p className="mt-1 mb-0">{t.hint}</p>
    </section>
  );
};

type VersionConflictDialogProps = {
  isBusy: boolean;
  onCompare: () => void;
  onKeepMine: () => void;
  onTakeTheirs: () => void;
  onClose: () => void;
};

/**
 * A save refused because the article was saved by someone else since it was loaded (409
 * `article_version_conflict`). The edits stay in the editor whatever is chosen, except «отбросить».
 */
export const VersionConflictDialog = ({ isBusy, onCompare, onKeepMine, onTakeTheirs, onClose }: VersionConflictDialogProps) => {
  const t = useLocale().editArticlePage.versionConflict;
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    overlayRef.current?.querySelector<HTMLButtonElement>('[data-compare]')?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div ref={overlayRef} className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(20,20,18,0.35)] p-4 backdrop-blur-sm">
      <Card
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="version-conflict-title"
        aria-describedby="version-conflict-description"
        className="w-full max-w-xl"
      >
        <div className="border-b border-[var(--color-border-soft)] px-6 py-5">
          <h2 id="version-conflict-title" className="m-0 text-xl font-semibold text-[var(--color-ink-strong)]">{t.title}</h2>
        </div>
        <div className="space-y-3 px-6 py-5">
          <p id="version-conflict-description" className="m-0 text-sm leading-7 text-[var(--color-ink-muted)]">{t.description}</p>
          <p className="m-0 text-sm leading-7 text-[var(--color-ink-muted)]">{t.keepMineHint}</p>
        </div>
        <div className="flex flex-col gap-2 border-t border-[var(--color-border-soft)] px-6 py-4 sm:items-end">
          <Button data-compare variant="primary" onClick={onCompare} disabled={isBusy}>{t.compare}</Button>
          <Button variant="secondary" onClick={onKeepMine} disabled={isBusy}>{t.keepMine}</Button>
          <Button variant="ghost" onClick={onTakeTheirs} disabled={isBusy}>{t.takeTheirs}</Button>
          <Button variant="ghost" onClick={onClose}>{t.close}</Button>
        </div>
      </Card>
    </div>
  );
};

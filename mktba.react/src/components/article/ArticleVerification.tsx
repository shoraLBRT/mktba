import { useRef, useState, type ComponentType } from 'react';
import { useFormat, useLocale } from '../../localization/hooks';
import { confirmationsOf, summarizeMarks } from '../../shared/articleVerification';
import type { ArticleVerificationMarkDto, SchoolDto } from '../../shared/types/ApiTypes';
import { Avatar } from '../Avatar';
import type { VerificationDialogProps } from './VerificationDialog';

type ArticleVerificationProps = {
  /** The latest mark of each verified scholar, the newest revision first (`GET /articles/{id}/verification`). */
  marks?: readonly ArticleVerificationMarkDto[] | null;
  /** The canonical schools, for the madhab names. */
  schools?: readonly SchoolDto[] | null;
};

const AVATAR_SIZE = 32;
/** The pictures the row shows at most; the number beside them and the dialog have everyone. */
const MAX_AVATARS = 5;

/**
 * The scholars' marks under the article (V-04, #120; V-10, #368): a small caption, the scholars'
 * overlapping pictures and a number, all in the server's HTML; a click opens the table of every mark
 * (`VerificationDialog`, loaded then). Only current confirmations are called «Подтверждено учёными»,
 * pictured and counted; found errors are always spelled out beside them. Without a confirmation the
 * caption is neutral and the words say what the marks are. Nothing while no scholar has marked the
 * article. On paper (R-19) the marks are one line of text.
 */
export const ArticleVerification = ({ marks, schools }: ArticleVerificationProps) => {
  const t = useLocale().articlePage.verification;
  const format = useFormat();
  const buttonRef = useRef<HTMLButtonElement>(null);
  // Kept in state instead of `React.lazy`, which would remember a failed load: another click tries again.
  const [Dialog, setDialog] = useState<ComponentType<VerificationDialogProps> | null>(null);
  const [failed, setFailed] = useState(false);
  if (!marks || marks.length === 0) return null;

  const summary = summarizeMarks(marks);
  const confirmations = confirmationsOf(marks);
  const isConfirmed = confirmations.length > 0;
  const confirmedText = isConfirmed ? format.plural(t.confirmed, summary.confirmed) : null;
  const errorsText = summary.errors > 0 ? format.plural(t.errors, summary.errors) : null;
  const previousText = summary.previous > 0 ? format.plural(t.previous, summary.previous) : null;

  const open = async () => {
    setFailed(false);
    try {
      const { VerificationDialog } = await import('./VerificationDialog');
      setDialog(() => VerificationDialog);
    } catch {
      setFailed(true);
    }
  };

  const close = () => {
    setDialog(null);
    buttonRef.current?.focus();
  };

  return (
    <div className="min-w-0" data-testid="article-verification">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        onClick={() => void open()}
        className="group flex max-w-full cursor-pointer flex-col items-start gap-2 rounded-lg text-start text-[14px] text-[var(--color-ink-muted)] print:hidden"
      >
        <span className="text-[12px] group-hover:text-[var(--color-ink-strong)]">{isConfirmed ? t.confirmedTitle : t.title}</span>
        {' '}
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className="flex -space-x-2 text-[13px]" data-testid="article-verification-avatars">
            {(isConfirmed ? confirmations : marks).slice(0, MAX_AVATARS).map((mark, index) => (
              <span key={`${mark.scholarAvatarUrl ?? mark.scholarName ?? ''}-${index}`} className="relative rounded-full ring-2 ring-[var(--color-surface)]">
                <Avatar name={mark.scholarName} url={mark.scholarAvatarUrl} size={AVATAR_SIZE} />
              </span>
            ))}
          </span>
          {isConfirmed && (
            <span className="font-semibold text-[var(--color-ink-strong)]" data-testid="article-verification-count">
              {format.number(confirmations.length)}
            </span>
          )}
          {' '}
          {errorsText && <span className="text-red-700">{errorsText}</span>}
          {' '}
          {!isConfirmed && previousText && <span>{previousText}</span>}
        </span>
      </button>
      {failed && <p role="alert" className="m-0 mt-2 text-sm text-red-700 print:hidden">{t.loadError}</p>}
      {/* The caption and the parts as one line: the pictures say nothing on paper. */}
      <p className="m-0 hidden text-sm print:block" data-testid="article-verification-print">
        {`${t.title}: ${[confirmedText, errorsText, previousText].filter(Boolean).join(t.partsDivider)}`}
      </p>
      {Dialog && <Dialog marks={marks} schools={schools ?? []} onClose={close} />}
    </div>
  );
};

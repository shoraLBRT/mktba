import {
  BookOpenText,
  Bold,
  FileSymlink,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Pilcrow,
  Quote,
  Redo2,
  Superscript,
  Table,
  Undo2,
} from 'lucide-react';
import { useLocale } from '../../localization/hooks';
import { Button } from '../../shared/ui/Button';
import type { PlainBlockKind } from './types';

export type FormatAction = 'bold' | 'italic' | 'link' | 'bulletList' | 'orderedList' | 'quote' | 'footnote';

type EditorBottomToolbarProps = {
  disabled: boolean;
  onFormat: (action: FormatAction) => void;
  /** Opens the article picker; the link goes where the cursor of the active text is. */
  onInsertArticleLink: () => void;
  /** Opens the file picker; the uploaded image goes where the cursor of the active text is (U-08). */
  onInsertImage: () => void;
  /** Opens the table dialog for the table at the cursor of the active text, or a new one (E-07). */
  onInsertTable: () => void;
  /** Opens the ayah and hadith dialog for the block at the cursor of the active text, or a new one (E-08). */
  onInsertScripture: () => void;
  /** Undo and redo in the rich text that has the focus (also Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y). */
  onUndo: () => void;
  onRedo: () => void;
  onAddBlock: (kind: PlainBlockKind) => void;
};

const ToolbarIconButton = ({
  icon: Icon,
  label,
  onClick,
  disabled,
  mirrored = false,
}: {
  icon: typeof Bold;
  label: string;
  onClick: () => void;
  disabled: boolean;
  /** A direction-bearing icon (undo/redo) is mirrored in a right-to-left interface (#113). */
  mirrored?: boolean;
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    onClick={onClick}
    disabled={disabled}
    className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)] disabled:cursor-not-allowed disabled:opacity-40"
  >
    <Icon size={14} className={mirrored ? 'rtl:-scale-x-100' : undefined} />
  </button>
);

export const EditorBottomToolbar = ({ disabled, onFormat, onInsertArticleLink, onInsertImage, onInsertTable, onInsertScripture, onUndo, onRedo, onAddBlock }: EditorBottomToolbarProps) => {
  const locale = useLocale();
  const t = locale.addArticleEditor.bottomToolbar;
  const addActions: Array<{ kind: PlainBlockKind; label: string; icon: typeof Pilcrow }> = [
    { kind: 'paragraph', label: t.addBlock.paragraph, icon: Pilcrow },
    { kind: 'heading2', label: t.addBlock.heading2, icon: Heading2 },
    { kind: 'heading3', label: t.addBlock.heading3, icon: Heading3 },
  ];

  return (
    <div className="sticky bottom-4 z-10 mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-0.5 rounded-xl border border-[var(--color-border-soft)] bg-surface/94 px-1 py-1 shadow-[0_18px_48px_rgba(28,27,24,0.08)] backdrop-blur-sm">
          <ToolbarIconButton icon={Bold} label={t.formatting.bold} onClick={() => onFormat('bold')} disabled={disabled} />
          <ToolbarIconButton icon={Italic} label={t.formatting.italic} onClick={() => onFormat('italic')} disabled={disabled} />
          <ToolbarIconButton icon={LinkIcon} label={t.formatting.link} onClick={() => onFormat('link')} disabled={disabled} />
          <ToolbarIconButton icon={FileSymlink} label={t.formatting.articleLink} onClick={onInsertArticleLink} disabled={disabled} />
          <ToolbarIconButton icon={ImagePlus} label={t.formatting.image} onClick={onInsertImage} disabled={disabled} />
          <ToolbarIconButton icon={Table} label={t.formatting.table} onClick={onInsertTable} disabled={disabled} />
          <ToolbarIconButton icon={BookOpenText} label={t.formatting.scripture} onClick={onInsertScripture} disabled={disabled} />
          <ToolbarIconButton icon={List} label={t.formatting.bulletList} onClick={() => onFormat('bulletList')} disabled={disabled} />
          <ToolbarIconButton icon={ListOrdered} label={t.formatting.orderedList} onClick={() => onFormat('orderedList')} disabled={disabled} />
          <ToolbarIconButton icon={Quote} label={t.formatting.quote} onClick={() => onFormat('quote')} disabled={disabled} />
          <ToolbarIconButton icon={Superscript} label={t.formatting.footnote} onClick={() => onFormat('footnote')} disabled={disabled} />
          <ToolbarIconButton icon={Undo2} label={t.formatting.undo} onClick={onUndo} disabled={disabled} mirrored />
          <ToolbarIconButton icon={Redo2} label={t.formatting.redo} onClick={onRedo} disabled={disabled} mirrored />
        </div>

        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--color-border-soft)] bg-surface/94 px-1.5 py-1 shadow-[0_18px_48px_rgba(28,27,24,0.08)] backdrop-blur-sm">
          {addActions.map(({ kind, label, icon: Icon }) => (
            <Button
              key={kind}
              className="gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--color-ink-muted)] shadow-none hover:text-[var(--color-ink-strong)]"
              onClick={() => onAddBlock(kind)}
              disabled={disabled}
            >
              <Icon size={12} />
              {label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
};

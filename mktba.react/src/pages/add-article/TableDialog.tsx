import { useEffect, useId, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Input } from '../../shared/ui/Input';
import { emptyTable, tableToMarkdown, type TableData } from './tableMarkdown';

type TableDialogProps = {
  /** The table at the caret when «Таблица» was pressed; null makes a new one. */
  initial: TableData | null;
  /** The table's GFM Markdown, to insert (or to put in place of the table it was opened with). */
  onApply: (markdown: string) => void;
  onClose: () => void;
};

const MAX_ROWS = 50;
const MAX_COLUMNS = 10;

const iconButton =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--color-ink-muted)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)] disabled:cursor-not-allowed disabled:opacity-40';

const cellInput = 'min-w-[7rem] rounded-md px-2 py-1.5';

/**
 * Makes or changes a table of the article's text (E-07, #143) as a grid of cells: the first row is
 * the header; rows and columns are added at the end and removed by their own buttons. The result is
 * a GFM table, which the editor keeps as a raw Markdown block and the reader renders as a table.
 */
export const TableDialog = ({ initial, onApply, onClose }: TableDialogProps) => {
  const t = useLocale().addArticleEditor.richText.tableDialog;
  const titleId = useId();
  const hintId = useId();
  const [table, setTable] = useState<TableData>(() => initial ?? emptyTable());
  const columns = table.rows[0]?.length ?? 0;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const setCell = (rowIndex: number, columnIndex: number, value: string) =>
    setTable((current) => ({
      ...current,
      rows: current.rows.map((row, r) => (r === rowIndex ? row.map((cell, c) => (c === columnIndex ? value : cell)) : row)),
    }));
  const addRow = () => setTable((current) => ({ ...current, rows: [...current.rows, Array<string>(columns).fill('')] }));
  const addColumn = () =>
    setTable((current) => ({ rows: current.rows.map((row) => [...row, '']), align: [...current.align, null] }));
  const removeRow = (rowIndex: number) =>
    setTable((current) => ({ ...current, rows: current.rows.filter((_, r) => r !== rowIndex) }));
  const removeColumn = (columnIndex: number) =>
    setTable((current) => ({
      rows: current.rows.map((row) => row.filter((_, c) => c !== columnIndex)),
      align: current.align.filter((_, c) => c !== columnIndex),
    }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(20,20,18,0.35)] p-4 backdrop-blur-sm">
      <Card role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={hintId} className="flex max-h-full w-full max-w-3xl flex-col">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            onApply(tableToMarkdown(table));
          }}
        >
          <div className="flex items-center justify-between border-b border-[var(--color-border-soft)] px-6 py-5">
            <h2 id={titleId} className="m-0 text-xl font-semibold text-[var(--color-ink-strong)]">{initial ? t.editTitle : t.title}</h2>
            <button type="button" onClick={onClose} aria-label={t.cancel} className={iconButton}>
              <X size={18} />
            </button>
          </div>
          <div className="min-h-0 space-y-3 overflow-auto px-6 py-5">
            <p id={hintId} className="m-0 text-xs text-[var(--color-ink-subtle)]">{t.hint}</p>
            <table className="border-separate border-spacing-1">
              <thead>
                <tr>
                  {Array.from({ length: columns }, (_, c) => (
                    <th key={c} scope="col" className="p-0 text-center font-normal">
                      <button
                        type="button"
                        className={`${iconButton} mx-auto`}
                        aria-label={formatMessage(t.removeColumn, { column: c + 1 })}
                        disabled={columns <= 1}
                        onClick={() => removeColumn(c)}
                      >
                        <X size={14} />
                      </button>
                    </th>
                  ))}
                  <td />
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) => (
                      <td key={c} className="p-0">
                        <Input
                          type="text"
                          value={cell}
                          autoFocus={r === 0 && c === 0}
                          aria-label={r === 0 ? formatMessage(t.headerCell, { column: c + 1 }) : formatMessage(t.cell, { row: r, column: c + 1 })}
                          className={r === 0 ? `${cellInput} font-semibold` : cellInput}
                          onChange={(event) => setCell(r, c, event.target.value)}
                        />
                      </td>
                    ))}
                    <td className="p-0">
                      {r > 0 ? (
                        <button
                          type="button"
                          className={iconButton}
                          aria-label={formatMessage(t.removeRow, { row: r })}
                          disabled={table.rows.length <= 2}
                          onClick={() => removeRow(r)}
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex gap-2">
              <Button type="button" className="gap-1 px-2 py-1 text-xs" onClick={addRow} disabled={table.rows.length > MAX_ROWS}>
                <Plus size={12} aria-hidden="true" />
                {t.addRow}
              </Button>
              <Button type="button" className="gap-1 px-2 py-1 text-xs" onClick={addColumn} disabled={columns >= MAX_COLUMNS}>
                <Plus size={12} aria-hidden="true" />
                {t.addColumn}
              </Button>
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-[var(--color-border-soft)] px-6 py-4">
            <Button type="button" onClick={onClose}>{t.cancel}</Button>
            <Button type="submit" variant="primary">{initial ? t.save : t.insert}</Button>
          </div>
        </form>
      </Card>
    </div>
  );
};

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { TableDialog } from './TableDialog';
import type { TableData } from './tableMarkdown';

const renderDialog = (initial: TableData | null) => {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <LocalizationProvider>
      <TableDialog initial={initial} onApply={onApply} onClose={onClose} />
    </LocalizationProvider>,
  );
  return { onApply, onClose };
};

const cell = (name: string) => screen.getByRole('textbox', { name });

describe('TableDialog (E-07)', () => {
  it('given a new table, when cells are filled and a row is added, then the GFM table is inserted', () => {
    const { onApply } = renderDialog(null);

    expect(screen.getByRole('heading', { name: 'Таблица' })).toBeTruthy();
    fireEvent.change(cell('Заголовок столбца 1'), { target: { value: 'Мазхаб' } });
    fireEvent.click(screen.getByRole('button', { name: 'Удалить столбец 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Строка' }));
    fireEvent.change(cell('Строка 3, столбец 2'), { target: { value: 'a|b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Вставить' }));

    expect(onApply).toHaveBeenCalledWith('| Мазхаб |  |\n| --- | --- |\n|  |  |\n|  |  |\n|  | a\\|b |');
  });

  it('given a table at the caret, when a row is removed and saved, then the rest is kept with its alignment', () => {
    const { onApply } = renderDialog({ rows: [['a', 'b'], ['1', '2'], ['3', '4']], align: ['right', null] });

    expect(screen.getByRole('heading', { name: 'Изменить таблицу' })).toBeTruthy();
    expect((cell('Строка 2, столбец 2') as HTMLInputElement).value).toBe('4');
    fireEvent.click(screen.getByRole('button', { name: 'Удалить строку 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));

    expect(onApply).toHaveBeenCalledWith('| a | b |\n| ---: | --- |\n| 3 | 4 |');
  });

  it('given the last body row or column, when shown, then it cannot be removed', () => {
    renderDialog({ rows: [['a'], ['1']], align: [null] });

    expect((screen.getByRole('button', { name: 'Удалить строку 1' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Удалить столбец 1' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('given the dialog, when Escape is pressed, then it asks to close', () => {
    const { onClose } = renderDialog(null);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

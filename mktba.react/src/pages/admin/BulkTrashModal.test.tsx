import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { previewBulkTrash } from '../../services/Article/trashService';
import { translateApiError } from '../../shared/api-client/apiError';
import { BulkTrashModal } from './BulkTrashModal';

vi.mock('../../services/Article/trashService', () => ({ previewBulkTrash: vi.fn() }));

const preview = vi.mocked(previewBulkTrash);

const renderModal = (onConfirm = vi.fn()) => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LocalizationProvider>
        <BulkTrashModal
          ids={[1, 2]}
          titles={new Map([[1, 'Намаз'], [2, 'Пост']])}
          isPending={false}
          onConfirm={onConfirm}
          onClose={vi.fn()}
        />
      </LocalizationProvider>
    </QueryClientProvider>,
  );
  return onConfirm;
};

describe('BulkTrashModal', () => {
  beforeEach(() => {
    preview.mockReset().mockImplementation(async ({ withChildren }) =>
      withChildren
        ? {
            articles: [
              { id: 1, title: 'Намаз', parentArticleId: null, depth: 0, selected: true },
              { id: 3, title: 'Время намаза', parentArticleId: 1, depth: 1, selected: false },
              { id: 2, title: 'Пост', parentArticleId: null, depth: 0, selected: true },
            ],
            refused: [],
          }
        : {
            articles: [{ id: 2, title: 'Пост', parentArticleId: null, depth: 0, selected: true }],
            refused: [{ id: 1, ok: false, code: 'article_has_children' }],
          },
    );
  });

  it('without the checkbox lists the refused parent and trashes the rest in one step', async () => {
    const onConfirm = renderModal();

    expect((await screen.findByTestId('bulk-trash-count')).textContent).toContain('В корзину будет перемещено статей: 1.');
    expect(screen.getByText(`Намаз: ${translateApiError('article_has_children')}`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Переместить в корзину' }));

    expect(onConfirm).toHaveBeenCalledWith(false);
    expect(preview).toHaveBeenCalledWith({ ids: [1, 2], withChildren: false });
  });

  it('with the checkbox shows the exact count with descendants and asks to type it before trashing', async () => {
    const onConfirm = renderModal();
    await screen.findByTestId('bulk-trash-count');

    fireEvent.click(screen.getByRole('checkbox', { name: /Удалить вместе с дочерними статьями/ }));

    await waitFor(() =>
      expect(screen.getByTestId('bulk-trash-count').textContent).toContain('статей: 3, из них дочерних: 1'),
    );
    const list = screen.getByRole('list', { name: 'Статьи, которые уйдут в корзину' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('(дочерняя)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
    const apply = screen.getByRole('button', { name: 'Переместить в корзину' });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    const input = screen.getByRole('textbox', { name: 'Введите число 3, чтобы подтвердить' });
    fireEvent.change(input, { target: { value: '2' } });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: '3' } });
    fireEvent.click(apply);

    expect(onConfirm).toHaveBeenCalledWith(true);
  });
});

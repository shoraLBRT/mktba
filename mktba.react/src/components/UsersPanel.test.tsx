import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../localization/provider';
import { getUsers } from '../services/adminService';
import { blockUser, changeUserRole, unblockUser } from '../services/inviteService';
import type { UserSummaryDto } from '../shared/types/ApiTypes';
import { UsersPanel } from './UsersPanel';

vi.mock('../services/adminService', () => ({ getUsers: vi.fn() }));
vi.mock('../services/inviteService', () => ({ changeUserRole: vi.fn(), blockUser: vi.fn(), unblockUser: vi.fn() }));

const fetchUsers = vi.mocked(getUsers);
const block = vi.mocked(blockUser);
const unblock = vi.mocked(unblockUser);

const user = (overrides: Partial<UserSummaryDto>): UserSummaryDto => ({
  id: 1,
  email: 'reader@mktba.ru',
  displayName: null,
  role: 'Reader',
  createdAtUtc: '2026-11-01T08:00:00Z',
  blockedAtUtc: null,
  ...overrides,
});

const renderPanel = (onNotice = vi.fn()) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <LocalizationProvider>
        <UsersPanel onNotice={onNotice} />
      </LocalizationProvider>
    </QueryClientProvider>,
  );
  return { onNotice };
};

describe('UsersPanel', () => {
  beforeEach(() => {
    fetchUsers.mockReset();
    block.mockReset();
    unblock.mockReset();
    vi.mocked(changeUserRole).mockReset();
    fetchUsers.mockResolvedValue([
      user({ id: 1, email: 'ahmad@mktba.ru', displayName: 'Ахмад', role: 'Author' }),
      user({ id: 2, email: 'yusuf@mktba.ru', role: 'Scholar', blockedAtUtc: '2026-11-20T08:00:00Z' }),
      user({ id: 3, email: 'reader@mktba.ru' }),
    ]);
  });

  afterEach(() => vi.restoreAllMocks());

  it('given users, when searching by name and filtering by role, then shows only the matching ones', async () => {
    renderPanel();
    expect(await screen.findAllByTestId('user-row')).toHaveLength(3);
    expect(screen.getByText('Заблокирован')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: 'ахм' } });
    expect(screen.getAllByTestId('user-row')).toHaveLength(1);
    expect(screen.getByText('ahmad@mktba.ru')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Поиск'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Фильтр по роли'), { target: { value: 'Scholar' } });
    expect(screen.getAllByTestId('user-row')).toHaveLength(1);
    expect(screen.getByText('Показано: 1 из 3')).toBeTruthy();
  });

  it('given a user who is not blocked, when the admin confirms blocking, then calls the API for that user', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    block.mockResolvedValue(user({ id: 3, blockedAtUtc: '2026-11-28T08:00:00Z' }));
    const { onNotice } = renderPanel();

    const buttons = await screen.findAllByRole('button', { name: 'Заблокировать' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);

    await waitFor(() => expect(onNotice).toHaveBeenCalledWith('success', 'Пользователь заблокирован'));
    expect(block.mock.calls[0][0]).toBe(3);
  });

  it('given the admin cancels the confirmation, when blocking, then nothing is sent', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPanel();

    fireEvent.click((await screen.findAllByRole('button', { name: 'Заблокировать' }))[0]);

    expect(block).not.toHaveBeenCalled();
  });

  it('given a blocked user, when unblocked, then calls the API for that user', async () => {
    unblock.mockResolvedValue(user({ id: 2 }));
    const { onNotice } = renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Разблокировать' }));

    await waitFor(() => expect(onNotice).toHaveBeenCalledWith('success', 'Блокировка снята'));
    expect(unblock.mock.calls[0][0]).toBe(2);
  });
});

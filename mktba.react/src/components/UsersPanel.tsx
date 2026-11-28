import { useId, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { USER_ROLES } from '../auth/roleAccess';
import { APP_CONSTANTS } from '../constants/AppConstants';
import { formatMessage } from '../localization';
import { useFormat, useLocale } from '../localization/hooks';
import { getUsers } from '../services/adminService';
import { blockUser, changeUserRole, unblockUser } from '../services/inviteService';
import type { UserRole, UserSummaryDto } from '../shared/types/ApiTypes';
import { Button } from '../shared/ui/Button';
import { Card } from '../shared/ui/Card';
import { Input } from '../shared/ui/Input';

type UsersPanelProps = {
  onNotice: (kind: 'success' | 'error', message: string) => void;
};

const labelClass = 'mb-1 block text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--color-ink-subtle)]';
const selectClass = 'h-9 rounded-lg border border-[var(--color-border-soft)] bg-surface px-2 text-sm';

const matches = (user: UserSummaryDto, query: string) =>
  user.email.toLowerCase().includes(query) || (user.displayName ?? '').toLowerCase().includes(query);

/**
 * Every user (U-04, U-10): search by email or name, filter by role, change a role, block and unblock.
 * The API keeps the last working admin an admin and refuses to let an admin block themselves.
 */
export const UsersPanel = ({ onNotice }: UsersPanelProps) => {
  const locale = useLocale();
  const format = useFormat();
  const t = locale.adminPage;
  const fieldId = useId();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<UserRole | ''>('');
  const usersQuery = useQuery({ queryKey: [APP_CONSTANTS.QUERY_KEYS.ADMIN_USERS], queryFn: getUsers });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [APP_CONSTANTS.QUERY_KEYS.ADMIN_USERS] });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: number; role: UserRole }) => changeUserRole(id, role),
    onSuccess: () => onNotice('success', t.userRoleChanged),
    onError: (error) => onNotice('error', (error as Error).message),
    onSettled: refresh,
  });

  const blockMutation = useMutation({
    mutationFn: ({ id, block }: { id: number; block: boolean }) => (block ? blockUser(id) : unblockUser(id)),
    onSuccess: (_, { block }) => onNotice('success', block ? t.userBlocked : t.userUnblocked),
    onError: (error) => onNotice('error', (error as Error).message),
    onSettled: refresh,
  });

  const allUsers = usersQuery.data ?? [];
  const query = search.trim().toLowerCase();
  const users = allUsers.filter((user) => (!roleFilter || user.role === roleFilter) && (!query || matches(user, query)));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-[var(--color-ink-strong)]">{t.usersTitle}</h2>
        <p className="mt-2 text-sm text-[var(--color-ink-muted)]">{t.usersDescription}</p>
      </div>
      <Card className="p-6">
        <div className="mb-4 grid gap-4 sm:grid-cols-[2fr_1fr] sm:items-end">
          <div>
            <label htmlFor={`${fieldId}-search`} className={labelClass}>
              {t.usersSearchLabel}
            </label>
            <Input
              id={`${fieldId}-search`}
              type="search"
              value={search}
              placeholder={t.usersSearchPlaceholder}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${fieldId}-role`} className={labelClass}>
              {t.usersRoleFilterLabel}
            </label>
            <select
              id={`${fieldId}-role`}
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as UserRole | '')}
              className={`${selectClass} w-full`}
            >
              <option value="">{t.usersRoleFilterAll}</option>
              {USER_ROLES.map((value) => (
                <option key={value} value={value}>
                  {locale.userRole[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {usersQuery.isSuccess ? (
          <p className="text-xs text-[var(--color-ink-muted)]">
            {formatMessage(t.usersCount, { shown: users.length, total: allUsers.length })}
          </p>
        ) : null}
        {usersQuery.isSuccess && users.length === 0 ? <p className="mt-3 text-sm text-[var(--color-ink-muted)]">{t.usersEmpty}</p> : null}
        <ul className="divide-y divide-[var(--color-border-soft)]">
          {users.map((user) => (
            <li key={user.id} className="flex flex-wrap items-center gap-3 py-3" data-testid="user-row">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-[var(--color-ink-strong)]">
                  {user.email}
                  {user.blockedAtUtc ? (
                    <span className="ms-2 rounded bg-[var(--color-surface-muted)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--color-ink-subtle)]">
                      {t.userBlockedBadge}
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-[var(--color-ink-muted)]">
                  {user.displayName ? `${user.displayName} · ` : ''}
                  {t.userSince} {format.date(user.createdAtUtc, 'short')}
                </p>
              </div>
              <select
                aria-label={`${t.inviteRoleLabel}: ${user.email}`}
                value={user.role}
                disabled={roleMutation.isPending}
                onChange={(event) => roleMutation.mutate({ id: user.id, role: event.target.value as UserRole })}
                className={selectClass}
              >
                {USER_ROLES.map((value) => (
                  <option key={value} value={value}>
                    {locale.userRole[value]}
                  </option>
                ))}
              </select>
              {user.blockedAtUtc ? (
                <Button
                  variant="secondary"
                  disabled={blockMutation.isPending}
                  onClick={() => blockMutation.mutate({ id: user.id, block: false })}
                >
                  {t.userUnblock}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  disabled={blockMutation.isPending}
                  onClick={() => {
                    if (window.confirm(formatMessage(t.userBlockConfirm, { email: user.email }))) {
                      blockMutation.mutate({ id: user.id, block: true });
                    }
                  }}
                >
                  {t.userBlock}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
};

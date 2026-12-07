import React, { useEffect, useId, useRef, useState } from 'react';
import { Bell, LayoutDashboard, LogOut, NotebookPen, UserRound, type LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useCurrentUser } from '../auth/useCurrentUser';
import { APP_CONSTANTS } from '../constants/AppConstants';
import { adminSectionPath } from '../layouts/adminSections';
import { formatMessage } from '../localization';
import { useLocale } from '../localization/hooks';
import { getUnreadNotificationCount } from '../services/notificationService';
import { getMyProfile } from '../services/profileService';
import { useSession } from '../services/session';
import { authorInitial } from '../shared/author';
import { unreadBadge } from '../shared/notifications';

export type UserMenuProps = { onLogOut: () => void };

const ITEM_CLASS =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-start text-[13px] text-[var(--color-ink-default)] transition-colors hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)]';
const BADGE_CLASS =
  'min-w-[18px] rounded-full bg-[var(--color-brand-forest)] px-1 text-center text-[10px] font-semibold leading-[18px] text-on-brand';

/** The picture, else the first letter of the name, else an icon; a picture that fails to load gives way to the letter. */
const Avatar: React.FC<{ name: string; url: string | null | undefined }> = ({ name, url }) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  return (
    <span className="relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[var(--color-border-soft)] text-[13px] font-semibold text-[var(--color-brand-forest)]">
      {name ? <span aria-hidden="true">{authorInitial(name)}</span> : <UserRound size={15} aria-hidden="true" />}
      {url && url !== failedUrl ? (
        <img
          src={url}
          alt=""
          width={28}
          height={28}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
    </span>
  );
};

/**
 * The signed-in user's button in the public header and its menu (U-11, #374): own profile,
 * notifications, the admin for those who write articles, log out. A disclosure of plain links, not
 * `role="menu"`, so Tab and middle click work as on any link. `MainLayout` loads it lazily and only
 * with a session, so an anonymous reader never downloads it.
 */
const UserMenu: React.FC<UserMenuProps> = ({ onLogOut }) => {
  const locale = useLocale();
  const t = locale.layout.userMenu;
  const { email } = useSession();
  const { can } = useCurrentUser();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  const { data: profile } = useQuery({
    queryKey: [APP_CONSTANTS.QUERY_KEYS.MY_PROFILE, email],
    queryFn: getMyProfile,
  });
  // Asked for on load and on opening the menu; unlike the admin's bell, a page being read does not poll.
  const { data: unread = 0, refetch: refetchUnread } = useQuery({
    queryKey: [APP_CONSTANTS.QUERY_KEYS.NOTIFICATIONS_UNREAD, email],
    queryFn: getUnreadNotificationCount,
  });

  useEffect(() => {
    if (!open) return undefined;

    const handlePointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('mousedown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const name = profile?.displayName?.trim() ?? '';
  const badge = unreadBadge(unread);
  const buttonLabel = badge ? formatMessage(t.openUnread, { count: unread }) : t.open;

  const renderLink = (to: string, Icon: LucideIcon, label: string) => (
    <li>
      <Link to={to} className={ITEM_CLASS}>
        <Icon size={15} aria-hidden="true" className="shrink-0" />
        {label}
      </Link>
    </li>
  );

  return (
    <div
      ref={rootRef}
      className="relative flex items-center"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (!open) void refetchUnread();
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={buttonLabel}
        title={buttonLabel}
        data-testid="user-menu-button"
        className="relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors hover:bg-[var(--color-page-panel)]"
      >
        <Avatar name={name} url={profile?.avatarUrl} />
        {badge ? (
          <span aria-hidden="true" className={`absolute -top-0.5 -inset-e-0.5 ${BADGE_CLASS}`}>{badge}</span>
        ) : null}
      </button>

      {open ? (
        <div
          id={panelId}
          data-testid="user-menu"
          className="absolute inset-e-0 top-full z-50 mt-2 w-56 rounded-2xl border border-[var(--color-border-soft)] bg-surface p-2 shadow-lg"
        >
          <p className="m-0 truncate px-2.5 py-1.5 text-[12px] font-semibold text-[var(--color-ink-muted)]">{name || email}</p>
          <ul className="m-0 list-none p-0">
            {renderLink(adminSectionPath('profile'), UserRound, t.profile)}
            <li>
              <Link
                to={adminSectionPath('notifications')}
                className={ITEM_CLASS}
                aria-label={badge ? formatMessage(t.notificationsUnread, { count: unread }) : undefined}
              >
                <Bell size={15} aria-hidden="true" className="shrink-0" />
                {t.notifications}
                {badge ? <span aria-hidden="true" className={`ms-auto ${BADGE_CLASS}`}>{badge}</span> : null}
              </Link>
            </li>
            {can('canEditArticles') ? (
              <>
                {renderLink(adminSectionPath('mine'), NotebookPen, t.myArticles)}
                {renderLink(adminSectionPath('dashboard'), LayoutDashboard, t.admin)}
              </>
            ) : null}
            <li className="mt-1 border-t border-[var(--color-border-soft)] pt-1">
              <button type="button" onClick={onLogOut} className={ITEM_CLASS}>
                <LogOut size={15} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
                {locale.layout.actions.logout}
              </button>
            </li>
          </ul>
        </div>
      ) : null}
    </div>
  );
};

export default UserMenu;

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roleAllows } from '../auth/roleAccess';
import { useCurrentUser } from '../auth/useCurrentUser';
import { LocalizationProvider } from '../localization/provider';
import { getUnreadNotificationCount } from '../services/notificationService';
import { getMyProfile } from '../services/profileService';
import { logOut, useSession } from '../services/session';
import type { UserProfileDto, UserRole } from '../shared/types/ApiTypes';
import MainLayout from './MainLayout';

vi.mock('../auth/useCurrentUser', () => ({ useCurrentUser: vi.fn() }));
vi.mock('../services/session', () => ({ useSession: vi.fn(), logOut: vi.fn() }));
vi.mock('../services/profileService', () => ({ getMyProfile: vi.fn() }));
vi.mock('../services/notificationService', () => ({ getUnreadNotificationCount: vi.fn() }));
vi.mock('../components/Sidebar', () => ({ default: () => <nav data-testid="sidebar" /> }));
vi.mock('../components/mazhab/MazhabSelector', () => ({ MazhabSelector: () => null }));
vi.mock('../components/LanguageSwitcher', () => ({ LanguageSwitcher: () => null }));

const signedOut = () => {
  vi.mocked(useSession).mockReturnValue({ accessToken: null, email: null } as ReturnType<typeof useSession>);
  vi.mocked(useCurrentUser).mockReturnValue({ user: undefined, role: undefined, can: () => false });
};

/** Signed in; `role` undefined means `/auth/me` has not answered yet. */
const signedInAs = (role: UserRole | undefined) => {
  vi.mocked(useSession).mockReturnValue({ accessToken: 'token', email: 'user@example.com' } as ReturnType<typeof useSession>);
  vi.mocked(useCurrentUser).mockReturnValue({ user: undefined, role, can: (policy) => roleAllows(role, policy) });
};

const renderLayout = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/']}>
        <LocalizationProvider>
          <Routes>
            <Route element={<MainLayout />}>
              <Route index element={<p>page</p>} />
            </Route>
            <Route path="/admin/profile" element={<p>profile page</p>} />
          </Routes>
        </LocalizationProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const addArticle = () => screen.queryByRole('button', { name: 'Добавить статью' });
const userButton = () => screen.findByRole('button', { name: /^Меню пользователя/ });
const openMenu = async () => {
  fireEvent.click(await userButton());
  return within(screen.getByTestId('user-menu'));
};
const linkNames = (menu: Awaited<ReturnType<typeof openMenu>>) => menu.getAllByRole('link').map((link) => link.textContent);

const profile = (patch: Partial<UserProfileDto> = {}) => ({ displayName: null, avatarUrl: null, ...patch }) as UserProfileDto;

beforeEach(() => {
  vi.mocked(getMyProfile).mockResolvedValue(profile());
  vi.mocked(getUnreadNotificationCount).mockResolvedValue(0);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('MainLayout header', () => {
  it.each<UserRole>(['Author', 'Admin'])('given a signed-in %s, when shown, then offers to add an article (#322)', async (role) => {
    signedInAs(role);
    renderLayout();

    expect(addArticle()).toBeTruthy();
    expect(await userButton()).toBeTruthy();
  });

  it.each<UserRole>(['Reader', 'Scholar'])('given a signed-in %s, when shown, then hides "add article" but keeps the user menu (#322)', async (role) => {
    signedInAs(role);
    renderLayout();

    expect(addArticle()).toBeNull();
    expect(await userButton()).toBeTruthy();
  });

  it('given a session whose role has not loaded yet, when shown, then hides "add article" so it never flashes (#322)', () => {
    signedInAs(undefined);
    renderLayout();

    expect(addArticle()).toBeNull();
  });

  it('given no session, when shown, then has neither button, asks for no profile and offers to sign in', () => {
    signedOut();
    renderLayout();

    expect(addArticle()).toBeNull();
    expect(screen.queryByTestId('user-menu-button')).toBeNull();
    expect(getMyProfile).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Войти' })).toBeTruthy();
  });
});

describe('MainLayout user menu (U-11, #374)', () => {
  it('given a signed-in Reader, when the menu is opened and "My profile" followed, then the profile opens', async () => {
    signedInAs('Reader');
    renderLayout();

    const menu = await openMenu();
    expect(linkNames(menu)).toEqual(['Мой профиль', 'Уведомления']);
    expect(menu.getByText('user@example.com')).toBeTruthy();

    fireEvent.click(menu.getByRole('link', { name: 'Мой профиль' }));
    expect(await screen.findByText('profile page')).toBeTruthy();
  });

  it.each<UserRole>(['Author', 'Admin'])('given a signed-in %s, when the menu is opened, then it also leads to their articles and the admin', async (role) => {
    signedInAs(role);
    renderLayout();

    const menu = await openMenu();

    expect(linkNames(menu)).toEqual(['Мой профиль', 'Уведомления', 'Мои статьи', 'Админка']);
    expect(menu.getByRole('link', { name: 'Мои статьи' }).getAttribute('href')).toBe('/admin/my-articles');
    expect(menu.getByRole('link', { name: 'Админка' }).getAttribute('href')).toBe('/admin');
  });

  it('given unread notifications, when shown, then the button and the menu entry say how many', async () => {
    vi.mocked(getUnreadNotificationCount).mockResolvedValue(3);
    signedInAs('Reader');
    renderLayout();

    expect(await screen.findByRole('button', { name: 'Меню пользователя, непрочитанных уведомлений: 3' })).toBeTruthy();
    const menu = await openMenu();

    expect(menu.getByRole('link', { name: 'Уведомления, непрочитанных: 3' }).getAttribute('href')).toBe('/admin/notifications');
  });

  it('given a name and a picture that does not load, when shown, then the first letter of the name takes its place', async () => {
    vi.mocked(getMyProfile).mockResolvedValue(profile({ displayName: 'ахмад', avatarUrl: 'https://example.com/a.webp' }));
    signedInAs('Reader');
    renderLayout();

    const button = await userButton();
    expect(await within(button).findByText('А')).toBeTruthy();
    const image = button.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('https://example.com/a.webp');

    fireEvent.error(image);
    expect(button.querySelector('img')).toBeNull();
  });

  it('given the open menu, when Escape is pressed, then it closes and the focus returns to the button', async () => {
    signedInAs('Reader');
    renderLayout();
    await openMenu();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByTestId('user-menu')).toBeNull();
    expect(document.activeElement).toBe(await userButton());
  });

  it('given the open menu, when the page outside it is pressed, then it closes', async () => {
    signedInAs('Reader');
    renderLayout();
    await openMenu();

    fireEvent.mouseDown(screen.getByText('page'));

    expect(screen.queryByTestId('user-menu')).toBeNull();
  });

  it('given the open menu, when "log out" is pressed, then the session ends', async () => {
    signedInAs('Reader');
    renderLayout();

    fireEvent.click((await openMenu()).getByRole('button', { name: 'Выйти' }));

    expect(logOut).toHaveBeenCalledOnce();
  });
});

describe('MainLayout navigation drawer', () => {
  it('given a closed drawer, when its button is pressed, then the name and the state follow the drawer', () => {
    renderLayout();
    const button = screen.getByRole('button', { name: 'Открыть панель навигации' });
    expect(button.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(button);

    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-label')).toBe('Закрыть панель навигации');
  });
});

import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { getConsent, openConsentSettings, setConsent } from '../analytics/metrika';
import { VISITOR_KEY } from '../analytics/events';
import { LocalizationProvider } from '../localization/provider';
import PrivacyPage from '../pages/PrivacyPage';
import { CookieConsent } from './CookieConsent';

const renderWithPolicy = () =>
  render(
    <LocalizationProvider>
      <MemoryRouter initialEntries={['/privacy']}>
        <PrivacyPage />
        <CookieConsent />
      </MemoryRouter>
    </LocalizationProvider>,
  );

const banner = () => screen.queryByTestId('cookie-consent');

afterEach(() => {
  localStorage.clear();
});

describe('CookieConsent (N-12, #154)', () => {
  it('given no answer, when shown, then it links to the privacy policy', () => {
    renderWithPolicy();

    expect(screen.getByRole('link', { name: 'Политика конфиденциальности' }).getAttribute('href')).toBe('/privacy');
  });

  it('given an answer, when the page loads, then the banner stays hidden', () => {
    setConsent(false);
    renderWithPolicy();

    expect(banner()).toBeNull();
  });

  it('given a declined consent, when the settings are opened, then the banner shows the choice and can accept', () => {
    setConsent(false);
    renderWithPolicy();

    fireEvent.click(screen.getByRole('button', { name: 'Настройки cookie' }));

    expect(screen.getByTestId('cookie-consent-current').textContent).toBe('Сейчас статистика отклонена.');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Принять' }));
    fireEvent.click(screen.getByRole('button', { name: 'Принять' }));
    expect(getConsent()).toBe(true);
    expect(banner()).toBeNull();
  });

  it('given an accepted consent, when it is withdrawn in the settings, then the consent is false and the visitor id is gone', () => {
    setConsent(true);
    localStorage.setItem(VISITOR_KEY, '2026-11-29 id');
    renderWithPolicy();

    act(() => openConsentSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Отклонить' }));

    expect(getConsent()).toBe(false);
    expect(localStorage.getItem(VISITOR_KEY)).toBeNull();
    expect(banner()).toBeNull();
  });
});

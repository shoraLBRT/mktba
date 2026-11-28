import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalizationProvider } from '../localization/provider';
import { ThemeContext, type ThemePreference } from '../shared/theme';
import { ThemeToggle } from './ThemeToggle';

const Harness = ({ initial }: { initial: ThemePreference }) => {
  const [theme, setTheme] = useState(initial);
  return (
    <LocalizationProvider language="ru">
      <ThemeContext.Provider value={{ theme, setTheme }}>
        <ThemeToggle />
      </ThemeContext.Provider>
    </LocalizationProvider>
  );
};

afterEach(cleanup);

describe('ThemeToggle', () => {
  it('given no choice yet, when clicked three times, then it walks light, dark and back to the system theme (R-16)', () => {
    render(<Harness initial="system" />);
    const button = screen.getByTestId('theme-toggle');
    expect(button.getAttribute('aria-label')).toBe('Тема оформления: как в системе');

    fireEvent.click(button);
    expect(button.getAttribute('data-theme-choice')).toBe('light');
    expect(button.getAttribute('aria-label')).toBe('Тема оформления: светлая');

    fireEvent.click(button);
    expect(button.getAttribute('aria-label')).toBe('Тема оформления: тёмная');

    fireEvent.click(button);
    expect(button.getAttribute('data-theme-choice')).toBe('system');
  });
});

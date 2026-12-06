import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { scrolledPastMargin } from '../../shared/pageScroll';
import { BackToTopButton } from './BackToTopButton';

type Callback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
type FakeObserver = { callback: Callback; rootMargin: string | undefined; live: boolean };
let observers: FakeObserver[] = [];

/**
 * Scrolls the page as the browser's observer would report it: the body reaches into the band above
 * the viewport once the page is more than 600px down.
 */
const scrollPageTo = (y: number) => {
  act(() => {
    observers
      .filter((observer) => observer.live)
      .forEach((observer) => observer.callback([{ target: document.body, isIntersecting: y > 600 }]));
  });
};

const renderButton = () =>
  render(
    <LocalizationProvider>
      <BackToTopButton />
    </LocalizationProvider>,
  );

const pressAfterScrolling = (reducedMotion: boolean) => {
  const scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  renderButton();
  scrollPageTo(900);

  fireEvent.click(screen.getByRole('button', { name: 'Наверх' }));
  return scrollTo;
};

beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly record: FakeObserver;
      constructor(callback: Callback, options?: IntersectionObserverInit) {
        this.record = { callback, rootMargin: options?.rootMargin, live: true };
        observers.push(this.record);
      }
      observe() {}
      disconnect() {
        this.record.live = false;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BackToTopButton', () => {
  it('given the top of the page, when rendered, then there is no button', () => {
    renderButton();

    expect(screen.queryByRole('button', { name: 'Наверх' })).toBeNull();
  });

  it('given the body, when watched, then the band sits 600px above the viewport', () => {
    renderButton();

    expect(observers.map((observer) => observer.rootMargin)).toEqual([scrolledPastMargin(window.innerHeight, 600)]);
  });

  it('given the reader scrolled far down, when they scroll back up, then the button shows and goes away again', () => {
    renderButton();

    scrollPageTo(900);
    expect(screen.getByRole('button', { name: 'Наверх' })).toBeTruthy();

    scrollPageTo(100);
    expect(screen.queryByRole('button', { name: 'Наверх' })).toBeNull();
  });

  it('given scroll events, when the page scrolls, then the position is never read', () => {
    const scrollY = vi.fn(() => 900);
    Object.defineProperty(window, 'scrollY', { get: scrollY, configurable: true });
    renderButton();

    act(() => {
      for (let i = 0; i < 5; i += 1) window.dispatchEvent(new Event('scroll'));
    });
    scrollPageTo(900);

    expect(scrollY).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Наверх' })).toBeTruthy();
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  });

  it('given the button, when the article page goes, then it stops watching', () => {
    const { unmount } = renderButton();

    unmount();

    expect(observers.filter((observer) => observer.live)).toEqual([]);
  });

  it('given the button, when pressed, then the page scrolls smoothly to the top', () => {
    expect(pressAfterScrolling(false)).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('given a reader who asked for reduced motion, when pressed, then the jump is instant', () => {
    expect(pressAfterScrolling(true)).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });
});

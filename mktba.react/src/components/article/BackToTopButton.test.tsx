import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { BackToTopButton } from './BackToTopButton';

/** Frames requested and not run yet: the button reads the scroll position once per frame. */
let frames: FrameRequestCallback[] = [];

const stubFrames = () => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
};

const runFrames = () => {
  const pending = frames;
  frames = [];
  act(() => pending.forEach((callback) => callback(0)));
};

const scrollPageTo = (y: number) => {
  Object.defineProperty(window, 'scrollY', { value: y, configurable: true });
  act(() => {
    window.dispatchEvent(new Event('scroll'));
  });
  runFrames();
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
  stubFrames();
  renderButton();
  scrollPageTo(900);

  fireEvent.click(screen.getByRole('button', { name: 'Наверх' }));
  return scrollTo;
};

beforeEach(() => {
  frames = [];
  stubFrames();
});

afterEach(() => {
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  vi.unstubAllGlobals();
});

describe('BackToTopButton', () => {
  it('given the top of the page, when rendered, then there is no button', () => {
    renderButton();

    expect(screen.queryByRole('button', { name: 'Наверх' })).toBeNull();
  });

  it('given the reader scrolled far down, when they scroll back up, then the button shows and goes away again', () => {
    renderButton();

    scrollPageTo(900);
    expect(screen.getByRole('button', { name: 'Наверх' })).toBeTruthy();

    scrollPageTo(100);
    expect(screen.queryByRole('button', { name: 'Наверх' })).toBeNull();
  });

  it('given many scroll events in one frame, when the frame runs, then the position is read once', () => {
    renderButton();
    const scrollY = vi.fn(() => 900);
    Object.defineProperty(window, 'scrollY', { get: scrollY, configurable: true });

    act(() => {
      for (let i = 0; i < 5; i += 1) window.dispatchEvent(new Event('scroll'));
    });
    expect(scrollY).not.toHaveBeenCalled();
    expect(frames).toHaveLength(1);

    runFrames();
    expect(scrollY).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Наверх' })).toBeTruthy();
  });

  it('given the button, when pressed, then the page scrolls smoothly to the top', () => {
    expect(pressAfterScrolling(false)).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('given a reader who asked for reduced motion, when pressed, then the jump is instant', () => {
    expect(pressAfterScrolling(true)).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });
});

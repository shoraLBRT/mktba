import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beforePageEndMargin, SCROLL_SETTLE_MS, scrolledPastMargin, watchPageBody, whenScrollSettles } from './pageScroll';

describe('page bands', () => {
  it('given a viewport, when the scrolled band is built, then it is 1px just above the viewport', () => {
    expect(scrolledPastMargin(900)).toBe('2px 0px -901px 0px');
  });

  it('given an offset, when the scrolled band is built, then it sits that much higher', () => {
    expect(scrolledPastMargin(900, 600)).toBe('602px 0px -1501px 0px');
  });

  it('given a viewport, when the page-end band is built, then it is 1px, 2px below the viewport', () => {
    expect(beforePageEndMargin(900)).toBe('-902px 0px 3px 0px');
  });
});

type Callback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
type FakeObserver = { callback: Callback; targets: Element[]; rootMargin: string | undefined; live: boolean };

describe('watchPageBody', () => {
  let observers: FakeObserver[] = [];
  let stops: Array<() => void> = [];
  const height = window.innerHeight;
  const watch = (...args: Parameters<typeof watchPageBody>) => {
    const stop = watchPageBody(...args);
    stops.push(stop);
    return stop;
  };

  beforeEach(() => {
    observers = [];
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        private readonly record: FakeObserver;
        constructor(callback: Callback, options?: IntersectionObserverInit) {
          this.record = { callback, targets: [], rootMargin: options?.rootMargin, live: true };
          observers.push(this.record);
        }
        observe(target: Element) {
          this.record.targets.push(target);
        }
        disconnect() {
          this.record.live = false;
        }
      },
    );
  });

  afterEach(() => {
    stops.forEach((stop) => stop());
    stops = [];
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  });

  const resizeTo = (value: number) => {
    Object.defineProperty(window, 'innerHeight', { configurable: true, value });
    window.dispatchEvent(new Event('resize'));
  };

  it('given the body, when watched, then each report of the observer reaches the callback', () => {
    const onChange = vi.fn();
    watch(scrolledPastMargin, onChange);

    expect(observers[0].targets).toEqual([document.body]);
    observers[0].callback([{ target: document.body, isIntersecting: true }]);

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('given a new viewport height, when resized, then the band is set up again for it; a width change keeps it', () => {
    watch(beforePageEndMargin, vi.fn());

    resizeTo(height);
    expect(observers).toHaveLength(1);

    resizeTo(height + 100);
    expect(observers).toHaveLength(2);
    expect(observers[0].live).toBe(false);
    expect(observers[1].rootMargin).toBe(beforePageEndMargin(height + 100));
  });

  it('given a watch, when stopped, then the observer is disconnected and resizes are ignored', () => {
    const stop = watch(beforePageEndMargin, vi.fn());

    stop();
    resizeTo(height + 100);

    expect(observers).toHaveLength(1);
    expect(observers[0].live).toBe(false);
  });
});

describe('whenScrollSettles', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const scroll = () => window.dispatchEvent(new Event('scroll'));

  it('given a page that keeps scrolling, when it stops, then the callback runs once the page has been still long enough', () => {
    const callback = vi.fn();
    whenScrollSettles(callback);

    for (let i = 0; i < 10; i += 1) {
      vi.advanceTimersByTime(SCROLL_SETTLE_MS / 2);
      scroll();
    }
    expect(callback).not.toHaveBeenCalled();

    vi.advanceTimersByTime(SCROLL_SETTLE_MS);
    scroll();
    vi.advanceTimersByTime(SCROLL_SETTLE_MS * 2);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('given a wait, when it is cancelled, then the callback never runs', () => {
    const callback = vi.fn();
    const cancel = whenScrollSettles(callback);

    cancel();
    vi.advanceTimersByTime(SCROLL_SETTLE_MS * 2);

    expect(callback).not.toHaveBeenCalled();
  });
});

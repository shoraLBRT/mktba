import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beforePageEndMargin, scrolledPastMargin } from '../../shared/pageScroll';
import { activationBandMargin, pickActiveSection, useActiveSection } from './useActiveSection';

describe('pickActiveSection', () => {
  it('given no section has reached the top yet, when picked, then the first one is current', () => {
    expect(pickActiveSection([{ id: 'a', passed: false }, { id: 'b', passed: false }], false)).toBe('a');
  });

  it('given several sections above the activation line, when picked, then the last of them is current', () => {
    const sections = [{ id: 'a', passed: true }, { id: 'b', passed: true }, { id: 'c', passed: false }];

    expect(pickActiveSection(sections, false)).toBe('b');
  });

  it('given the end of the page, when picked, then the last section is current although it never reached the line', () => {
    const sections = [{ id: 'a', passed: true }, { id: 'b', passed: false }, { id: 'c', passed: false }];

    expect(pickActiveSection(sections, true)).toBe('c');
  });

  it('given the end of the page and a section the reader jumped to, when picked, then that section stays current', () => {
    const sections = [{ id: 'a', passed: true }, { id: 'b', passed: false }, { id: 'c', passed: false }];

    expect(pickActiveSection(sections, true, 'b')).toBe('b');
    expect(pickActiveSection(sections, true, 'a')).toBe('c');
  });

  it('given no sections, when picked, then nothing is current', () => {
    expect(pickActiveSection([], false)).toBeNull();
  });
});

describe('activationBandMargin', () => {
  it('given a viewport, when the section band is built, then it ends at the activation line and reaches far above', () => {
    expect(activationBandMargin(900)).toBe('10000000px 0px -780px 0px');
  });

  it('given a viewport lower than the line, when the section band is built, then the bottom margin is not positive', () => {
    expect(activationBandMargin(100)).toBe('10000000px 0px 0px 0px');
  });

});

type Callback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
type FakeObserver = { callback: Callback; targets: Element[]; rootMargin: string | undefined; live: boolean };

describe('useActiveSection', () => {
  let observers: FakeObserver[] = [];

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
    // Runs the frame at once; the id 0 tells the hook that no frame is pending any more.
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    for (const id of ['a', 'b', 'c']) {
      const heading = document.createElement('h2');
      heading.id = id;
      document.body.append(heading);
    }
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });

  const live = () => observers.filter((observer) => observer.live);
  const observerWith = (margin: string) => live().find((observer) => observer.rootMargin === margin)!;
  const sectionObserver = () => observerWith(activationBandMargin(window.innerHeight));

  const cross = (ids: string[], isIntersecting: boolean) => {
    act(() => sectionObserver().callback(ids.map((id) => ({ target: document.getElementById(id)!, isIntersecting }))));
  };
  const reportBody = (margin: string, isIntersecting: boolean) => {
    act(() => observerWith(margin).callback([{ target: document.body, isIntersecting }]));
  };

  it('given the observer reports sections past the line, when the page scrolls, then the last passed one is current', () => {
    const { result } = renderHook(() => useActiveSection(['a', 'b', 'c']));
    expect(sectionObserver().targets.map((target) => target.id)).toEqual(['a', 'b', 'c']);

    cross(['a', 'b'], true);
    expect(result.current.activeId).toBe('b');

    cross(['b'], false);
    expect(result.current.activeId).toBe('a');
  });

  it('given the body ends within the viewport of a scrolled page, when observed, then the last section is current', () => {
    const { result } = renderHook(() => useActiveSection(['a', 'b', 'c']));
    cross(['a'], true);

    reportBody(scrolledPastMargin(window.innerHeight), true);
    reportBody(beforePageEndMargin(window.innerHeight), false);
    expect(result.current.activeId).toBe('c');

    act(() => result.current.select('b'));
    reportBody(beforePageEndMargin(window.innerHeight), false);
    expect(result.current.activeId).toBe('b');

    reportBody(beforePageEndMargin(window.innerHeight), true);
    expect(result.current.activeId).toBe('a');
  });

  it('given a page that is not scrolled, when its end is in view, then the first section stays current', () => {
    const { result } = renderHook(() => useActiveSection(['a', 'b', 'c']));
    cross(['a'], false);

    reportBody(scrolledPastMargin(window.innerHeight), false);
    reportBody(beforePageEndMargin(window.innerHeight), false);

    expect(result.current.activeId).toBe('a');
  });

  it('given the observers report, when the hook updates, then it reads no element position', () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    renderHook(() => useActiveSection(['a', 'b', 'c']));

    cross(['a'], true);
    reportBody(beforePageEndMargin(window.innerHeight), false);

    expect(rect).not.toHaveBeenCalled();
    rect.mockRestore();
  });

  it('given the viewport height changes, when resized, then the bands are observed again for the new height', () => {
    renderHook(() => useActiveSection(['a', 'b', 'c']));
    const height = window.innerHeight;

    act(() => {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: height + 200 });
      window.dispatchEvent(new Event('resize'));
    });

    expect(observers).toHaveLength(6);
    expect(live().map((observer) => observer.rootMargin).sort()).toEqual([
      activationBandMargin(height + 200),
      scrolledPastMargin(height + 200),
      beforePageEndMargin(height + 200),
    ].sort());
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
  });

  it('given the hook unmounts, when cleaned up, then every observer is disconnected', () => {
    const { unmount } = renderHook(() => useActiveSection(['a', 'b', 'c']));

    unmount();

    expect(live()).toEqual([]);
  });
});

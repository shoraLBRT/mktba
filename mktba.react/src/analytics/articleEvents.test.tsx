import { act, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_DEPTH_ROOT_MARGIN, useInternalLinkClicks, useOpinionImpressions, useScrollDepth } from './articleEvents';

/** A stand-in for the browser's observer: the test decides which paragraphs are in view. */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly targets: Element[] = [];
  readonly options: IntersectionObserverInit | undefined;
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback;
    this.options = options;
    FakeIntersectionObserver.instances.push(this);
  }

  observe(target: Element) {
    this.targets.push(target);
  }

  unobserve(target: Element) {
    this.targets.splice(this.targets.indexOf(target), 1);
  }

  disconnect() {
    this.targets.length = 0;
  }

  show(paragraphId: number) {
    const target = this.targets.find((element) => (element as HTMLElement).dataset.paragraphId === String(paragraphId));
    if (target) this.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }

  /** Reports the share of each target inside the band, as the browser does when a threshold is crossed. */
  report(ratio: number) {
    const entries = this.targets.map(
      (target) => ({ target, isIntersecting: ratio > 0, intersectionRatio: ratio }) as IntersectionObserverEntry,
    );
    if (entries.length > 0) this.callback(entries, this as unknown as IntersectionObserver);
  }
}

const lastObserver = () => FakeIntersectionObserver.instances.at(-1)!;

beforeEach(() => {
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 1;
  });
  window.history.replaceState(null, '', '/zakyat');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const Text = ({ onDepth }: { onDepth: (depth: number) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useScrollDepth(ref, true, onDepth);
  return <div ref={ref} />;
};

describe('useScrollDepth', () => {
  it('given the text, when watched, then the band reaches from far above the viewport to its bottom, with a threshold per depth', () => {
    render(<Text onDepth={vi.fn()} />);

    expect(lastObserver().options).toEqual({ rootMargin: SCROLL_DEPTH_ROOT_MARGIN, threshold: [0.25, 0.5, 0.75, 1] });
  });

  it('given a reader scrolling through the text, when each depth is passed, then each is reported once and in order', () => {
    const onDepth = vi.fn();
    render(<Text onDepth={onDepth} />);

    act(() => lastObserver().report(0.1));
    expect(onDepth).not.toHaveBeenCalled();

    act(() => lastObserver().report(0.3));
    act(() => lastObserver().report(0.3));
    expect(onDepth.mock.calls).toEqual([[25]]);

    act(() => lastObserver().report(0.9999));
    expect(onDepth.mock.calls).toEqual([[25], [50], [75], [100]]);
  });

  it('given every depth reached, when it is reported, then the text is no longer watched', () => {
    render(<Text onDepth={vi.fn()} />);

    act(() => lastObserver().report(1));

    expect(lastObserver().targets).toEqual([]);
  });

  it('given scroll events, when the page scrolls, then no position is read', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    render(<Text onDepth={vi.fn()} />);

    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });

    expect(rect).not.toHaveBeenCalled();
    rect.mockRestore();
  });
});

const Paragraphs = ({ ids, onShown }: { ids: number[]; onShown: (id: number) => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useOpinionImpressions(ref, ids.join(','), onShown);
  return (
    <div ref={ref}>
      {ids.map((id) => (
        <div key={id} data-paragraph-id={id} />
      ))}
    </div>
  );
};

describe('useOpinionImpressions', () => {
  it('given versioned paragraphs, when each comes into view, then it is reported once', () => {
    const onShown = vi.fn();
    const { rerender } = render(<Paragraphs ids={[11, 12]} onShown={onShown} />);

    act(() => lastObserver().show(12));
    act(() => lastObserver().show(12));
    rerender(<Paragraphs ids={[11, 12]} onShown={onShown} />);
    act(() => lastObserver().show(11));

    expect(onShown.mock.calls).toEqual([[12], [11]]);
    expect(FakeIntersectionObserver.instances).toHaveLength(1);
  });

  it('given no paragraphs yet, when rendered, then nothing is observed', () => {
    render(<Paragraphs ids={[]} onShown={vi.fn()} />);

    expect(FakeIntersectionObserver.instances).toHaveLength(0);
  });
});

const Article = ({ onFollow }: { onFollow: (path: string) => void }) => {
  const ref = useRef<HTMLElement>(null);
  useInternalLinkClicks(ref, true, onFollow);
  return (
    <article ref={ref}>
      <a href="/salat?mazhab=hanafi#wudu">
        <span>Намаз</span>
      </a>
      <a href="#nisab">Нисаб</a>
      <a href="/zakyat#nisab">Нисаб</a>
      <a href="https://example.com/salat">Чужой сайт</a>
    </article>
  );
};

describe('useInternalLinkClicks', () => {
  it('given links in the article, when they are clicked, then only those to another page of the site are reported, by path', () => {
    const onFollow = vi.fn();
    const { getByText, getAllByText } = render(<Article onFollow={onFollow} />);

    fireEvent.click(getByText('Намаз'));
    getAllByText('Нисаб').forEach((link) => fireEvent.click(link));
    fireEvent.click(getByText('Чужой сайт'));

    expect(onFollow.mock.calls).toEqual([['/salat']]);
  });
});

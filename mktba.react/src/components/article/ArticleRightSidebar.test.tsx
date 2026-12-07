import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { ArticleRightSidebar, type TocItem } from './ArticleRightSidebar';

const { trackGoal } = vi.hoisted(() => ({ trackGoal: vi.fn() }));
vi.mock('../../analytics/metrika', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/metrika')>()),
  trackGoal,
}));

const tocItems: TocItem[] = [
  { id: 'article-overview', label: 'Общее описание', depth: 2 },
  { id: 'usloviya', label: 'Условия', depth: 2 },
  { id: 'niyat', label: 'Ният', depth: 3 },
];

type ObserverCallback = (entries: Array<{ target: Element; isIntersecting: boolean }>) => void;
let observerCallbacks: ObserverCallback[] = [];
let sectionTops: Record<string, number> = {};

/** The observed band ends at the activation line (120px), as `useActiveSection` sets it up. */
const intersects = (id: string) => (sectionTops[id] ?? Infinity) <= 120;

/**
 * Puts the page's sections at the given distances from the viewport's top and reports to the
 * observers which of them are in the band above the activation line, as a browser would.
 */
const placeSections = (tops: Record<string, number>) => {
  sectionTops = { ...sectionTops, ...tops };
  Object.keys(tops).forEach((id) => {
    if (!document.getElementById(id)) {
      const section = document.createElement('div');
      section.id = id;
      document.body.appendChild(section);
    }
  });
  const entries = Object.keys(tops).map((id) => ({ target: document.getElementById(id)!, isIntersecting: intersects(id) }));
  observerCallbacks.forEach((callback) => callback(entries));
};

const renderSidebar = () =>
  render(
    <MemoryRouter>
      <LocalizationProvider>
        <ArticleRightSidebar tocItems={tocItems} />
      </LocalizationProvider>
    </MemoryRouter>,
  );

const tocLinks = () =>
  within(screen.getByRole('navigation', { name: 'На этой странице' })).getAllByRole('link');
const currentEntries = () =>
  tocLinks()
    .filter((link) => link.getAttribute('aria-current') === 'location')
    .map((link) => link.textContent);

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0);
    return 0;
  });
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      private readonly callback: ObserverCallback;
      constructor(callback: ObserverCallback) {
        this.callback = callback;
        observerCallbacks.push(callback);
      }
      observe(target: Element) {
        this.callback([{ target, isIntersecting: intersects(target.id) }]);
      }
      disconnect() {
        observerCallbacks = observerCallbacks.filter((callback) => callback !== this.callback);
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  observerCallbacks = [];
  sectionTops = {};
  trackGoal.mockClear();
  tocItems.forEach((item) => document.getElementById(item.id)?.remove());
});

describe('ArticleRightSidebar table of contents', () => {
  it('given sections and subsections, when rendered, then each entry links to its anchor', () => {
    placeSections({ 'article-overview': 0, usloviya: 600, niyat: 1200 });
    renderSidebar();

    expect(tocLinks().map((link) => link.getAttribute('href'))).toEqual([
      '#article-overview',
      '#usloviya',
      '#niyat',
    ]);
  });

  it('given the top of the page, when rendered, then the first entry is the current one', () => {
    placeSections({ 'article-overview': 0, usloviya: 600, niyat: 1200 });
    renderSidebar();

    expect(currentEntries()).toEqual(['Общее описание']);
  });

  it('given the reader scrolls into a later section, when the page scrolls, then that entry is the only current one', () => {
    placeSections({ 'article-overview': 0, usloviya: 600, niyat: 1200 });
    renderSidebar();

    act(() => {
      placeSections({ 'article-overview': -1100, usloviya: -500, niyat: 100 });
      window.dispatchEvent(new Event('scroll'));
    });

    expect(currentEntries()).toEqual(['Ният']);
  });

  it('given an entry, when clicked, then reports the toc_click goal with its depth', () => {
    placeSections({ 'article-overview': 0, usloviya: 600, niyat: 1200 });
    renderSidebar();

    fireEvent.click(screen.getByRole('link', { name: 'Ният' }));

    expect(trackGoal).toHaveBeenCalledExactlyOnceWith('toc_click', { depth: 3 });
  });
});

describe('ArticleRightSidebar empty blocks (R-14)', () => {
  const renderWith = (props: Partial<Parameters<typeof ArticleRightSidebar>[0]>) =>
    render(
      <MemoryRouter>
        <LocalizationProvider>
          <ArticleRightSidebar tocItems={[]} {...props} />
        </LocalizationProvider>
      </MemoryRouter>,
    );

  it('given no information, tags or related articles, when rendered, then the column is left out', () => {
    const { container } = renderWith({ relatedLinks: [], info: { authors: [], editCount: 0 } });

    expect(container.querySelector('aside')).toBeNull();
  });

  it('given only related articles, when rendered, then neither an empty table of contents nor a placeholder is shown', () => {
    renderWith({
      relatedLinks: [{ id: 7, title: 'Омовение', slug: 'omovenie' }],
    });

    expect(screen.queryByRole('navigation', { name: 'На этой странице' })).toBeNull();
    expect(screen.queryByText('На этой странице')).toBeNull();
    const related = screen.getByRole('link', { name: 'Омовение' });
    expect(related.getAttribute('href')).toBe('/omovenie');
    expect(related.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByText('Информация')).toBeNull();
  });

  it('given a table of contents and no related articles, when rendered, then the related block is left out', () => {
    renderWith({ tocItems, relatedLinks: [] });

    expect(tocLinks()).toHaveLength(3);
    expect(screen.queryByText('Связанные статьи')).toBeNull();
  });

  it('given only the information, when rendered, then the column holds its block (R-25)', () => {
    renderWith({ info: { publishedAt: '2026-11-01T09:00:00Z', editCount: 2 } });

    expect(screen.getByText('Информация')).toBeTruthy();
    expect(screen.getByTestId('article-edits').textContent).toBe('Число правок: 2');
  });
});

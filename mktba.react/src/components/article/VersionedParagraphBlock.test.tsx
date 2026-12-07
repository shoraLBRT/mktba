import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { VersionedParagraphBlock, type OpinionTab } from './VersionedParagraphBlock';

const tabs: OpinionTab[] = [
  { label: 'Ханафиты', chips: [{ text: 'Хан', paletteKey: 'hanafi', isReaderSchool: false }], heading: 'Мнение мазхаба: Ханафитский мазхаб', paletteKey: 'hanafi', isReaderSchool: false },
  { label: 'Маликиты', chips: [{ text: 'Мал', paletteKey: 'maliki', isReaderSchool: true }], heading: 'Мнение мазхаба: Маликитский мазхаб', paletteKey: 'maliki', isReaderSchool: true },
  { label: 'Шафииты', chips: [{ text: 'Шаф', paletteKey: 'shafii', isReaderSchool: false }], heading: 'Мнение мазхаба: Шафиитский мазхаб', paletteKey: 'shafii', isReaderSchool: false },
];
const texts = ['Мнение ханафитов', 'Мнение маликитов', 'Мнение шафиитов'];

const Block = ({ initialIndex = 0, note }: { initialIndex?: number; note?: string | null }) => {
  const [activeIndex, setActiveIndex] = useState(initialIndex);
  return (
    <LocalizationProvider>
      <VersionedParagraphBlock
        activeIndex={activeIndex}
        tabs={tabs}
        note={note}
        onSelect={setActiveIndex}
        panels={texts.map((text) => <p key={text}>{text}</p>)}
      />
    </LocalizationProvider>
  );
};

const panelOf = (text: string) => screen.getByText(text).parentElement as HTMLElement;

// jsdom has no layout, so it has no `scrollIntoView` either.
const scrollIntoView = vi.fn();
const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe('VersionedParagraphBlock', () => {
  it('given several opinions, when rendered on the server, then the HTML carries every opinion and hides the inactive ones', () => {
    const html = renderToString(<Block initialIndex={1} />);

    texts.forEach((text) => expect(html).toContain(text));
    expect(html.match(/role="tabpanel"/g)).toHaveLength(3);
    expect(html.match(/hidden=""/g)).toHaveLength(2);
  });

  it('given several opinions, when rendered, then only the active panel is visible and wired to its tab', () => {
    render(<Block initialIndex={1} />);

    expect(panelOf(texts[0]).hidden).toBe(true);
    expect(panelOf(texts[1]).hidden).toBe(false);
    expect(panelOf(texts[2]).hidden).toBe(true);

    const activeTab = screen.getByRole('tab', { selected: true });
    expect(activeTab.textContent).toBe('Мал');
    expect(screen.getByText(tabs[1].heading)).toBeTruthy();
    expect(activeTab.getAttribute('aria-controls')).toBe(panelOf(texts[1]).id);
    expect(panelOf(texts[1]).getAttribute('aria-labelledby')).toBe(activeTab.id);
    expect(activeTab.tabIndex).toBe(0);
    screen.getAllByRole('tab', { selected: false }).forEach((tab) => expect(tab.tabIndex).toBe(-1));
  });

  it('given a focused tab, when arrow, Home and End keys are pressed, then the selection and focus move and wrap', () => {
    render(<Block />);
    const tabAt = (index: number) => screen.getAllByRole('tab')[index];

    fireEvent.keyDown(tabAt(0), { key: 'ArrowRight' });
    expect(tabAt(1).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabAt(1));
    expect(panelOf(texts[1]).hidden).toBe(false);

    fireEvent.keyDown(tabAt(1), { key: 'End' });
    expect(tabAt(2).getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(tabAt(2), { key: 'ArrowRight' });
    expect(tabAt(0).getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(tabAt(0), { key: 'ArrowLeft' });
    expect(tabAt(2).getAttribute('aria-selected')).toBe('true');

    fireEvent.keyDown(tabAt(2), { key: 'Home' });
    expect(tabAt(0).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabAt(0));
  });

  it('given a right-to-left page, when the left arrow is pressed on a tab, then the next tab is selected', () => {
    render(
      <div dir="rtl">
        <Block />
      </div>,
    );
    const tabAt = (index: number) => screen.getAllByRole('tab')[index];

    fireEvent.keyDown(tabAt(0), { key: 'ArrowLeft' });
    expect(tabAt(1).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(tabAt(1));

    fireEvent.keyDown(tabAt(1), { key: 'ArrowRight' });
    expect(tabAt(0).getAttribute('aria-selected')).toBe('true');
  });

  it('given a key that is not a navigation key, when pressed on a tab, then the selection stays', () => {
    render(<Block />);

    fireEvent.keyDown(screen.getAllByRole('tab')[0], { key: 'a' });

    expect(screen.getAllByRole('tab')[0].getAttribute('aria-selected')).toBe('true');
  });

  it('given an opinion of the reader mazhab, when rendered, then its tab name starts with the text on the chip, names the school in full and marks it as theirs', () => {
    render(<Block />);

    const readerTab = screen.getByRole('tab', { name: 'Мал, Маликиты, ваш мазхаб' });
    expect(readerTab.querySelector('[data-reader-school]')).not.toBeNull();
    expect(screen.getByRole('tab', { name: 'Хан, Ханафиты' }).querySelector('[data-reader-school]')).toBeNull();
  });

  it('given an opinion of several schools, when rendered, then it is one tab with a chip per school in its own colour (R-24, #372)', () => {
    const shared: OpinionTab = {
      label: 'Маликиты, Шафииты',
      chips: [
        { text: 'Мал', paletteKey: 'maliki', isReaderSchool: false },
        { text: 'Шаф', paletteKey: 'shafii', isReaderSchool: true },
      ],
      heading: 'Мнение мазхабов: Маликитский мазхаб, Шафиитский мазхаб',
      paletteKey: 'neutral',
      isReaderSchool: true,
    };
    const common: OpinionTab = {
      label: 'Общее мнение',
      chips: [{ text: 'Общее мнение', paletteKey: 'neutral', isReaderSchool: false }],
      heading: 'Общее мнение',
      paletteKey: 'neutral',
      isReaderSchool: false,
    };
    render(
      <LocalizationProvider>
        <VersionedParagraphBlock activeIndex={0} tabs={[shared, common]} onSelect={() => {}} panels={[<p key="a">А</p>, <p key="b">Б</p>]} />
      </LocalizationProvider>,
    );

    const sharedTab = screen.getByRole('tab', { name: 'Мал Шаф, Маликиты, Шафииты, ваш мазхаб' });
    expect(sharedTab.textContent).toBe('Мал Шаф');
    const chips = [...sharedTab.children] as HTMLElement[];
    expect(chips.map((chip) => chip.textContent)).toEqual(['Мал', 'Шаф']);
    expect(chips.map((chip) => chip.style.backgroundColor)).toEqual(['var(--color-mazhab-maliki-accent)', 'var(--color-mazhab-shafii-accent)']);
    expect(chips.map((chip) => chip.querySelector('[data-reader-school]') !== null)).toEqual([false, true]);
    expect(screen.getByRole('tab', { name: 'Общее мнение' }).textContent).toBe('Общее мнение');
  });

  it('given the tabs under the text, when the reader switches the opinion, then the chosen tab is kept on screen; the first render does not scroll (R-24, #372)', () => {
    render(<Block />);
    expect(scrollIntoView).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(scrollIntoView).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole('tab')[2]);
    expect(scrollIntoView.mock.contexts).toEqual([screen.getAllByRole('tab')[2]]);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'instant' });
  });

  it('given a note, when rendered, then it is shown above the text; without one nothing is shown', () => {
    const { unmount } = render(<Block note="У ханафитов отдельного мнения нет — показано общее" />);
    expect(screen.getByText('У ханафитов отдельного мнения нет — показано общее')).toBeTruthy();
    unmount();

    render(<Block />);
    expect(screen.queryByText(/отдельного мнения нет/)).toBeNull();
  });

  it('given the block, when rendered, then it has no previous or next arrow buttons, only the compare toggle', () => {
    render(<Block />);

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Сравнить']);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
  });

  it('given the block, when rendered on the server, then the compare mode is off and the tabs are there (R-02, #137)', () => {
    const html = renderToString(<Block />);

    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain('data-comparing');
    expect(html).toContain('role="tablist"');
  });

  it('given the compare toggle, when pressed, then every opinion is shown in its own card with its caption, and pressing again brings the tabs back (R-02, #137)', () => {
    render(<Block initialIndex={2} note="У ханафитов отдельного мнения нет — показано общее" />);
    const toggle = screen.getByRole('button', { name: 'Сравнить' });

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.queryByRole('tabpanel')).toBeNull();
    const cards = screen.getAllByRole('group');
    expect(cards.map((card) => card.getAttribute('aria-label'))).toEqual(['Ханафиты', 'Маликиты, ваш мазхаб', 'Шафииты']);
    cards.forEach((card, index) => {
      expect(card.textContent).toContain(tabs[index].heading);
      expect(card.textContent).toContain(texts[index]);
    });
    expect(cards[1].hasAttribute('data-reader-school')).toBe(true);
    expect(screen.queryByText(/отдельного мнения нет/)).toBeNull();

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryAllByRole('group')).toHaveLength(0);
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Шаф');
    expect(panelOf(texts[2]).hidden).toBe(false);
    expect(panelOf(texts[0]).hidden).toBe(true);
  });

  it('given an opinion of one scholar, when active, then the note on the scholar links the article about them (M-08, #116)', () => {
    const scholarTabs: OpinionTab[] = [
      tabs[0],
      {
        label: 'Ибн Хазм',
        chips: [{ text: 'ИХ', paletteKey: 'neutral', isReaderSchool: false }],
        heading: 'Мнение учёного: Ибн Хазм',
        paletteKey: 'neutral',
        isReaderSchool: false,
        scholar: { description: 'Захиритский учёный.', article: { title: 'Ибн Хазм', href: '/ibn-hazm' } },
      },
    ];
    render(
      <MemoryRouter>
        <LocalizationProvider>
          <VersionedParagraphBlock activeIndex={1} tabs={scholarTabs} onSelect={() => {}} panels={[<p key="a">А</p>, <p key="b">Б</p>]} />
        </LocalizationProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText(/Захиритский учёный./)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Об учёном: Ибн Хазм' }).getAttribute('href')).toBe('/ibn-hazm');
  });
});

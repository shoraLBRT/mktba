import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useRef } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocalizationProvider } from '../../localization/provider';
import { ParagraphFeedback, type ParagraphFeedbackPlace } from './ParagraphFeedback';

const hrefFor = (place: ParagraphFeedbackPlace) =>
  `/feedback?paragraph=${place.paragraphId}&opinion=${place.opinionId ?? ''}&quote=${encodeURIComponent(place.quote ?? '')}`;

const Article = () => {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={ref}>
        <section data-paragraph="5"><p>Первый абзац с опечаткой.</p></section>
        <div data-paragraph="6">
          <div data-opinion="61"><p>Мнение одной школы.</p></div>
          <div data-opinion="62"><p>Мнение другой школы.</p></div>
        </div>
      </div>
      <p>Текст вне статьи.</p>
      <ParagraphFeedback containerRef={ref} hrefFor={hrefFor} />
    </>
  );
};

const renderArticle = () => render(
  <LocalizationProvider>
    <MemoryRouter>
      <Article />
    </MemoryRouter>
  </LocalizationProvider>,
);

const select = (start: Node, startOffset: number, end: Node, endOffset: number) => {
  act(() => {
    const range = document.createRange();
    range.setStart(start, startOffset);
    range.setEnd(end, endOffset);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
};

const textOf = (text: string) => screen.getByText(text).firstChild!;

describe('ParagraphFeedback (F-05)', () => {
  afterEach(() => {
    document.getSelection()?.removeAllRanges();
    vi.unstubAllGlobals();
  });

  it('given text selected inside one opinion, when the bar appears, then its link carries the paragraph, the opinion and the quote', async () => {
    renderArticle();
    const node = textOf('Мнение другой школы.');

    select(node, 0, node, 6);

    const link = await screen.findByRole('link', { name: 'Сообщить об ошибке в выделенном' });
    expect(link.getAttribute('href')).toBe(`/feedback?paragraph=6&opinion=62&quote=${encodeURIComponent('Мнение')}`);
  });

  it('given a selection across two paragraphs or outside the article, when made, then no bar is offered', async () => {
    renderArticle();

    select(textOf('Первый абзац с опечаткой.'), 0, textOf('Мнение одной школы.'), 3);
    select(textOf('Текст вне статьи.'), 0, textOf('Текст вне статьи.'), 5);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('paragraph-feedback')).toBeNull();
  });

  it('given a tap on a paragraph of a touch screen, when made, then the bar for the paragraph appears and can be hidden', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(pointer: coarse)', media: query, addEventListener() {}, removeEventListener() {} }));
    renderArticle();

    fireEvent.click(screen.getByText('Первый абзац с опечаткой.'));

    const link = await screen.findByRole('link', { name: 'Сообщить об ошибке в этом абзаце' });
    expect(link.getAttribute('href')).toBe('/feedback?paragraph=5&opinion=&quote=');
    fireEvent.click(screen.getByRole('button', { name: 'Скрыть' }));
    await waitFor(() => expect(screen.queryByTestId('paragraph-feedback')).toBeNull());
  });

  it('given a mouse click on a paragraph, when made, then no bar appears (the margin button is the mouse action)', async () => {
    renderArticle();

    fireEvent.click(screen.getByText('Первый абзац с опечаткой.'));

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId('paragraph-feedback')).toBeNull();
  });
});

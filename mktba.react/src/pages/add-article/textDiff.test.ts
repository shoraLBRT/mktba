import { describe, expect, it } from 'vitest';
import { diffWords } from './textDiff';

describe('diffWords', () => {
  it('keeps an unchanged text as one shared run', () => {
    expect(diffWords('Один два', 'Один два')).toEqual([{ kind: 'same', text: 'Один два' }]);
  });

  it('marks the words the new text replaced', () => {
    expect(diffWords('Один два три', 'Один пять три')).toEqual([
      { kind: 'same', text: 'Один ' },
      { kind: 'removed', text: 'два' },
      { kind: 'added', text: 'пять' },
      { kind: 'same', text: ' три' },
    ]);
  });

  it('marks added and removed tails', () => {
    expect(diffWords('Один', 'Один два')).toEqual([
      { kind: 'same', text: 'Один' },
      { kind: 'added', text: ' два' },
    ]);
    expect(diffWords('Один два', 'два')).toEqual([
      { kind: 'removed', text: 'Один ' },
      { kind: 'same', text: 'два' },
    ]);
  });

  it('rebuilds both texts from its runs', () => {
    const before = 'Первый абзац, где **есть** выделение.\n\nВторой.';
    const after = 'Первый абзац, где есть *курсив*.\n\nВторой абзац.';
    const parts = diffWords(before, after);
    expect(parts.filter((part) => part.kind !== 'added').map((part) => part.text).join('')).toBe(before);
    expect(parts.filter((part) => part.kind !== 'removed').map((part) => part.text).join('')).toBe(after);
  });

  it('shows a very long text as replaced as a whole', () => {
    const before = Array.from({ length: 1500 }, (_, index) => `a${index}`).join(' ');
    const after = Array.from({ length: 1500 }, (_, index) => `b${index}`).join(' ');
    expect(diffWords(before, after)).toEqual([
      { kind: 'removed', text: before },
      { kind: 'added', text: after },
    ]);
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { directionOf, logicalArrowKey } from './directionKeys';

describe('logicalArrowKey', () => {
  it('given a left-to-right page, when any key is pressed, then it passes through', () => {
    expect(['ArrowLeft', 'ArrowRight', 'ArrowDown', 'Home'].map((key) => logicalArrowKey(key, 'ltr'))).toEqual([
      'ArrowLeft',
      'ArrowRight',
      'ArrowDown',
      'Home',
    ]);
  });

  it('given a right-to-left page, when the left or right arrow is pressed, then they swap and other keys pass through', () => {
    expect(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'End'].map((key) => logicalArrowKey(key, 'rtl'))).toEqual([
      'ArrowRight',
      'ArrowLeft',
      'ArrowUp',
      'End',
    ]);
  });
});

describe('directionOf', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('dir');
    document.body.replaceChildren();
  });

  it('given no dir anywhere, when asked, then the element is left to right', () => {
    const element = document.body.appendChild(document.createElement('span'));
    expect(directionOf(element)).toBe('ltr');
  });

  it('given an rtl page, when asked, then the element inherits rtl from html', () => {
    document.documentElement.dir = 'rtl';
    const element = document.body.appendChild(document.createElement('span'));
    expect(directionOf(element)).toBe('rtl');
  });
});

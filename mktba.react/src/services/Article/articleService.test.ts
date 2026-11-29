import { describe, expect, it } from 'vitest';
import { versionFromEtag } from './articleService';

describe('versionFromEtag (E-16, #146)', () => {
  it.each([
    ['"7"', 7],
    ['W/"12"', 12],
    [' "0" ', 0],
  ])('reads the article version from %s', (etag, version) => {
    expect(versionFromEtag(etag)).toBe(version);
  });

  it.each([[undefined], [''], ['7'], ['"abc"'], [7]])('gives null for %s', (etag) => {
    expect(versionFromEtag(etag)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { dictionaryFor } from '../../localization';
import type { SchoolDto } from '../../shared/types/ApiTypes';
import { buildOpinionCaptions, resolveMissingOpinionNote } from './opinionCaptions';

const t = dictionaryFor('ru').versionedParagraph;

const system = (id: number, slug: string, name: string): SchoolDto => ({
  id,
  slug,
  name,
  shortName: name.slice(0, 3),
  isSystem: true,
});

const hanafi = system(1, 'hanafi', 'Ханафитский мазхаб');
const maliki = system(2, 'maliki', 'Маликитский мазхаб');
const shafii = system(3, 'shafii', 'Шафиитский мазхаб');
const hanbali = system(4, 'hanbali', 'Ханбалитский мазхаб');
const zahiri: SchoolDto = { id: 9, slug: 'zahiri', name: 'Захириты', shortName: 'Зах', isSystem: false, articleScopeId: 7 };
const systemIds = [1, 2, 3, 4];

describe('buildOpinionCaptions', () => {
  it('given one canonical school, when captioned, then the tab shows its short name and is named by the plural', () => {
    expect(buildOpinionCaptions([hanafi], systemIds, t)).toEqual({
      label: 'Ханафиты',
      chips: [{ text: 'Хан', paletteKey: 'hanafi', schoolId: 1 }],
      heading: 'Мнение мазхаба: Ханафитский мазхаб',
    });
  });

  it('given several schools including a custom one, when captioned, then the tab has a chip for every school', () => {
    const { label, chips } = buildOpinionCaptions([hanafi, maliki, zahiri], systemIds, t);

    expect(label).toBe('Ханафиты, Маликиты, Захириты');
    expect(chips).toEqual([
      { text: 'Хан', paletteKey: 'hanafi', schoolId: 1 },
      { text: 'Мал', paletteKey: 'maliki', schoolId: 2 },
      { text: 'Зах', paletteKey: 'neutral', schoolId: 9 },
    ]);
  });

  it('given a school without a short name, when captioned, then its chip shows the full one', () => {
    expect(buildOpinionCaptions([{ ...zahiri, shortName: '' }], systemIds, t).chips[0].text).toBe('Захириты');
  });

  it('given no school, when captioned, then the opinion is the common one', () => {
    expect(buildOpinionCaptions([], systemIds, t)).toMatchObject({
      label: 'Общее мнение',
      chips: [{ text: 'Общее мнение', paletteKey: 'neutral', schoolId: null }],
    });
  });

  it('given one scholar opinion, when captioned, then the heading names the scholar and the years (M-08, #116)', () => {
    const scholar: SchoolDto = { ...zahiri, name: 'Ибн Хазм', shortName: 'ИХ', scholarName: 'Ибн Хазм', scholarYears: '384–456 гг. х.' };

    expect(buildOpinionCaptions([scholar], systemIds, t)).toEqual({
      label: 'Ибн Хазм',
      chips: [{ text: 'ИХ', paletteKey: 'neutral', schoolId: 9 }],
      heading: 'Мнение учёного: Ибн Хазм (384–456 гг. х.)',
    });
    expect(buildOpinionCaptions([{ ...scholar, scholarYears: null }], systemIds, t).heading).toBe('Мнение учёного: Ибн Хазм');
    expect(buildOpinionCaptions([zahiri], systemIds, t).heading).toBe('Мнение мазхаба: Захириты');
  });

  it('given every canonical school, when captioned, then the opinion reads as shared by all', () => {
    expect(buildOpinionCaptions([hanafi, maliki, shafii, hanbali], systemIds, t).label).toBe('Все мазхабы');
  });
});

describe('resolveMissingOpinionNote', () => {
  const opinions = [
    { isDefault: true, schoolIds: [] },
    { isDefault: false, schoolIds: [maliki.id] },
  ];

  it('given a canonical mazhab with no own opinion, when the default is shown, then the note names the school in the genitive', () => {
    expect(resolveMissingOpinionNote(opinions, 0, hanafi.id, hanafi, t)).toBe(
      'У ханафитов отдельного мнения нет — показано общее',
    );
  });

  it('given a mazhab whose school is not a canonical one, when the default is shown, then the note uses the neutral phrasing', () => {
    expect(resolveMissingOpinionNote(opinions, 0, zahiri.id, zahiri, t)).toBe(
      'Для выбранного мазхаба отдельного мнения нет — показано общее',
    );
    expect(resolveMissingOpinionNote(opinions, 0, hanafi.id, undefined, t)).toBe(
      'Для выбранного мазхаба отдельного мнения нет — показано общее',
    );
  });

  it('given a mazhab with its own opinion, when resolved, then there is no note', () => {
    expect(resolveMissingOpinionNote(opinions, 1, maliki.id, maliki, t)).toBeNull();
  });

  it('given no mazhab chosen, when resolved, then there is no note', () => {
    expect(resolveMissingOpinionNote(opinions, 0, null, undefined, t)).toBeNull();
  });

  it('given the reader switched to another opinion by hand, when resolved, then there is no note', () => {
    expect(resolveMissingOpinionNote(opinions, 1, hanafi.id, hanafi, t)).toBeNull();
  });
});

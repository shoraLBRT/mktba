import { formatMessage, type Locale } from '../../localization';
import type { OpinionDto, SchoolDto } from '../../shared/types/ApiTypes';
import { resolvePaletteKey, type SchoolPaletteKey } from './schoolPalette';

type Captions = Locale['versionedParagraph'];
type SystemSlug = keyof Captions['schoolTab'];

const systemSlugOf = (school: SchoolDto, t: Captions): SystemSlug | null =>
  school.isSystem && Object.hasOwn(t.schoolTab, school.slug) ? (school.slug as SystemSlug) : null;

/** Full tab name of one school: the plural for a canonical school, the stored name for a custom one. */
const schoolTabName = (school: SchoolDto, t: Captions): string => {
  const slug = systemSlugOf(school, t);
  return slug ? t.schoolTab[slug] : school.name;
};

/** One piece of an opinion's tab: a school by its short name, or the words of an opinion no one school owns. */
export type OpinionChip = {
  text: string;
  paletteKey: SchoolPaletteKey;
  /** Null when the chip does not stand for one school. */
  schoolId: number | null;
};

export type OpinionCaptions = {
  /** The opinion's schools in full: the tab's accessible name adds it to the short names on screen. */
  label: string;
  /** What the tab shows, «Хан» or «Мал» «Шаф» «Ханб» (R-24, #372). */
  chips: OpinionChip[];
  /** Caption above the active opinion's text. */
  heading: string;
};

const wordChip = (text: string): OpinionChip[] => [{ text, paletteKey: 'neutral', schoolId: null }];

/**
 * Captions for one opinion, named after the schools it belongs to. An opinion with no school is the
 * common one; an opinion every canonical school shares is labelled as such; an opinion of one scholar
 * (M-08, #116) is headed by the scholar and their years.
 */
export const buildOpinionCaptions = (
  schools: SchoolDto[],
  systemSchoolIds: number[],
  t: Captions,
): OpinionCaptions => {
  if (schools.length === 0) {
    return { label: t.tabCommon, chips: wordChip(t.tabCommon), heading: t.labelCommon };
  }

  const coversEverySystemSchool =
    systemSchoolIds.length > 0 &&
    systemSchoolIds.every((schoolId) => schools.some((school) => school.id === schoolId));

  if (coversEverySystemSchool) {
    return { label: t.tabConsensus, chips: wordChip(t.tabConsensus), heading: t.labelConsensus };
  }

  const label = schools.map((school) => schoolTabName(school, t)).join(', ');
  const chips = schools.map<OpinionChip>((school) => ({
    text: school.shortName || schoolTabName(school, t),
    paletteKey: resolvePaletteKey([school]),
    schoolId: school.id,
  }));

  if (schools.length === 1) {
    const [school] = schools;
    if (!school.isSystem && school.scholarName) {
      const scholar = school.scholarYears ? `${school.scholarName} (${school.scholarYears})` : school.scholarName;
      return { label, chips, heading: formatMessage(t.labelScholar, { scholar }) };
    }
    return { label, chips, heading: formatMessage(t.label, { school: school.name }) };
  }

  return {
    label,
    chips,
    heading: formatMessage(t.labelSeveral, { schools: schools.map((school) => school.name).join(', ') }),
  };
};

/**
 * Note shown when the reader's mazhab has no opinion of its own in a paragraph and the common
 * (default) opinion is shown in its place. Returns null when the note does not apply: no mazhab is
 * chosen, the mazhab has its own opinion, or the reader switched to another opinion by hand.
 */
export const resolveMissingOpinionNote = (
  opinions: Pick<OpinionDto, 'isDefault' | 'schoolIds'>[],
  activeIndex: number,
  readerSchoolId: number | null,
  readerSchool: SchoolDto | undefined,
  t: Captions,
): string | null => {
  if (readerSchoolId === null) return null;
  if (opinions.some((opinion) => opinion.schoolIds.includes(readerSchoolId))) return null;
  if (!opinions[activeIndex]?.isDefault) return null;

  const slug = readerSchool ? systemSlugOf(readerSchool, t) : null;
  return slug ? formatMessage(t.noOwnOpinion, { school: t.schoolGenitive[slug] }) : t.noOwnOpinionUnnamed;
};

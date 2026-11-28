import { Link } from 'react-router';
import { useFormat, useLocale, useLocalizedPath } from '../../localization/hooks';
import { countSectionArticles, type SectionEntry } from '../../shared/articleTree';
import { articleHref } from '../../shared/slug';
import { VerifiedMark } from './VerifiedMark';

const linkClass = 'text-[var(--color-brand-forest)] [overflow-wrap:anywhere] underline-offset-2 hover:underline';
const sectionLinkClass = 'font-semibold text-[var(--color-ink-strong)] [overflow-wrap:anywhere] underline-offset-2 hover:underline';

const SectionEntries = ({ entries, nested }: { entries: SectionEntry[]; nested: boolean }) => {
  const localize = useLocalizedPath();

  return (
    <ul
      className={
        nested
          ? 'm-0 mt-1.5 list-none space-y-1.5 border-s border-[var(--color-border-soft)] ps-4'
          : 'm-0 list-none space-y-3 p-0 text-[15px] leading-6'
      }
    >
      {entries.map(({ article, children }) => (
        <li key={article.id}>
          <Link to={localize(articleHref(article.slug))} className={article.hasContent ? linkClass : sectionLinkClass}>
            {article.title}
          </Link>
          {article.isVerified && <VerifiedMark />}
          {children.length > 0 && <SectionEntries entries={children} nested />}
        </li>
      ))}
    </ul>
  );
};

/**
 * The list of a section page (R-12, #138): the articles under the section in tree order, nested as
 * in the navigation tree, each a link. A nested section (a stub with articles under it) is a link to
 * its own section page. It reads the public tree the page already has, so it is in the server HTML.
 */
export const ArticleSectionList = ({ entries }: { entries: SectionEntry[] }) => {
  const t = useLocale().articlePage;
  const format = useFormat();

  return (
    <section aria-label={t.sectionArticlesLabel} data-testid="section-articles" className="mt-2 flex flex-col gap-4">
      <p className="m-0 text-sm text-[var(--color-ink-muted)]">
        {format.plural(t.sectionArticlesCount, countSectionArticles(entries))}
      </p>
      <SectionEntries entries={entries} nested={false} />
    </section>
  );
};

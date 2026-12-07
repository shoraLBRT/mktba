import { useEffect, useMemo, useRef } from 'react';
import { Link as LinkIcon } from 'lucide-react';
import { Link } from 'react-router';
import { METRIKA_GOALS, trackGoal } from '../../analytics/metrika';
import { useLocale, useLocalizedPath } from '../../localization/hooks';
import { hasArticleInfo, type ArticleInfoData } from '../../shared/articleInfo';
import { articleHref } from '../../shared/slug';
import type { ArticleTagDto } from '../../shared/types/ApiTypes';
import type { FooterArticle } from './ArticleFooter';
import { ArticleInfo } from './ArticleInfo';
import { ArticleTagList } from './ArticleTagList';
import { useActiveSection } from './useActiveSection';

/** Each block after the first is divided from the one above by a rule. */
const blockClass = 'border-t border-[var(--color-border-soft)] pt-4 mt-5 first:mt-0 first:border-t-0 first:pt-0';

export type TocItem = {
  /** Id of the element the entry leads to. */
  id: string;
  label: string;
  /** Heading level of the entry: 2 for a section, 3 for a subsection (indented). */
  depth: 2 | 3;
};

type ArticleRightSidebarProps = {
  tocItems: TocItem[];
  info?: ArticleInfoData;
  tags?: ArticleTagDto[];
  /** The related articles: the editor's, else the suggested ones (O-11, #155). */
  relatedLinks?: FooterArticle[];
};

export const ArticleRightSidebar = ({ tocItems, info, tags, relatedLinks }: ArticleRightSidebarProps) => {
  const locale = useLocale();
  const localize = useLocalizedPath();
  const t = locale.articleRightSidebar;
  const tocIds = useMemo(() => tocItems.map((item) => item.id), [tocItems]);
  const { activeId, select } = useActiveSection(tocIds);
  const activeLinkRef = useRef<HTMLAnchorElement | null>(null);

  // In a long table of contents the current entry stays in sight.
  useEffect(() => {
    const link = activeLinkRef.current;
    if (link && link.offsetParent !== null && typeof link.scrollIntoView === 'function') {
      link.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId]);

  const hasTags = tags && tags.length > 0;
  const hasRelatedLinks = relatedLinks && relatedLinks.length > 0;
  const hasInfo = info !== undefined && hasArticleInfo(info);
  const hasToc = tocItems.length > 0;

  // A block with nothing to show is left out, and so is the column when every block is empty (an
  // unsaved stub in the editor's preview): the article column then takes the width.
  if (!hasToc && !hasInfo && !hasTags && !hasRelatedLinks) {
    return null;
  }

  return (
    <aside className="print:hidden! hidden xl:sticky xl:top-[var(--layout-header-height)] xl:block xl:h-[calc(100vh-var(--layout-header-height))] xl:w-[220px] xl:shrink-0 xl:overflow-hidden">
      {/* The bottom padding lets the last entries scroll clear of the floating mazhab button. */}
      <div className="h-full overflow-y-auto px-4 pt-4 pb-20">
        {hasToc && (
          <div className={blockClass}>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-subtle)]">
              {t.onThisPage}
            </p>
            <nav aria-label={t.onThisPage} className="space-y-0.5">
              {tocItems.map((item) => (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  ref={activeId === item.id ? activeLinkRef : undefined}
                  aria-current={activeId === item.id ? 'location' : undefined}
                  className={[
                    'block rounded py-1 pe-2 text-[12.5px] transition-colors',
                    item.depth === 3 ? 'ps-5' : 'ps-2',
                    activeId === item.id
                      ? 'bg-[var(--color-brand-forest-soft)] text-[var(--color-brand-forest)]'
                      : 'text-[var(--color-ink-muted)] hover:bg-[var(--color-page-panel)] hover:text-[var(--color-ink-strong)]',
                  ].join(' ')}
                  onClick={() => {
                    select(item.id);
                    trackGoal(METRIKA_GOALS.tocClick, { depth: item.depth });
                  }}
                >
                  {item.label}
                </a>
              ))}
            </nav>
          </div>
        )}

        {hasTags && (
          <div className={blockClass}>
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-subtle)]">
              {t.tagsTitle}
            </p>
            <ArticleTagList tags={tags!} label={t.tagsTitle} />
          </div>
        )}

        {hasRelatedLinks && (
          <div className={blockClass}>
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-subtle)]">
              {t.relatedArticles}
            </p>
            <nav aria-label={t.relatedArticles} className="space-y-0.5">
              {relatedLinks!.map((link) => (
                <Link
                  key={link.id}
                  to={localize(articleHref(link.slug))}
                  className="flex items-start gap-1.5 rounded px-2 py-1 text-[12.5px] text-[var(--color-brand-forest)] transition-colors hover:bg-[var(--color-brand-forest-soft)]"
                >
                  <LinkIcon size={12} aria-hidden="true" className="mt-[3px] shrink-0" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{link.title}</span>
                </Link>
              ))}
            </nav>
          </div>
        )}

        {hasInfo && (
          <div className={blockClass} data-testid="article-sidebar-info">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--color-ink-subtle)]">
              {locale.articleInfo.title}
            </p>
            <ArticleInfo {...info} className="space-y-1 text-[12px] leading-5" />
          </div>
        )}
      </div>
    </aside>
  );
};

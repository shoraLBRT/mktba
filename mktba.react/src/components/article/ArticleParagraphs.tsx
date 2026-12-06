import { useMemo } from 'react';
import { Flag, MessageSquare } from 'lucide-react';
import { Link } from 'react-router';
import { VersionedParagraphBlock } from './VersionedParagraphBlock';
import MarkdownContent from '../MarkdownContent';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { opinionSourceRefs, sourceAnchorId, sourceLabel, type CitedSource, type OpinionSourceRef } from '../../shared/articleSources';
import type { SourceMarker } from '../../shared/rehypeSourceMarkers';
import type { ArticleOutline, RenderedParagraph } from './useArticleParagraphs';

/** An opinion's sources: the footnote markers at the end of its text and the list beside it. */
type OpinionSources = { refs: OpinionSourceRef[]; markers: SourceMarker[] };

const NO_SOURCES: OpinionSources = { refs: [], markers: [] };

/** The report link sits under the comment button, or in its place when comments are off. */
const reportLinkTop = (hasAlternatives: boolean, belowComment: boolean): string => {
  if (belowComment) return hasAlternatives ? 'top-11' : 'top-8';
  return hasAlternatives ? 'top-4' : 'top-1';
};

/** The sources an opinion cites, listed under it in a block of opinions (E-09). */
const OpinionSourceList = ({ refs, markers, label, divider }: OpinionSources & { label: string; divider: string }) => (
  <ul
    className="mx-0 mb-0 mt-2 list-none space-y-0.5 p-0 text-[12.5px] leading-5 text-[var(--color-ink-muted)]"
    aria-label={label}
    data-testid="opinion-sources"
  >
    {refs.map((ref, index) => (
      <li key={ref.source.id} className="[overflow-wrap:anywhere]">
        <a href={markers[index].href} aria-label={markers[index].label} className="me-1 font-semibold text-[var(--color-brand-forest)] no-underline hover:underline">
          {markers[index].text}
        </a>
        {sourceLabel(ref.source)}
        {ref.locators.length > 0 ? divider + ref.locators.join(divider) : null}
      </li>
    ))}
  </ul>
);

type ArticleParagraphListProps = {
  paragraphs: RenderedParagraph[];
  /** `useArticleOutline` of the same paragraphs. */
  outline: ArticleOutline;
  onSelect: (paragraphId: number, index: number, total: number) => void;
  /** Starts a comment on the paragraph (C-03, #129); without it the paragraphs have no comment button. */
  onComment?: (paragraphId: number) => void;
  /**
   * The feedback form for a report on the paragraph (F-05, #164; `opinionId` = the opinion shown
   * in a block of several); without it the paragraphs have no report button.
   */
  reportHref?: (paragraphId: number, opinionId: number | null) => string;
  /** Published comments per paragraph id, once the comments have loaded. */
  commentCounts?: ReadonlyMap<number, number>;
  /**
   * The article's «Источники» (`collectCitedSources`): each opinion's text ends with footnote
   * markers numbered as there, and in a block of opinions the opinion's sources are listed under it.
   */
  citedSources?: CitedSource[];
};

/**
 * The article's text: plain paragraphs, blocks of opinions with their tabs, or the stub's notice.
 * An opinion that cites sources ends with their footnote markers (E-09, #145).
 */
export const ArticleParagraphList = ({ paragraphs, outline, onSelect, onComment, reportHref, commentCounts, citedSources }: ArticleParagraphListProps) => {
  const locale = useLocale();
  const t = locale.articlePage;
  const opinionSources = useMemo(() => {
    const byOpinion = new Map<number, OpinionSources>();
    if (!citedSources?.length) {
      return byOpinion;
    }
    paragraphs.forEach((paragraph) => {
      paragraph.opinions.forEach((opinion) => {
        const refs = opinionSourceRefs(opinion.sources ?? [], citedSources);
        if (refs.length === 0) {
          return;
        }
        byOpinion.set(opinion.id, {
          refs,
          markers: refs.map((ref) => {
            const name = ref.locators.length > 0
              ? sourceLabel(ref.source) + t.sourceCitationsDivider + ref.locators.join(t.sourceCitationsDivider)
              : sourceLabel(ref.source);
            return {
              text: formatMessage(t.sourceMarker, { number: ref.number }),
              href: `#${sourceAnchorId(ref.source.id)}`,
              label: formatMessage(t.sourceMarkerLabel, { number: ref.number, source: name }),
            };
          }),
        });
      });
    });
    return byOpinion;
  }, [paragraphs, citedSources, t]);
  const sourcesOf = (opinionId: number | undefined) =>
    (opinionId === undefined ? undefined : opinionSources.get(opinionId)) ?? NO_SOURCES;

  if (paragraphs.length === 0) {
    return (
      <div className="flow-root rounded-3xl border border-[var(--color-border-soft)] bg-[var(--color-surface-muted)] px-8 py-10 text-center text-[var(--color-ink-muted)] shadow-sm">
        {locale.articlePage.noContent}
      </div>
    );
  }

  return paragraphs.map((paragraph, index) => {
    const { anchorId, headingAnchors, startsWithHeading } = outline[index];
    // A paragraph that opens with a heading is linked through the heading's own anchor.
    const paragraphLink = startsWithHeading ? null : (
      <a
        href={`#${anchorId}`}
        aria-label={locale.articlePage.paragraphLink.replace('{number}', String(index + 1))}
        className={`absolute -inset-s-6 ${paragraph.hasAlternatives ? 'top-4' : 'top-1'} hidden h-6 w-6 items-center justify-center rounded text-[13px] text-[var(--color-ink-muted)] no-underline opacity-0 transition-opacity hover:text-[var(--color-brand-forest)] focus-visible:opacity-100 group-hover/paragraph:opacity-100 sm:flex print:hidden!`}
      >
        <span aria-hidden="true">¶</span>
      </a>
    );
    const commentCount = commentCounts?.get(paragraph.paragraphId) ?? 0;
    const number = String(index + 1);
    // C-03 (#129): in the other margin, shown like the link — and always once the paragraph has comments.
    const commentButton = onComment ? (
      <button
        type="button"
        data-testid="paragraph-comment"
        onClick={() => onComment(paragraph.paragraphId)}
        aria-label={commentCount > 0
          ? locale.articlePage.paragraphComments.replace('{number}', number).replace('{count}', String(commentCount))
          : locale.articlePage.paragraphComment.replace('{number}', number)}
        className={`absolute -inset-e-6 ${paragraph.hasAlternatives ? 'top-4' : 'top-1'} hidden h-6 w-6 items-center justify-center rounded text-[var(--color-ink-muted)] transition-opacity hover:text-[var(--color-brand-forest)] focus-visible:opacity-100 group-hover/paragraph:opacity-100 sm:flex print:hidden! ${commentCount > 0 ? 'opacity-100' : 'opacity-0'}`}
      >
        <MessageSquare aria-hidden="true" className="h-3.5 w-3.5" />
        {commentCount > 0 ? <span aria-hidden="true" className="absolute -top-1 -inset-e-1 text-[10px] font-semibold leading-none">{commentCount}</span> : null}
      </button>
    ) : null;

    // F-05 (#164): under the comment button, shown the same way; on a touch screen a tap opens `ParagraphFeedback`.
    const reportLink = reportHref ? (
      <Link
        to={reportHref(paragraph.paragraphId, paragraph.hasAlternatives ? paragraph.activeOpinion?.id ?? null : null)}
        data-testid="paragraph-report"
        aria-label={formatMessage(t.paragraphReport, { number })}
        title={formatMessage(t.paragraphReport, { number })}
        className={`absolute -inset-e-6 ${reportLinkTop(paragraph.hasAlternatives, commentButton !== null)} hidden h-6 w-6 items-center justify-center rounded text-[var(--color-ink-muted)] opacity-0 transition-opacity hover:text-[var(--color-brand-forest)] focus-visible:opacity-100 group-hover/paragraph:opacity-100 sm:flex print:hidden!`}
      >
        <Flag aria-hidden="true" className="h-3.5 w-3.5" />
      </Link>
    ) : null;

    if (!paragraph.hasAlternatives) {
      return (
        <section key={paragraph.paragraphId} id={anchorId} data-paragraph={paragraph.paragraphId} className="group/paragraph relative scroll-mt-24 py-0.5">
          {paragraphLink}
          {commentButton}
          {reportLink}
          <div className="article-markdown text-[14.5px] leading-8 text-[var(--color-ink-default)]">
            <MarkdownContent
              content={paragraph.activeOpinion?.content ?? ''}
              headingAnchors={headingAnchors}
              sourceMarkers={sourcesOf(paragraph.activeOpinion?.id).markers}
            />
          </div>
        </section>
      );
    }

    return (
      <div key={paragraph.paragraphId} id={anchorId} data-paragraph={paragraph.paragraphId} data-paragraph-id={paragraph.paragraphId} className="group/paragraph relative scroll-mt-24">
        {paragraphLink}
        {commentButton}
        {reportLink}
        <VersionedParagraphBlock
          activeIndex={paragraph.activeIndex}
          tabs={paragraph.tabs}
          note={paragraph.note}
          onSelect={(optionIndex) => onSelect(paragraph.paragraphId, optionIndex, paragraph.opinions.length)}
          panels={paragraph.opinions.map((opinion, opinionIndex) => {
            const sources = sourcesOf(opinion.id);
            return (
              <div key={opinion.id} data-opinion={opinion.id}>
                <div className="article-markdown">
                  <MarkdownContent
                    content={opinion.content}
                    headingAnchors={opinionIndex === paragraph.activeIndex ? headingAnchors : undefined}
                    sourceMarkers={sources.markers}
                  />
                </div>
                {sources.refs.length > 0 && (
                  <OpinionSourceList {...sources} label={t.opinionSources} divider={t.sourceCitationsDivider} />
                )}
              </div>
            );
          })}
        />
      </div>
    );
  });
};

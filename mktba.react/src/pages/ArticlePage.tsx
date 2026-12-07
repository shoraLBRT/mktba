import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { getArticleContentById, getArticleContentBySlug, getArticleVerification } from '../services/Article/articleService';
import { articleContentQueryKey, parseLegacyArticleId } from '../services/Article/articleQueries';
import { ArticleInfoboxPanel } from '../components/article/ArticleInfoboxPanel';
import { ArticleBreadcrumbs } from '../components/article/ArticleBreadcrumbs';
import { ArticlePrintInfo } from '../components/article/ArticleInfo';
import { ArticleVerification } from '../components/article/ArticleVerification';
import { ArticleFooter } from '../components/article/ArticleFooter';
import { collectCitedSources } from '../shared/articleSources';
import { ArticleMeta } from '../components/article/ArticleMeta';
import { NotFoundMeta, PageMeta } from '../components/PageMeta';
import { ArticleStructuredData } from '../components/StructuredData';
import { ArticleMobileOverview } from '../components/article/ArticleMobileOverview';
import { ArticleRightSidebar } from '../components/article/ArticleRightSidebar';
import { ArticleSkeleton } from '../components/article/ArticleSkeleton';
import { ArticleParagraphList } from '../components/article/ArticleParagraphs';
import { ParagraphFeedback, type ParagraphFeedbackPlace } from '../components/article/ParagraphFeedback';
import { useArticleOutline, useRenderedParagraphs, useTocItems } from '../components/article/useArticleParagraphs';
import { APP_CONSTANTS } from '../constants/AppConstants';
import { useLanguage, useLocale } from '../localization/hooks';
import { languageName, localizedPath } from '../localization/language';
import { formatMessage } from '../localization';
import { articleUrlTarget, fetchArticleForUrl, isShownOriginal, useMissingTranslation } from '../shared/missingTranslation';
import { useNavigationTree } from '../hooks/useNavigationTree';
import { getSchoolsByArticleId, getSystemSchools } from '../services/schoolService';
import { useMazhab } from '../context/mazhabContext';
import { METRIKA_GOALS } from '../analytics/metrika';
import { useReadToEnd } from '../analytics/useReadToEnd';
import { useTrackEvent } from '../analytics/useTrackEvent';
import { trackEvent } from '../analytics/events';
import { useInternalLinkClicks, useOpinionImpressions, useScrollDepth } from '../analytics/articleEvents';
import { ApiError, extractApiErrorMessage } from '../shared/api-client/apiError';
import NotFoundPage from './NotFoundPage';
import { articleHref, authorHref, localizedArticleHref } from '../shared/slug';
import { reviewersOf } from '../shared/articleVerification';
import { feedbackHref } from '../shared/feedback';
import { findAdjacentArticles, findArticlePath, hasReaderPage, isSectionPage, sectionEntries } from '../shared/articleTree';
import type { ArticleContentDto, ArticleMetaDto } from '../shared/types/ApiTypes';
import { ArticleSectionList } from '../components/article/ArticleSectionList';
import { estimateReadingMinutes } from '../shared/readingTime';
import { ARTICLE_OVERVIEW_ANCHOR, paragraphAnchorId } from '../shared/articleOutline';
import { useHydrated } from '../shared/useHydrated';
import { BackToTopButton } from '../components/article/BackToTopButton';
import { ArticleCommentsSlot, type ParagraphCommentRequest } from '../components/comments/ArticleCommentsSlot';
import { useHashAnchor } from '../components/article/useHashAnchor';
import { ADJACENT_ARTICLES_ENABLED, COMMENTS_ENABLED } from '../shared/readerFeatures';

/**
 * A section page's metadata (R-12, #138). A stub is noindex (O-07), but a section page has its list
 * to show, so it is indexed unless the editor marked the article noindex or it is not Published (an
 * editor's tree holds drafts); with no description of its own it describes the list.
 */
/** Whether two paragraph comment counts hold the same numbers. */
const sameCounts = (a: ReadonlyMap<number, number>, b: ReadonlyMap<number, number>): boolean =>
  a.size === b.size && [...a].every(([paragraphId, count]) => b.get(paragraphId) === count);

const sectionMeta = (content: ArticleContentDto, published: boolean, descriptionTemplate: string): ArticleMetaDto => ({
  title: content.meta?.title ?? content.title,
  description: content.meta?.description ?? formatMessage(descriptionTemplate, { title: content.title }),
  socialImageUrl: content.meta?.socialImageUrl ?? null,
  noIndex: (content.seo?.noIndex ?? false) || !published,
});

const ArticlePage: React.FC = () => {
  const locale = useLocale();
  const language = useLanguage();
  const navigate = useNavigate();
  const { pathname, search: locationSearch } = useLocation();
  const { slug: requestedSlug = '' } = useParams<{ slug: string }>();
  // `/article/{id}` links from before slugs still open the article and are replaced by its `/{slug}` URL.
  const legacyArticleId = parseLegacyArticleId(requestedSlug);
  const { selectedSchoolId } = useMazhab();
  const missingTranslation = useMissingTranslation();
  const { data: articleContent, isLoading, error } = useQuery({
    queryKey: articleContentQueryKey(requestedSlug, language),
    queryFn: () => (legacyArticleId !== null
      ? getArticleContentById(legacyArticleId)
      : fetchArticleForUrl(requestedSlug, language, getArticleContentBySlug)),
    enabled: requestedSlug.length > 0,
  });
  const articleId = articleContent?.id ?? 0;
  const canonicalSlug = articleContent?.slug;
  // The article's own URL: in its language, which a legacy id link does not say (I-01, #105).
  const canonicalPath = canonicalSlug ? localizedPath(articleContent?.locale ?? language, articleHref(canonicalSlug)) : null;
  // Another language's article at this URL (I-08, #112): its original, shown with a note.
  const shownOriginal = articleContent !== undefined && isShownOriginal(articleContent, language, legacyArticleId !== null);
  const urlTarget = articleContent
    ? articleUrlTarget(articleContent, { language, pathname, legacyLink: legacyArticleId !== null, mode: missingTranslation })
    : null;
  const targetPath = urlTarget?.path ?? null;
  // The text of a shown original is in its own language, the page around it in the reader's.
  const contentLanguage = shownOriginal ? (articleContent?.locale ?? undefined) : undefined;

  // An old `/article/…` URL, an id link or an old slug lands on the article's current `/{slug}`
  // without a history entry, keeping the query (`?mazhab=`) as the server's redirect does; so does
  // another language's article: on its translation, or (hidden) on the language's home (I-08).
  useEffect(() => {
    if (targetPath && targetPath !== pathname) {
      navigate(`${targetPath}${locationSearch}`, { replace: true });
    }
  }, [targetPath, pathname, locationSearch, navigate]);

  const { data: navigationTree } = useNavigationTree(language);

  const { data: systemSchools } = useQuery({
    queryKey: [APP_CONSTANTS.QUERY_KEYS.SYSTEM_SCHOOLS, language],
    queryFn: () => getSystemSchools(language),
  });

  const { data: articleSchools } = useQuery({
    queryKey: [APP_CONSTANTS.QUERY_KEYS.ARTICLE_SCHOOLS, articleId],
    queryFn: () => getSchoolsByArticleId(articleId),
    enabled: articleId > 0,
  });

  const { data: verification } = useQuery({
    queryKey: [APP_CONSTANTS.QUERY_KEYS.ARTICLE_VERIFICATION, articleId],
    queryFn: () => getArticleVerification(articleId),
    enabled: articleId > 0,
  });

  const track = useTrackEvent();
  const fiveMinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!articleContent) return;
    track(METRIKA_GOALS.articleView, { articleId });
    fiveMinTimerRef.current = setTimeout(() => {
      track(METRIKA_GOALS.articleTime5min, { articleId });
    }, 5 * 60 * 1000);
    return () => {
      if (fiveMinTimerRef.current) clearTimeout(fiveMinTimerRef.current);
    };
  }, [articleId, articleContent, track]);

  const schools = useMemo(
    () => [...(systemSchools ?? []), ...(articleSchools ?? [])],
    [systemSchools, articleSchools],
  );

  const articlePath = useMemo(
    () => findArticlePath(navigationTree, articleId),
    [navigationTree, articleId],
  );

  const breadcrumbItems = useMemo(
    () =>
      articlePath.map((article) => ({
        id: article.id,
        slug: article.slug,
        title: article.title,
        hasContent: hasReaderPage(article),
      })),
    [articlePath],
  );

  // A stub with articles to read under it is a section page (R-12, #138): it lists them instead of
  // the stub's notice, and the footer's «В этом разделе» would only repeat the list.
  const treeNode = articlePath[articlePath.length - 1];
  const sectionList = useMemo(
    () => (treeNode && isSectionPage(treeNode) ? sectionEntries(treeNode) : null),
    [treeNode],
  );

  // The bottom of the page reads the same tree as the breadcrumbs: the public one hides
  // non-Published articles, so neither the children nor the neighbours can name one.
  const childArticles = useMemo(
    () =>
      sectionList ? [] : (treeNode?.children ?? []).map((child) => ({
        id: child.id,
        slug: child.slug,
        title: child.title,
        hasContent: hasReaderPage(child),
        isVerified: child.isVerified,
      })),
    [treeNode, sectionList],
  );

  const adjacentArticles = useMemo(
    () => findAdjacentArticles(navigationTree, articleId),
    [navigationTree, articleId],
  );

  // The editor's related articles, else those the server suggests (O-11, #155).
  const relatedArticles = useMemo(
    () =>
      articleContent?.relatedLinks?.length
        ? articleContent.relatedLinks.map((link) => ({
          id: link.relatedArticleId,
          slug: link.relatedArticleSlug,
          title: link.relatedArticleTitle,
        }))
        : articleContent?.suggestedLinks ?? [],
    [articleContent],
  );

  const citedSources = useMemo(
    () => collectCitedSources(articleContent?.paragraphs ?? [], articleContent?.sources ?? []),
    [articleContent],
  );

  const { renderedParagraphs, setAlternative } = useRenderedParagraphs(articleContent?.paragraphs, schools, selectedSchoolId);
  const outline = useArticleOutline(renderedParagraphs);

  // Comments on a paragraph (C-03, #129): a paragraph's button asks the comments for a form about it;
  // the comments, once loaded, tell how many each paragraph has. Both belong to the article shown.
  const [paragraphComment, setParagraphComment] = useState<{ articleId: number; request: ParagraphCommentRequest } | null>(null);
  const [paragraphCounts, setParagraphCounts] = useState<{ articleId: number; counts: ReadonlyMap<number, number> } | null>(null);
  const commentParagraphs = useMemo(
    () => renderedParagraphs.map((paragraph) => ({ id: paragraph.paragraphId, content: paragraph.activeOpinion?.content ?? '' })),
    [renderedParagraphs],
  );
  const commentOnParagraph = useCallback((paragraphId: number) => {
    setParagraphComment((current) => ({ articleId, request: { paragraphId, nonce: (current?.request.nonce ?? 0) + 1 } }));
  }, [articleId]);
  const receiveParagraphCounts = useCallback((counts: ReadonlyMap<number, number>) => {
    // The counts arrive while the reader scrolls towards the comments and re-render the whole page:
    // a transition renders it in slices, so no scroll frame waits for it, and equal counts render nothing (#365).
    startTransition(() => {
      setParagraphCounts((current) =>
        current?.articleId === articleId && sameCounts(current.counts, counts) ? current : { articleId, counts },
      );
    });
  }, [articleId]);
  const tocItems = useTocItems(outline, citedSources.length > 0);

  const hydrated = useHydrated();
  useHashAnchor(hydrated && articleContent !== undefined, `${articleId}:${selectedSchoolId ?? ''}`);

  // The estimate follows each paragraph's default opinion, so it is the same in the server HTML
  // and after the reader's mazhab is read from the browser.
  const readingMinutes = useMemo(
    () =>
      estimateReadingMinutes(
        (articleContent?.paragraphs ?? []).map((paragraph) =>
          (paragraph.opinions.find((opinion) => opinion.isDefault) ?? paragraph.opinions[0])?.content ?? ''),
      ),
    [articleContent],
  );

  const selectAlternative = (paragraphId: number, index: number, total: number) => {
    const boundedIndex = Math.max(0, Math.min(index, total - 1));
    setAlternative(paragraphId, boundedIndex);
    track(METRIKA_GOALS.opinionSwitch, { paragraphId, index: boundedIndex });
    const opinionId = renderedParagraphs.find((paragraph) => paragraph.paragraphId === paragraphId)?.opinions[boundedIndex]?.id;
    if (opinionId !== undefined) {
      trackEvent({ type: 'OpinionSwitched', articleId, paragraphId, opinionId, schoolId: selectedSchoolId });
    }
  };

  // The site's own events (N-02, #96), counted once the page is hydrated, so the reader's mazhab is
  // known. The callbacks change only with the article: what is on screen is read from refs when reported.
  const articleReady = hydrated && articleContent !== undefined;
  const articleRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const schoolIdRef = useRef(selectedSchoolId);
  const shownOpinionsRef = useRef(new Map<number, number>());
  useEffect(() => {
    schoolIdRef.current = selectedSchoolId;
    shownOpinionsRef.current = new Map(renderedParagraphs.flatMap((paragraph) =>
      paragraph.hasAlternatives && paragraph.activeOpinion ? [[paragraph.paragraphId, paragraph.activeOpinion.id] as const] : []));
  });
  const versionedParagraphKey = articleReady
    ? renderedParagraphs.filter((paragraph) => paragraph.hasAlternatives).map((paragraph) => paragraph.paragraphId).join(',')
    : '';

  useEffect(() => {
    if (articleReady) trackEvent({ type: 'ArticleView', articleId, schoolId: schoolIdRef.current });
  }, [articleReady, articleId]);

  const reportOpinionShown = useCallback((paragraphId: number) => {
    const opinionId = shownOpinionsRef.current.get(paragraphId);
    if (opinionId !== undefined) {
      trackEvent({ type: 'OpinionShown', articleId, paragraphId, opinionId, schoolId: schoolIdRef.current });
    }
  }, [articleId]);
  useOpinionImpressions(textRef, versionedParagraphKey, reportOpinionShown);

  const reportScrollDepth = useCallback(
    (scrollDepth: number) => trackEvent({ type: 'ScrollDepth', articleId, scrollDepth, schoolId: schoolIdRef.current }),
    [articleId],
  );
  useScrollDepth(textRef, articleReady && renderedParagraphs.length > 0, reportScrollDepth);

  const reportLinkFollowed = useCallback(
    (targetPath: string) => trackEvent({ type: 'InternalLinkClick', articleId, targetPath, schoolId: schoolIdRef.current }),
    [articleId],
  );
  useInternalLinkClicks(articleRef, articleReady, reportLinkFollowed);

  // Structured data breadcrumbs (O-05): the visible trail, without the section titles that link nowhere.
  const breadcrumbSteps = useMemo(
    () =>
      breadcrumbItems
        .filter((item, index) => item.hasContent || index === breadcrumbItems.length - 1)
        .map((item) => ({ name: item.title, path: localizedPath(language, articleHref(item.slug)) })),
    [breadcrumbItems, language],
  );

  // The page always renders its own metadata (the route's `ownsMeta` handle): the article's, or a
  // non-indexed placeholder while it loads or failed. A noindex article carries no structured data.
  const documentHead = articleContent?.meta && articleContent.slug
    ? (
      <>
        <ArticleMeta
          meta={sectionList && treeNode
            ? sectionMeta(articleContent, treeNode.status === 'Published', locale.articlePage.sectionDescription)
            : articleContent.meta}
          slug={articleContent.slug}
          locale={articleContent.locale}
          translations={articleContent.translations}
          shownOriginal={shownOriginal}
          publishedAt={articleContent.publishedAt}
          updatedAt={articleContent.updatedAt}
        />
        {articleContent.meta.noIndex || shownOriginal ? null : (
          <ArticleStructuredData
            article={{
              path: localizedArticleHref(articleContent.locale, articleContent.slug),
              headline: articleContent.title,
              description: articleContent.meta.description,
              image: articleContent.meta.socialImageUrl,
              publishedAt: articleContent.publishedAt,
              updatedAt: articleContent.updatedAt,
              authors: (articleContent.authors ?? []).flatMap((author) =>
                author.slug ? [{ name: author.displayName, path: localizedPath(language, authorHref(author.slug)) }] : []),
              reviewers: reviewersOf(verification?.marks ?? []).map((reviewer) => ({
                name: reviewer.name,
                path: reviewer.slug ? localizedPath(language, authorHref(reviewer.slug)) : null,
                reviewedAt: reviewer.reviewedAt,
              })),
            }}
            breadcrumbs={breadcrumbSteps}
          />
        )}
      </>
    )
    : <PageMeta noIndex />;

  // The reader scrolled to the end of the text (N-01, #51): once per article, not for a stub.
  const textEndRef = useRef<HTMLDivElement>(null);
  const reportReadToEnd = useCallback(() => track(METRIKA_GOALS.articleReadEnd, { articleId }), [articleId, track]);
  useReadToEnd(textEndRef, renderedParagraphs.length > 0, reportReadToEnd);

  /** F-05 (#164): the feedback form for one place of the article, back link to the paragraph included. */
  const reportPlaceHref = (place: ParagraphFeedbackPlace) => localizedPath(language, feedbackHref({
    type: 'ArticleError',
    articleId: articleContent?.id ?? null,
    from: `${canonicalPath ?? pathname}${locationSearch}#${paragraphAnchorId(place.paragraphId)}`,
    ...place,
  }));

  if (isLoading) {
    return (
      <div className="xl:flex">
        {documentHead}
        <ArticleSkeleton />
      </div>
    );
  }

  if (error instanceof ApiError && error.status === 410) {
    return (
      <>
        <NotFoundMeta status={410} />
        <NotFoundPage status={410} />
      </>
    );
  }

  if ((error instanceof ApiError && error.status === 404) || (!error && !articleContent)) {
    return (
      <>
        <NotFoundMeta />
        <NotFoundPage />
      </>
    );
  }

  if (error || !articleContent) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        {documentHead}
        <div className="w-full max-w-xl rounded-3xl border border-red-200 bg-red-50 px-6 py-5 text-red-700 shadow-sm">
          <h1 className="m-0 text-base font-semibold">{locale.articlePage.loadError}</h1>
          <p className="mb-0 mt-2 text-sm text-red-600">{extractApiErrorMessage(error)}</p>
        </div>
      </div>
    );
  }

  const info = {
    section: breadcrumbItems.at(-2),
    authors: articleContent.authors,
    publishedAt: articleContent.publishedAt,
    updatedAt: articleContent.updatedAt,
    editCount: articleContent.editCount,
    readingMinutes,
  };

  return (
    <div className="xl:flex xl:gap-0">
      {documentHead}
      <article ref={articleRef} className="min-w-0 flex-1 overflow-hidden print:overflow-visible print:border-0 print:shadow-none border-right border-[var(--color-border-soft)] bg-surface shadow-[0_24px_80px_rgba(28,27,24,0.05)] xl:rounded-e-none xl:border-e xl:border-[var(--color-border-soft)]">
        <div className="mx-auto max-w-[760px] px-4 py-6 pb-24 sm:px-6 lg:px-8 xl:px-10 print:max-w-none print:p-0!">
          <ArticleBreadcrumbs ancestors={breadcrumbItems.slice(0, -1)} currentTitle={articleContent.title} />

          {shownOriginal && canonicalPath ? (
            <p
              role="note"
              data-testid="original-shown"
              className="mb-4 rounded-xl border border-[var(--color-border-soft)] bg-[var(--color-page-panel)] px-4 py-3 text-sm text-[var(--color-ink-muted)]"
            >
              {formatMessage(locale.articlePage.originalShown, { language: languageName(language, articleContent.locale ?? '') })}
              {' '}
              <Link to={canonicalPath} hrefLang={articleContent.locale ?? undefined} className="font-semibold text-[var(--color-ink-strong)] underline">
                {locale.articlePage.openOriginal}
              </Link>
            </p>
          ) : null}

          {sectionList && (
            <p className="m-0 mb-1 text-sm font-semibold uppercase tracking-[0.08em] text-[var(--color-ink-subtle)]">
              {locale.articlePage.sectionKicker}
            </p>
          )}
          <h1 lang={contentLanguage} className="mb-4 text-[28px] font-bold tracking-[-0.03em] text-[var(--color-ink-strong)]">
            {articleContent.title}
          </h1>
          <ArticlePrintInfo {...info} />
          <ArticleMobileOverview
            tocItems={tocItems}
            info={info}
            tags={articleContent.tagLinks ?? []}
          />

          {/* The infobox floats by this column's width, not the viewport's (the sidebars take their share);
              `flow-root` keeps the float inside the column. */}
          <div ref={textRef} lang={contentLanguage} className="@container flow-root">
          <div id={ARTICLE_OVERVIEW_ANCHOR} className="scroll-mt-24">
            <ArticleInfoboxPanel infobox={articleContent.infobox} />
          </div>

          {sectionList ? <ArticleSectionList entries={sectionList} /> : (
            <ArticleParagraphList
              paragraphs={renderedParagraphs}
              outline={outline}
              onSelect={selectAlternative}
              onComment={COMMENTS_ENABLED ? commentOnParagraph : undefined}
              reportHref={(paragraphId, opinionId) => reportPlaceHref({ paragraphId, opinionId, quote: null })}
              commentCounts={paragraphCounts?.articleId === articleId ? paragraphCounts.counts : undefined}
              citedSources={citedSources}
            />
          )}
          {renderedParagraphs.length > 0 && <div ref={textEndRef} aria-hidden="true" />}
          </div>
          {!sectionList && renderedParagraphs.length > 0 && <ParagraphFeedback containerRef={textRef} hrefFor={reportPlaceHref} />}

          <ArticleFooter
            sources={citedSources}
            childArticles={childArticles}
            relatedArticles={relatedArticles}
            mentionedIn={articleContent.mentionedIn ?? []}
            previous={ADJACENT_ARTICLES_ENABLED ? adjacentArticles.previous : null}
            next={ADJACENT_ARTICLES_ENABLED ? adjacentArticles.next : null}
            errorReportHref={localizedPath(language, feedbackHref({
              type: 'ArticleError',
              articleId: articleContent.id,
              from: `${canonicalPath ?? pathname}${locationSearch}`,
            }))}
            verification={<ArticleVerification key={articleContent.id} marks={verification?.marks} schools={systemSchools} />}
          />

          {COMMENTS_ENABLED ? (
            <ArticleCommentsSlot
              key={articleContent.id}
              articleId={articleContent.id}
              paragraphs={commentParagraphs}
              request={paragraphComment?.articleId === articleContent.id ? paragraphComment.request : null}
              onParagraphCounts={receiveParagraphCounts}
            />
          ) : null}
        </div>
      </article>

      <ArticleRightSidebar
        tocItems={tocItems}
        info={info}
        tags={articleContent.tagLinks ?? []}
        relatedLinks={relatedArticles}
      />
      <BackToTopButton />
    </div>
  );
};

export default ArticlePage;

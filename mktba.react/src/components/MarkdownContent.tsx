import React, { useContext, useMemo, type ComponentProps } from 'react';
import ReactMarkdown, { type Components, type ExtraProps, type Options } from 'react-markdown';
import { Link } from 'react-router';
import { LocalizationContext } from '../localization/context';
import { rehypeScripture, type ScriptureLabels } from '../shared/rehypeScripture';
import { collectHeadings, nestHeadings, type MarkdownNode } from '../shared/markdownHeadings';
import { rehypeArabic } from '../shared/rehypeArabic';
import { rehypeFigure } from '../shared/rehypeFigure';
import { rehypeSourceMarkers, type SourceMarker } from '../shared/rehypeSourceMarkers';
import { remarkGfmSyntax } from '../shared/remarkGfmSyntax';
import { sameMarkdownProps } from '../shared/sameMarkdownProps';

/** The anchor of one heading. */
export type HeadingAnchor = {
  /** The heading's element id. */
  id: string;
  /** The heading's plain text; it names the heading. */
  text: string;
  /** Accessible name of the heading's link to itself. */
  linkLabel: string;
};

type MarkdownContentProps = {
  content: string;
  /**
   * Anchors for the content's headings, in order (see `buildArticleOutline`): each heading gets
   * the id and a link to itself. Without it headings are rendered plain.
   */
  headingAnchors?: HeadingAnchor[];
  /**
   * Footnote markers of the sources the text cites (E-09), put at the end of its text. Pass a
   * stable (memoized) array: the plugins are rebuilt when it changes.
   */
  sourceMarkers?: SourceMarker[];
};

/** Headings start at `h2` and never skip a level: see {@link nestHeadings}. */
const remarkNestHeadings = () => nestHeadings;

/** Gives the headings their ids, in document order — the order `parseMarkdownHeadings` lists them in. */
const remarkHeadingIds = (anchors: HeadingAnchor[]) => () => (tree: MarkdownNode) => {
  collectHeadings(tree).forEach((heading, index) => {
    const anchor = anchors[index];
    if (anchor) {
      heading.data = { ...heading.data, hProperties: { ...heading.data?.hProperties, id: anchor.id } };
    }
  });
};

const basePlugins = [remarkGfmSyntax, remarkNestHeadings];

/**
 * A captioned image alone in its paragraph is a figure (E-07); a marked blockquote is an ayah or
 * hadith block (E-08), named in the reader's language; Arabic runs and blocks get `lang` and `dir`
 * (R-15); the sources' footnote markers go last (E-09), so they never make a block look Arabic.
 */
const rehypePluginsFor = (
  labels: ScriptureLabels | undefined,
  markers: SourceMarker[] | undefined,
): NonNullable<Options['rehypePlugins']> => {
  const plugins: NonNullable<Options['rehypePlugins']> = [rehypeFigure, [rehypeScripture, { labels }], rehypeArabic];
  return markers?.length ? [...plugins, [rehypeSourceMarkers, { markers }]] : plugins;
};

const HEADING_TAGS = ['h2', 'h3', 'h4', 'h5', 'h6'] as const;

/**
 * A heading with an anchor carries a link to itself after its text. The heading is named by its
 * text alone (`aria-label`), so the link's name does not end up in the heading's.
 */
const anchoredHeadings = (anchors: HeadingAnchor[]): Components => {
  const anchorById = new Map(anchors.map((anchor) => [anchor.id, anchor]));
  return Object.fromEntries(
    HEADING_TAGS.map((Tag) => [
      Tag,
      ({ children, id, ...rest }: ComponentProps<typeof Tag> & ExtraProps) => {
        // `node` is react-markdown's own prop, not an attribute.
        const props = { ...rest, node: undefined };
        const anchor = id ? anchorById.get(id) : undefined;
        if (!anchor) {
          return <Tag id={id} {...props}>{children}</Tag>;
        }
        return (
          <Tag id={id} aria-label={anchor.text} {...props}>
            {children}
            <a href={`#${anchor.id}`} className="heading-anchor" aria-label={anchor.linkLabel}>
              <span aria-hidden="true">#</span>
            </a>
          </Tag>
        );
      },
    ]),
  );
};

const MarkdownContentView = ({ content, headingAnchors, sourceMarkers }: MarkdownContentProps) => {
  const anchors = headingAnchors?.length ? headingAnchors : null;
  const remarkPlugins = useMemo(
    () => (anchors ? [...basePlugins, remarkHeadingIds(anchors)] : basePlugins),
    [anchors],
  );
  const headingComponents = useMemo(() => (anchors ? anchoredHeadings(anchors) : {}), [anchors]);
  // Read without `useLocale`, so the content also renders outside the localization provider (its tests).
  const scriptureLabels = useContext(LocalizationContext)?.locale.articlePage.scripture;
  const rehypePlugins = useMemo(
    () => rehypePluginsFor(scriptureLabels, sourceMarkers),
    [scriptureLabels, sourceMarkers],
  );

  return (
    <ReactMarkdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={rehypePlugins}
      components={{
        ...headingComponents,
        // `node` is react-markdown's own prop, not an attribute: spread, it lands in the HTML as `[object Object]`.
        a: (linkProps) => {
          const props = { ...linkProps, node: undefined };
          const { href } = props;
          if (href?.startsWith('#')) {
            return <a {...props} />;
          }
          // A site-relative link (an article's `/{slug}`, E-10) stays in the tab as a client-side navigation.
          if (href?.startsWith('/') && !href.startsWith('//')) {
            // `Link` builds `href` from `to`.
            return <Link {...{ ...props, href: undefined }} to={href} />;
          }
          return <a {...props} target="_blank" rel="noopener noreferrer" />;
        },
        img: (props) => <img {...{ ...props, node: undefined }} loading="lazy" decoding="async" />,
        // A wide table scrolls in its own box, not the page (E-07).
        table: (props) => (
          <div className="article-table">
            <table {...{ ...props, node: undefined }} />
          </div>
        ),
      }}
    >
      {content}
    </ReactMarkdown>
  );
};

/** Memoized by value (`sameMarkdownProps`): an unchanged text is not parsed again. */
const MarkdownContent = React.memo(MarkdownContentView, sameMarkdownProps);

export default MarkdownContent;

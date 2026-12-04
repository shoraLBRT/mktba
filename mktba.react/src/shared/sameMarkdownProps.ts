/** What decides how a Markdown text renders: the text and the arrays of plain records beside it. */
export type MarkdownRenderInput = {
  content: string;
  headingAnchors?: readonly object[];
  sourceMarkers?: readonly object[];
};

const sameItems = (a: readonly object[] | undefined, b: readonly object[] | undefined): boolean => {
  if (a === b) return true;
  if (!a?.length || !b?.length) return !a?.length && !b?.length;
  return a.length === b.length && a.every((item, index) => {
    const other = b[index] as Record<string, unknown>;
    return Object.entries(item).every(([key, value]) => other[key] === value);
  });
};

/**
 * Parsing Markdown is the costliest part of rendering an article, and the article page renders
 * every opinion (the hidden tabs too) on each of its own state changes: a tab switch, a change of
 * mazhab, the comments' paragraph counts arriving mid-scroll. The parents rebuild the anchor and
 * marker arrays on those changes, so `MarkdownContent` compares them by value: an unchanged text
 * is not parsed again.
 */
export const sameMarkdownProps = (a: MarkdownRenderInput, b: MarkdownRenderInput): boolean =>
  a.content === b.content && sameItems(a.headingAnchors, b.headingAnchors) && sameItems(a.sourceMarkers, b.sourceMarkers);

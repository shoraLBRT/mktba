import type { Element, Root, RootContent, ElementContent } from 'hast';

const isBlank = (node: ElementContent) => node.type === 'text' && !node.value.trim();

/** The image a paragraph holds alone (white space aside), when it has a title — its caption. */
const captionedImage = (paragraph: Element): Element | null => {
  const content = paragraph.children.filter((child) => !isBlank(child));
  const [image] = content;
  if (content.length !== 1 || image.type !== 'element' || image.tagName !== 'img') return null;
  const title = image.properties.title;
  return typeof title === 'string' && title.trim() ? image : null;
};

function figures(parent: Root | Element) {
  parent.children = parent.children.map((child): RootContent => {
    if (child.type !== 'element') return child;
    const image = child.tagName === 'p' ? captionedImage(child) : null;
    if (!image) {
      figures(child);
      return child;
    }
    const caption = String(image.properties.title).trim();
    const properties = { ...image.properties };
    delete properties.title;
    return {
      type: 'element',
      tagName: 'figure',
      properties: {},
      children: [
        { ...image, properties },
        { type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: caption }] },
      ],
    };
  }) as typeof parent.children;
}

/**
 * An image with a caption (E-07, #143): a paragraph holding only `![alt](url "caption")` becomes
 * `<figure><img alt><figcaption>caption</figcaption></figure>`. The caption is the image's title as
 * plain text — Markdown's HTML never reaches the page (no raw HTML plugin), so it cannot inject any.
 * An image inside running text keeps its title as a tooltip.
 */
export const rehypeFigure = () => (tree: Root) => figures(tree);

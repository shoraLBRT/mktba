import type { Image } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';

/** An image in the article's text: what `imageMarkdown` writes and `parseImageMarkdown` reads back. */
export type ImageDetails = {
  alt: string;
  url: string;
  /** The caption under the image (E-07, #143); empty for none. */
  caption: string;
};

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The Markdown of an uploaded image (U-08, #73): `![alt](url)`, the stored format the reader's
 * `MarkdownContent` renders. The description is one line with backslashes and square brackets
 * escaped, so it cannot end the image early; an address with white space, parentheses or angle
 * brackets goes in `<…>` (an upload's own address never has them). A caption (E-07, #143) is the
 * image's title, `![alt](url "caption")`: one line, backslashes and double quotes escaped. The
 * reader shows an image with a title that stands alone in its paragraph as a figure with a caption.
 */
export const imageMarkdown = (alt: string, url: string, caption = ''): string => {
  const text = oneLine(alt).replace(/[\\[\]]/g, '\\$&');
  const destination = /[\s()<>]/.test(url) ? `<${url.replace(/</g, '%3C').replace(/>/g, '%3E')}>` : url;
  const title = oneLine(caption).replace(/[\\"]/g, '\\$&');
  return title ? `![${text}](${destination} "${title}")` : `![${text}](${destination})`;
};

/** The image a piece of Markdown is when it is exactly one inline image (`![alt](url "caption")`), else null. */
export const parseImageMarkdown = (markdown: string): ImageDetails | null => {
  const blocks = fromMarkdown(markdown.trim()).children;
  const paragraph = blocks.length === 1 && blocks[0].type === 'paragraph' ? blocks[0] : null;
  const image = paragraph?.children.length === 1 && paragraph.children[0].type === 'image' ? (paragraph.children[0] as Image) : null;
  return image ? { alt: image.alt ?? '', url: image.url, caption: image.title ?? '' } : null;
};

/** The description an image starts with: the file's name without its extension, words apart. */
export const altFromFileName = (name: string): string =>
  name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** The first image file among dropped or pasted files, or null. */
export const firstImageFile = (files: FileList | readonly File[] | null | undefined): File | null =>
  Array.from(files ?? []).find((file) => file.type.startsWith('image/')) ?? null;

/**
 * The image file a paste carries, or null. Only a paste without text counts (a screenshot, an
 * image copied from a page): Word puts a picture of the copied text beside the text itself, and
 * that paste stays text.
 */
export const pastedImageFile = (data: DataTransfer | null): File | null =>
  data && !data.types.includes('text/plain') ? firstImageFile(data.files) : null;

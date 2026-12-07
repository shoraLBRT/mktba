import type { BreadcrumbArticle } from '../components/article/ArticleBreadcrumbs';
import type { ArticleAuthorDto } from './types/ApiTypes';

/** What the «Информация» block says about an article (R-25, #373); a row without a value is left out. */
export type ArticleInfoData = {
  /** The article's parent in the navigation tree; none at the top level. */
  section?: BreadcrumbArticle | null;
  /** The credited people who have a name, the author first; a slug means the author page exists. */
  authors?: ArticleAuthorDto[] | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  /** Edits after the creation, up to the revision readers are served. */
  editCount?: number | null;
  /** Estimated minutes to read the article; null when there is nothing to read. */
  readingMinutes?: number | null;
};

/** Whether the block has any row. */
export const hasArticleInfo = ({ section, authors, publishedAt, updatedAt, editCount, readingMinutes }: ArticleInfoData) =>
  Boolean(section || authors?.length || publishedAt || updatedAt || editCount || readingMinutes);

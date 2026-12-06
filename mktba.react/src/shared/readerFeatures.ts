/**
 * Reader features that are built but not shown yet (owner, 2026-12-06). Turning one on brings it back
 * as it was; the API and the admin side of each stay on either way.
 */

/**
 * Readers' comments under the article and the comment button beside each paragraph (C-01…C-05).
 * Off: the article page renders neither, so no comment code or request reaches the reader. The API,
 * moderation in the admin and the notification settings stay as they are.
 */
export const COMMENTS_ENABLED = false;

/** «Предыдущая» / «Следующая» статья at the end of the article footer (R-08). */
export const ADJACENT_ARTICLES_ENABLED = false;

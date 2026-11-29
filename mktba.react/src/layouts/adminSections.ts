import { ArchiveRestore, ArrowDownUp, BadgeCheck, Bell, Bot, ClipboardCheck, ClipboardList, FolderTree, Inbox, GraduationCap, KeyRound, LayoutDashboard, Library, MessageSquareWarning, MonitorSmartphone, NotebookPen, ScrollText, Settings, Trash2, UserRound, type LucideIcon } from 'lucide-react';
import type { RolePolicy } from '../auth/roleAccess';

export type AdminSectionId = 'dashboard' | 'articles' | 'mine' | 'directories' | 'review' | 'comments' | 'users' | 'scholarReview' | 'articleReviews' | 'sessions' | 'notifications' | 'profile' | 'scholar' | 'feedback' | 'siteSettings' | 'contentTransfer' | 'ai' | 'trash' | 'audit' | 'maintenance';

export type AdminSection = {
  id: AdminSectionId;
  /** The section's URL; the dashboard is the admin root. */
  path: string;
  /** The policy a role needs to see the section; the API checks it again on every request. */
  policy: RolePolicy;
  icon: LucideIcon;
};

/** The admin sections in menu order. An author sees the articles but not the AI settings or invitations. */
export const ADMIN_SECTIONS: readonly AdminSection[] = [
  { id: 'dashboard', path: '/admin', policy: 'canEditArticles', icon: LayoutDashboard },
  { id: 'articles', path: '/admin/articles', policy: 'canEditArticles', icon: FolderTree },
  { id: 'mine', path: '/admin/my-articles', policy: 'canEditArticles', icon: NotebookPen },
  // A-05 (#148): one entry for the shared directories — tags, schools and scholars, sources (`DIRECTORY_TABS`);
  // changing or deleting an entry is the admins' (as in the API). Its pages sit under its path, so it stays lit.
  { id: 'directories', path: '/admin/directories', policy: 'canEditAnyArticle', icon: Library },
  { id: 'review', path: '/admin/review', policy: 'canReviewArticles', icon: ClipboardCheck },
  // C-02 (#128): comments held for moderation, reported or hidden, and comment bans.
  { id: 'comments', path: '/admin/comments', policy: 'canModerateComments', icon: MessageSquareWarning },
  { id: 'users', path: '/admin/users', policy: 'canManageUsers', icon: KeyRound },
  // V-02 (#118): the admin's review of scholar applications.
  { id: 'scholarReview', path: '/admin/scholar-applications', policy: 'canManageUsers', icon: BadgeCheck },
  // V-03 (#119): a scholar reviews published articles; an admin sees the pages but gives no verdict.
  { id: 'articleReviews', path: '/admin/article-reviews', policy: 'canVerify', icon: ScrollText },
  { id: 'sessions', path: '/admin/sessions', policy: 'authenticated', icon: MonitorSmartphone },
  // V-09 (#125): every role gets notifications; the header's bell leads here too.
  { id: 'notifications', path: '/admin/notifications', policy: 'authenticated', icon: Bell },
  { id: 'profile', path: '/admin/profile', policy: 'authenticated', icon: UserRound },
  // V-01 (#117): any signed-in role sees its application; only readers and authors may apply (the page says so).
  { id: 'scholar', path: '/admin/scholar-application', policy: 'authenticated', icon: GraduationCap },
  // F-04 (#163): visitors' feedback with the GitHub issue's state and answers by email; the contact is personal data (admins only).
  { id: 'feedback', path: '/admin/feedback', policy: 'canConfigure', icon: Inbox },
  // A-08 (#149): name, description, Metrika counter, webmaster verification codes, robots.txt.
  { id: 'siteSettings', path: '/admin/site-settings', policy: 'canConfigure', icon: Settings },
  // A-09 (#150): the content exported as JSON or Markdown and imported from JSON with a check first.
  { id: 'contentTransfer', path: '/admin/content-transfer', policy: 'canConfigure', icon: ArrowDownUp },
  { id: 'ai', path: '/admin/ai', policy: 'canConfigure', icon: Bot },
  { id: 'trash', path: '/admin/trash', policy: 'canEditAnyArticle', icon: ArchiveRestore },
  { id: 'audit', path: '/admin/audit', policy: 'canViewAuditLog', icon: ClipboardList },
  { id: 'maintenance', path: '/admin/maintenance', policy: 'canConfigure', icon: Trash2 },
];

export const adminSectionPath = (id: AdminSectionId): string =>
  ADMIN_SECTIONS.find((section) => section.id === id)!.path;

export type DirectoryTabId = 'tags' | 'schools' | 'sources';

/** The directories under «Справочники» (A-05, #148), in tab order; the first is where the section opens. */
export const DIRECTORY_TABS: readonly { id: DirectoryTabId; path: string }[] = [
  { id: 'tags', path: '/admin/directories/tags' },
  { id: 'schools', path: '/admin/directories/schools' },
  { id: 'sources', path: '/admin/directories/sources' },
];

/** The directories' addresses before A-05 grouped them, so old links keep working. */
export const LEGACY_DIRECTORY_PATHS: Readonly<Record<string, string>> = {
  tags: '/admin/directories/tags',
  sources: '/admin/directories/sources',
};

/** Where the old single-page admin's `?section=` values now live, so bookmarked links keep working. */
const LEGACY_SECTION_PATHS: Record<string, string> = {
  articles: adminSectionPath('dashboard'),
  aiProvider: adminSectionPath('ai'),
  adminAccess: adminSectionPath('users'),
  sessions: adminSectionPath('sessions'),
  cleanup: adminSectionPath('maintenance'),
};

/** The page an old `/admin?section=…` link means, or undefined for a value it never had. */
export const legacySectionPath = (section: string | null): string | undefined =>
  section === null ? undefined : LEGACY_SECTION_PATHS[section];

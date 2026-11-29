import { useEffect, useState } from 'react';
import { leaveArticleEditing, reportArticleEditing } from '../../services/Article/editingService';
import type { ArticleEditorPresenceDto } from '../../shared/types/ApiTypes';

/** Used until the server says how often to report (it answers 30 s). */
export const DEFAULT_EDITING_HEARTBEAT_MS = 30_000;

/**
 * Who else has this article open in the editor (E-16, #146). While mounted with an article and a
 * user, the editor reports itself at once, then every `heartbeatSeconds` the server answers and
 * whenever the tab becomes visible again; it reports leaving when unmounted. A failed report keeps
 * the last answer: the warning is advisory, the save's version check is what protects the text.
 */
export const useEditingPresence = (articleId: number | null, enabled: boolean): ArticleEditorPresenceDto[] => {
  const [others, setOthers] = useState<ArticleEditorPresenceDto[]>([]);

  useEffect(() => {
    if (articleId === null || !enabled) {
      return undefined;
    }

    let active = true;
    let latest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const report = async () => {
      const mine = ++latest;
      if (timer !== undefined) clearTimeout(timer);
      let delay = DEFAULT_EDITING_HEARTBEAT_MS;
      try {
        const answer = await reportArticleEditing(articleId);
        if (!active || mine !== latest) return;
        setOthers(answer.otherEditors);
        if (answer.heartbeatSeconds > 0) delay = answer.heartbeatSeconds * 1000;
      } catch {
        // Keep the last answer; the next report may get through.
      }
      // Only the newest report schedules the next one, so a report on returning to the tab does not start a second loop.
      if (active && mine === latest) timer = setTimeout(() => void report(), delay);
    };
    const reportWhenVisible = () => {
      if (document.visibilityState === 'visible') void report();
    };

    void report();
    document.addEventListener('visibilitychange', reportWhenVisible);
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener('visibilitychange', reportWhenVisible);
      leaveArticleEditing(articleId).catch(() => undefined);
    };
  }, [articleId, enabled]);

  return others;
};

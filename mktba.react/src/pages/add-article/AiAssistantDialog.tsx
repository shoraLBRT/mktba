import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { formatMessage } from '../../localization';
import { useLocale } from '../../localization/hooks';
import { streamMarkdownWithAi } from '../../services/aiStream';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import type { AiStyledText } from './articleDraft';
import { diffWords } from './textDiff';

export type AiTarget = { blockId: string; localId: string | null; content: string };

export type AiStreamFn = (text: string, options: { onText: (textSoFar: string) => void; signal?: AbortSignal }) => Promise<string>;

type AiAssistantDialogProps = {
  targets: AiTarget[];
  /** The changes the admin accepted, in the article's order. */
  onApply: (accepted: AiStyledText[]) => void;
  onClose: () => void;
  /** The AI's streamed answer; tests pass a fake. */
  stream?: AiStreamFn;
};

type Phase = { kind: 'streaming'; index: number } | { kind: 'review'; interruption: 'stopped' | { message: string } | null };

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/**
 * E-17 (#147): the AI assistant. It restyles the article's texts one by one and shows each answer
 * as it streams in; then it shows every change as a word diff, and only the changes the admin
 * accepts reach the article. Undoing them afterwards is the editor's job (`onApply`'s caller).
 */
export const AiAssistantDialog = ({ targets, onApply, onClose, stream = streamMarkdownWithAi }: AiAssistantDialogProps) => {
  const t = useLocale().addArticlePage.aiAssistant;
  const [phase, setPhase] = useState<Phase>({ kind: 'streaming', index: 0 });
  const [answer, setAnswer] = useState('');
  const [results, setResults] = useState<AiStyledText[]>([]);
  const [rejected, setRejected] = useState<ReadonlySet<number>>(new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    // Unmounting (or StrictMode's second run) ends this run without touching the state.
    let disposed = false;

    const run = async () => {
      const done: AiStyledText[] = [];
      for (const [index, target] of targets.entries()) {
        setPhase({ kind: 'streaming', index });
        setAnswer('');
        try {
          const styled = await stream(target.content, { onText: setAnswer, signal: controller.signal });
          done.push({ blockId: target.blockId, localId: target.localId, original: target.content, styled });
          setResults([...done]);
        } catch (error) {
          if (disposed) {
            return;
          }
          setPhase({ kind: 'review', interruption: isAbort(error) ? 'stopped' : { message: (error as Error).message } });
          return;
        }
      }
      if (!disposed) {
        setPhase({ kind: 'review', interruption: null });
      }
    };

    void run();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [targets, stream]);

  const changes = results
    .map((result, index) => ({ result, index }))
    .filter(({ result }) => result.styled.trim() && result.styled !== result.original);
  const accepted = changes.filter(({ index }) => !rejected.has(index)).map(({ result }) => result);

  const toggle = (index: number) =>
    setRejected((current) => {
      const next = new Set(current);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });

  const close = () => {
    abortRef.current?.abort();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(20,20,18,0.18)] p-4 backdrop-blur-[2px]">
      <Card
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-assistant-title"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col border border-[var(--color-border-soft)] bg-surface shadow-[0_24px_80px_rgba(28,27,24,0.14)]"
      >
        <div className="border-b border-[var(--color-border-soft)] px-6 py-4">
          <h2 id="ai-assistant-title" className="m-0 flex items-center gap-2 text-lg font-semibold text-[var(--color-ink-strong)]">
            <Sparkles size={18} />
            {t.title}
          </h2>
          <p className="mb-0 mt-1 text-sm text-[var(--color-ink-muted)]">{t.description}</p>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5">
          {phase.kind === 'streaming' ? (
            <section aria-label={t.answerLabel} className="space-y-2">
              <p className="m-0 text-sm font-semibold text-[var(--color-ink-strong)]">
                {formatMessage(t.progress, { current: phase.index + 1, total: targets.length })}
              </p>
              <p
                data-testid="ai-answer"
                aria-live="polite"
                className="m-0 min-h-24 whitespace-pre-wrap rounded-2xl border border-[var(--color-border-soft)] px-4 py-3 text-sm leading-6"
              >
                {answer || <span className="text-[var(--color-ink-muted)]">{t.waiting}</span>}
              </p>
            </section>
          ) : (
            <section aria-label={t.reviewTitle} className="space-y-3">
              {phase.interruption ? (
                <p role="alert" className="m-0 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  {phase.interruption === 'stopped' ? t.stopped : formatMessage(t.failed, { message: phase.interruption.message })}
                </p>
              ) : null}
              <h3 className="m-0 text-base font-semibold text-[var(--color-ink-strong)]">{t.reviewTitle}</h3>
              {changes.length === 0 ? (
                <p className="m-0 text-sm text-[var(--color-ink-muted)]">{t.noChanges}</p>
              ) : (
                <>
                  <p className="m-0 text-xs text-[var(--color-ink-muted)]">{t.legend}</p>
                  {changes.map(({ result, index }, position) => {
                    const label = formatMessage(t.changeLabel, { index: position + 1 });
                    return (
                      <article key={index} aria-label={label} className="rounded-2xl border border-[var(--color-border-soft)] px-4 py-3">
                        <label className="mb-2 flex items-center gap-2 text-sm font-semibold">
                          <input type="checkbox" checked={!rejected.has(index)} onChange={() => toggle(index)} />
                          {label}: {t.accept}
                        </label>
                        <p className="m-0 whitespace-pre-wrap text-sm leading-6">
                          {diffWords(result.original, result.styled).map((part, partIndex) =>
                            part.kind === 'same' ? (
                              <span key={partIndex}>{part.text}</span>
                            ) : part.kind === 'removed' ? (
                              <del key={partIndex} className="bg-red-50 text-red-800">{part.text}</del>
                            ) : (
                              <ins key={partIndex} className="bg-emerald-50 text-emerald-900 no-underline">{part.text}</ins>
                            ),
                          )}
                        </p>
                      </article>
                    );
                  })}
                </>
              )}
            </section>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-3 border-t border-[var(--color-border-soft)] px-6 py-4">
          {phase.kind === 'streaming' ? (
            <Button variant="ghost" onClick={() => abortRef.current?.abort()}>{t.stop}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close}>{t.cancel}</Button>
              <Button variant="primary" disabled={accepted.length === 0} onClick={() => onApply(accepted)}>
                {formatMessage(t.apply, { count: accepted.length })}
              </Button>
            </>
          )}
        </div>
      </Card>
    </div>
  );
};

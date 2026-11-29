import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { NoticeBanner } from '../../components/admin/NoticeBanner';
import { useNotice } from '../../components/admin/useNotice';
import { formatMessage } from '../../localization';
import { useFormat, useLocale } from '../../localization/hooks';
import {
  FEEDBACK_INBOX_QUERY_KEY,
  FEEDBACK_REPLY_MAX_LENGTH,
  feedbackMessageQueryKey,
  feedbackStatusOf,
  getFeedbackMessage,
  replyToFeedback,
} from '../../services/feedbackAdminService';
import { extractApiErrorMessage } from '../../shared/api-client/apiError';
import type { FeedbackDetailDto } from '../../shared/types/ApiTypes';
import { Button } from '../../shared/ui/Button';
import { Card } from '../../shared/ui/Card';
import { Textarea } from '../../shared/ui/Textarea';

const LINK = 'text-[var(--color-brand-forest)] hover:underline';

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-1 sm:grid-cols-[12rem_1fr]">
    <dt className="text-sm text-[var(--color-ink-muted)]">{label}</dt>
    <dd className="m-0 text-sm break-words text-[var(--color-ink-default)]">{children}</dd>
  </div>
);

/**
 * `/admin/feedback/:feedbackId` (F-04, #163): one message — its text, page, article, the visitor's
 * contact (admins only, never sent to GitHub), its GitHub issue with the state and labels last read,
 * and the answers sent. A contact that is one email address gets a reply form; any other contact is
 * shown for contacting the visitor by hand.
 */
const AdminFeedbackMessagePage = () => {
  const locale = useLocale();
  const t = locale.feedbackInbox;
  const id = Number(useParams().feedbackId);
  const message = useQuery({
    queryKey: feedbackMessageQueryKey(id),
    queryFn: () => getFeedbackMessage(id),
    enabled: Number.isInteger(id) && id > 0,
  });

  return (
    <div className="space-y-4">
      <Link to="/admin/feedback" className={`text-sm ${LINK}`}>{t.back}</Link>
      <h1 className="text-xl font-bold tracking-tight text-[var(--color-ink-strong)]">{formatMessage(t.messageTitle, { id })}</h1>
      {message.isPending ? (
        <p className="text-sm text-[var(--color-ink-muted)]">{locale.common.loading}</p>
      ) : message.isError ? (
        <p role="alert" className="text-sm text-[var(--color-ink-strong)]">
          {`${t.messageLoadError}: ${extractApiErrorMessage(message.error)}`}
        </p>
      ) : (
        <MessageView message={message.data} />
      )}
    </div>
  );
};

const MessageView = ({ message }: { message: FeedbackDetailDto }) => {
  const locale = useLocale();
  const t = locale.feedbackInbox;
  const format = useFormat();
  const status = t.statuses[feedbackStatusOf(message)];

  return (
    <>
      <Card className="p-6">
        <p className="m-0 whitespace-pre-wrap break-words text-[var(--color-ink-strong)]">{message.text}</p>
        <dl className="mt-6 space-y-3">
          <Field label={t.fields.type}>{t.types[message.type]}</Field>
          <Field label={t.fields.createdAt}>{format.date(message.createdAt, 'dateTime')}</Field>
          {message.pageUrl && <Field label={t.fields.page}>{message.pageUrl}</Field>}
          {message.article && (
            <Field label={t.fields.article}>
              <Link to={`/admin/articles/${message.article.id}/edit`} className={LINK}>
                {message.article.status === 'Published'
                  ? message.article.title
                  : formatMessage(t.articleUnpublished, { title: message.article.title })}
              </Link>
            </Field>
          )}
          {message.place && (
            <Field label={t.fields.place}>
              {/* F-05 (#164): the paragraph on the public page while the article is published. */}
              {message.place.href ? (
                <Link to={message.place.href} className={LINK} data-testid="feedback-place-link">
                  {formatMessage(t.placeParagraph, { id: message.place.paragraphId })}
                </Link>
              ) : (
                formatMessage(t.placeParagraph, { id: message.place.paragraphId })
              )}
              {message.place.opinionSchools && (
                <span className="mt-1 block text-[var(--color-ink-muted)]">
                  {formatMessage(t.placeOpinion, { schools: message.place.opinionSchools })}
                </span>
              )}
            </Field>
          )}
          {message.quote && (
            <Field label={t.fields.quote}>
              <blockquote className="m-0 border-s-2 border-[var(--color-border-soft)] ps-3 italic [overflow-wrap:anywhere]" data-testid="feedback-quote">
                {message.quote}
              </blockquote>
            </Field>
          )}
          {message.mazhab && <Field label={t.fields.mazhab}>{message.mazhab}</Field>}
          <Field label={t.fields.contact}>
            {message.contact ? (
              <>
                <span className="font-medium">{message.contact}</span>
                {!message.contactIsEmail && <span className="mt-1 block text-[var(--color-ink-muted)]">{t.manualContact}</span>}
              </>
            ) : (
              t.noContact
            )}
          </Field>
          <Field label={t.fields.issue}>
            {message.issueUrl && message.issueNumber ? (
              <>
                <a href={message.issueUrl} target="_blank" rel="noopener noreferrer" className={LINK}>
                  {formatMessage(t.issueLink, { number: message.issueNumber })}
                </a>
                {` · ${status}`}
              </>
            ) : (
              `${t.issueNotYet} ${status}.`
            )}
          </Field>
          {message.issueNumber && (
            <>
              <Field label={t.fields.labels}>{message.issueLabels.length > 0 ? message.issueLabels.join(', ') : t.noLabels}</Field>
              <Field label={t.fields.checkedAt}>{message.issueCheckedAt ? format.date(message.issueCheckedAt, 'dateTime') : t.notChecked}</Field>
            </>
          )}
          {message.deliveryState !== 'Delivered' && (
            <Field label={t.fields.delivery}>{formatMessage(t.deliveryAttempts, { count: message.attempts })}</Field>
          )}
          {message.lastError && <Field label={t.fields.lastError}>{message.lastError}</Field>}
        </dl>
      </Card>
      <Replies message={message} />
    </>
  );
};

const Replies = ({ message }: { message: FeedbackDetailDto }) => {
  const locale = useLocale();
  const t = locale.feedbackInbox;
  const format = useFormat();
  const queryClient = useQueryClient();
  const { notice, showNotice, clearNotice } = useNotice();
  const [text, setText] = useState('');
  const send = useMutation({
    mutationFn: () => replyToFeedback(message.id, text),
    onSuccess: async () => {
      setText('');
      showNotice('success', t.sent);
      await queryClient.invalidateQueries({ queryKey: FEEDBACK_INBOX_QUERY_KEY });
    },
    onError: (error) => showNotice('error', `${t.sendFailed}: ${extractApiErrorMessage(error)}`),
  });

  return (
    <Card className="space-y-4 p-6">
      <h2 className="m-0 text-base font-semibold text-[var(--color-ink-strong)]">{t.repliesTitle}</h2>
      {message.replies.length === 0 ? (
        <p className="m-0 text-sm text-[var(--color-ink-muted)]">{t.noReplies}</p>
      ) : (
        <ul className="m-0 list-none space-y-3 p-0">
          {message.replies.map((reply) => (
            <li key={reply.id} className="rounded-lg border border-[var(--color-border-soft)] p-3">
              <p className="m-0 whitespace-pre-wrap break-words text-sm">{reply.text}</p>
              <p className="m-0 mt-2 text-xs text-[var(--color-ink-muted)]">
                {formatMessage(t.replyBy, { author: reply.authorName ?? t.replyAuthorDeleted, date: format.date(reply.createdAt, 'dateTime') })}
                {` · ${t.replyStates[reply.state]}`}
                {reply.state === 'Failed' && reply.lastError ? ` (${reply.lastError})` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      <NoticeBanner notice={notice} onClose={clearNotice} />
      {message.contactIsEmail && message.contact && (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            send.mutate();
          }}
        >
          <div>
            <label htmlFor="feedback-reply" className="mb-2 block text-sm font-medium text-[var(--color-ink-strong)]">
              {formatMessage(t.replyLabel, { email: message.contact })}
            </label>
            <Textarea
              id="feedback-reply"
              rows={6}
              maxLength={FEEDBACK_REPLY_MAX_LENGTH}
              aria-describedby="feedback-reply-hint"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <p id="feedback-reply-hint" className="mt-2 text-xs text-[var(--color-ink-muted)]">
              {formatMessage(t.replyHint, { max: FEEDBACK_REPLY_MAX_LENGTH })}
            </p>
          </div>
          <Button type="submit" variant="primary" disabled={send.isPending || text.trim().length === 0}>
            <Send size={14} aria-hidden="true" />
            {send.isPending ? t.sending : t.send}
          </Button>
        </form>
      )}
    </Card>
  );
};

export default AdminFeedbackMessagePage;

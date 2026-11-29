import { API_BASE_URL } from '../config';
import { readerLocale } from '../localization';
import { ApiError, translateApiError } from '../shared/api-client/apiError';
import { getAccessToken, refreshSession } from './session';

/** One server-sent event: its name (`message` when the server gives none) and its data. */
export type ServerSentEvent = { event: string; data: string };

/**
 * Splits a buffer of server-sent events into the complete events and the unfinished rest, which
 * waits for the next piece of the stream. Comment lines (`:`) are skipped.
 */
export const parseServerSentEvents = (buffer: string): { events: ServerSentEvent[]; rest: string } => {
  const normalized = buffer.replace(/\r\n?/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events = blocks
    .map((block) => {
      let event = 'message';
      const data: string[] = [];
      block.split('\n').forEach((line) => {
        if (line.startsWith('event:')) {
          event = line.slice('event:'.length).trim();
        } else if (line.startsWith('data:')) {
          data.push(line.slice('data:'.length).replace(/^ /, ''));
        }
      });
      return data.length > 0 ? { event, data: data.join('\n') } : null;
    })
    .filter((item): item is ServerSentEvent => item !== null);
  return { events, rest };
};

type ProblemLike = { code?: unknown; params?: unknown };

const toError = (payload: ProblemLike, status?: number): ApiError => {
  const code = typeof payload.code === 'string' ? payload.code : undefined;
  const params =
    payload.params && typeof payload.params === 'object' && !Array.isArray(payload.params)
      ? (payload.params as Record<string, string | number>)
      : undefined;
  return new ApiError(translateApiError(code, params), status, code, undefined, params);
};

const readJson = (text: string): ProblemLike => {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' ? (value as ProblemLike) : {};
  } catch {
    return {};
  }
};

const post = (text: string, signal?: AbortSignal): Promise<Response> => {
  const token = getAccessToken();
  return fetch(`${API_BASE_URL}/admin/ai-style/stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ text }),
    signal,
  });
};

type StreamOptions = {
  /** Called with the whole answer so far after each piece. */
  onText: (textSoFar: string) => void;
  signal?: AbortSignal;
};

/**
 * E-17 (#147): asks the AI to restyle one text and reads its answer as it arrives
 * (`POST /admin/ai-style/stream`, server-sent events `delta`, `done`, `error`). Resolves with the
 * whole answer; rejects with an `ApiError` in the reader's language, or with the abort error.
 * axios cannot read a response while it streams in the browser, hence `fetch`.
 */
export const streamMarkdownWithAi = async (text: string, { onText, signal }: StreamOptions): Promise<string> => {
  let response: Response;
  try {
    response = await post(text, signal);
    if (response.status === 401 && (await refreshSession())) {
      response = await post(text, signal);
    }
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }
    throw new ApiError(readerLocale().apiErrors.network);
  }

  if (!response.ok || !response.body) {
    throw toError(readJson(await response.text()), response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';

  for (;;) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const parsed = parseServerSentEvents(done ? `${buffer}\n\n` : buffer);
    buffer = parsed.rest;

    for (const event of parsed.events) {
      const payload = readJson(event.data) as ProblemLike & { text?: unknown };
      if (event.event === 'delta' && typeof payload.text === 'string') {
        answer += payload.text;
        onText(answer);
      } else if (event.event === 'error') {
        throw toError(payload);
      } else if (event.event === 'done') {
        return answer;
      }
    }

    if (done) {
      throw toError({ code: 'ai_provider_stream_interrupted' });
    }
  }
};

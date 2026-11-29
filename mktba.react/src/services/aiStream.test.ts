import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseServerSentEvents, streamMarkdownWithAi } from './aiStream';

vi.mock('./session', () => ({
  getAccessToken: () => 'token',
  refreshSession: vi.fn(() => Promise.resolve(false)),
}));

const streamOf = (...pieces: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      pieces.forEach((piece) => controller.enqueue(encoder.encode(piece)));
      controller.close();
    },
  });

const respondWith = (response: Response) => vi.spyOn(globalThis, 'fetch').mockResolvedValue(response);

afterEach(() => vi.restoreAllMocks());

describe('parseServerSentEvents', () => {
  it('returns complete events and keeps the unfinished rest', () => {
    const { events, rest } = parseServerSentEvents('event: delta\ndata: {"text":"a"}\n\n: ping\n\nevent: delta\ndata: {"te');
    expect(events).toEqual([{ event: 'delta', data: '{"text":"a"}' }]);
    expect(rest).toBe('event: delta\ndata: {"te');
  });

  it('reads CRLF line breaks and unnamed events', () => {
    expect(parseServerSentEvents('data: x\r\n\r\n').events).toEqual([{ event: 'message', data: 'x' }]);
  });
});

describe('streamMarkdownWithAi', () => {
  it('reports the answer as it grows and resolves with the whole of it', async () => {
    const fetchMock = respondWith(
      new Response(
        streamOf('event: delta\ndata: {"text":"**При', 'вет** "}\n\nevent: delta\ndata: {"text":"мир"}\n\n', 'event: done\ndata: {}\n\n'),
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
      ),
    );
    const seen: string[] = [];

    const answer = await streamMarkdownWithAi('Привет мир', { onText: (text) => seen.push(text) });

    expect(answer).toBe('**Привет** мир');
    expect(seen).toEqual(['**Привет** ', '**Привет** мир']);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/admin\/ai-style\/stream$/);
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer token');
    expect(init?.body).toBe(JSON.stringify({ text: 'Привет мир' }));
  });

  it('rejects with the translated problem when the provider is not set up', async () => {
    respondWith(new Response(JSON.stringify({ code: 'ai_provider_not_configured' }), { status: 400 }));

    await expect(streamMarkdownWithAi('Текст', { onText: () => {} })).rejects.toMatchObject({
      status: 400,
      code: 'ai_provider_not_configured',
    });
  });

  it('rejects with the error event of a stream that broke off', async () => {
    respondWith(
      new Response(streamOf('event: delta\ndata: {"text":"a"}\n\nevent: error\ndata: {"code":"ai_provider_stream_interrupted","params":null}\n\n'), {
        status: 200,
      }),
    );

    await expect(streamMarkdownWithAi('Текст', { onText: () => {} })).rejects.toMatchObject({
      code: 'ai_provider_stream_interrupted',
    });
  });

  it('treats a stream that ends without done as interrupted', async () => {
    respondWith(new Response(streamOf('event: delta\ndata: {"text":"a"}\n\n'), { status: 200 }));

    await expect(streamMarkdownWithAi('Текст', { onText: () => {} })).rejects.toMatchObject({
      code: 'ai_provider_stream_interrupted',
    });
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { extractTenderPdfWithLLM, llmConfigured, llmJson } from '../src/services/ai/openai.js';

const ok = (content: string) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }] }), { headers: { 'content-type': 'application/json' } });

afterEach(() => {
  vi.unstubAllGlobals();
  env.OPENAI_API_KEY = '';
});

describe('OpenAI client', () => {
  it('refuses to run without a key and reports itself as not configured', async () => {
    env.OPENAI_API_KEY = '';
    expect(llmConfigured()).toBe(false);
    await expect(llmJson('s', 'u')).rejects.toThrow(/OPENAI_API_KEY/);
  });

  it('sends a JSON-mode chat completion with the bearer key and parses the answer', async () => {
    env.OPENAI_API_KEY = 'sk-test';
    const fetchMock = vi.fn(async () => ok('```json\n{"reply":"hello"}\n```'));
    vi.stubGlobal('fetch', fetchMock);

    const out = await llmJson<{ reply: string }>('be brief', { q: 'hi' }, { maxTokens: 300 });
    expect(out).toEqual({ reply: 'hello' });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(env.OPENAI_MODEL);
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.max_completion_tokens).toBe(300);
    expect(body.temperature).toBe(0.1);
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('JSON');
  });

  it('sends a bid PDF as a file input so scanned documents are read by the model', async () => {
    env.OPENAI_API_KEY = 'sk-test';
    const fetchMock = vi.fn(async () => ok('{"emd_rs":50000,"summary_en":"x"}'));
    vi.stubGlobal('fetch', fetchMock);

    const out = await extractTenderPdfWithLLM('Laptops', '', Buffer.from('%PDF-1.4 fake').toString('base64'));
    expect(out.emd_rs).toBe(50000);

    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.model).toBe(env.OPENAI_PDF_MODEL);
    const parts = body.messages[1].content as { type: string; file?: { file_data: string } }[];
    expect(parts.map((p) => p.type)).toEqual(['text', 'file']);
    expect(parts[1].file!.file_data.startsWith('data:application/pdf;base64,')).toBe(true);
  });

  it('falls back to the cheaper model when the first one fails, and skips temperature for gpt-5 models', async () => {
    env.OPENAI_API_KEY = 'sk-test';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('model_not_found', { status: 404 }))
      .mockResolvedValueOnce(ok('{"a":1}'));
    vi.stubGlobal('fetch', fetchMock);

    const out = await llmJson('s', 'u', { model: 'gpt-5-mini' });
    expect(out).toEqual({ a: 1 });
    const first = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    const second = JSON.parse(String((fetchMock.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(first.model).toBe('gpt-5-mini');
    expect('temperature' in first).toBe(false);
    expect(second.model).toBe(env.OPENAI_MODEL);
  });

  it('throws the last error when every model fails', async () => {
    env.OPENAI_API_KEY = 'sk-test';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad key', { status: 401 })));
    await expect(llmJson('s', 'u')).rejects.toThrow(/HTTP 401/);
  });
});

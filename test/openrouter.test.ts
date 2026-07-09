import { describe, it, expect, vi, afterEach } from 'vitest';
import { OpenRouterClient } from '../src/llm/openrouter.js';

function okResponse(content: string, usage?: { prompt_tokens: number; completion_tokens: number }) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: async () => ({ choices: [{ message: { content } }], usage }),
    text: async () => '',
  } as unknown as Response;
}

afterEach(() => vi.unstubAllGlobals());

describe('OpenRouterClient usage accounting', () => {
  it('accumulates calls and token usage across requests', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(okResponse('a', { prompt_tokens: 100, completion_tokens: 20 }))
      .mockResolvedValueOnce(okResponse('b', { prompt_tokens: 50, completion_tokens: 10 })));
    const client = new OpenRouterClient({ apiKey: 'k' });
    await client.complete({ system: 's', user: 'u', model: 'm' });
    await client.complete({ system: 's', user: 'u', model: 'm' });
    expect(client.usage).toEqual({ calls: 2, promptTokens: 150, completionTokens: 30 });
  });

  it('still counts the call when the provider omits usage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(okResponse('a')));
    const client = new OpenRouterClient({ apiKey: 'k' });
    await client.complete({ system: 's', user: 'u', model: 'm' });
    expect(client.usage).toEqual({ calls: 1, promptTokens: 0, completionTokens: 0 });
  });
});

function badRequest(message: string) {
  return {
    ok: false,
    status: 400,
    statusText: 'Bad Request',
    text: async () => JSON.stringify({ error: { message } }),
    json: async () => ({ error: { message } }),
  } as unknown as Response;
}

describe('OpenRouterClient response_format degradation', () => {
  // Anthropic's OpenAI-compat endpoint rejects response_format {type:'json_object'};
  // the parser tolerates prose anyway, so json-mode must degrade, not fail the refuter.
  it('retries once without response_format when the provider rejects it, then remembers', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(badRequest("response_format.type: Input should be 'json_schema'"))
      .mockResolvedValueOnce(okResponse('{"severity":"none"}'))
      .mockResolvedValueOnce(okResponse('{"severity":"none"}'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new OpenRouterClient({ apiKey: 'k' });

    const first = await client.complete({ system: 's', user: 'u', model: 'claude-x' });
    expect(first).toBe('{"severity":"none"}');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string)).not.toHaveProperty('response_format');

    // the client remembers: later calls skip response_format and don't pay a doubled request
    await client.complete({ system: 's', user: 'u', model: 'claude-x' });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[2]![1]!.body as string)).not.toHaveProperty('response_format');
  });

  it('does NOT retry a 400 unrelated to response_format', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(badRequest('model not found'));
    vi.stubGlobal('fetch', fetchMock);
    const client = new OpenRouterClient({ apiKey: 'k' });
    await expect(client.complete({ system: 's', user: 'u', model: 'nope' })).rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

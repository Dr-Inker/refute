import type { LLMClient, LLMRequest } from './client.js';

export interface OpenRouterOptions {
  apiKey?: string;
  baseUrl?: string;
  referer?: string;
  title?: string;
  timeoutMs?: number;
  temperature?: number;
}

export interface LLMUsage {
  calls: number;
  promptTokens: number;
  completionTokens: number;
}

/** OpenRouter-backed LLM client (also works against any OpenAI-compatible /chat/completions). */
export class OpenRouterClient implements LLMClient {
  /** Cumulative usage across all completed calls (tokens as reported by the provider). */
  readonly usage: LLMUsage = { calls: 0, promptTokens: 0, completionTokens: 0 };
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly opts: OpenRouterOptions;

  constructor(opts: OpenRouterOptions = {}) {
    this.apiKey = opts.apiKey ?? process.env.OPENROUTER_API_KEY ?? '';
    this.baseUrl = (opts.baseUrl ?? 'https://openrouter.ai/api/v1').replace(/\/$/, '');
    this.opts = opts;
    if (!this.apiKey) {
      throw new Error(
        'OPENROUTER_API_KEY is not set. Export it, or pass { apiKey } to OpenRouterClient.',
      );
    }
  }

  /** Some OpenAI-compatible providers (e.g. Anthropic's compat layer) reject
   *  response_format {type:'json_object'}; the verdict parser tolerates prose anyway,
   *  so json-mode degrades once per client instead of failing every refuter. */
  private jsonMode = true;

  async complete(req: LLMRequest): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.opts.timeoutMs ?? 60_000);
    try {
      const res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': this.opts.referer ?? 'https://github.com/Dr-Inker/refute',
          'X-Title': this.opts.title ?? 'refute',
        },
        body: JSON.stringify({
          model: req.model,
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.user },
          ],
          temperature: this.opts.temperature ?? 0.3,
          ...(this.jsonMode ? { response_format: { type: 'json_object' } } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.text().catch(() => '');
        // a 4xx validation rejection of response_format means nothing ran — safe to
        // retry exactly once without it (and remember for subsequent calls).
        if (this.jsonMode && res.status >= 400 && res.status < 500 && /response_format/i.test(body)) {
          this.jsonMode = false;
          return this.complete(req);
        }
        throw new Error(`OpenRouter ${res.status} ${res.statusText}: ${body.slice(0, 300)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      this.usage.calls++;
      this.usage.promptTokens += data.usage?.prompt_tokens ?? 0;
      this.usage.completionTokens += data.usage?.completion_tokens ?? 0;
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || content.length === 0) {
        throw new Error('OpenRouter returned no message content');
      }
      return content;
    } finally {
      clearTimeout(timeout);
    }
  }
}

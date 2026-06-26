export interface LLMRequest {
  system: string;
  user: string;
  model: string;
}

/** Minimal LLM surface refute depends on. Implement this to plug in any provider. */
export interface LLMClient {
  complete(req: LLMRequest): Promise<string>;
}

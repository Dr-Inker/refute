import type { LLMClient, LLMRequest } from './client.js';
import type { Severity } from '../types.js';

export type MockResponder = (req: LLMRequest, callIndex: number) => string;

/** Deterministic in-memory client for tests. Records calls; returns scripted output. */
export class MockClient implements LLMClient {
  readonly calls: LLMRequest[] = [];
  constructor(private readonly responder: MockResponder) {}

  async complete(req: LLMRequest): Promise<string> {
    const i = this.calls.length;
    this.calls.push(req);
    return this.responder(req, i);
  }
}

/** Responder that returns each verdict in turn (cycling), as JSON. */
export function scriptedVerdicts(
  verdicts: Array<{
    refuted: boolean;
    confidence: number;
    severity?: Severity;
    reasoning?: string;
    killShot?: string;
  }>,
): MockResponder {
  return (_req, i) => {
    const v = verdicts[i % verdicts.length]!;
    const severity: Severity = v.severity ?? (v.refuted ? 'major' : 'none');
    return JSON.stringify({
      severity,
      refuted: v.refuted,
      confidence: v.confidence,
      reasoning: v.reasoning ?? 'mock reasoning',
      killShot: v.killShot ?? (v.refuted ? 'mock kill shot' : ''),
    });
  };
}

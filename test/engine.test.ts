import { describe, it, expect } from 'vitest';
import { runPanel } from '../src/engine.js';
import { MockClient, scriptedVerdicts } from '../src/llm/mock.js';
import { pickLenses } from '../src/lenses.js';
import { claimTarget } from '../src/targets.js';
import type { RefuteConfig } from '../src/types.js';

function cfg(n: number, over: Partial<RefuteConfig> = {}): RefuteConfig {
  return { lenses: pickLenses(n), model: 'mock', skepticPrior: true, concurrency: 3, ...over };
}

describe('runPanel', () => {
  it('dispatches one refuter per lens and aggregates the votes', async () => {
    const client = new MockClient(
      scriptedVerdicts([
        { refuted: true, confidence: 0.9, killShot: 'concrete counterexample' },
        { refuted: true, confidence: 0.7 },
        { refuted: false, confidence: 0.8 },
      ]),
    );
    const r = await runPanel(client, claimTarget('the sky is green'), cfg(3));
    expect(client.calls).toHaveLength(3);
    expect(r.outcome).toBe('refuted');
    expect(r.killShot).toBe('concrete counterexample');
    expect(r.verdicts).toHaveLength(3);
  });

  it('survives when the panel cannot land a majority', async () => {
    const client = new MockClient(
      scriptedVerdicts([
        { refuted: false, confidence: 0.9 },
        { refuted: false, confidence: 0.8 },
        { refuted: true, confidence: 0.6, killShot: 'minor nit' },
      ]),
    );
    const r = await runPanel(client, claimTarget('2 + 2 = 4'), cfg(3));
    expect(r.outcome).toBe('survived');
  });

  it('degrades a thrown LLM error into an excluded error-verdict, not a crash', async () => {
    let i = 0;
    const client = new MockClient(() => {
      i++;
      if (i === 2) throw new Error('rate limited');
      return JSON.stringify({ refuted: true, confidence: 0.9, killShot: 'k', reasoning: 'r' });
    });
    const r = await runPanel(client, claimTarget('x'), cfg(3));
    expect(r.verdicts.some((v) => v.error)).toBe(true);
    expect(r.validVotes).toBe(2);
    expect(r.outcome).toBe('refuted');
  });

  it('passes the configured model through to the client', async () => {
    const client = new MockClient(scriptedVerdicts([{ refuted: false, confidence: 0.5 }]));
    await runPanel(client, claimTarget('x'), cfg(1, { model: 'anthropic/claude-sonnet-4.6' }));
    expect(client.calls[0]!.model).toBe('anthropic/claude-sonnet-4.6');
  });

  it('round-robins refuters across `models` and stamps each verdict with its model', async () => {
    // Lens diversity is not model diversity: a heterogeneous panel is the defense
    // against one model's correlated blind spots.
    const client = new MockClient(scriptedVerdicts([{ refuted: false, confidence: 0.5 }]));
    const r = await runPanel(client, claimTarget('x'), cfg(3, { models: ['m-a', 'm-b'] }));
    expect(client.calls.map((c) => c.model)).toEqual(['m-a', 'm-b', 'm-a']);
    expect(r.verdicts.map((v) => v.model)).toEqual(['m-a', 'm-b', 'm-a']);
  });

  it('stamps the model on error verdicts too (auditability of which model failed)', async () => {
    const client = new MockClient((req) => {
      if (req.model === 'm-b') throw new Error('down');
      return JSON.stringify({ severity: 'none', refuted: false, confidence: 0.5, reasoning: 'r', killShot: '' });
    });
    const r = await runPanel(client, claimTarget('x'), cfg(2, { models: ['m-a', 'm-b'] }));
    const errored = r.verdicts.find((v) => v.error);
    expect(errored?.model).toBe('m-b');
  });
});

import { describe, it, expect } from 'vitest';
import { renderResult } from '../src/render.js';
import { aggregate } from '../src/aggregate.js';
import type { RefuterVerdict, Target } from '../src/types.js';

const target: Target = { kind: 'claim', label: 't', content: 'x' };

function v(p: Partial<RefuterVerdict>): RefuterVerdict {
  return { lens: 'l', lensName: 'L', severity: 'none', refuted: false, confidence: 0.5, reasoning: 'r', ...p };
}

describe('renderResult', () => {
  it('shows each verdict model when the panel is heterogeneous', () => {
    const r = aggregate(target, [
      v({ lensName: 'Correctness', model: 'openai/gpt-5' }),
      v({ lensName: 'Evidence', model: 'anthropic/claude-sonnet-4.6' }),
    ], 2);
    const out = renderResult(r, false);
    expect(out).toContain('gpt-5');
    expect(out).toContain('claude-sonnet-4.6');
  });

  it('does not clutter single-model output with model names', () => {
    const r = aggregate(target, [
      v({ lensName: 'Correctness', model: 'anthropic/claude-sonnet-4.6' }),
      v({ lensName: 'Evidence', model: 'anthropic/claude-sonnet-4.6' }),
    ], 2);
    expect(renderResult(r, false)).not.toContain('claude-sonnet-4.6');
  });
});

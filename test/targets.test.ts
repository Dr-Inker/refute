import { describe, it, expect } from 'vitest';
import { claimTarget, diffTarget, parseFindings, truncate } from '../src/targets.js';

describe('truncate', () => {
  it('collapses whitespace and caps length', () => {
    expect(truncate('a\n  b   c', 100)).toBe('a b c');
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
  });
});

describe('claim/diff targets', () => {
  it('builds a claim with a short label', () => {
    const t = claimTarget('the strategy is profitable after fees', 'ctx');
    expect(t.kind).toBe('claim');
    expect(t.context).toBe('ctx');
    expect(t.label.length).toBeLessThanOrEqual(60);
  });
  it('builds a diff target', () => {
    const t = diffTarget('--- a\n+++ b', 'pr.diff');
    expect(t.kind).toBe('diff');
    expect(t.label).toBe('pr.diff');
  });
});

describe('parseFindings', () => {
  it('parses a JSON array of objects', () => {
    const ts = parseFindings('[{"title":"A","content":"a"},{"title":"B","content":"b"}]');
    expect(ts).toHaveLength(2);
    expect(ts[0]!.label).toBe('A');
    expect(ts[0]!.kind).toBe('finding');
  });
  it('parses a { findings: [...] } object', () => {
    const ts = parseFindings('{"findings":[{"title":"X","content":"x"}]}');
    expect(ts).toHaveLength(1);
    expect(ts[0]!.label).toBe('X');
  });
  it('parses an array of strings', () => {
    const ts = parseFindings('["claim one","claim two"]');
    expect(ts).toHaveLength(2);
    expect(ts[1]!.content).toBe('claim two');
  });
  it('falls back to one claim per line for plain text', () => {
    const ts = parseFindings('first claim\n\nsecond claim\n');
    expect(ts).toHaveLength(2);
    expect(ts[0]!.kind).toBe('claim');
  });
});

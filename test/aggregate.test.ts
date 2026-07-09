import { describe, it, expect } from 'vitest';
import { aggregate } from '../src/aggregate.js';
import type { RefuterVerdict, Target } from '../src/types.js';

const target: Target = { kind: 'claim', label: 't', content: 'x' };

function v(p: Partial<RefuterVerdict>): RefuterVerdict {
  const refuted = p.refuted ?? false;
  return {
    lens: 'l',
    lensName: 'L',
    severity: refuted ? 'major' : 'none',
    refuted,
    confidence: 0.5,
    reasoning: '',
    ...p,
  };
}

describe('aggregate', () => {
  it('declares refuted on a majority of valid votes', () => {
    const r = aggregate(target, [
      v({ refuted: true, confidence: 0.8, killShot: 'a' }),
      v({ refuted: true, confidence: 0.6, killShot: 'b' }),
      v({ refuted: false, confidence: 0.9 }),
    ], 3);
    expect(r.outcome).toBe('refuted');
    expect(r.refutedVotes).toBe(2);
    expect(r.validVotes).toBe(3);
  });

  it('survives when refutations are a minority', () => {
    const r = aggregate(target, [
      v({ refuted: true, confidence: 0.9, killShot: 'a' }),
      v({ refuted: false }),
      v({ refuted: false }),
    ], 3);
    expect(r.outcome).toBe('survived');
  });

  it('lets a single confident FATAL flaw refute without a majority', () => {
    const r = aggregate(target, [
      v({ refuted: true, severity: 'fatal', confidence: 0.9, killShot: 'injectable' }),
      v({ refuted: false, severity: 'none' }),
      v({ refuted: false, severity: 'none' }),
    ], 3);
    expect(r.outcome).toBe('refuted');
    expect(r.killShot).toBe('injectable');
  });

  it('does not let a single MAJOR nitpick refute (needs a majority)', () => {
    const r = aggregate(target, [
      v({ refuted: true, severity: 'major', confidence: 0.9, killShot: 'nit' }),
      v({ refuted: false, severity: 'none' }),
      v({ refuted: false, severity: 'none' }),
    ], 3);
    expect(r.outcome).toBe('survived');
  });

  it('honors an explicit threshold (any single refutation fails it)', () => {
    const r = aggregate(target, [v({ refuted: true, confidence: 0.5, killShot: 'a' }), v({ refuted: false }), v({ refuted: false })], 3, 1);
    expect(r.outcome).toBe('refuted');
  });

  it('falls back to majority when given a threshold below 1 (0 must not refute everything)', () => {
    const votes = [
      v({ refuted: true, severity: 'major', confidence: 0.6, killShot: 'a' }),
      v({ refuted: false }),
      v({ refuted: false }),
      v({ refuted: false }),
      v({ refuted: false }),
    ];
    expect(aggregate(target, votes, 5, 0).outcome).toBe('survived');
    expect(aggregate(target, votes, 5, -3).outcome).toBe('survived');
  });

  it('is inconclusive when valid votes fall below a quorum of the dispatched panel', () => {
    // 4 of 5 refuters errored — the lone survivor must not decide the verdict alone.
    const refutedLoner = aggregate(target, [
      v({ refuted: true, severity: 'major', confidence: 0.9, killShot: 'a' }),
      v({ error: 'boom' }), v({ error: 'boom' }), v({ error: 'boom' }), v({ error: 'boom' }),
    ], 5);
    expect(refutedLoner.outcome).toBe('inconclusive');

    const survivingLoner = aggregate(target, [
      v({ refuted: false }),
      v({ error: 'boom' }), v({ error: 'boom' }), v({ error: 'boom' }), v({ error: 'boom' }),
    ], 5);
    expect(survivingLoner.outcome).toBe('inconclusive');
  });

  it('meets quorum when a majority of the dispatched panel voted', () => {
    // 3 valid of 5 dispatched = quorum; 2/3 refuted = majority → refuted.
    const r = aggregate(target, [
      v({ refuted: true, severity: 'major', confidence: 0.7, killShot: 'a' }),
      v({ refuted: true, severity: 'major', confidence: 0.7, killShot: 'b' }),
      v({ refuted: false }),
      v({ error: 'boom' }), v({ error: 'boom' }),
    ], 5);
    expect(r.outcome).toBe('refuted');
  });

  it('falls back to majority when given a NaN threshold (bad CLI input)', () => {
    const r = aggregate(target, [
      v({ refuted: true, severity: 'major', confidence: 0.6, killShot: 'a' }),
      v({ refuted: true, severity: 'major', confidence: 0.6, killShot: 'b' }),
      v({ refuted: false }),
    ], 3, Number.NaN);
    expect(r.outcome).toBe('refuted'); // 2/3 is a majority; NaN must not break it
  });

  it('excludes errored verdicts from the vote and is inconclusive if all error', () => {
    const r = aggregate(target, [v({ error: 'boom' }), v({ error: 'boom2' })], 2);
    expect(r.outcome).toBe('inconclusive');
    expect(r.validVotes).toBe(0);
    expect(r.score).toBe(0);
  });

  it('picks the highest-confidence kill shot', () => {
    const r = aggregate(target, [
      v({ refuted: true, confidence: 0.4, killShot: 'weak' }),
      v({ refuted: true, confidence: 0.95, killShot: 'strong' }),
    ], 2);
    expect(r.killShot).toBe('strong');
  });

  it('computes a confidence-weighted score over valid votes', () => {
    const r = aggregate(target, [
      v({ refuted: true, confidence: 1 }),
      v({ refuted: false, confidence: 1 }),
    ], 2);
    expect(r.score).toBe(0.5);
  });
});

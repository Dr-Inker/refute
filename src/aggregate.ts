import type { PanelResult, RefuterVerdict, Target, Outcome } from './types.js';

/**
 * Pure aggregation of refuter verdicts into a panel result.
 * Deterministic and network-free — the heart of the panel, unit-tested.
 */
export function aggregate(
  target: Target,
  verdicts: RefuterVerdict[],
  total: number,
  threshold?: number,
): PanelResult {
  const valid = verdicts.filter((v) => !v.error);
  const refuted = valid.filter((v) => v.refuted);
  const refutedVotes = refuted.length;
  const validVotes = valid.length;

  // default threshold: a simple majority of the valid votes.
  // guard against NaN/undefined (e.g. a non-numeric --threshold) so the majority path never silently breaks.
  const thr = Number.isFinite(threshold) ? (threshold as number) : Math.floor(validVotes / 2) + 1;

  // confidence-weighted score: average over valid verdicts of (refuted ? confidence : 0).
  const score =
    validVotes === 0
      ? 0
      : valid.reduce((s, v) => s + (v.refuted ? v.confidence : 0), 0) / validVotes;

  // Decision rule: one lens finding a confident FATAL flaw is decisive (lens-specific
  // severe flaws — e.g. only the security lens spots an injection — shouldn't need a
  // majority). Otherwise a MAJORITY of material flaws is required, so scattered "major"
  // nitpicks across lenses don't sink a sound claim.
  const fatalHits = valid.filter((v) => v.severity === 'fatal' && v.confidence >= 0.6).length;

  let outcome: Outcome;
  if (validVotes === 0) outcome = 'inconclusive';
  else if (fatalHits >= 1 || refutedVotes >= thr) outcome = 'refuted';
  else outcome = 'survived';

  // strongest kill shot = highest-severity refuting verdict, then highest-confidence.
  const sevRank: Record<string, number> = { fatal: 2, major: 1, minor: 0, none: -1 };
  const killShot = refuted
    .filter((v) => v.killShot && v.killShot.length > 0)
    .sort((a, b) => (sevRank[b.severity] ?? -1) - (sevRank[a.severity] ?? -1) || b.confidence - a.confidence)[0]
    ?.killShot;

  return {
    target,
    outcome,
    refutedVotes,
    validVotes,
    total,
    score: round(score, 3),
    killShot,
    verdicts,
  };
}

function round(n: number, dp: number): number {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
}

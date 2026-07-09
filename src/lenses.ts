import type { Lens } from './types.js';

/** Built-in lenses, each a distinct angle of adversarial attack. */
export const LENSES: Record<string, Lens> = {
  correctness: {
    id: 'correctness',
    name: 'Correctness',
    instruction:
      'Find a concrete case, input, or logical step where the claim is factually wrong or the reasoning does not hold. Be specific — name the case.',
  },
  evidence: {
    id: 'evidence',
    name: 'Evidence',
    instruction:
      'Attack the evidence. Is it unsupported, cherry-picked, not reproducible, or does the cited data not actually show what is claimed? Demand the receipt.',
  },
  edgecases: {
    id: 'edgecases',
    name: 'Edge cases',
    instruction:
      'Find an edge case, boundary, empty/null/overflow input, race, or ordering scenario where the claim or code breaks.',
  },
  security: {
    id: 'security',
    name: 'Security',
    instruction:
      'Find a way it is exploitable or unsafe: injection, auth bypass, data exposure, unvalidated input, supply-chain, or an ignored attacker.',
  },
  consistency: {
    id: 'consistency',
    name: 'Logical consistency',
    instruction:
      'Find an internal contradiction, a hidden assumption, circular reasoning, or an over-generalization beyond what was shown.',
  },
  feasibility: {
    id: 'feasibility',
    name: 'Feasibility',
    instruction:
      'Argue it fails in practice: performance, cost, latency, operational reality, or maintainability make it impractical.',
  },
};

/** Default order to draw lenses in when the caller just asks for N refuters. */
export const DEFAULT_LENS_ORDER = [
  'correctness',
  'evidence',
  'edgecases',
  'security',
  'consistency',
  'feasibility',
];

/**
 * Pick n distinct lenses, capped at the catalog size. No cycling: a duplicated lens is
 * a near-duplicate call (same model, same prompt) whose vote double-counts one angle.
 */
export function pickLenses(n: number): Lens[] {
  const count = Math.min(Math.max(1, Math.floor(n)), DEFAULT_LENS_ORDER.length);
  return DEFAULT_LENS_ORDER.slice(0, count).map((id) => LENSES[id]!);
}

/** Resolve a comma/space separated list of lens ids into Lens objects. */
export function resolveLenses(ids: string): Lens[] {
  const wanted = ids
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const out: Lens[] = [];
  for (const id of wanted) {
    const lens = LENSES[id];
    if (!lens) {
      throw new Error(
        `unknown lens "${id}". available: ${Object.keys(LENSES).join(', ')}`,
      );
    }
    out.push(lens);
  }
  if (out.length === 0) throw new Error('no valid lenses provided');
  return out;
}

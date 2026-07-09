import { describe, it, expect } from 'vitest';
import { pickLenses, resolveLenses, LENSES, DEFAULT_LENS_ORDER } from '../src/lenses.js';

describe('pickLenses', () => {
  it('returns n distinct lenses when n <= catalog size', () => {
    const ls = pickLenses(3);
    expect(ls).toHaveLength(3);
    expect(new Set(ls.map((l) => l.id)).size).toBe(3);
  });
  it('caps at the catalog size — duplicate lenses would double-count a vote', () => {
    const ls = pickLenses(DEFAULT_LENS_ORDER.length + 2);
    expect(ls).toHaveLength(DEFAULT_LENS_ORDER.length);
    expect(new Set(ls.map((l) => l.id)).size).toBe(DEFAULT_LENS_ORDER.length);
  });
  it('always returns at least one', () => {
    expect(pickLenses(0)).toHaveLength(1);
  });
});

describe('resolveLenses', () => {
  it('resolves comma/space separated ids', () => {
    const ls = resolveLenses('security, correctness evidence');
    expect(ls.map((l) => l.id)).toEqual(['security', 'correctness', 'evidence']);
  });
  it('throws on an unknown lens', () => {
    expect(() => resolveLenses('correctness,bogus')).toThrow(/unknown lens "bogus"/);
  });
  it('every catalog lens has a non-empty instruction', () => {
    for (const id of Object.keys(LENSES)) {
      expect(LENSES[id]!.instruction.length).toBeGreaterThan(20);
    }
  });
});

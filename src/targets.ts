import type { Target } from './types.js';

/** A short single-line label from arbitrary text. */
export function truncate(s: string, n: number): string {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}

export function claimTarget(content: string, context?: string): Target {
  return { kind: 'claim', label: truncate(content, 60), content, context };
}

export function diffTarget(content: string, label = 'diff'): Target {
  return { kind: 'diff', label, content };
}

/**
 * Parse a findings file. Accepts: a JSON array, a `{ "findings": [...] }` object,
 * a single object, or (fallback) newline-separated plain-text claims.
 */
export function parseFindings(text: string): Target[] {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const data = JSON.parse(trimmed) as unknown;
    const arr: unknown[] = Array.isArray(data)
      ? data
      : isRecord(data) && Array.isArray(data.findings)
        ? data.findings
        : [data];
    return arr.map((f, i) => toFinding(f, i));
  }
  // plain text: one claim per non-empty line
  return trimmed
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => claimTarget(l));
}

function toFinding(f: unknown, i: number): Target {
  if (typeof f === 'string') {
    return { kind: 'finding', label: truncate(f, 60), content: f };
  }
  if (isRecord(f)) {
    const label = String(f.title ?? f.label ?? `finding ${i + 1}`);
    const content =
      typeof f.content === 'string' ? f.content : JSON.stringify(f, null, 2);
    const context = typeof f.context === 'string' ? f.context : undefined;
    return { kind: 'finding', label: truncate(label, 60), content, context };
  }
  return { kind: 'finding', label: `finding ${i + 1}`, content: JSON.stringify(f) };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

import type { PanelResult } from './types.js';

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};

function color(on: boolean) {
  if (on) return C;
  return Object.fromEntries(Object.keys(C).map((k) => [k, ''])) as typeof C;
}

const OUTCOME_BADGE: Record<PanelResult['outcome'], (c: typeof C) => string> = {
  refuted: (c) => `${c.red}${c.bold}✗ REFUTED${c.reset}`,
  survived: (c) => `${c.green}${c.bold}✓ SURVIVED${c.reset}`,
  inconclusive: (c) => `${c.yellow}${c.bold}? INCONCLUSIVE${c.reset}`,
};

/** Human-readable panel report. `useColor` defaults to TTY detection by the caller. */
export function renderResult(r: PanelResult, useColor: boolean): string {
  const c = color(useColor);
  const lines: string[] = [];
  lines.push(
    `${OUTCOME_BADGE[r.outcome](c)}  ${c.bold}${r.target.label}${c.reset}  ${c.dim}(${r.refutedVotes}/${r.validVotes} refuted · score ${r.score})${c.reset}`,
  );
  if (r.killShot) {
    lines.push(`  ${c.red}↳ kill shot:${c.reset} ${r.killShot}`);
  }
  // name each verdict's model only when the panel is heterogeneous — who-said-what matters there.
  const multiModel = new Set(r.verdicts.map((v) => v.model).filter(Boolean)).size > 1;
  const tag = (v: { model?: string }) =>
    multiModel && v.model ? ` ${c.dim}@${v.model.split('/').pop()}${c.reset}` : '';
  for (const v of r.verdicts) {
    if (v.error) {
      lines.push(`  ${c.yellow}•${c.reset} ${c.dim}${v.lensName}${c.reset}${tag(v)}${c.dim}: error — ${v.error}${c.reset}`);
      continue;
    }
    const mark = v.refuted ? `${c.red}refuted${c.reset}` : `${c.green}holds${c.reset}`;
    lines.push(
      `  ${c.cyan}•${c.reset} ${v.lensName}${tag(v)} ${c.dim}[${mark}${c.dim} ${v.confidence.toFixed(2)}]${c.reset} ${dim1(v.reasoning, c)}`,
    );
  }
  return lines.join('\n');
}

function dim1(s: string, c: typeof C): string {
  const one = s.replace(/\s+/g, ' ').trim();
  const clipped = one.length > 140 ? `${one.slice(0, 139)}…` : one;
  return `${c.dim}${clipped}${c.reset}`;
}

/** Summary line across many results. */
export function renderSummary(results: PanelResult[], useColor: boolean): string {
  const c = color(useColor);
  const refuted = results.filter((r) => r.outcome === 'refuted').length;
  const survived = results.filter((r) => r.outcome === 'survived').length;
  const inconclusive = results.filter((r) => r.outcome === 'inconclusive').length;
  return `${c.bold}panel:${c.reset} ${c.red}${refuted} refuted${c.reset} · ${c.green}${survived} survived${c.reset} · ${c.yellow}${inconclusive} inconclusive${c.reset}`;
}
